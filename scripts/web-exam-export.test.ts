// 「导出试卷」的两层回归：web/lib/exam-export.ts（纯逻辑）与 /api/exam/*（接口）。
// 关注点是四条最容易在 exe 里才炸的东西：输入清洗、缺题收缩、权限、资产态读取。
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const test = require("node:test");
const { makeUser } = require("./test-util.ts");

const ROOT = path.join(__dirname, "..");
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "tutti-exam-"));
const accountsPath = path.join(tempDir, "accounts.json");

// env 必须先于 require 落位：server.ts / auth.ts / packaged.ts 都在加载期固化配置。
process.env.TUTTI_ACCOUNTS_PATH = accountsPath;
process.env.TUTTI_DATA_DIR = path.join(tempDir, "runtime");
process.env.TUTTI_RULES_PATH = path.join(tempDir, "upload-rules.json");
process.env.TUTTI_UPLOADS_DIR = path.join(tempDir, "uploads");

fs.writeFileSync(
  accountsPath,
  JSON.stringify({
    version: 1,
    users: [
      makeUser("admin", "admin-pwd", "admin", []),
      // 学员只开通 al：用来验证「未开通的题库不能出卷」这条权限边界。
      makeUser("student", "student-pwd", "user", ["al"]),
    ],
  }),
);

const examExport = require("../web/lib/exam-export.ts");
const { compactQuestionSections } = require("../scripts/generate-exam.ts");
const { bankToJson } = require("../scripts/build-sea.ts");
const { listCourseIds } = require("../web/lib/catalog.ts");
const { startServer } = require("../web/server.ts");

let baseUrl = "";
let server = null;
let cookie = "";

