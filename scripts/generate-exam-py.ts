const { createCourseGenerator } = require("./exam-courses.ts");

module.exports = createCourseGenerator("py");

if (require.main === module) {
  module.exports.runCli();
}
