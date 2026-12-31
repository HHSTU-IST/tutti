// 把只能在 JS 运行时执行的源码（浏览器前端、微信云函数）从 .ts 编译成 .js 产物。
// 用 Node 自带的 Module.stripTypeScriptTypes（22.6+），不引入第三方编译器。
//
// 两份产物的入库策略不同，是有意的：
// - `web/app.js` **不入库**。它是 1100 多行的机器产物，跟着 `app.ts` 一起提交会有两个
//   实际问题：改动在评审里盖住真实 diff；以及只要有人改了 `.ts` 忘了重跑 build，仓库里就留下
//   一份「看起来在、其实是旧的」前端——线上表现是界面行为对不上源码，最难查。
// - `cloudfunctions/login/index.js` **仍然入库**：微信开发者工具上传云函数是把整个目录打包传上去，
//   云端不会替你跑构建，产物不在仓库里就没办法从 clone 直接部署。
// 少了 app.js 不是死路：`npm run build` 能补，服务启动与打包前也会各补一次（见 ensureRuntimeAssets）。
const fs = require("fs");
const path = require("path");
const { Module } = require("module");

const ROOT = path.join(__dirname, "..");
const TARGETS = [
  ["web/app.ts", "web/app.js"],
  ["cloudfunctions/login/index.ts", "cloudfunctions/login/index.js"],
];

function build(targets = TARGETS) {
  if (typeof Module.stripTypeScriptTypes !== "function") {
    throw new Error(`编译需要 Node >= 22.6 的类型剥离能力（当前 ${process.version}）`);
  }

  for (const [srcRel, outRel] of targets) {
    const srcPath = path.join(ROOT, srcRel);
    const outPath = path.join(ROOT, outRel);
    const source = fs.readFileSync(srcPath, "utf8");
    // sourceUrl 写相对路径：产物要能跨机器复现，不能把开发者的绝对路径带进仓库。
    const js = stripTypeScript(source, srcRel);
    fs.writeFileSync(outPath, `${js.trimEnd()}\n`, "utf8");
    console.log(`${srcRel} -> ${outRel}`);
  }
}

// 静默 Node 的类型剥离实验警告：构建日志只该出现产物清单。
// Node 改警告文案或类型名时只需要改这里。
function withoutStripWarning(run) {
  const originalEmitWarning = process.emitWarning;
  process.emitWarning = function emitWarning(warning, ...args) {
    const message = typeof warning === "string" ? warning : (warning && warning.message) || "";
    const type = typeof args[0] === "string" ? args[0] : (warning && warning.name) || "";
    if (type === "ExperimentalWarning" && /strip.{0,32}typescript/i.test(message)) return;
    return originalEmitWarning.call(process, warning, ...args);
  };
  try {
    return run();
  } finally {
    process.emitWarning = originalEmitWarning;
  }
}

function stripTypeScript(source, sourceUrl) {
  // sourceUrl 可省略：Node 把 undefined 视为未传（实测），不必为此分支。
  return withoutStripWarning(() => Module.stripTypeScriptTypes(source, { mode: "strip", sourceUrl }));
}

// 只在「产物缺失」或「产物比源码旧」时补构建，两者一样就什么都不做。
// checkout 出来的源码与产物 mtime 接近，这里不会造成每次启动都重写文件。
function needsBuild(srcRel, outRel) {
  let source;
  try {
    source = fs.statSync(path.join(ROOT, srcRel));
  } catch {
    // 连源码都没有（不该发生）：交给 build 去报那个更明确的「读不到文件」。
    return false;
  }
  try {
    return fs.statSync(path.join(ROOT, outRel)).mtimeMs < source.mtimeMs;
  } catch {
    return true;
  }
}

// 返回被补建的源码清单；无需重建时返回空数组。
// 设 `TUTTI_AUTO_BUILD=0` 可以彻底关掉（只读挂载的部署、或不想让服务进程写自己源码目录的场合）。
function ensureRuntimeAssets() {
  if (process.env.TUTTI_AUTO_BUILD === "0") return [];
  const stale = TARGETS.filter(([srcRel, outRel]) => needsBuild(srcRel, outRel));
  if (!stale.length) return [];
  build(stale);
  return stale.map(([srcRel]) => srcRel);
}

if (require.main === module) build();
module.exports = { build, ensureRuntimeAssets, TARGETS };
