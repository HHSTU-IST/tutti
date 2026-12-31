const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const { loadTopicBank } = require("./load-topic-bank.ts");

const DATA_DIR = path.join(__dirname, "../data");
const REGISTRY_PATH = path.join(__dirname, "../services/registry.ts");
const CATALOG_PATH = path.join(DATA_DIR, "catalog.ts");
const QUESTION_TYPES = ["single", "judge", "fill"];

// 题库真源是纯数据文件 data/topic-<id>.ts：`module.exports = { …JSON 文本… }`。
// 课程 id 与文件名对齐：topic-<id>.ts 的 <id> 就是课程码（py / 408-* / ai-*）。
function topicFiles() {
  return fs
    .readdirSync(DATA_DIR)
    .filter((file) => /^topic-.*\.ts$/.test(file))
    .sort();
}

function topicFileIds() {
  return topicFiles()
    .map((file) => file.replace(/^topic-/, "").replace(/\.ts$/, ""))
    .sort();
}

// 小程序按课程拆了分包后，主包里的课程目录是 data/catalog.ts（由
// scripts/build-miniprogram-packages.ts 依据题库生成）；这里按行解析出条目做核对。
function catalogEntries() {
  const source = fs.readFileSync(CATALOG_PATH, "utf8");
  return Array.from(source.matchAll(/^\s*(\{[^\n]*\}),?\s*$/gm), (match) => JSON.parse(match[1]));
}

// 与生成脚本 / 原 registry 的口径一致：专题白名单 = _config.topicOrder 里是题库对象的键，
// 题量分母含全部题型（single / judge / fill / essay）。
function summarizeBank(bank) {
  const config = bank._config || {};
  const topicKeys =
    Array.isArray(config.topicOrder) && config.topicOrder.length ? config.topicOrder : Object.keys(bank);
  const keys = topicKeys.filter(
    (key) => key !== "_config" && bank[key] && typeof bank[key] === "object" && ("single" in bank[key] || "judge" in bank[key]),
  );
  const questionTotal = keys.reduce(
    (total, key) => total + QUESTION_TYPES.concat("essay").reduce((sum, type) => sum + ((bank[key][type] || []).length), 0),
    0,
  );
  return { title: config.title, topicCount: keys.length, questionTotal };
}

// 标题、专题顺序与专题名都以题库 _config 为准，这里集中读一遍给各用例复用。
function readCourse(id) {
  const bank = loadTopicBank(id);
  const config = bank._config || {};
  const topicKeys =
    Array.isArray(config.topicOrder) && config.topicOrder.length
      ? config.topicOrder
      : Object.keys(bank).filter((key) => key !== "_config");

  return { bank, config, topicKeys };
}

function countByType(bank, topicKeys) {
  return topicKeys.reduce(
    (totals, topicKey) => {
      const topic = bank[topicKey] || {};
      QUESTION_TYPES.forEach((type) => {
        totals[type] += (topic[type] || []).length;
      });
      return totals;
    },
    { single: 0, judge: 0, fill: 0 },
  );
}

const ASSIGN_ANCHOR = /^module\.exports = /m;

test("data/catalog.ts 的课程清单与 data/topic-*.ts 一一对应，且标题 / 专题数 / 题量与题库一致", () => {
  const ids = topicFileIds();
  assert.ok(ids.length > 0, "data/ 下没有任何 topic-*.ts 题库");

  const entries = catalogEntries();
  assert.deepEqual(
    entries.map((entry) => entry.id).sort(),
    ids,
    "data/catalog.ts 与 data/topic-*.ts 必须一一对应：改了题库后运行 npm run build:mp 重新生成",
  );

  entries.forEach((entry) => {
    const expected = summarizeBank(loadTopicBank(entry.id));
    assert.deepEqual(
      { title: entry.title, topicCount: entry.topicCount, questionTotal: entry.questionTotal },
      expected,
      `data/catalog.ts 里 ${entry.id} 的统计与题库不一致（过期）：运行 npm run build:mp 重新生成`,
    );
  });
});

