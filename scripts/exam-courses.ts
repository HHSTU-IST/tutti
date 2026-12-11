// 各课程的组卷参数。专题顺序与专题名不在这里写——它们以题库 `_config` 为准
// （见 data/topic-*.js），组卷工厂自己会读。
// 入口脚本（generate-exam-<课程码>.ts）只负责把配置交给工厂，并在被直接执行时跑一次 CLI。
const { createExamGenerator } = require("./generate-exam.ts");
const quizEngine = require("../services/quiz-engine.ts");
const { loadTopicBank } = require("./load-topic-bank.ts");

const COURSES = {
  ml: {
    fillPerTopic: 2,
    defaultFileName: "ml-2026-1-A.md",
  },
  cv: {
    fillPerTopic: 1,
    defaultFileName: "cv-2025-2-A.md",
  },
  // al / py 的填空题容量只有 12 道（8 / 9 个专题各 1 道也就 8~9 道），所以 fillPerTopic 取 1，
  // 差额由 makePaper 里的 padToCount 从整库补齐；题量与分值按各自的容量配平到 100 分，
  // 见 templates/examif.json 的 layout。
  al: {
    fillPerTopic: 1,
    defaultFileName: "al-2026-1-A.md",
  },
  py: {
    fillPerTopic: 1,
    defaultFileName: "py-2026-1-A.md",
  },
};

function createCourseGenerator(courseCode) {
  const course = COURSES[courseCode];
  if (!course) {
    throw new Error(`未登记的组卷课程：${courseCode}（可选：${Object.keys(COURSES).join("、")}）`);
  }

  return createExamGenerator({
    engine: quizEngine,
    bank: loadTopicBank(courseCode),
    courseCode,
    ...course,
  });
}

module.exports = { COURSES, createCourseGenerator };
