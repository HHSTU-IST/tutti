// 题库只有一份真源：仓库的 data/topic-*.js（纯数据，普通 require 就能读，见 scripts/load-topic-bank.ts）。
// 网页端直接在仓库里跑，运行期读的就是它，改完题库重启服务即生效，没有第二份副本要同步。
// 所以 web/ 必须与 data/ 一起部署（整个仓库一起上，或至少这两个目录保持相对位置）。
const { buildCatalogFromRepo, summarize } = require("./catalog.ts");

const TYPES = ["single", "judge", "fill", "essay"];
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

  const bank = require("../scripts/load-topic-bank.ts").loadTopicBank(courseId);

  bankCache.set(courseId, bank);
  return bank;
}

function resolveTopicName(courseId, topicKey) {
  const course = getCourse(courseId);
  if (!course) return topicKey;
  const topic = (course as any).topics.find((item) => item.key === topicKey);
  return topic ? topic.name : topicKey;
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
        // index 是题在题库里的真实下标，错题本靠它定位原题（qid = 专题:题型:下标）。
        pool.push({ question, qid: `${key}:${type}:${index}`, type, topicKey: key, index });
      });
    });
  });

  return pool;
}

// 把题库原题规整成一次练习/错题本共用的题目对象。选项顺序在 normalizeQuestion 里打乱，
// 所以 correctAnswer 必须与本次 options 一起看待，不能拆开存。
// optionOrder 传值时按它复原上次那套选项顺序（进行中的练习从盘上复原走这里），不传则照旧随机打乱。
function buildItem(courseId, topicKey, type, question, index, optionOrder?: number[]) {
  const engine = require("../services/quiz-engine.ts");
  const normalized = engine.normalizeQuestion(
    question,
    type,
    resolveTopicName(courseId, topicKey),
    topicKey,
    optionOrder,
  );

  return {
    qid: `${topicKey}:${type}:${index}`,
    courseId,
    courseTitle: (getCourse(courseId) as any)?.title || courseId,
    topicKey,
    type,
    typeName: normalized.typeName,
    topicName: normalized.topicName,
    difficulty: normalized.difficulty || "",
    question: engine.getQuestionText(normalized, type),
    options: normalized.options.map((option) => ({ value: option.value, text: option.text })),
    // 只在服务端流转：落盘时它是唯一的顺序凭据（见 quizReference），但不随题目下发。
    optionOrder: normalized.optionOrder,
    correctAnswer: normalized.correctAnswer,
    explain: question.explain || question.explanation || "",
  };
}

// qid 形如 `专题:题型:下标`。专题键不含冒号，但用惰性匹配 + 从右切，避免以后键名变化时误切。
const QID_PATTERN = /^(.+):(single|judge|fill|essay):(\d+)$/;

// 按课程码 + qid 回到题库里取原题，重建一份和组卷时同构的题目对象。
// 导入错题本与错题重练都走这里：只信题库真源，不信客户端带来的题干/答案文本。
// optionOrder 只有「复原进行中的练习」会传，其余调用方拿到的仍是重新打乱的选项。
function resolveQid(courseId, qid, optionOrder?: number[]) {
  const course = getCourse(courseId);
  if (!course) return null;

  const match = QID_PATTERN.exec(String(qid || ""));
  if (!match) return null;

  const topicKey = match[1];
  const type = match[2];
  const index = Number(match[3]);
  if (!Number.isInteger(index) || index < 0) return null;
  // 专题必须是该课程登记过的真专题（`__all__` 只是混合练习的伪键，题库里没有这一项）。
  if (!(course as any).topics.some((topic: any) => topic.key === topicKey)) return null;

  const bank = getBank(courseId);
  const list = (bank[topicKey] && bank[topicKey][type]) || [];
  const question = list[index];
  if (!question) return null;

  return buildItem(courseId, topicKey, type, question, index, optionOrder);
}