test("课程目录扫描忽略未登记的残留题库文件（部署目录解包不删旧文件）", () => {
  const { selectCourseIds } = require("../web/catalog.ts");
  const leftover = ["topic-ml.ts", "topic-ac.ts", "topic-al.ts", "topic-cv.ts", "topic-os.ts"];
  assert.deepEqual(
    selectCourseIds([...topicFiles(), ...leftover, "topic-notes.md"]),
    topicFileIds(),
    "改名/删除后留在部署目录里的旧 topic-*.ts 不能再被列成课程",
  );
});

// 题库改成纯数据是为了甩掉「Node 侧自己剥类型」那条实验性依赖（P0-1）。
// 数据就得是数据：注释、尾逗号、单引号字符串、JS 转义写法都会让 JSON.parse 失败，这里先红。
test("题库正文是严格合法的 JSON 文本，require 结果与之完全一致", () => {
  topicFiles().forEach((file) => {
    const absolute = path.join(DATA_DIR, file);
    const source = fs.readFileSync(absolute, "utf8");
    const match = ASSIGN_ANCHOR.exec(source);
    assert.ok(match, `${file} 应有一行以 module.exports = 开头`);

    const jsonText = source.slice(match.index + match[0].length, source.lastIndexOf(";"));

    let parsed;
    try {
      parsed = JSON.parse(jsonText);
    } catch (error) {
      assert.fail(
        `${file} 的正文不是严格 JSON（题库只放数据：不许注释、尾逗号、单引号字符串）：${error.message}`,
      );
      return;
    }

    // 除这一行赋值外不该有别的代码：require 出来的对象必须与 JSON 文本一字不差地等价。
    assert.deepEqual(
      require(absolute),
      parsed,
      `${file} require 结果与 JSON 正文不一致（中间有代码改了数据？）`,
    );
  });
});

test("题库真源只有一份：data/ 下不该再留旧的 topic-*.js", () => {
  const leftovers = fs
    .readdirSync(DATA_DIR)
    .filter((file) => /^topic-.*\.js$/.test(file))
    .sort();

  assert.deepEqual(
    leftovers,
    [],
    `data/ 下还留着旧的 JS 题库：${leftovers.join("、")}——网页端与小程序读的都是 .ts`,
  );
});

