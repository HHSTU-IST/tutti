const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const scriptPath = path.join(__dirname, "generate-exam-ml.ts");
const courseConfigPath = path.join(__dirname, "exam-courses.ts");
const { loadTopicBank } = require("./load-topic-bank.ts");

const quizEngine = require("../services/quiz-engine.ts");
const uploadRules = require("../services/upload-rules.ts");
const access = require("../data/access.ts");

test("组卷链路直接 require TS 真源，不再经过自建加载器", () => {
  const configSource = fs.readFileSync(courseConfigPath, "utf8");
  assert.match(configSource, /require\("\.\.\/services\/quiz-engine\.ts"\)/);
  assert.match(configSource, /loadTopicBank\s*\(/);
  assert.doesNotMatch(configSource, /loadTypeScriptModule|load-quiz-engine/);

  const entrySource = fs.readFileSync(scriptPath, "utf8");
  assert.match(entrySource, /createCourseGenerator\("ml"\)/);
  assert.doesNotMatch(entrySource, /function loadTopicBank\s*\(/);

  ["load-ts-module.ts", "load-quiz-engine.ts", "load-upload-rules.ts"].forEach((name) => {
    assert.equal(fs.existsSync(path.join(__dirname, name)), false, `${name} 应已删除`);
  });
});

test("题库加载器不依赖类型剥离：纯数据普通 require", () => {
  const topicLoaderSource = fs.readFileSync(path.join(__dirname, "load-topic-bank.ts"), "utf8");

  assert.doesNotMatch(topicLoaderSource, /load-ts-module/, "题库不该再走 TS 加载器");
  assert.doesNotMatch(topicLoaderSource, /stripTypeScriptTypes/);
  assert.match(topicLoaderSource, /require\(bankPath\)/, "应直接 require 纯数据题库文件");
});

test("loadTopicBank loads the ML bank and reuses cached data", () => {
  const first = loadTopicBank("ml");
  const second = loadTopicBank("ml");

  assert.equal(first, second);
  assert.equal(first._config.topicNameMap.base, "基础概念");
  assert.equal(Array.isArray(first.base.single), true);
});

// Node 换版本、题库格式或 TS 写法变化，这里先红。
test("Node 侧直接 require 的每个 TS 模块都能求值出可用导出", () => {
  const courses = ["py", "al", "cv", "ml"];

  courses.forEach((code) => {
    const bank = loadTopicBank(code);

    assert.equal(typeof bank._config.title, "string", `${code} 题库缺 _config.title`);
    assert.ok(bank._config.topicOrder.length > 0, `${code} 题库缺 _config.topicOrder`);
  });

  assert.deepEqual(
    Object.keys(access).sort(),
    [...courses].sort(),
    "data/access.ts 的课程键要能求出来",
  );

  ["getQuestions", "normalizeQuestion", "buildPracticeQueue", "upsertWrongQuestion"].forEach(
    (fn) => {
      assert.equal(typeof quizEngine[fn], "function", `quiz-engine 缺 ${fn}`);
    },
  );

  ["defaultUploadRules", "checkHomeworkFile", "describeUploadRules"].forEach((fn) => {
    assert.equal(typeof uploadRules[fn], "function", `upload-rules 缺 ${fn}`);
  });
});
