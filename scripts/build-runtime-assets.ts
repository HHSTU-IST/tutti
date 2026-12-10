// 把只能在 JS 运行时执行的源码（浏览器前端、微信云函数）从 .ts 编译成 .js 产物。
// 用 Node 自带的 Module.stripTypeScriptTypes（22.6+），不引入第三方编译器。
// 源码是 .ts 真源，产物 .js 随仓库提交；改完源码要重跑 `npm run build` 再提交。
const fs = require("fs");
const path = require("path");
const { Module } = require("module");

const ROOT = path.join(__dirname, "..");
const TARGETS = [
  ["web/public/app.ts", "web/public/app.js"],
  ["cloudfunctions/login/index.ts", "cloudfunctions/login/index.js"],
];

function build() {
  if (typeof Module.stripTypeScriptTypes !== "function") {
    throw new Error(`编译需要 Node >= 22.6 的类型剥离能力（当前 ${process.version}）`);
  }

  // 类型剥离是稳定用法，但 Node 仍打实验警告；构建脚本输出只应显示产物清单。
  const originalEmitWarning = process.emitWarning;
  process.emitWarning = function emitWarning(warning, ...args) {
    const message = typeof warning === "string" ? warning : (warning && warning.message) || "";
    const type = typeof args[0] === "string" ? args[0] : (warning && warning.name) || "";
    if (type === "ExperimentalWarning" && /strip.{0,32}typescript/i.test(message)) return;
    return originalEmitWarning.call(process, warning, ...args);
  };

  try {
    for (const [srcRel, outRel] of TARGETS) {
      const srcPath = path.join(ROOT, srcRel);
      const outPath = path.join(ROOT, outRel);
      const source = fs.readFileSync(srcPath, "utf8");
      // sourceUrl 写相对路径：产物要能跨机器复现，不能把开发者的绝对路径带进仓库。
      const js = Module.stripTypeScriptTypes(source, { mode: "strip", sourceUrl: srcRel });
      fs.writeFileSync(outPath, `${js.trimEnd()}\n`, "utf8");
      console.log(`${srcRel} -> ${outRel}`);
    }
  } finally {
    process.emitWarning = originalEmitWarning;
  }
}

if (require.main === module) build();
module.exports = { build, TARGETS };
