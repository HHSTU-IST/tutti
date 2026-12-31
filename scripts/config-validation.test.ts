const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

// 这组用例锁的是：配置写歪时宁可当场报错，也不要出一份「看起来正常、内容是错的」卷子。
// templates/examif.json 是给人手改的（README 就是这么教的），修复前四种 layout 写错法实测全部 exit 0。
// 账号表形状的用例随 web/auth.ts 删除迁到了 Go 侧（internal/auth/auth_test.go）。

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

test("layout 的题量取整数、分值取 0.5 的倍数（408 卷面为 1.5 分/题）", () => {
  assert.throws(
    () => normalizeLayout({ singleScore: "十" }, "machine-learning"),
    /layout\.singleScore 应为 1–200 且为 0\.5 的倍数的数字/,
  );
  assert.throws(() => normalizeLayout({ singleCount: -5 }, "k"), /layout\.singleCount/);
  assert.throws(() => normalizeLayout({ singleCount: 1.5 }, "k"), /layout\.singleCount/);
  assert.throws(() => normalizeLayout({ singleCount: "abc" }, "k"), /layout\.singleCount/);
  assert.throws(() => normalizeLayout({ essayScore: 0 }, "k"), /layout\.essayScore 应为 1–200/);
  // 分值原本要求整数，408 四门的 1.5 分/题要放行；非半步长的小数（如 1.25）仍拒绝。
  assert.equal(normalizeLayout({ singleScore: 1.5, judgeScore: 1.5 }, "k").singleScore, 1.5);
  assert.throws(() => normalizeLayout({ singleScore: 1.25 }, "k"), /layout\.singleScore/);
  // 题量可以是 0（本课程不出计算题），上限外的值不行。
  assert.equal(normalizeLayout({ calcCount: 0 }, "k").calcCount, 0);
  assert.throws(() => normalizeLayout({ singleCount: 9999 }, "k"), /layout\.singleCount/);
});

test("全部课程的 layout 都通过校验且每门课都有模板（规则不能误伤真实配置）", () => {
  const examif = JSON.parse(
    fs.readFileSync(path.join(__dirname, "../templates/examif.json"), "utf8"),
  );
  const courseIds: string[] = require("../web/catalog.ts").listCourseIds();
  const configured = new Set(
    Object.values(examif).map((record: any) => String(record.courseCode || "").toLowerCase()),
  );
  courseIds.forEach((id) => assert.ok(configured.has(id), `examif.json 缺课程 ${id}`));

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
  const spec = createCourseGenerator("ai-ml").loadExamSpec("machine-learning");
  assert.equal(spec.layout.singleCount, DEFAULT_EXAM_LAYOUT.singleCount);
  assert.equal(spec.layout.calcCount, 2);
});

