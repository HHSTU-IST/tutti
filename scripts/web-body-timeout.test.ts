const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const net = require("net");

// 慢速上传（slow-loris）闸门槽位泄漏回归。
// 修复前：readJsonBody 只听 data/end/error，客户端只发半截 body 后静默挂起，
// promise 永不 settle → .finally(uploadGate.release) 不跑，闸门槽位被永久占用。
// 单独成文件（node:test 每文件独立进程）：这样能把 idle 超时压到 150ms
// 而不影响其它 web-* 测试对默认 30s 超时的期望。
process.env.TUTTI_BODY_TIMEOUT_MS = "150";
process.env.TUTTI_MAX_CONCURRENT_UPLOADS = "1";
process.env.TUTTI_COOKIE_SECURE = "0";

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "tutti-loris-"));
const accountsPath = path.join(tempDir, "accounts.json");
fs.writeFileSync(accountsPath, JSON.stringify({ version: 1, users: [] }));
process.env.TUTTI_ACCOUNTS_PATH = accountsPath;
process.env.TUTTI_DATA_DIR = tempDir;
process.env.TUTTI_RULES_PATH = path.join(tempDir, "upload-rules.json");
process.env.TUTTI_UPLOADS_DIR = path.join(tempDir, "uploads");

const { startServer } = require("../web/server.ts");

let server = null;
let port = 0;

test.before(async () => {
  server = await startServer({ port: 0, host: "127.0.0.1" });
  port = server.address().port;
});