// 进行中的练习落盘前先削成「题目定位」：每题只剩 qid 与单选选项顺序，外加每门课的题库指纹。
// 答案、解析、题干一概不进磁盘——复原时按 qid 现算，磁盘上没有任何能直接抄走的答案。
function quizReference(quiz) {
  const items = (quiz && quiz.items) || [];
  if (!items.length) return null;

  const { topicBankStamp } = require("../scripts/load-topic-bank.ts");
  const stamps: { [courseId: string]: string } = {};
  const references = items.map((item) => {
    const courseId = String(item.courseId || quiz.courseId || "");
    if (!stamps[courseId]) stamps[courseId] = topicBankStamp(courseId);

    return { courseId, qid: item.qid, optionOrder: item.optionOrder };
  });

  return {
    courseId: quiz.courseId || null,
    topicKey: quiz.topicKey || "",
    kind: quiz.kind || null,
    stamps,
    items: references,
  };
}

// 反向操作：按引用重建整份练习。任何一道题对不上（题库动过、题被删、指纹不符）都整份作废，
// 让调用方重新组卷——宁可重开一份，也不能拿另一道题的答案判这一道题。
function restoreQuiz(reference) {
  if (!reference || !Array.isArray(reference.items) || !reference.items.length) return null;

  const { topicBankStamp } = require("../scripts/load-topic-bank.ts");
  const stamps = reference.stamps || {};
  const items = [];

  for (const entry of reference.items) {
    const courseId = String((entry && entry.courseId) || reference.courseId || "");
    const stamp = courseId ? stamps[courseId] : "";
    if (!courseId || !stamp || stamp !== topicBankStamp(courseId)) return null;

    const item = resolveQid(courseId, entry.qid, entry.optionOrder);
    if (!item) return null;
    items.push(item);
  }

  return {
    courseId: reference.courseId || null,
    topicKey: reference.topicKey || "",
    kind: reference.kind || null,
    items,
  };
}

// 生成一次练习：正确答案与解析不随题目下发，由服务端按会话持有；
// 需要跨进程/重启接着答时，落盘的也只是题目定位（见 quizReference）。
function createQuiz(courseId, topicKey, count, types) {
  const course = getCourse(courseId);
  if (!course) return null;

  const useTypes = (types && types.length ? types : TYPES).filter((type) => TYPES.includes(type));
  const pool = collectPool(courseId, topicKey, useTypes);
  if (!pool.length) return null;

  // 答题引擎只有一个实现：services/quiz-engine.ts（ESM 风格 TS，小程序端与 Node 端共用）。
  // Node 22.6+ 能直接 require ESM 风格的 .ts，无需自建加载器；值与小程序端完全一致。
  const engine = require("../services/quiz-engine.ts");
  const picked = engine.pickRandomMany(pool, Math.max(1, Math.min(count, pool.length)));

  const items = picked.map((entry) =>
    buildItem(courseId, entry.topicKey, entry.type, entry.question, entry.index),
  );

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

// 判题在服务端完成：填空比对文本，单选/判断比对选项值；
// 解答题没有客观答案，由学员看过参考答案后自评（right 为掌握，其余为未掌握；服务端先校验取值）。
function gradeAnswer(item, submitted) {
  if (item.type === "fill") {
    const expected = String(item.correctAnswer || "");
    return {
      correct: normalizeText(submitted) === normalizeText(expected),
      correctText: expected,
      correctValue: "",
    };
  }

  if (item.type === "essay") {
    const answer = String(item.correctAnswer || "");
    return {
      correct: String(submitted || "").trim().toLowerCase() === "right",
      correctText: answer,
      correctValue: "",
    };
  }

  const matched = item.options.find((option) => option.value === item.correctAnswer);
  return {
    correct:
      String(submitted || "")
        .trim()
        .toUpperCase() === item.correctAnswer,
    // 只有标号的图选项（选项文本就是 A/B/C/D）只显示标号，避免「B. B」这种重复。
    correctText: matched
      ? matched.text === matched.value
        ? matched.value
        : `${matched.value}. ${matched.text}`
      : item.correctAnswer,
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
  quizReference,
  resolveQid,
  restoreQuiz,
  toClientQuestion,
};
