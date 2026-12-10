// 题库只有一份真源：仓库的 data/topic-*.js（纯数据，普通 require 就能读，见 scripts/load-topic-bank.ts）。
// 网页端直接在仓库里跑，运行期读的就是它，改完题库重启服务即生效，没有第二份副本要同步。
// 所以 web/ 必须与 data/ 一起部署（整个仓库一起上，或至少这两个目录保持相对位置）。
const { buildCatalogFromRepo, summarize } = require("./catalog.ts");

const TYPES = ["single", "judge", "fill"];
const ALL_TOPICS = "__all__";

const catalog = buildCatalogFromRepo().map((entry) => {
  // 解构只是为了把整份题库从 catalog 里摘出去（catalog 只留元数据，题库走 getBank 按需读），
  // 前缀下划线是 oxlint/eslint 对「故意不用」的约定写法。
  const { bank: _bank, ...course } = entry;
  return Object.assign(course, summarize(course.topics));
});

const courseMap = new Map(catalog.map((course) => [course.id, course]));
const bankCache = new Map();

function getCourse(courseId) {
  return courseMap.get(courseId) || null;
}

function getBank(courseId) {
  if (!getCourse(courseId)) return null;
  if (bankCache.has(courseId)) return bankCache.get(courseId);

  const bank = require("../../scripts/load-topic-bank.ts").loadTopicBank(courseId);

  bankCache.set(courseId, bank);
  return bank;
}

function resolveTopicName(courseId, topicKey) {
  const course = getCourse(courseId);
  if (!course) return topicKey;
  const topic = (course as any).topics.find((item) => item.key === topicKey);
  return topic ? topic.name : topicKey;
}

function getEngine() {
  return require("./engine.ts");
}

function collectPool(courseId, topicKey, types) {
  const bank = getBank(courseId);
  const course = getCourse(courseId);
  const topicKeys =
    topicKey === ALL_TOPICS ? (course as any).topics.map((topic: any) => topic.key) : [topicKey];
  const pool = [];

  topicKeys.forEach((key) => {
    types.forEach((type) => {
      ((bank[key] && bank[key][type]) || []).forEach((question, index) => {
        pool.push({ question, qid: `${key}:${type}:${index}`, type, topicKey: key });
      });
    });
  });

  return pool;
}

// 生成一次练习：正确答案与解析只保留在服务端会话里，不随题目下发。
function createQuiz(courseId, topicKey, count, types) {
  const course = getCourse(courseId);
  if (!course) return null;

  const useTypes = (types && types.length ? types : TYPES).filter((type) => TYPES.includes(type));
  const pool = collectPool(courseId, topicKey, useTypes);
  if (!pool.length) return null;

  const engine = getEngine();
  const picked = engine.pickRandomMany(pool, Math.max(1, Math.min(count, pool.length)));

  const items = picked.map((entry) => {
    const normalized = engine.normalizeQuestion(
      entry.question,
      entry.type,
      resolveTopicName(courseId, entry.topicKey),
      entry.topicKey,
    );

    return {
      qid: entry.qid,
      type: entry.type,
      typeName: normalized.typeName,
      topicName: normalized.topicName,
      difficulty: normalized.difficulty || "",
      question: engine.getQuestionText(normalized, entry.type),
      options: normalized.options.map((option) => ({ value: option.value, text: option.text })),
      correctAnswer: normalized.correctAnswer,
      explain: entry.question.explain || entry.question.explanation || "",
    };
  });

  return { courseId, topicKey, items };
}

function toClientQuestion(item) {
  return {
    qid: item.qid,
    type: item.type,
    typeName: item.typeName,
    topicName: item.topicName,
    difficulty: item.difficulty,
    question: item.question,
    options: item.options,
  };
}

function normalizeText(value) {
  return String(value || "")
    .trim()
    .replace(/\s+/g, "")
    .toLowerCase();
}

// 判题在服务端完成：填空比对文本，单选/判断比对选项值。
function gradeAnswer(item, submitted) {
  if (item.type === "fill") {
    const expected = String(item.correctAnswer || "");
    return {
      correct: normalizeText(submitted) === normalizeText(expected),
      correctText: expected,
      correctValue: "",
    };
  }

  const matched = item.options.find((option) => option.value === item.correctAnswer);
  return {
    correct:
      String(submitted || "")
        .trim()
        .toUpperCase() === item.correctAnswer,
    correctText: matched ? `${matched.value}. ${matched.text}` : item.correctAnswer,
    correctValue: item.correctAnswer,
  };
}

module.exports = {
  ALL_TOPICS,
  TYPES,
  catalog,
  createQuiz,
  getCourse,
  gradeAnswer,
  toClientQuestion,
};
