const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

// 这一批用例锁的都是「一个不带任何凭据的请求就能把服务打死 / 把磁盘填满」那一类问题：
// 现象不报错、不显性，靠肉眼点界面看不出来，所以必须留在回归里。
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "tutti-hard-"));
process.env.TUTTI_DATA_DIR = tempDir;
process.env.TUTTI_ACCOUNTS_PATH = path.join(tempDir, "accounts.json");
process.env.TUTTI_RULES_PATH = path.join(tempDir, "upload-rules.json");
process.env.TUTTI_UPLOADS_DIR = path.join(tempDir, "uploads");
process.env.TUTTI_COOKIE_SECURE = "0";
// 免登录是单文件版的默认形态，会话自动补发也正是这条路径上才会发生。
process.env.TUTTI_OPEN_LOGIN = "1";

const server = require("../web/server.ts");
const examExport = require("../web/lib/exam-export.ts");

const sessionDir = path.join(tempDir, "sessions");
let baseUrl = "";
let handle = null;

test.before(async () => {
  handle = await server.startServer({ port: 0, host: "127.0.0.1" });
  baseUrl = `http://127.0.0.1:${handle.address().port}`;
});

test.after(async () => {
  if (handle) await new Promise((resolve) => handle.close(resolve));
  fs.rmSync(tempDir, { recursive: true, force: true });
});

function get(pathname: string, options: any = {}) {
  return fetch(baseUrl + pathname, {
    method: options.method || "GET",
    headers: options.cookie ? { Cookie: options.cookie } : undefined,
  });
}

function sessionFiles() {
  if (!fs.existsSync(sessionDir)) return [];
  return fs.readdirSync(sessionDir).filter((name) => name.endsWith(".json"));
}

// ---------------------------------------------------------------- 路径解码

test("编码后的控制字符不再击穿进程（%00 会让 fs.readFile 同步抛错）", async () => {
  // NUL / 换行 / ESC 都能由合法的百分号编码得到，decodeURIComponent 不拦。
  // 修复前 `/index.html%00` 抛 ERR_INVALID_ARG_VALUE，异常冒出请求监听器 → 进程退出。
  const hostile = [
    "/index.html%00",
    "/app.js%00",
    "/style.css%0a",
    "/%00",
    "/assets/%00",
    "/..%2f..%2fdata%2faccounts.json%00",
  ];

  for (const pathname of hostile) {
    const response = await get(pathname);
    assert.equal(response.status, 400, `${pathname} 应被判非法编码，实际 ${response.status}`);
  }

  // 进程还活着、且正常路径不受牵连——这才是这条用例真正的断言。
  const ok = await get("/index.html");
  assert.equal(ok.status, 200, "非法编码请求之后首页仍要能开");
});

test("坏转义仍然回 400，而不是变成 500 或挂掉", async () => {
  for (const pathname of ["/%zz", "/%e4", "/app.js%c0%ae"]) {
    const response = await get(pathname);
    assert.ok(
      response.status === 400 || response.status === 404,
      `${pathname} 应回 400/404，实际 ${response.status}`,
    );
  }
});

test("删除上传记录时的 id 同样过解码闸", async () => {
  const me = await get("/api/me");
  const cookie = (me.headers.getSetCookie?.()[0] || me.headers.get("set-cookie") || "")
    .split(";")[0]
    .trim();

  const response = await get(`/api/uploads/%00`, { method: "DELETE", cookie });
  assert.equal(response.status, 400, "id 里的 NUL 应直接判非法");
});

// ---------------------------------------------------------------- 静态缓存

test("静态资产要求 revalidate，避免升级后沿用旧脚本", async () => {
  // 单文件版的浏览器配置是独立且持久的（browser-profile/），允许启发式缓存就会让
  // 新版本继续跑旧 app.js，症状是「改了没生效」，现场几乎无法自证。
  for (const pathname of ["/", "/app.js", "/style.css"]) {
    const response = await get(pathname);
    assert.equal(response.status, 200, `${pathname} 应可取到`);
    assert.equal(
      response.headers.get("cache-control"),
      "no-cache",
      `${pathname} 应带 Cache-Control: no-cache`,
    );
  }
});

// ---------------------------------------------------------------- 会话发放

test("不回传 Cookie 的洪峰被上限钉住，但匿名请求仍是各自的身份", async () => {
  // 修复前实测：40 个不带 Cookie 的请求 = 40 个会话文件，再来 40 个 = 80 个，
  // 清理要等 12 小时 TTL，任何扫端口的人都能把数据目录填满。
  // 修法是给补发的会话设总量上限（先进先出淘汰），而不是按来源复用——后者会让
  // 匿名请求继承同机上别的程序的进行中练习，破掉按 token 隔离的语义。
  const total = 260;
  const tokens = new Set();
  for (let i = 0; i < total; i += 1) {
    const response = await get("/api/me");
    assert.equal(response.status, 200, "免登录下未带会话也应放行");
    const cookie = (response.headers.getSetCookie?.()[0] || "").split(";")[0];
    if (cookie) tokens.add(cookie);
  }

  const files = sessionFiles();
  assert.ok(files.length <= 200, `会话目录被写到 ${files.length} 个文件，说明补发没有上限`);
  assert.ok(files.length > 150, `匿名会话被过度合并（只剩 ${files.length} 个），隔离语义不成立`);
  assert.equal(tokens.size, total, "匿名请求拿到了重复的会话 token");
});

test("带着会话 Cookie 的请求不会新增会话文件", async () => {
  const first = await get("/api/me");
  const cookie = (first.headers.getSetCookie?.()[0] || "").split(";")[0];
  assert.ok(cookie, "应下发会话 Cookie");

  const before = sessionFiles().length;
  for (let i = 0; i < 10; i += 1) await get("/api/courses", { cookie });
  assert.equal(sessionFiles().length, before, "回传同一个 Cookie 的请求新开了会话");
});

// ---------------------------------------------------------------- 出卷抬头

test("applyGrade 在模板没有年份前缀时保留专业名", () => {
  // 新增课程时 targetMajor 常直接写「计算机科学与技术」，不带 NNNN级。
  assert.equal(
    examExport.applyGrade("普本计算机科学与技术", "2026级"),
    "2026级普本计算机科学与技术",
    "缺年份前缀时不能把专业名整段丢掉",
  );
  assert.equal(
    examExport.applyGrade("2024级普本计算机科学与技术", "2026级"),
    "2026级普本计算机科学与技术",
  );
  assert.equal(examExport.applyGrade("2024级软件工程", ""), "2024级软件工程", "不改年级就原样返回");
});

test("不传 templateKey 与显式传 key 解析到同一份模板", () => {
  const auto = examExport.buildExamPaper({ courseCode: "al" });
  const explicit = examExport.buildExamPaper({
    courseCode: "al",
    templateKey: "data-structures",
  });
  assert.equal(auto.spec.templateKey, explicit.spec.templateKey);
  assert.equal(auto.spec.targetMajor, explicit.spec.targetMajor);
});

test("GUI 提交的年级会同时改写适用对象与卷面学年", () => {
  const paper = examExport.buildExamPaper({
    courseCode: "ml",
    grade: "2026级",
    yearRaw: 2026,
    termRaw: 2,
    version: "b",
  });
  assert.match(paper.spec.targetMajor, /^2026级/);
  assert.equal(paper.spec.academicYear, "2026-2027", "抬头学年要跟着所选年份走");
  assert.equal(paper.spec.paperVersion, "B", "小写卷别应归一为 B");
  assert.match(paper.baseName, /-2026-2-B$/, `文件名应体现所选项，实际 ${paper.baseName}`);
});