test.after(() => {
  if (server) server.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

function stallPartialUpload(ms) {
  return new Promise<void>((resolve) => {
    const sock = net.connect(port, "127.0.0.1", () => {
      // 声称要传 1MB，实际只发 headers + 一小截 chunk，永不 end——就是 slow-loris。
      sock.write(
        "POST /api/upload HTTP/1.1\r\n" +
          `Host: 127.0.0.1:${port}\r\n` +
          "Content-Type: application/json\r\n" +
          "Content-Length: 1048576\r\n" +
          "Connection: keep-alive\r\n\r\n" +
          '{"partial":',
      );
    });
    sock.on("error", () => {
      /* 被服务端超时掐掉属预期，忽略 */
    });
    setTimeout(() => {
      try {
        sock.destroy();
      } catch {}
      resolve();
    }, ms);
  });
}

function simpleGet(pathname) {
  return new Promise((resolve, reject) => {
    const req = require("node:http").request(
      { host: "127.0.0.1", port, path: pathname, method: "GET" },
      (res) => {
        let body = "";
        res.on("data", (c) => (body += c));
        res.on("end", () => resolve({ status: res.statusCode, body }));
      },
    );
    req.on("error", reject);
    req.end();
  });
}

test("慢速上传只发半截 body 不会永久占用闸门：idle 超时后槽位一定释放", async () => {
  // 1) 起一条慢速连接，只发 headers + 一小截 body，永不 end。
  const stallPromise = stallPartialUpload(500);

  // 2) 等超过 TUTTI_BODY_TIMEOUT_MS(150ms) 的窗口，让服务端超时把 promise settle 掉。
  await new Promise((r) => setTimeout(r, 300));

  // 3) 用一个不占闸门（非 /api/upload）的 GET 探测服务是否还活着（也验证 idle 计时没把主 socket 打挂）。
  const alive: any = await simpleGet("/api/health");
  assert.equal(alive.status, 200, "慢速上传被超时回收后服务应仍可正常响应");

  // 4) 关键：闸门槽位应已释放。用一个不带 session 的 POST 上传请求验证：
  //    闸门仍满 → 503；闸门空 → 401（未登录）。修复前此处会拿到 503。
  const second: any = await new Promise((resolve, reject) => {
    const req = require("node:http").request(
      {
        host: "127.0.0.1",
        port,
        path: "/api/upload",
        method: "POST",
        headers: { "Content-Type": "application/json", "Content-Length": 2 },
      },
      (res) => {
        let body = "";
        res.on("data", (c) => (body += c));
        res.on("end", () => resolve({ status: res.statusCode, body }));
      },
    );
    req.on("error", reject);
    req.end("{}");
  });

  await stallPromise;

  assert.notEqual(
    second.status,
    503,
    `第二个上传请求不应拿到 503（闸门槽位应已被 idle 超时释放），实际 ${second.status}: ${second.body}`,
  );
  assert.ok(
    second.status === 401 || second.status === 403 || second.status === 400,
    `未登录的上传应落 4xx，实际 ${second.status}`,
  );
});

// 三道传输层时限的回归。之前完全靠 Node 默认值，而默认值并不合这套上传设计：
// requestTimeout 默认 300s，一条 200MB 的作业在慢上行上会被服务端从中间掐断，
// 客户端只拿到没有根因的连接中断（下面 readJsonBody 的 idle 超时是"空闲"超时，管不到
// 一直在慢慢吐字节的合法上传）。这里锁的是取值原则，不是具体数字。
test("服务实例显式配置 requestTimeout / headersTimeout / keepAliveTimeout", () => {
  assert.ok(
    server.requestTimeout === 0 || server.requestTimeout >= 600_000,
    `requestTimeout 要么关闭、要么给大上传留够时间，实际 ${server.requestTimeout}`,
  );
  assert.notEqual(
    server.requestTimeout,
    300_000,
    "不该退回 Node 默认的 300s：那正好卡在 200MB 上传会失败的区间",
  );
  assert.ok(
    server.keepAliveTimeout > 0 && server.keepAliveTimeout <= 120_000,
    `空闲 keep-alive 不能无限占着，实际 ${server.keepAliveTimeout}`,
  );
  assert.ok(
    server.headersTimeout > server.keepAliveTimeout,
    `headersTimeout 必须大于 keepAliveTimeout，否则两次请求之间会拆连接、客户端随机 ECONNRESET（headers=${server.headersTimeout}, keepAlive=${server.keepAliveTimeout}）`,
  );
});

// 用独立进程验 env 通道：这些常量在模块加载时算一次，同进程里改 env 不会生效。
function readTimeoutConfig(env: any) {
  const { spawnSync } = require("node:child_process");
  const script =
    "const {startServer}=require(process.argv[1]);" +
    "startServer({port:0,host:'127.0.0.1'}).then((s)=>{" +
    "console.log(JSON.stringify({requestTimeout:s.requestTimeout,headersTimeout:s.headersTimeout,keepAliveTimeout:s.keepAliveTimeout}));" +
    "s.close(()=>process.exit(0));});";
  const result = spawnSync(
    process.execPath,
    ["-e", script, path.join(__dirname, "..", "web", "server.ts")],
    { encoding: "utf8", env: { ...process.env, ...env }, timeout: 30_000 },
  );
  assert.equal(result.status, 0, `子进程应正常退出：${result.stderr}`);
  return JSON.parse(result.stdout.trim().split("\n").pop());
}

test("时限可用环境变量调节，写反或写坏时兜正而不是把线上打挂", () => {
  const tuned = readTimeoutConfig({
    TUTTI_REQUEST_TIMEOUT_SEC: "60",
    TUTTI_KEEP_ALIVE_TIMEOUT_MS: "5000",
    // 故意把 headersTimeout 写得比 keepAliveTimeout 还小：必须被兜成"更大"，
    // 这个不变式交给 Node 就是随机 ECONNRESET。
    TUTTI_HEADERS_TIMEOUT_MS: "1000",
  });
  assert.equal(tuned.requestTimeout, 60_000, "requestTimeout 应按秒单位的 env 生效");
  assert.equal(tuned.keepAliveTimeout, 5_000);
  assert.ok(
    tuned.headersTimeout > tuned.keepAliveTimeout,
    `headersTimeout 被写反时应兜到 keepAliveTimeout 之上，实际 ${tuned.headersTimeout}`,
  );

  const broken = readTimeoutConfig({
    TUTTI_REQUEST_TIMEOUT_SEC: "abc",
    TUTTI_HEADERS_TIMEOUT_MS: "-1",
    TUTTI_KEEP_ALIVE_TIMEOUT_MS: "",
  });
  assert.ok(
    broken.requestTimeout >= 600_000 && broken.headersTimeout > 0 && broken.keepAliveTimeout > 0,
    `非法 env 必须退回可用默认值而不是 NaN/负数/0（NaN 会让 server 属性 setter 抛错，` +
      `keepAliveTimeout=0 在 Node 里是"永不超时"，等于把空闲连接无限占着）：${JSON.stringify(broken)}`,
  );

  // 主动关掉整条请求时限是合法的运维选择（超大上传走专线），只允许发生在 requestTimeout 上。
  const noLimit = readTimeoutConfig({ TUTTI_REQUEST_TIMEOUT_SEC: "0" });
  assert.equal(noLimit.requestTimeout, 0, "显式设 0 应表示关闭该时限");
  assert.ok(noLimit.keepAliveTimeout > 0 && noLimit.headersTimeout > noLimit.keepAliveTimeout);
});
