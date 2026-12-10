// 答题引擎只有一个实现：services/quiz-engine.ts（ESM 风格 TS，小程序端与 Node 端共用）。
// Node 22.6+ 能直接 require ESM 风格的 .ts，无需自建加载器；这里做薄封装保留 web/ 的调用路径。
// 值与小程序端完全一致——旧的那份 web 专属副本已删除，不再有漂移风险。
module.exports = require("../../services/quiz-engine.ts");
