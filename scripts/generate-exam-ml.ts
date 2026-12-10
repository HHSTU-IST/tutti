const { createCourseGenerator } = require("./exam-courses.ts");

module.exports = createCourseGenerator("ml");

if (require.main === module) {
  module.exports.runCli();
}
