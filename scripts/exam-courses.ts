// 各课程的组卷参数。专题顺序与专题名不在这里写——它们以题库 `_config` 为准
// （见 data/topic-*.ts），组卷工厂自己会读。
// 入口脚本（generate-exam-<课程码>.ts）只负责把配置交给工厂，并在被直接执行时跑一次 CLI。
// 课程码与题库文件名对齐（py / 408-al / ai-cv / ai-ml / 408-nw / 408-ac / 408-os）。
const { createExamGenerator } = require("./generate-exam.ts");
const quizEngine = require("../services/quiz-engine.ts");
const { loadTopicBank } = require("./load-topic-bank.ts");

const COURSES = {
  "ai-ml": {
    fillPerTopic: 2,
  },
  "ai-cv": {
    fillPerTopic: 1,
  },
  // 408 四门的填空题已并入单选，组卷不再抽填空，卷子里的解答题从专题级 essay 池抽；
  // 题量与分值按各自的容量配平到 100 分，见 templates/examif.json 的 layout。
  // py 的填空容量只有 12 道左右（9 个专题各 1 道），fillPerTopic 取 1，
  // 差额由 makePaper 里的 padToCount 从整库补齐。
  "408-al": {
    fillPerTopic: 1,
  },
  py: {
    fillPerTopic: 1,
  },
  "408-nw": {
    fillPerTopic: 1,
  },
  "408-ac": {
    fillPerTopic: 1,
  },
  "408-os": {
    fillPerTopic: 1,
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
