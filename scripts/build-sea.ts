// 把网页端服务打包成**免装 Node 的单文件可执行**（Node SEA）。
//
// 用法：
//   node scripts/build-sea.ts [--out dist/sea] [--bundle-only] [--name tutti]
//
// 产物：
//   <out>/app.cjs            依赖图合并后的单一 CJS 脚本（SEA 的 main）
//   <out>/assets/...         打进快照的只读资产（前端三件套 + 题库 JSON + 课程清单 + 出卷模板 + 构建信息）
//   <out>/sea-config.json    给 node --experimental-sea-config 用
//   <out>/sea-prep.blob      SEA 准备块
//   dist/tutti-<版本>-<平台>-<架构>[.exe]   成品（--bundle-only 时不产出）
//
// 为什么不引入 esbuild/webpack：这条依赖链全是「显式相对路径 + 字符串字面量 require」，
// 静态就能解析干净；而仓库的构建链一直刻意只用 Node 自带能力（见
// scripts/build-runtime-assets.ts 用 Module.stripTypeScriptTypes）。多拉一个带原生二进制的
// 打包器，换来的是 CI 多一个跨平台安装步骤，不划算。
//
// 一个必须说清的实测结论：SEA 快照里 `require()` **不能**去读 exe 旁边的真实文件
// （报 "No such built-in module: <路径>"），所以必须整体打成一个脚本，
// 而不是「exe + 一堆 .js 源码目录」。
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const util = require("util");
const { spawnSync } = require("child_process");
const { Module } = require("node:module");

const ROOT = path.join(__dirname, "..");
const ENTRY_ID = "web/sea-entry.ts";
const NODE_SEA_FUSE = "NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2";

// 打进快照的静态文件：key 前缀 public/，与 web/server.ts 的 PUBLIC_ASSET_PREFIX 对应。
// app.ts 是前端真源、app.js 是它的产物（npm run build 生成），exe 里只需要能被浏览器执行的那份。
const PUBLIC_FILES = ["index.html", "app.js", "style.css"];

const argv = process.argv.slice(2);

function readFlag(name, fallback = "") {
  const index = argv.indexOf(`--${name}`);
  return index >= 0 && argv[index + 1] ? argv[index + 1] : fallback;
}

const BUNDLE_ONLY = argv.includes("--bundle-only");
const OUT_DIR = path.resolve(readFlag("out", path.join(ROOT, "dist", "sea")));
const ASSET_DIR = path.join(OUT_DIR, "assets");
const APP_FILE = path.join(OUT_DIR, "app.cjs");
const CONFIG_FILE = path.join(OUT_DIR, "sea-config.json");
const BLOB_FILE = path.join(OUT_DIR, "sea-prep.blob");
const BINARY_NAME = readFlag("name", "tutti");

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));

function toPosid(winPath) {
  return winPath.split(path.sep).join("/");
}

function fromPosix(id) {
  return id.split("/").join(path.sep);
}

// 静默 Node 的类型剥离实验警告：构建日志只该出现产物清单。
function withoutStripWarning(run) {
  const original = process.emitWarning;
  process.emitWarning = function emitWarning(warning, ...args) {
    const message = typeof warning === "string" ? warning : (warning && warning.message) || "";
    const type = typeof args[0] === "string" ? args[0] : (warning && warning.name) || "";
    if (type === "ExperimentalWarning" && /strip.{0,32}typescript/i.test(message)) return undefined;
    return original.call(process, warning, ...args);
  };
  try {
    return run();
  } finally {
    process.emitWarning = original;
  }
}

function stripTypes(source, isTypeScript) {
  if (!isTypeScript) return source;
  return withoutStripWarning(() => Module.stripTypeScriptTypes(source, { mode: "strip" }));
}

