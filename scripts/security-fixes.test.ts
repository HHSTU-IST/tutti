const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "tutti-fixes-"));
process.env.TUTTI_ACCOUNTS_PATH = path.join(tempDir, "accounts.json");
process.env.TUTTI_DATA_DIR = tempDir;
process.env.TUTTI_SESSION_DIR = path.join(tempDir, "sessions");
process.env.TUTTI_SESSION_STORE = "file";
process.env.TUTTI_RULES_PATH = path.join(tempDir, "upload-rules.json");
process.env.TUTTI_UPLOADS_DIR = path.join(tempDir, "uploads");

const auth = require("../web/lib/auth.ts");
const uploadRules = require("../web/lib/upload-rules.ts");

const makeUser = (username, courses = ["py"]) => {
  const salt = auth.generateSalt();
  return { username, role: "user", courses, salt, hash: auth.hashPassword("pwd", salt) };
};
const writeUsers = (users) =>
  fs.writeFileSync(process.env.TUTTI_ACCOUNTS_PATH, JSON.stringify({ version: 1, users }));

test("畸形 Cookie 不再抛 URIError，按未登录处理", () => {
  assert.deepEqual(auth.parseCookies("sid=%ZZ"), { sid: "%ZZ" });
  assert.deepEqual(auth.parseCookies("sid=abc%20def"), { sid: "abc def" });
  assert.deepEqual(auth.parseCookies("other=%E4%B8%AD%E6%96%87"), { other: "中文" });
});

test("上传大小上限：0.4MB 被拒，200.1MB 被拒，0.5MB 取整为 1MB", () => {
  const base = { allowedExtensions: [".pdf"] };
  assert.throws(() => uploadRules.normalizeRules({ ...base, maxSizeMb: 0.4 }), /大小上限/);
  assert.throws(() => uploadRules.normalizeRules({ ...base, maxSizeMb: 200.1 }), /大小上限/);
  assert.equal(uploadRules.normalizeRules({ ...base, maxSizeMb: 0.5 }).maxSizeMb, 1);
  assert.equal(uploadRules.normalizeRules({ ...base, maxSizeMb: 10 }).maxSizeMb, 10);
});

test("删号/改密码后旧会话被吊销（CLI 源码含吊销调用）", () => {
  const cli = fs.readFileSync(path.join(ROOT, "scripts/manage-accounts.ts"), "utf8");
  const passwdBlock = cli.slice(
    cli.indexOf('if (command === "passwd")'),
    cli.indexOf('if (command === "remove")'),
  );
  const removeBlock = cli.slice(cli.indexOf('if (command === "remove")'));
  assert.match(passwdBlock, /revokeSessionsForUsernames/, "passwd 分支必须吊销旧会话");
  assert.match(removeBlock, /revokeSessionsForUsernames/, "remove 分支必须吊销旧会话");

  // 运行时：revoke 之后会话确实不可访问。
  const user = makeUser("revoke-me");
  writeUsers([user]);
  const token = auth.createSession(user);
  assert.ok(auth.getSession(token), "吊销前会话应有效");
  assert.equal(auth.revokeSessionsForUsernames([user.username]), 1);
  assert.equal(auth.getSession(token), null, "吊销后会话应失效");
});

test("判题 index 必须为非负整数且在范围内（源码静态断言）", () => {
  const server = fs.readFileSync(path.join(ROOT, "web/server.ts"), "utf8");
  const block = server.slice(
    server.indexOf("function handleCheck"),
    server.indexOf("function handleReadUploadRules"),
  );
  assert.match(block, /Number\.isInteger\(index\)/, "handleCheck 必须校验整数序号");
  assert.match(block, /index >= quiz\.items\.length/, "handleCheck 必须校验上界");
});

test("题库选项数不超过 6 的源头断言存在", () => {
  const source = fs.readFileSync(path.join(__dirname, "topic-bank.test.ts"), "utf8");
  assert.match(source, /options\.length <= 6/, "题库测试必须拦截超 6 选项");
});

test("作业删除带 openid 归属校验，调用方传入当前用户", () => {
  const homework = fs.readFileSync(path.join(ROOT, "services/homework.ts"), "utf8");
  const deleteFn = homework.slice(homework.indexOf("export async function deleteHomeworkUpload"));
  assert.match(deleteFn, /actor !== owner/, "删除函数必须比对 openid");
  const page = fs.readFileSync(path.join(ROOT, "pages/homework/homework.ts"), "utf8");
  assert.match(
    page,
    /deleteHomeworkUpload\(record, this\.wechatOpenId\)/,
    "调用方必须传当前用户 openid",
  );
});

test.after(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});
