const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

// 服务端自己的故障不能报成「你的请求不对」。
//
// 修复前所有异常都走同一个出口：`sendJson(res, error.status || 400, { error: error.message })`。
// 于是数据目录被手风（uploads 目录名被占成一个普通文件、目录被别的用户锁住、磁盘只读）时，
// 浏览器收到的是 400 + "EEXIST: file already exists, mkdir 'C:\Users\...\uploads'"：
// 用户以为是自己操作错了、反复重试，界面里还白拿到了绝对路径与系统错误码。
// 现在按「错误上有没有 Node 的 code」分流：客户端可修的仍是 400 中文，服务端故障回 500 并把根因写进日志。

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "tutti-errcls-"));
// 关键：在服务器起来之前，把 uploads 目录的位置占成一个普通文件。
const occupiedUploads = path.join(tempDir, "uploads");
fs.writeFileSync(occupiedUploads, "这不是目录\n", "utf8");

process.env.TUTTI_DATA_DIR = tempDir;
process.env.TUTTI_ACCOUNTS_PATH = path.join(tempDir, "accounts.json");
process.env.TUTTI_RULES_PATH = path.join(tempDir, "upload-rules.json");
process.env.TUTTI_UPLOADS_DIR = occupiedUploads;
process.env.TUTTI_COOKIE_SECURE = "0";
process.env.TUTTI_OPEN_LOGIN = "1";

const server = require("../web/server.ts");

let baseUrl = "";
let handle = null;
let cookie = "";

test.before(async () => {
  handle = await server.startServer({ port: 0, host: "127.0.0.1" });
  baseUrl = `http://127.0.0.1:${handle.address().port}`;
  const me = await fetch(`${baseUrl}/api/me`);
  cookie = (me.headers.getSetCookie?.()[0] || "").split(";")[0];
});

test.after(async () => {
  if (handle) await new Promise((resolve) => handle.close(resolve));
  fs.rmSync(tempDir, { recursive: true, force: true });
});

test("占用不住的数据目录不会阻断只读接口", async () => {
  // 磁盘故障只该打掉真正需要写目录的那条路，别把整个服务拖下水。
  const health = await fetch(`${baseUrl}/api/health`);
  assert.equal(health.status, 200);
  const courses = await fetch(`${baseUrl}/api/courses`, { headers: { cookie } });
  assert.equal(courses.status, 200);
});

test("写目录失败回 500，且不把系统错误码与绝对路径吐给客户端", async () => {
  const res = await fetch(`${baseUrl}/api/uploads/whatever`, {
    method: "DELETE",
    headers: { cookie },
  });
  const payload = await res.json();

  assert.equal(res.status, 500, `服务端故障应回 500，实际 ${res.status} / ${payload.error}`);
  assert.match(payload.error, /服务日志|服务端/);
  assert.doesNotMatch(
    payload.error,
    /EEXIST|ENOENT|EPERM|EISDIR|ENOTDIR|EBUSY|mkdir|scandir/i,
    "响应里泄漏了系统错误码或调用细节",
  );
  assert.ok(!payload.error.includes(tempDir), "响应里泄漏了数据目录的绝对路径");
});

test("客户端能修的输入错误仍然是 400 中文", async () => {
  // 分流不能把原本的校验错误一起改掉：出卷接口给个不存在的课程，仍是 400 + 看得懂的话。
  const res = await fetch(`${baseUrl}/api/exam/export`, {
    method: "POST",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ courseId: "不存在的课" }),
  });
  const payload = await res.json();
  assert.equal(res.status, 400);
  assert.doesNotMatch(payload.error, /EEXIST|ENOENT|undefined|is not a function/i);
});
