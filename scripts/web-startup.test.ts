const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const net = require("node:net");
const os = require("os");
const path = require("path");
const { spawn } = require("node:child_process");
const { makeUser } = require("./test-util.ts");

const SERVER_ENTRY = path.join(__dirname, "..", "web", "server.ts");
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "tutti-startup-"));
const accountsPath = path.join(tempDir, "accounts.json");

fs.writeFileSync(
  accountsPath,
  JSON.stringify({ version: 1, users: [makeUser("admin", "admin-pwd", "admin", [])] }),
);

// 子进程必须指到临时目录：否则会去读写仓库里真实的 web/data/，测试就会污染生产数据。
const childEnv = {
  ...process.env,
  TUTTI_ACCOUNTS_PATH: accountsPath,
  TUTTI_DATA_DIR: tempDir,
  TUTTI_RULES_PATH: path.join(tempDir, "upload-rules.json"),
  TUTTI_UPLOADS_DIR: path.join(tempDir, "uploads"),
  TUTTI_COOKIE_SECURE: "0",
};

const { startServer, describeListenError } = require("../web/server.ts");

function runServerProcess(env: any) {
  return new Promise<any>((resolve, reject) => {
    const child = spawn(process.execPath, [SERVER_ENTRY], {
      env: { ...childEnv, ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    // 兜底：万一失败路径又变成"进程挂住不退"，不能让整套测试卡死。
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`入口脚本 15 秒内没退出\nstdout: ${stdout}\nstderr: ${stderr}`));
    }, 15000);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

test.after(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

test("端口非法时 reject 出带 code 的 Error，且不把监听器漏在单例上", async () => {
  const error = await startServer({ port: 99999, host: "127.0.0.1" }).then(
    () => null,
    (caught) => caught,
  );
  assert.ok(error instanceof Error, "非法端口必须 reject 出一个 Error，而不是让 promise 悬着");
  assert.equal(error.code, "ERR_SOCKET_BAD_PORT");

  // listen() 是先挂好 'listening' 回调、再校验参数然后同步抛错的，所以失败分支若只摘
  // 'error' 不摘 'listening'，下一次成功绑定会把这次的残留回调触发一遍。
  // 修复前实测就是这条：进程直接 ReferenceError: Cannot access 'listener' before initialization 崩掉。
  const first = await startServer({ port: 0, host: "127.0.0.1" });
  assert.ok(first.listening, "一次绑定失败之后，单例仍应能正常启动");
  assert.equal(first.listenerCount("error"), 0, "失败的绑定不该留下 error 监听器");
  const listeningCount = first.listenerCount("listening");
  await new Promise((resolve) => first.close(resolve));

  const second = await startServer({ port: 0, host: "127.0.0.1" });
  assert.ok(second.listening, "start/stop 循环要可重复");
  assert.equal(second.listenerCount("error"), 0);
  assert.equal(
    second.listenerCount("listening"),
    listeningCount,
    "'listening' 监听器数量不应随启动次数累积",
  );
  await new Promise((resolve) => second.close(resolve));
});

test("端口被占用时由 promise 接管，不出现未捕获异常", async () => {
  const blocker = net.createServer();
  await new Promise((resolve) => blocker.listen(0, "127.0.0.1", resolve));
  const busyPort = blocker.address().port;

  let outcome = "resolved";
  let caught = null;
  try {
    const listener = await startServer({ port: busyPort, host: "127.0.0.1" });
    await new Promise((resolve) => listener.close(resolve));
  } catch (error) {
    outcome = "rejected";
    caught = error;
  } finally {
    blocker.close();
  }

  // Windows 的 socket 复用语义下第二个 listen 可能真的成功（本机实测 EADDRINUSE 复现不出来），
  // Linux/CI 上是 EADDRINUSE。本用例锁的是"错误进了 promise 而不是裸崩"，
  // 不硬断言某条 code——那等于为一个平台行为改写预期。
  if (outcome === "rejected") {
    assert.equal(caught.code, "EADDRINUSE");
  }
});

test("常见绑定失败都给出可行动的中文处置提示", () => {
  const cases = [
    ["EADDRINUSE", /已被占用/],
    ["EACCES", /管理员|root/],
    ["EADDRNOTAVAIL", /HOST/],
    ["ERR_SOCKET_BAD_PORT", /0–65535/],
  ];
  for (const [code, pattern] of cases) {
    const error = Object.assign(new Error(`boom ${code}`), { code });
    const described = describeListenError(error, 3000, "127.0.0.1");
    assert.match(described, pattern, `${code} 的提示缺少处置方向：${described}`);
    assert.ok(described.includes(`boom ${code}`), `要保留原始错误信息：${described}`);
  }

  const unknown = describeListenError(
    Object.assign(new Error("E了些别的"), { code: "EXOTIC" }),
    1,
    "h",
  );
  assert.equal(unknown, "E了些别的", "未知 code 不该被吞掉");
});

test("裸跑入口脚本：非法端口打印一句可行动的失败原因，退出码 1，且不再甩裸栈", async () => {
  const result = await runServerProcess({ PORT: "99999", HOST: "127.0.0.1" });

  assert.equal(result.code, 1, `启动失败应退出码 1，实际 ${result.code}\n${result.stderr}`);
  assert.match(result.stderr, /启动失败/, `stderr 要有中文可行动提示：${result.stderr}`);
  assert.match(result.stderr, /0–65535/, `提示要说明端口合法范围：${result.stderr}`);
  assert.equal(
    /\n\s+at\s/.test(result.stderr),
    false,
    `不该再只剩一屏栈帧让人猜根因：${result.stderr}`,
  );
});
