const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { makeUser } = require("./test-util.ts");

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "tutti-sec-hdr-"));
const accountsPath = path.join(tempDir, "accounts.json");
process.env.TUTTI_ACCOUNTS_PATH = accountsPath;
process.env.TUTTI_DATA_DIR = tempDir;
process.env.TUTTI_RULES_PATH = path.join(tempDir, "upload-rules.json");
process.env.TUTTI_UPLOADS_DIR = path.join(tempDir, "uploads");
// 测试跑在 http://127.0.0.1 上，Cookie 的 Secure 标记与本机无关，这里关掉避免干扰。
process.env.TUTTI_COOKIE_SECURE = "0";

fs.writeFileSync(
  accountsPath,
  JSON.stringify({
    version: 1,
    users: [makeUser("admin", "admin-pwd", "admin", []), makeUser("student", "s-pwd", "user", [])],
  }),
);

const { startServer } = require("../web/server.ts");

let baseUrl = "";
let server = null;

async function raw(pathname: string, options: any = {}) {
  const headers: any = {};
  if (options.cookie) headers.Cookie = options.cookie;
  if (options.body) headers["Content-Type"] = "application/json";

  return fetch(baseUrl + pathname, {
    method: options.method || "GET",
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
}

// 覆盖到的每一条响应路径：status 一并锁住，避免哪天实现把某条路径改没了还测不出。
const RESPONSE_PATHS = [
  { pathname: "/", want: 200, note: "静态首页" },
  { pathname: "/app.js", want: 200, note: "静态脚本" },
  { pathname: "/definitely-missing", want: 404, note: "静态 404" },
  { pathname: "/..%2f..%2fdata%2faccounts.json", want: 403, note: "路径穿越 403" },
  { pathname: "/api/me", want: 401, note: "未登录 JSON" },
  // 未知接口在未登录时也是 401 而不是 404：鉴权门在路由之前，
  // 顺带意味着外部探不到某个接口是否存在，这里把这个行为一并锁住。
  { pathname: "/api/nope", want: 401, note: "未知接口 JSON" },
];

test.before(async () => {
  server = await startServer({ port: 0, host: "127.0.0.1" });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  fs.rmSync(tempDir, { recursive: true, force: true });
});

test("所有响应路径都带安全响应头", async () => {
  for (const item of RESPONSE_PATHS) {
    const response = await raw(item.pathname);
    assert.equal(response.status, item.want, `${item.note}（${item.pathname}）状态码不符`);

    const csp = response.headers.get("content-security-policy") || "";
    assert.match(csp, /default-src 'self'/, `${item.note} 缺少 CSP`);
    assert.equal(csp.includes("unsafe-inline"), false, `${item.note} 的 CSP 不该开 unsafe-inline`);
    assert.match(csp, /frame-ancestors 'none'/, `${item.note} 的 CSP 缺 frame-ancestors`);
    assert.equal(
      response.headers.get("x-content-type-options"),
      "nosniff",
      `${item.note} 缺 X-Content-Type-Options`,
    );
    assert.equal(
      response.headers.get("x-frame-options"),
      "DENY",
      `${item.note} 缺 X-Frame-Options（老浏览器兜底）`,
    );
    assert.ok(
      response.headers.get("referrer-policy"),
      `${item.note} 缺 Referrer-Policy：会把会话 URL 泄露给外部站点`,
    );
    assert.ok(response.headers.get("permissions-policy"), `${item.note} 缺 Permissions-Policy`);
  }
});

test("绕过 sendJson 直接写头的登录/登出响应同样带安全头", async () => {
  const loginResponse = await raw("/api/login", {
    method: "POST",
    body: { username: "admin", password: "admin-pwd" },
  });
  assert.equal(loginResponse.status, 200);
  const session = (loginResponse.headers.get("set-cookie") || "").split(";")[0];
  assert.ok(session, "登录应下发会话 Cookie");
  assert.match(
    loginResponse.headers.get("content-security-policy") || "",
    /default-src 'self'/,
    "登录响应漏过头（它自己 writeHead，不走 sendJson）",
  );

  const logoutResponse = await raw("/api/logout", { method: "POST", cookie: session });
  assert.equal(logoutResponse.status, 200);
  assert.ok(logoutResponse.headers.get("content-security-policy"), "登出响应同样不该漏头");
});

test("健康检查只接受 GET/HEAD，且仍带安全响应头", async () => {
  const post = await raw("/api/health", { method: "POST", body: {} });
  assert.equal(post.status, 405, "POST /api/health 不该被当成健康检查受理");
  assert.ok(post.headers.get("content-security-policy"), "405 也要带头");

  const head = await raw("/api/health", { method: "HEAD" });
  assert.equal(head.status, 200, "HEAD 是存活探测的常见写法，不能拒");
});

test("静态资源不被 CSP 挡：样式与脚本都走同源外链", async () => {
  // 断言的是「前端没有内联资产」这个前提——它一旦变化，严格 CSP 会静默打断页面交互，
  // 只靠浏览器肉眼很难查，所以把它钉进测试。
  const html = await (await raw("/")).text();
  assert.equal(html.includes("<style"), false, "index.html 出现内联 <style>：需同步调整 style-src");
  assert.equal(/ on[a-z]+="/.test(html), false, "index.html 出现内联事件属性：需同步调整 CSP");
  assert.match(html, /<link[^>]+href="\/style\.css"/, "样式应为同源外链");
  assert.match(html, /<script[^>]+src="\/app\.js"/, "脚本应为同源外链");
});
