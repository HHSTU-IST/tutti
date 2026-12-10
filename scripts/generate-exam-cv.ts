const { createCourseGenerator } = require("./exam-courses.ts");

module.exports = createCourseGenerator("cv");

if (require.main === module) {
  module.exports.runCli();
}
