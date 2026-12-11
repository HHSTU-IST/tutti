// 免登录（开放模式）的回归。
//
// 这个开关的危险方向是单向的：关掉它最多是「还要口令」，打开它则是「谁连上端口谁就是管理员」。
// 所以判定与端到端两侧都要钉住：
//   1. 默认值严格绑在运行形态上——单文件二进制才放开，源码/服务器部署保持要登录；
//   2. 打开时走的是和登录完全相同的会话通道（随机 token、TTL、按 token 存答题进度），
//      不是绕过鉴权——绕过会让下游那些依赖 session.username / session.token 的逻辑悄悄失效。
//
// 默认关闭这一侧由 scripts/web-api.test.ts 与 scripts/web-security-headers.test.ts 守住：
// 它们在各自的进程里不带 TUTTI_OPEN_LOGIN 跑同一批接口，断言未登录必须 401；
// 一旦默认值被误改成放开，那两个文件会立刻红。
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "tutti-open-"));
const accountsPath = path.join(tempDir, "accounts.json");

// env 必须先于 require 落位：auth.ts / server.ts 在加载时就把 DATA_DIR、OPEN_LOGIN 固化成常量。
process.env.TUTTI_OPEN_LOGIN = "1";
process.env.TUTTI_ACCOUNTS_PATH = accountsPath;
process.env.TUTTI_DATA_DIR = tempDir;
process.env.TUTTI_RULES_PATH = path.join(tempDir, "upload-rules.json");
process.env.TUTTI_UPLOADS_DIR = path.join(tempDir, "uploads");
// 测试里不需要 Secure cookie（断言 Cookie 头本身即可），与 Release 冒烟同样的处理。
process.env.TUTTI_COOKIE_SECURE = "0";

// 一个账号都没有：正是「免登录时可以不建账号」这个场景的真实形态。
fs.writeFileSync(accountsPath, JSON.stringify({ version: 1, users: [] }));

const { resolveOpenLogin, OPEN_USERNAME } = require("../web/lib/open-login.ts");
const { startServer } = require("../web/server.ts");
const banks = require("../web/lib/banks.ts");

let baseUrl = "";
let server = null;

async function call(pathname: string, options: any = {}) {
  const headers: any = { "Content-Type": "application/json" };
  if (options.cookie) headers.Cookie = options.cookie;

  const response = await fetch(baseUrl + pathname, {
    method: options.method || "GET",
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  return { status: response.status, data, headers: response.headers };
}

const cookieOf = (response) => {
  const raw = response.headers.get("set-cookie") || "";
  const match = /sid=([a-f0-9]+)/.exec(raw);
  return match ? `sid=${match[1]}` : "";
};

test.before(async () => {
  server = await startServer({ port: 0, host: "127.0.0.1" });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => {
  if (server) server.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

test("判定：默认只看运行形态，显式开关两侧都能压过它", () => {
  assert.equal(resolveOpenLogin({}, false), false, "源码/服务器部署默认保持登录校验");
  assert.equal(resolveOpenLogin({}, true), true, "单文件二进制默认免登录");

  assert.equal(resolveOpenLogin({ TUTTI_OPEN_LOGIN: "1" }, false), true);
  assert.equal(resolveOpenLogin({ TUTTI_OPEN_LOGIN: "TRUE" }, false), true);
  assert.equal(resolveOpenLogin({ TUTTI_OPEN_LOGIN: " on " }, false), true);
  // 在 exe 上强制关掉同样要成立：把单文件版当服务器用时这是唯一的收口手段。
  assert.equal(resolveOpenLogin({ TUTTI_OPEN_LOGIN: "0" }, true), false);
  assert.equal(resolveOpenLogin({ TUTTI_OPEN_LOGIN: "false" }, true), false);
  assert.equal(resolveOpenLogin({ TUTTI_OPEN_LOGIN: "" }, true), false, "显式空值按关闭");
});

test("判定：写错的值一律收口到「保持登录」，不猜用户意图", () => {
  // 方向不对等：误关只是多一次 accounts init，误开等于把付费题库和管理权交给整个网段。
  assert.equal(resolveOpenLogin({ TUTTI_OPEN_LOGIN: "ture" }, true), false);
  assert.equal(resolveOpenLogin({ TUTTI_OPEN_LOGIN: "yes-pls" }, false), false);
  const warn = console.warn;
  const seen: string[] = [];
  console.warn = (message: string) => seen.push(message);
  try {
    assert.equal(resolveOpenLogin({ TUTTI_OPEN_LOGIN: "ture" }, true), false);
  } finally {
    console.warn = warn;
  }
  assert.ok(
    seen.some((line) => line.includes("TUTTI_OPEN_LOGIN")),
    "非法取值必须说明按什么处理了，否则现场只会看到「怎么还要口令」",
  );
});

test("免登录直接进：自动补发的会话就是普通会话", async () => {
  const me = await call("/api/me");

  assert.equal(me.status, 200, JSON.stringify(me.data));
  assert.equal(me.data.openMode, true);
  assert.equal(me.data.username, OPEN_USERNAME);
  assert.equal(me.data.isAdmin, true);
  assert.equal(me.data.unlocked.length, banks.catalog.length, "本机会话按管理员拿到全部课程");

  const token = cookieOf(me);
  assert.ok(token, "响应要带 sid，否则每请求都新建会话，答题进度存不住");
  assert.match(token, /^sid=[a-f0-9]{48}$/, "会话 id 仍是随机 token，不能是可猜测的固定串");

  // 带回头像同一会话：不重复下发 Set-Cookie。
  const again = await call("/api/me", { cookie: token });
  assert.equal(again.status, 200);
  assert.equal(again.headers.get("set-cookie"), null, "已有会话时不再发新的");

  const courses = await call("/api/courses", { cookie: token });
  assert.ok(courses.data.courses.every((course) => course.unlocked === true));
});

test("免登录不改变鉴权之外的既有边界", async () => {
  // 健康检查仍走「不带会话就只有存活信号」：自动补会话不能顺手把它变宽。
  const health = await call("/api/health");
  assert.equal(health.status, 200);
  assert.equal(health.data.status, "ok");
  assert.equal(health.data.courses, undefined, "未带会话时不应回显部署画像");

  // 口令校验那条路原样保留：显式登录错账号照样 401，免登录不等于「随便填就进」。
  const bogus = await call("/api/login", {
    method: "POST",
    body: { username: "谁也不是", password: "x" },
  });
  assert.equal(bogus.status, 401);
});

test("免登录下的组卷与判题闭环（答题进度确实挂得住）", async () => {
  const quiz = await call("/api/quiz", {
    method: "POST",
    body: { courseId: "py", topicKey: "var", count: 3, types: ["single"] },
  });
  assert.equal(quiz.status, 200, JSON.stringify(quiz.data));
  assert.ok(quiz.data.questions.length > 0);

  const token = cookieOf(quiz);
  const check = await call("/api/quiz/check", {
    method: "POST",
    cookie: token,
    body: { index: 0, value: "A" },
  });
  assert.equal(check.status, 200, JSON.stringify(check.data));
  assert.equal(typeof check.data.correct, "boolean");

  // 换一个会话（不带 cookie）去判题，不能再看到刚才那组答案——按 token 隔离仍然有效。
  const stranger = await call("/api/quiz/check", {
    method: "POST",
    body: { index: 0, value: "A" },
  });
  assert.equal(stranger.status, 400);
  assert.match(stranger.data.error, /没有进行中的练习/);
});