// shebang 只有作为「文件第一个 token」才合法；模块体被包进函数后就变成普通语句，
// Node 直接 SyntaxError（scripts/manage-accounts.ts 开头的 #!/usr/bin/env node 实测踩到）。
function stripShebang(source) {
  return source.startsWith("#!") ? source.replace(/^#![^\n]*\n?/, "") : source;
}

// 解析一个模块引用到「仓库内相对 id」。内置模块（fs / node:sea …）返回 null 表示不打包。
function resolveModule(fromId, spec) {
  if (!spec.startsWith(".") && !spec.startsWith("/")) return null;

  const base = spec.startsWith("/")
    ? toPosid(path.relative(ROOT, path.resolve(fromPosix(spec))))
    : toPosid(path.posix.normalize(path.posix.join(path.posix.dirname(fromId), spec)));

  const candidates = [base, `${base}.ts`, `${base}.js`, `${base}/index.ts`, `${base}/index.js`];
  const hit = candidates.find((candidate) => fs.existsSync(path.join(ROOT, fromPosix(candidate))));

  if (!hit) {
    throw new Error(
      `无法解析 require("${spec}")（来自 ${fromId}）：在仓库里找不到对应文件。` +
        "单文件打包只支持显式的相对路径字符串，请把动态路径改成构建期可解析的写法。",
    );
  }
  return hit;
}

// 从字面量里抠出依赖。非字面量的 require（如 load-topic-bank 里按课程 id 拼路径那种）
// 静态抓不到——这类必须已在运行期被 web/lib/packaged.ts 的资产分支接管，否则打包产物会缺料，
// 所以这里把它们收集出来在构建日志里点名，不做静默处理。
function scanRequires(source, id) {
  // 计数与抠依赖都只看去掉注释后的代码：本仓多个文件的说明注释里就写着 `require()`（SEA 那条
  // 硬限制），把它当一次真调用会让告警长期挂着假阳性，真出现动态 require 时反而看不出来。
  const code = source.replace(/^\s*\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
  const literal = /require\(\s*["'`]([^"'`=\n]+)["'`]\s*\)/g;
  const specs = new Set();
  const dynamic = [];

  let match = literal.exec(code);
  while (match) {
    specs.add(match[1]);
    match = literal.exec(code);
  }

  const anyRequire = /\brequire\s*\(/g;
  const literalCount = (code.match(/require\(\s*["'`]/g) || []).length;
  const total = (code.match(anyRequire) || []).length;
  if (total > literalCount) dynamic.push(`${id}: 有 ${total - literalCount} 处非字面量 require`);

  return { specs: [...specs], dynamic };
}

// ESM → CJS。只放行 `export function/const/let/class`（去掉 export 关键字 + 末尾挂到 exports），
// 其它 ESM 形态（import 值、export { }、export default）一律构建期失败：
// 打包器宁可红着退出，也不能悄悄产出一个「跑起来才发现少了导出」的 exe。
function esmToCjs(source, id) {
  const names = [];
  const transformed = source.replace(
    /^export\s+(async\s+function|function|const|let|var|class)\s+([A-Za-z_$][\w$]*)/gm,
    (all, kind, name) => {
      names.push(name);
      return `${kind} ${name}`;
    },
  );

  const leftovers = (transformed.match(/^[ \t]*(import|export)\b.*$/gm) || []).filter(
    // 类型剥离后不应再有 import；注释里的 "export" 字样不算。
    (line) => !/^\s*(\/\/|\*|\/\*)/.test(line),
  );
  if (leftovers.length) {
    throw new Error(
      `${id} 用了打包器没实现的 ESM 写法，请改成 CJS 或 ` +
        `受限的 export function/const 形式：\n  ${leftovers.join("\n  ")}`,
    );
  }

  const tail = names.length
    ? `\n// 由 scripts/build-sea.ts 从 ESM 导出改写而来。\n${names
        .map((name) => `exports.${name} = ${name};`)
        .join("\n")}\n`
    : "";

  return { source: `${transformed}${tail}`, esmNames: names };
}

function looksLikeEsm(source) {
  return /^[ \t]*(import|export)\b/m.test(source);
}

function collectGraph(entryId) {
  const modules = new Map();
  const dynamicRequires = [];
  const queue = [entryId];

  if (!fs.existsSync(path.join(ROOT, fromPosix(entryId)))) {
    throw new Error(`入口不存在：${entryId}`);
  }

  while (queue.length) {
    const id = queue.shift();
    if (modules.has(id)) continue;

    const raw = fs.readFileSync(path.join(ROOT, fromPosix(id)), "utf8");
    let source = stripTypes(stripShebang(raw), id.endsWith(".ts"));
    let esmNames = [];

    if (looksLikeEsm(source)) {
      const converted = esmToCjs(source, id);
      source = converted.source;
      esmNames = converted.esmNames;
    }

    const { specs, dynamic } = scanRequires(source, id);
    dynamicRequires.push(...dynamic);

    const deps = [];
    specs.forEach((spec) => {
      const resolved = resolveModule(id, spec);
      if (!resolved) return;
      deps.push(resolved);
      if (!modules.has(resolved)) queue.push(resolved);
    });

    modules.set(id, { id, source, deps, esmNames });
  }

  return { modules, dynamicRequires };
}

// ---- 运行期垫片：一个极简 CJS 加载器 ----
// 模块体被包成函数，注入自己的 require/module/exports/__dirname/__filename；
// 内置模块转交给真实 require。先写缓存再执行，循环依赖的表现与 Node 一致。
const RUNTIME_SHIM = `"use strict";
const __nativeRequire = require;
const __path = __nativeRequire("path");
const EXE_DIR = __path.dirname(process.execPath);
const __defs = new Map();
const __cache = new Map();
let __entryId = "";
let __entryModule = null;

function __makeRequire(fromId) {
  const fn = function __require(spec) {
    if (typeof spec !== "string") throw new Error("require 的参数必须是字符串");
    if (spec.length && (spec[0] === "." || spec[0] === "/")) {
      const base = spec[0] === "/"
        ? spec.replace(/^[\\/]+/, "").split(/[\\\\/]/).join("/")
        : __path.posix.normalize(__path.posix.join(__path.posix.dirname(fromId), spec));
      const key = base.split(/[\\\\/]/).join("/");
      if (__defs.has(key)) return __loadModule(key);
      throw new Error(
        "单文件里没有打包模块 " + key + "（由 " + fromId + " 引用）。" +
        "运行期拼出来的 require 路径在 exe 里不可用，请改用 web/lib/packaged.ts 的资产接口。",
      );
    }
    return __nativeRequire(spec);
  };
  // require.main 必须指向入口模块：manage-accounts / server / sea-entry 都用
  // "require.main === module" 区分「被直接执行」和「被别人 require」，指错就会在打包后重复执行 CLI。
  fn.main = __entryModule;
  fn.cache = __cache;
  return fn;
}

function __defineModule(id, body) {
  __defs.set(id, body);
}

function __loadModule(id) {
  const cached = __cache.get(id);
  if (cached) return cached.exports;

  const body = __defs.get(id);
  if (!body) throw new Error("未定义的模块: " + id);

  const module = { exports: {}, id, filename: __path.join(EXE_DIR, id.split("/").join(__path.sep)), loaded: false };
  __cache.set(id, module);
  if (id === __entryId) __entryModule = module;
  body(module, module.exports, __makeRequire(id), EXE_DIR, module.filename);
  module.loaded = true;
  return module.exports;
}

function __setEntry(id) {
  __entryId = id;
}
`;

function emitBundle(modules) {
  const chunks = [
    "// 本文件由 scripts/build-sea.ts 生成，是单文件二进制的唯一脚本入口；请勿手工编辑。",
    "// 打包时间: " + new Date().toISOString(),
    "",
    RUNTIME_SHIM,
    "",
  ];

  [...modules.keys()].sort().forEach((id) => {
    // 不做缩进重排：模块体里的多行模板字符串（CLI 帮助、提示文案）一旦整体加空格，
    // 字符串内容会跟着变形。生成物以可复现为准，不以好看为准。
    chunks.push(
      `// ---------------- ${id} ----------------`,
      `__defineModule(${JSON.stringify(id)}, function (module, exports, require, __dirname, __filename) {`,
      modules.get(id).source,
      "});",
      "",
    );
  });

  chunks.push(`__setEntry(${JSON.stringify(ENTRY_ID)});`);
  chunks.push("__loadModule(__entryId);");
  chunks.push("");

  return chunks.join("\n");
}

// ---- 资产 ----
function bankToJson(id) {
  const bankPath = path.join(ROOT, "data", `topic-${id}.ts`);
  const bank = withoutStripWarning(() => require(bankPath));
  const json = JSON.stringify(bank);
  const parsed = JSON.parse(json);

  // 题库必须是纯 JSON 可表达的数据；一旦有人往 topic-*.ts 里塞了 undefined/函数/Date，
  // JSON.stringify 会静默丢字段——exe 里就变成「少了几道题」这种查起来极痛的问题。
  if (!util.isDeepStrictEqual(bank, parsed)) {
    throw new Error(`题库 data/topic-${id}.ts 不是纯 JSON 数据，无法安全打进单文件。`);
  }
  return json;
}

function writeAssets(courseIds) {
  fs.rmSync(ASSET_DIR, { recursive: true, force: true });
  fs.mkdirSync(path.join(ASSET_DIR, "public"), { recursive: true });
  fs.mkdirSync(path.join(ASSET_DIR, "data"), { recursive: true });

  const assets = {};
  const addAsset = (key, sourcePath) => {
    const staged = path.join(ASSET_DIR, key.split("/").join(path.sep));
    fs.mkdirSync(path.dirname(staged), { recursive: true });
    fs.copyFileSync(sourcePath, staged);
    assets[key] = staged;
  };

  // 前端产物不入库（理由见 scripts/build-runtime-assets.ts 顶部），打包前先按源码补一次：
  // 忘了跑 npm run build 就出包，等于发一份「行为跟仓库源码对不上」的 exe，是最难被发现的一类事故。
  require("./build-runtime-assets.ts").ensureRuntimeAssets();

  PUBLIC_FILES.forEach((file) => {
    const source = path.join(ROOT, "web", "public", file);
    if (!fs.existsSync(source)) {
      throw new Error(`缺少前端产物 web/public/${file}，先跑 npm run build 再打包。`);
    }
    addAsset(`public/${file}`, source);
  });

  courseIds.forEach((id) => {
    fs.writeFileSync(path.join(ASSET_DIR, "data", `topic-${id}.json`), bankToJson(id), "utf8");
    assets[`data/topic-${id}.json`] = path.join(ASSET_DIR, "data", `topic-${id}.json`);
  });

  fs.writeFileSync(
    path.join(ASSET_DIR, "data", "course-ids.json"),
    `${JSON.stringify(courseIds)}\n`,
    "utf8",
  );
  assets["data/course-ids.json"] = path.join(ASSET_DIR, "data", "course-ids.json");

  // 出卷链路的两份配置：exe 里没有 templates/ 目录可读，scripts/generate-exam.ts
  // 用完全相同的 key 走 packaged.readAssetString，改一边必须改另一边。
  ["templates/exam-template.md", "templates/examif.json"].forEach((key) => {
    const source = path.join(ROOT, key);
    if (!fs.existsSync(source)) {
      throw new Error(`缺少出卷资产 ${key}，单文件版将无法导出试卷。`);
    }
    addAsset(key, source);
  });

  const info = {
    version: pkg.version || "0.0.0",
    builtAt: new Date().toISOString(),
    nodeVersion: process.version,
    platform: process.platform,
    arch: process.arch,
  };
  fs.writeFileSync(
    path.join(ASSET_DIR, "packaged-info.json"),
    `${JSON.stringify(info, null, 2)}\n`,
    "utf8",
  );
  assets["packaged-info.json"] = path.join(ASSET_DIR, "packaged-info.json");

  return { assets, info };
}

function sha256(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function run(command, args, label) {
  const result = spawnSync(command, args, { encoding: "utf8", windowsHide: true });
  if (result.error) throw new Error(`${label} 起不来：${result.error.message}`);
  if (result.status !== 0) {
    throw new Error(
      `${label} 失败（exit ${result.status}）\n${result.stdout || ""}${result.stderr || ""}`,
    );
  }
  return `${result.stdout || ""}${result.stderr || ""}`;
}

function locatePostject() {
  // 优先用仓库里的 postject（npm 装的），CI 与本机同一条路；找不到再退回 npx。
  const candidates = [
    path.join(ROOT, "node_modules", "postject", "dist", "cli.js"),
    path.join(
      ROOT,
      "node_modules",
      ".bin",
      process.platform === "win32" ? "postject.cmd" : "postject",
    ),
  ];
  return candidates.find((candidate) => fs.existsSync(candidate)) || null;
}

function buildBinary(target) {
  const nodeBin = process.execPath;

  run(nodeBin, ["--experimental-sea-config", CONFIG_FILE], "生成 SEA blob");

  fs.rmSync(target, { force: true });
  fs.copyFileSync(nodeBin, target);
  if (process.platform !== "win32") fs.chmodSync(target, 0o755);

  // macOS 的 node 二进制带签名，postject 注入会让签名失效（注入时报 corrupted，运行时被系统杀掉），
  // 所以先剥签名、注入后再做一次 ad-hoc 签名。
  if (process.platform === "darwin") {
    run("codesign", ["--remove-signature", target], "剥离 macOS 签名");
  }

  const postject = locatePostject();
  const injectArgs = [
    target,
    "NODE_SEA_BLOB",
    BLOB_FILE,
    "--sentinel-fuse",
    NODE_SEA_FUSE,
    // 只能用长选项：postject 1.0.0-alpha.6 的 `--help` 里 Mach-O 段名只有
    // --macho-segment-name，没有 -m 短选项（macOS CI 实测 `error: unknown option '-m'`）。
    ...(process.platform === "darwin" ? ["--macho-segment-name", "NODE_SEA"] : []),
  ];

  if (postject && postject.endsWith("cli.js")) {
    run(nodeBin, [postject].concat(injectArgs), "注入 SEA 资产");
  } else if (postject) {
    run(postject, injectArgs, "注入 SEA 资产");
  } else {
    run("npx", ["--yes", "postject"].concat(injectArgs), "注入 SEA 资产");
  }

  if (process.platform === "darwin") {
    run("codesign", ["--sign", "-", target], "ad-hoc 重新签名");
  }
}

function build() {
  const { modules, dynamicRequires } = collectGraph(ENTRY_ID);
  const courseIds = require(path.join(ROOT, "web", "lib", "catalog.ts")).listCourseIds();

  if (!courseIds.length) throw new Error("仓库里没扫到任何 data/topic-*.ts 题库，拒绝打空包。");

  const bundle = emitBundle(modules);
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(APP_FILE, bundle, "utf8");

  const { assets, info } = writeAssets(courseIds);

  fs.writeFileSync(
    CONFIG_FILE,
    `${JSON.stringify(
      {
        main: APP_FILE,
        output: BLOB_FILE,
        assets,
        disableExperimentalSEAWarning: true,
      },
      null,
      2,
    )}\n`,
    "utf8",
  );

  console.log(`入口: ${ENTRY_ID}`);
  console.log(
    `模块: ${modules.size} 个 → ${toPosid(path.relative(ROOT, APP_FILE))}（${bundle.length} 字节）`,
  );
  console.log(
    `资产: ${Object.keys(assets).length} 项 → ${toPosid(path.relative(ROOT, ASSET_DIR))}`,
  );
  console.log(`课程: ${courseIds.join(", ")}`);
  if (dynamicRequires.length) {
    // 目前唯一一处是题库按课程 id 拼路径，已由 load-topic-bank 的资产分支接管；打出来是为了
    // 让「新增的动态 require」不会被无声带进 exe。
    console.log(`非字面量 require（须由资产层接管）:\n  ${dynamicRequires.join("\n  ")}`);
  }

  if (BUNDLE_ONLY) {
    console.log(
      `\n--bundle-only：跳过可执行文件注入。可用 ${process.execPath} ${APP_FILE} version 直接验包。`,
    );
    return { appFile: APP_FILE, assetsDir: ASSET_DIR, info, binary: "" };
  }

  const suffix = process.platform === "win32" ? ".exe" : "";
  const target = path.join(
    ROOT,
    "dist",
    `${BINARY_NAME}-${info.version}-${info.platform}-${info.arch}${suffix}`,
  );
  buildBinary(target);

  const size = fs.statSync(target).size;
  console.log(`\n产物: ${toPosid(path.relative(ROOT, target))}`);
  console.log(`体积: ${(size / 1024 / 1024).toFixed(1)} MB`);
  console.log(`SHA256: ${sha256(target)}`);
  console.log(`\n冒烟: ${path.relative(".", target)} version`);

  return { appFile: APP_FILE, assetsDir: ASSET_DIR, info, binary: target };
}

if (require.main === module) {
  try {
    build();
  } catch (error) {
    console.error(`打包失败: ${error.message}`);
    process.exitCode = 1;
  }
}

module.exports = {
  PUBLIC_FILES,
  bankToJson,
  build,
  collectGraph,
  esmToCjs,
  resolveModule,
  scanRequires,
  sha256,
};
