const { createCourseGenerator } = require("./exam-courses.ts");

module.exports = createCourseGenerator("408-al");

if (require.main === module) {
  module.exports.runCli();
}
