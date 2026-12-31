const { createCourseGenerator } = require("./exam-courses.ts");

module.exports = createCourseGenerator("ai-cv");

if (require.main === module) {
  module.exports.runCli();
}