async function call(pathname: string, options: any = {}) {
  const headers: any = { "Content-Type": "application/json" };
  if (cookie) headers.Cookie = cookie;

  const response = await fetch(baseUrl + pathname, {
    method: options.method || "GET",
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  const setCookie = response.headers.get("set-cookie");
  if (setCookie) cookie = setCookie.split(";")[0];

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  return { status: response.status, data };
}

async function login(username, password) {
  cookie = "";
  return call("/api/login", { method: "POST", body: { username, password } });
}

function templateKeyFor(courseCode) {
  const course = examExport.examCandidates().courses.find((item) => item.id === courseCode);
  return course ? course.templateKeys[0] : "";
}

test.before(async () => {
  server = await startServer({ port: 0, host: "127.0.0.1" });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => {
  if (server) server.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

test("候选清单：四门课齐、版本只到 B、年级含模板里的 2024级", () => {
  const options = examExport.examCandidates({ now: new Date("2026-12-11T00:00:00Z") });
  const ids = options.courses.map((course) => course.id);

  ["al", "cv", "ml", "py"].forEach((id) => assert.ok(ids.includes(id), `候选缺课程 ${id}`));
  options.courses.forEach((course) =>
    assert.ok(course.templateKeys.length, `${course.id} 没有模板`),
  );
  assert.deepEqual(options.versions, ["A", "B"]);
  assert.ok(options.grades.includes("2024级"), "年级候选应含模板里出现过的 2024级");
  assert.ok(Number(String(options.grades[0]).slice(0, 4)) >= 2026, "年级候选应最新在前");
});

test("题量配平：四门课满额都正好 100 分且无收缩告警", () => {
  ["al", "cv", "ml", "py"].forEach((courseCode) => {
    const out = examExport.buildExamPaper({ courseCode, templateKey: templateKeyFor(courseCode) });

    assert.equal(out.totalScore, 100, `${courseCode} 全卷 ${out.totalScore} 分`);
    assert.deepEqual(out.warnings, [], `${courseCode} 不该有告警：${out.warnings}`);
    assert.equal(out.markdown.includes("{{"), false, `${courseCode} 卷面残留占位符`);
    assert.equal(out.answerMarkdown.includes("{{"), false, `${courseCode} 答案残留占位符`);
  });
});

test("缺题收缩：al 无计算题/简答题，整段消失且大题序号、题号连续", () => {
  const out = examExport.buildExamPaper({ courseCode: "al", templateKey: templateKeyFor("al") });

  assert.equal(out.counts.calc, 0);
  assert.equal(out.counts.essay, 0);
  assert.equal(out.markdown.includes("计算题"), false, "al 不该出现计算题段");
  assert.equal(out.markdown.includes("简答题"), false, "al 不该出现简答题段");
  assert.equal(out.answerMarkdown.includes("计算题"), false, "答案页同样要收缩");

  const ordinals = [...out.markdown.matchAll(/^## ([一二三四五六七八九十]+)、/gm)].map((m) => m[1]);
  assert.deepEqual(ordinals, ["一", "二", "三"], `大题序号应连续，实际 ${ordinals}`);

  // 注意事项也是「1. 2. 3.」开头，题号只从第一大题之后数。
  const body = out.markdown.slice(out.markdown.indexOf("## 一、"));
  const numbers = [...body.matchAll(/^(\d+)\.\s/gm)].map((m) => Number(m[1]));
  assert.equal(numbers.length, 40, `应有 40 道题，实际 ${numbers.length}`);
  assert.deepEqual(
    numbers,
    Array.from({ length: 40 }, (unused, index) => index + 1),
    "题号必须从 1 连续到 40（按实际题数而不是模板目标数）",
  );
});

test("py 保留简答题且排在计算题该在的位置（四、）", () => {
  const out = examExport.buildExamPaper({ courseCode: "py", templateKey: templateKeyFor("py") });
  const headings = (out.markdown.match(/^## .*/gm) || []).filter(
    (line) => !line.includes("注意事项"),
  );

  assert.equal(
    headings.some((line) => line.includes("计算题")),
    false,
    "py 没有计算题源，整段应消失",
  );
  assert.match(headings[headings.length - 1], /^## 四、简答题/);
  assert.equal(out.totalScore, 100);
});

test("compactQuestionSections：五段齐全时逐字符不变", () => {
  const sample = [
    "# 抬头",
    "",
    "## 注意事项",
    "",
    "1. 分卷制说明。",
    "",
    "## 一、单项选择题（每小题1分，共2分）",
    "",
    "1. 题干一",
    "",
    "## 二、判断题（每小题1分，共2分）",
    "",
    "2. 题干二",
    "",
  ].join("\n");

  assert.equal(compactQuestionSections(sample), sample, "满额卷子不应被改动一个字");
});

test("自包含打印 HTML：B5 分页、答案独立一节、零外部资源", () => {
  const out = examExport.buildExamPaper({ courseCode: "ml", templateKey: templateKeyFor("ml") });

  assert.match(out.html, /^<!DOCTYPE html>/);
  assert.match(out.html, /<meta charset="utf-8">/);
  assert.match(out.html, /@page \{ size: B5/);
  assert.match(out.html, /page-break-before: always/);
  assert.ok(out.html.includes('class="answer"'), "答案要作为独立一节出现");
  ["http://", "https://", "<script src=", "<link "].forEach((needle) =>
    assert.equal(out.html.includes(needle), false, `打印 HTML 不该引外部资源：${needle}`),
  );
});

test("数学式降级：常见命令换成可读字符，不剩反斜杠", () => {
  const html = examExport.renderMarkdownSections(
    "$O(n\\log n)$ 与 $\\frac{a+1}{b}$ 、$x_i$、$a^2$、$\\sqrt{u}$",
  );

  assert.ok(html.includes("O(nlog n)"), html);
  assert.ok(html.includes("(a+1)/b"), html);
  assert.ok(html.includes("<sub>i</sub>"), html);
  assert.ok(html.includes("<sup>2</sup>"), html);
  assert.ok(html.includes("√(u)"), html);
  assert.equal(html.includes("\\log"), false, "不该把 \\log 原样印到卷上");
});

test("输入清洗：卷面文本进不了标签与占位符，也进不了文件名", () => {
  const out = examExport.buildExamPaper({
    courseCode: "py",
    templateKey: templateKeyFor("py"),
    courseName: " Python 程序设计\n<script>alert(1)</script>#{{courseName}} ",
    paperCode: "A`B\nC",
    grade: "2023级",
  });

  assert.equal(out.markdown.includes("<script>"), false, "脚本标签必须被剥掉");
  assert.equal(out.markdown.includes("{{courseName}}"), false, "用户文本不能带出占位符");
  assert.equal(out.markdown.includes("`"), false, "Markdown 记号应被清掉");
  assert.ok(out.markdown.includes("适用对象：2023级普本"), out.markdown.slice(0, 200));
  assert.equal(out.baseName, "py-2026-1-A", `文件名不该被输入影响：${out.baseName}`);
});

test("参数校验：错课程、错模板、张冠李戴、越界年份、非法卷别都顶回去", () => {
  const cases = [
    [{ courseCode: "nope", templateKey: "machine-learning" }, /不支持导出/],
    [{ courseCode: "ml", templateKey: "does-not-exist" }, /未找到试卷模板/],
    // ml 课程配 cv 模板：抬头写机器学习、文件名却是 cv，属于最难被发现的静默错卷。
    [{ courseCode: "ml", templateKey: "computer-vision" }, /不一致/],
    [{ courseCode: "ml", templateKey: "machine-learning", yearRaw: 1999 }, /学年非法/],
    [{ courseCode: "ml", templateKey: "machine-learning", termRaw: 3 }, /学期只能是/],
    [{ courseCode: "ml", templateKey: "machine-learning", version: "C" }, /未识别的卷别/],
    [{ courseCode: "ml", templateKey: "machine-learning", grade: "大三" }, /年级无法识别/],
  ];

  cases.forEach(([input, pattern]) => {
    assert.throws(
      () => examExport.buildExamPaper(input),
      pattern,
      `应当拒绝：${JSON.stringify(input)}`,
    );
  });
});

test("不传 templateKey：只有一份模板时自动选定并回写，多份时必须显式选", () => {
  // GUI 正常路径总会带上 templateKey，这条守的是 API 调用方与「下拉还没填值」的边界。
  const out = examExport.buildExamPaper({ courseCode: "al" });
  assert.equal(out.spec.templateKey, templateKeyFor("al"));
  assert.equal(out.totalScore, 100);

  const ambiguous = examExport
    .examCandidates()
    .courses.find((course) => course.templateKeys.length > 1);
  if (ambiguous) {
    // 一份课程挂多份模板时不敢按 Object.keys 顺序替用户挑：出错的年份/卷别很难被发现。
    assert.throws(
      () => examExport.buildExamPaper({ courseCode: ambiguous.courseCode }),
      /未找到试卷模板/,
    );
  }
});

test("题量不接受请求覆盖", () => {
  const honest = examExport.buildExamPaper({ courseCode: "ml", templateKey: templateKeyFor("ml") });
  const greedy = examExport.buildExamPaper({
    courseCode: "ml",
    templateKey: templateKeyFor("ml"),
    layout: { singleCount: 9999, essayCount: 9999 },
    singleCount: 9999,
  });

  assert.deepEqual(greedy.counts, honest.counts, "请求里的题量不能改变出卷规模");
});

test("改学年/学期/卷别会同步抬头与文件名", () => {
  const out = examExport.buildExamPaper({
    courseCode: "cv",
    templateKey: templateKeyFor("cv"),
    grade: "2025级",
    yearRaw: 2027,
    termRaw: 1,
    version: "B",
  });

  assert.ok(
    out.markdown.includes("# 黄河科技学院2026-2027学年第一学期期末考试"),
    out.markdown.slice(0, 120),
  );
  assert.ok(out.markdown.includes("《图像处理与识别》试题（B卷）"));
  assert.ok(out.markdown.includes("适用对象：2025级普本智能科学与技术专业"));
  assert.equal(out.baseName, "cv-2027-1-B");
});

test("接口：未登录拿不到候选，也出不了卷", async () => {
  cookie = "";
  const options = await call("/api/exam/options");
  const exportResult = await call("/api/exam/export", {
    method: "POST",
    body: { courseCode: "ml", templateKey: "machine-learning" },
  });

  assert.equal(options.status, 401);
  assert.equal(exportResult.status, 401);
});

test("接口（管理员）：候选齐全，导出返回三份产物", async () => {
  const signed = await login("admin", "admin-pwd");
  assert.equal(signed.status, 200);

  const options = await call("/api/exam/options");
  assert.equal(options.status, 200);
  assert.equal(options.data.courses.length, 4);
  assert.equal(options.data.templates.length, 4);

  const out = await call("/api/exam/export", {
    method: "POST",
    body: { courseCode: "al", templateKey: templateKeyFor("al"), paperCode: "API001" },
  });

  assert.equal(out.status, 200, JSON.stringify(out.data));
  assert.match(out.data.html, /^<!DOCTYPE html>/);
  assert.ok(out.data.markdown.includes("试卷代码：API001"));
  assert.equal(out.data.baseName, "al-2026-1-A");
  assert.equal(out.data.baseName.includes(".."), false, "文件名不得含路径片段");
});

test("接口（学员）：未开通的题库不能出卷，候选里也不出现", async () => {
  const signed = await login("student", "student-pwd");
  assert.equal(signed.status, 200);

  const options = await call("/api/exam/options");
  assert.deepEqual(
    options.data.courses.map((course) => course.id),
    ["al"],
  );
  assert.deepEqual([...new Set(options.data.templates.map((item) => item.courseCode))], ["al"]);

  const locked = await call("/api/exam/export", {
    method: "POST",
    body: { courseCode: "ml", templateKey: "machine-learning" },
  });
  assert.equal(locked.status, 403);

  const badTemplate = await call("/api/exam/export", {
    method: "POST",
    body: { courseCode: "al", templateKey: "../../templates" },
  });
  assert.equal(badTemplate.status, 400);
  assert.match(badTemplate.data.error, /未找到试卷模板/);

  const wrongMethod = await call("/api/exam/export", { method: "GET" });
  assert.equal(wrongMethod.status, 404, "导出只挂 POST");
});

test("出卷接口：服务端故障不回显内部路径，用户句错仍照常回中文原因", () => {
  const { examApiError } = require("../web/server.ts");
  const internal = new Error("ENOENT: D:\\secret\\templates\\examif.json");
  const original = console.error;
  console.error = () => {};
  try {
    const failed = examApiError(internal);
    assert.equal(failed.status, 500);
    assert.equal(failed.payload.error.includes("D:\\secret"), false);
    assert.equal(failed.payload.error.includes("ENOENT"), false);

    const userError = new Error("年级无法识别：大三");
    userError.status = 400;
    const rejected = examApiError(userError);
    assert.equal(rejected.status, 400);
    assert.equal(rejected.payload.error, "年级无法识别：大三");
  } finally {
    console.error = original;
  }
});

test("资产态：templates 与题库都来自快照资产时仍能出卷", () => {
  const assetDir = path.join(tempDir, "assets");
  fs.mkdirSync(path.join(assetDir, "templates"), { recursive: true });
  fs.mkdirSync(path.join(assetDir, "data"), { recursive: true });

  fs.copyFileSync(
    path.join(ROOT, "templates", "exam-template.md"),
    path.join(assetDir, "templates", "exam-template.md"),
  );
  fs.copyFileSync(
    path.join(ROOT, "templates", "examif.json"),
    path.join(assetDir, "templates", "examif.json"),
  );
  const courseIds = listCourseIds();
  courseIds.forEach((id) => {
    fs.writeFileSync(path.join(assetDir, "data", `topic-${id}.json`), bankToJson(id), "utf8");
  });
  fs.writeFileSync(
    path.join(assetDir, "data", "course-ids.json"),
    `${JSON.stringify(courseIds)}\n`,
    "utf8",
  );

  const script = [
    'const lib = require(require("path").join(process.env.TUTTI_REPO, "web", "lib", "exam-export.ts"));',
    'const out = lib.buildExamPaper({ courseCode: "al", templateKey: "data-structures", grade: "2022级" });',
    'process.stdout.write(JSON.stringify({ file: out.baseName, total: out.totalScore, hasCalc: out.markdown.includes("计算题"), major: (out.markdown.match(/适用对象：\\S*/) || [""])[0] }));',
  ].join("\n");

  const child = spawnSync(process.execPath, ["-e", script], {
    encoding: "utf8",
    env: Object.assign({}, process.env, {
      TUTTI_ASSET_DIR: assetDir,
      TUTTI_REPO: ROOT,
    }),
  });

  assert.equal(child.status, 0, child.stderr);
  const result = JSON.parse(child.stdout.trim().split("\n").pop());
  assert.equal(result.file, "al-2026-1-A");
  assert.equal(result.total, 100);
  assert.equal(result.hasCalc, false);
  assert.equal(result.major, "适用对象：2022级普本计算机科学与技术专业");
});
