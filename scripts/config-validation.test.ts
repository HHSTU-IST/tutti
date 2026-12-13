const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

// 这两组用例锁的是同一类问题：配置写歪时宁可当场报错，也不要出一份「看起来正常、内容是错的」卷子。
// templates/examif.json 与 data/accounts.json 都是给人手改的（README 就是这么教的），
// 而修复前四种 layout 写错法实测全部 exit 0，病态账号表则让服务直接起不来。

const { normalizeLayout, DEFAULT_EXAM_LAYOUT } = require("./generate-exam.ts");
const { createCourseGenerator } = require("./exam-courses.ts");

test("layout 的未知键当场报错，而不是让覆盖静默失效", () => {
  // 单Cont 这类拼写错误：以前 Object.assign 把它原样带上，真正生效的还是默认 20 道。
  assert.throws(
    () => normalizeLayout({ singleCont: 5 }, "machine-learning"),
    /不认识的键：singleCont/,
  );
  assert.throws(() => normalizeLayout({ singleCounts: 5 }, "machine-learning"), /不认识的键/);
  assert.throws(() => normalizeLayout({ typo: 1, school: "X" }, "k"), /不认识的键：typo/);
});

test("layout 的题量与分值必须是范围内的整数", () => {
  assert.throws(
    () => normalizeLayout({ singleScore: "十" }, "machine-learning"),
    /layout\.singleScore 应为 1–200 的整数/,
  );
  assert.throws(() => normalizeLayout({ singleCount: -5 }, "k"), /layout\.singleCount/);
  assert.throws(() => normalizeLayout({ singleCount: 1.5 }, "k"), /layout\.singleCount/);
  assert.throws(() => normalizeLayout({ singleCount: "abc" }, "k"), /layout\.singleCount/);
  assert.throws(() => normalizeLayout({ essayScore: 0 }, "k"), /layout\.essayScore 应为 1–200/);
  // 题量可以是 0（本课程不出计算题），上限外的值不行。
  assert.equal(normalizeLayout({ calcCount: 0 }, "k").calcCount, 0);
  assert.throws(() => normalizeLayout({ singleCount: 9999 }, "k"), /layout\.singleCount/);
});

test("现有四门课的 layout 全部通过校验（规则不能误伤真实配置）", () => {
  const examif = JSON.parse(
    fs.readFileSync(path.join(__dirname, "../templates/examif.json"), "utf8"),
  );
  assert.ok(Object.keys(examif).length >= 4, "模板数量应覆盖四门课");
  for (const [key, record] of Object.entries(examif)) {
    const layout: any = normalizeLayout((record as any).layout, key);
    // 校验过的值要已经是数字，且默认键一个不少。
    for (const name of Object.keys(DEFAULT_EXAM_LAYOUT)) {
      if (name === "school") continue;
      assert.equal(typeof layout[name], "number", `${key} 的 ${name} 未规范化为数字`);
    }
  }
});

test("loadExamSpec 会用校验后的 layout（端到端不抛错）", () => {
  const spec = createCourseGenerator("ml").loadExamSpec("machine-learning");
  assert.equal(spec.layout.singleCount, DEFAULT_EXAM_LAYOUT.singleCount);
  assert.equal(spec.layout.calcCount, 2);
});

// ---------------------------------------------------------------- 账号表形状

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "tutti-acct-"));
process.env.TUTTI_ACCOUNTS_PATH = path.join(tempDir, "accounts.json");
process.env.TUTTI_DATA_DIR = tempDir;
const auth = require("../web/lib/auth.ts");

function writeAccounts(value) {
  fs.writeFileSync(process.env.TUTTI_ACCOUNTS_PATH, value, "utf8");
}

test("账号表形状写歪时降级为「没有账号」，而不是抛错", () => {
  // 修复前 findUser / findUsersWithDefaultPassword 都会抛 TypeError，
  // 后者在 server.ts 的开机自检里，等于 accounts.json 写歪一次、服务再也起不来。
  for (const shape of ["{}", '{"users":null}', "[]", '{"users":[null,{"username":""}]}']) {
    writeAccounts(shape);
    assert.equal(auth.findUser("admin"), null, `${shape} 应查不到人而不是抛错`);
    assert.deepEqual(auth.findUsersWithDefaultPassword(), [], `${shape} 不应让开机自检抛错`);
    assert.deepEqual(auth.findBrokenAccounts(), [], `${shape} 里没有结构完整的记录可点名`);
  }
});

test("缺 salt/hash 的记录被点名，且永远验不出正确口令", () => {
  writeAccounts(
    JSON.stringify({
      version: 1,
      users: [
        { username: "ok", role: "user", salt: "a".repeat(32), hash: "b".repeat(64) },
        { username: "broken", role: "admin" },
        { username: "half", role: "user", salt: "c".repeat(32) },
      ],
    }),
  );

  assert.deepEqual(auth.findBrokenAccounts(), ["broken", "half"]);
  // 结构坏掉的记录不参与泄露口令自检（以前这里抛 pbkdf2 的参数类型错）。
  assert.deepEqual(auth.findUsersWithDefaultPassword(), []);
  assert.equal(auth.verifyPassword(auth.findUser("broken"), "anything"), false);
  assert.equal(auth.verifyPassword(auth.findUser("half"), "anything"), false);
  // 正常记录不受影响，仍然只是口令不对。
  assert.equal(auth.verifyPassword(auth.findUser("ok"), "anything"), false);
  assert.equal(auth.findUser("ok").role, "user");
});

test("启动自检不会因为整张表病态而中断", () => {
  writeAccounts('{"users":[{"username":"x","role":"admin"}]}');
  assert.doesNotThrow(() => auth.findUsersWithDefaultPassword());
  assert.deepEqual(auth.findBrokenAccounts(), ["x"]);
});

test.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));
