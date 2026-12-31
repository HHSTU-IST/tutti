const { createCourseGenerator } = require("./exam-courses.ts");

module.exports = createCourseGenerator("ai-ml");

if (require.main === module) {
  module.exports.runCli();
}
