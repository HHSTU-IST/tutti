const { createCourseGenerator } = require("./exam-courses.ts");

module.exports = createCourseGenerator("al");

if (require.main === module) {
  module.exports.runCli();
}