test("主包注册表不再 require 任何题库（题库随各自分包下发，否则主包会被 7 份题库挤爆 2MB）", () => {
  const source = fs.readFileSync(REGISTRY_PATH, "utf8");

  assert.doesNotMatch(
    source,
    /require\("\.\.?\/?\.\.?\/data\/topic-|from "\.\.\/data\/topic-/,
    "services/registry.ts 又直接引用了题库：主包只该读 data/catalog.ts，题库在 images/<课程>/data/ 里",
  );
  assert.match(source, /from "\.\.\/data\/catalog"/, "services/registry.ts 应改为读 data/catalog.ts");
  assert.match(source, /registerAgentBank/, "services/registry.ts 应提供 registerAgentBank 给分包答题页注册题库");
});

test("题库 _config 声明的课程标题与专题与题库内容完全对齐", () => {
  topicFileIds().forEach((agentId) => {
    const { bank, config, topicKeys } = readCourse(agentId);

    assert.equal(typeof config.title, "string", `${agentId} 缺少 _config.title`);
    assert.ok(config.title.trim().length > 0, `${agentId} 的 _config.title 为空`);
    assert.ok(topicKeys.length > 0, `${agentId} 未声明任何专题`);

    const nameMap = config.topicNameMap || {};
    topicKeys.forEach((topicKey) => {
      const topic = bank[topicKey];

      assert.ok(topic, `${agentId}.${topicKey} 在题库中不存在`);
      assert.ok(
        QUESTION_TYPES.some((type) => Array.isArray(topic[type])),
        `${agentId}.${topicKey} 不是有效专题（single/judge/fill 均为空）`,
      );
      assert.ok(
        nameMap[topicKey],
        `${agentId}.${topicKey} 缺少 _config.topicNameMap 条目，专题名会退化成 key`,
      );
    });
  });
});

test("题库题目结构合法：题干、选项、答案、解析齐全", () => {
  topicFileIds().forEach((agentId) => {
    const { bank, topicKeys } = readCourse(agentId);

    topicKeys.forEach((topicKey) => {
      const topic = bank[topicKey] || {};

      QUESTION_TYPES.forEach((type) => {
        (topic[type] || []).forEach((question, index) => {
          const label = `${agentId}.${topicKey}.${type}[${index}]`;

          assert.equal(typeof question.question, "string", `${label} 缺少 question 字段`);
          assert.ok(question.question.trim().length > 0, `${label} 题干为空`);

          // 填空题答案是短词组，本身即解析，历史上不写 explain；单选/判断必须给出解析。
          if (type !== "fill") {
            assert.ok(question.explain || question.explanation, `${label} 缺少解析`);
          }

          if (type === "single") {
            assert.ok(Array.isArray(question.options), `${label} options 不是数组`);
            assert.ok(question.options.length >= 2, `${label} 选项少于 2 个`);
            // 引擎的 LETTERS 只到 F，超过 6 个选项会被静默标成 A，
            // 在数据源头拦住比运行时兜底更安全。
            assert.ok(
              question.options.length <= 6,
              `${label} 选项超过 6 个（引擎只能用 A-F 标号）`,
            );
            assert.equal(
              new Set(question.options).size,
              question.options.length,
              `${label} 存在重复选项`,
            );
            question.options.forEach((option) => {
              assert.ok(String(option).trim().length > 0, `${label} 存在空选项`);
            });
            assert.ok(
              Number.isInteger(question.answer) &&
                question.answer >= 0 &&
                question.answer < question.options.length,
              `${label} answer 越界：${question.answer}（选项数 ${question.options.length}）`,
            );
          }

          if (type === "judge") {
            assert.equal(typeof question.answer, "boolean", `${label} 判断题 answer 必须是布尔值`);
          }

          if (type === "fill") {
            assert.ok(
              question.answer !== undefined && String(question.answer).trim().length > 0,
              `${label} 填空题缺少答案`,
            );
          }
        });
      });

      // 解答题（408 综合应用题）是长答案、不参与自动判题，答案与出处各自非空即可。
      (topic.essay || []).forEach((question, index) => {
        const label = `${agentId}.${topicKey}.essay[${index}]`;

        assert.equal(typeof question.question, "string", `${label} 缺少 question 字段`);
        assert.ok(question.question.trim().length > 0, `${label} 题干为空`);
        assert.equal(typeof question.answer, "string", `${label} 缺少 answer 字段`);
        assert.ok(question.answer.trim().length > 0, `${label} 参考答案为空`);
        assert.equal(typeof question.source, "string", `${label} 缺少 source 出处`);
        assert.ok(question.source.trim().length > 0, `${label} source 出处为空`);
      });
    });
  });
});

test("每个智能体的题量满足一次完整组卷（单选 20 / 判断 10；有填空题的课程填空 ≥ 10）", () => {
  topicFileIds().forEach((agentId) => {
    const { bank, topicKeys } = readCourse(agentId);
    const totals = countByType(bank, topicKeys);

    assert.ok(totals.single >= 20, `${agentId} 单选题仅 ${totals.single} 道，不足 20 道`);
    assert.ok(totals.judge >= 10, `${agentId} 判断题仅 ${totals.judge} 道，不足 10 道`);
    // 408 四门已把填空题并入单选：fill 为 0 表示本课程不考填空，有填空的课程仍要够抽 10 道。
    if (totals.fill > 0) {
      assert.ok(totals.fill >= 10, `${agentId} 填空题仅 ${totals.fill} 道，不足 10 道`);
    }
  });
});

test("408 四门的填空题已全部转为单选题，不再保留 fill 数组", () => {
  ["408-al", "408-ac", "408-os", "408-nw"].forEach((agentId) => {
    const { bank, topicKeys } = readCourse(agentId);
    topicKeys.forEach((topicKey) => {
      assert.equal("fill" in bank[topicKey], false, `${agentId}.${topicKey} 仍留有 fill 字段`);
    });
  });
});
