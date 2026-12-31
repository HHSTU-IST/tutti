#!/usr/bin/env node
// 小程序发布前自检：把 docs/development.md「部署清单 · 小程序」里能自动判定的项一次跑完。
// 退出码非 0 表示还有未通过项；[手工] 项脚本判不了，需要在真机 / 云开发控制台确认。
const fs = require("fs");
const path = require("path");

const { createReporter } = require("./check-report.ts");

const APP_DIR = path.join(__dirname, "..");
const RUNTIME_CONFIG_PATH = path.join(APP_DIR, "services", "runtime-config.ts");
const USER_DB_PATH = path.join(APP_DIR, "services", "user-db.ts");
const PURCHASE_PATH = path.join(APP_DIR, "services", "purchase.ts");
const ACCESS_PATH = path.join(APP_DIR, "data", "access.ts");
const APP_TS_PATH = path.join(APP_DIR, "app.ts");
const APP_JSON_PATH = path.join(APP_DIR, "app.json");
const PROJECT_CONFIG_PATH = path.join(APP_DIR, "project.config.json");
const README_PATH = path.join(APP_DIR, "README.md");

const USER_COLLECTION = "user_profiles";
const CLOUD_FUNCTION_ROOT = "cloudfunctions";
const LOGIN_FUNCTION_DIR = path.join(APP_DIR, CLOUD_FUNCTION_ROOT, "login");
const PACKAGE_LIMIT_BYTES = 2 * 1024 * 1024;

// 题库真源 data/topic-*.ts 与 data/images 留在仓库里给网页端用，但小程序主包不能再带它们：
// 完整题库与插图随各自分包（images/<课程>/）下发，主包只留 data/catalog.ts 与 data/access.ts。
const TOPIC_FILES = fs
  .readdirSync(path.join(APP_DIR, "data"))
  .filter((file) => /^topic-.*\.ts$/.test(file))
  .sort();

// 上传包里不该出现的目录与后缀（微信开发者工具按这个清单裁剪小程序上传包）。
// 云函数走 cloudfunctionRoot 单独上传，也不该打进小程序包。
const REQUIRED_IGNORES = [
  ["folder", "web"],
  ["folder", "scripts"],
  ["folder", "docs"],
  ["folder", "prompts"],
  ["folder", "templates"],
  ["folder", "outputs"],
  ["folder", CLOUD_FUNCTION_ROOT],
  ["folder", "data/images"],
  ["folder", "pages/quiz"],
  ["folder", "dist"],
  ...TOPIC_FILES.map((file) => ["file", `data/${file}`]),
  ["suffix", ".md"],
  ["suffix", ".cjs"],
  ["suffix", ".py"],
];

const MANUAL_ITEMS = [
  "trial 体验版真机跑通：上传 → 公众平台设为体验版 → 真机把登录、进入题库、答题、错题本各点一遍再提审",
  "云开发控制台已建集合 user_profiles，权限设为「仅创建者可读写」",
  "cloudfunctions/login 已上传到云开发：开发者工具里右键该目录 →「上传并部署：云端安装依赖」",
  "学员的开通情况已在 user_profiles 里置好：把该用户文档的 agents.<课程> 改成 true（改完让学员重新登录）",
];

const reporter = createReporter({ manual: MANUAL_ITEMS });

function readText(file) {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

const report = reporter.report;

// 只做静态解析：runtime-config.ts 是 ESM + TypeScript，Node 不能直接求值。
function parseRuntimeConfigBlock(source, blockName) {
  const start = source.indexOf(`const ${blockName}`);
  if (start < 0) return null;

  const open = source.indexOf("{", start);
  const end = source.indexOf("\n};", open);
  const body = source.slice(open, end < 0 ? source.length : end);
  const config: any = {};

  Array.from(body.matchAll(/^\s*(\w+):\s*(?:"([^"]*)"|(true|false))/gm)).forEach((match) => {
    config[match[1]] = match[2] !== undefined ? match[2] : match[3] === "true";
  });

  return config;
}

function checkProductionConfig() {
  const config = parseRuntimeConfigBlock(
    readText(RUNTIME_CONFIG_PATH),
    "PRODUCTION_RUNTIME_CONFIG",
  );
  if (!config) {
    report(
      "fail",
      "生产配置可解析",
      "没在 services/runtime-config.ts 里找到 PRODUCTION_RUNTIME_CONFIG",
    );
    return;
  }

  const functionName = String(config.loginFunctionName || "");
  report(
    functionName ? "ok" : "fail",
    "登录云函数名已填",
    functionName
      ? `PRODUCTION_RUNTIME_CONFIG.loginFunctionName = ${functionName}`
      : "loginFunctionName 为空：线上调不到登录云函数，首页所有课程置灰",
  );

  report(
    config.enableLocalWechatTestLogin === false ? "ok" : "fail",
    "生产不启用本地测试授权",
    config.enableLocalWechatTestLogin === false
      ? "enableLocalWechatTestLogin = false，开通只看云函数返回的 agents"
      : "enableLocalWechatTestLogin 不是 false：线上会走本地测试授权，等于绕过付费，必须改回 false",
  );

  report(
    config.enableCloudDatabase === true ? "ok" : "fail",
    "生产启用云数据库",
    config.enableCloudDatabase === true
      ? "enableCloudDatabase = true"
      : "enableCloudDatabase 不是 true：登录云函数调不到，答题统计与错题本也不会同步到 user_profiles",
  );

  if (!config.cloudEnv) {
    report(
      "hint",
      "云环境 ID（cloudEnv）未填",
      "留空会连默认云环境；多环境部署时填上环境 ID，否则可能写到别的环境的 user_profiles",
    );
  }
}

function checkAuthorizationSource() {
  const purchase = readText(PURCHASE_PATH);
  const usesCloudLogin =
    /wx\.cloud\.callFunction\s*\(/.test(purchase) &&
    /RUNTIME_CONFIG\.loginFunctionName/.test(purchase);
  const localBranchGuarded = /RUNTIME_CONFIG\.enableLocalWechatTestLogin/.test(purchase);

  report(
    usesCloudLogin && localBranchGuarded ? "ok" : "fail",
    "生产授权走登录云函数",
    usesCloudLogin && localBranchGuarded
      ? "services/purchase.ts 的生产分支调 loginFunctionName 指定的云函数，本地测试分支被 enableLocalWechatTestLogin 开关包住"
      : "purchase.ts 里没看到 wx.cloud.callFunction 调 loginFunctionName，或被开关约束的本地测试分支，生产开通来源无法确认",
  );

  const enabled = Array.from(
    readText(ACCESS_PATH).matchAll(/^\s*(\w+):\s*true/gm),
    (match) => match[1],
  );
  report(
    "hint",
    "本地测试开关（data/access.ts）",
    enabled.length
      ? `当前置为 true 的课程：${enabled.join("、")}。只在开发配置生效，生产由后台 agents 决定，不需要清空`
      : "没有课程被置为 true",
  );
}

function checkCloudFunction() {
  const loginIndex = path.join(LOGIN_FUNCTION_DIR, "index.js");
  const loginPackage = path.join(LOGIN_FUNCTION_DIR, "package.json");
  const hasIndex = fs.existsSync(loginIndex);
  const hasPackage = fs.existsSync(loginPackage);

  report(
    hasIndex && hasPackage ? "ok" : "fail",
    "登录云函数已入库",
    hasIndex && hasPackage
      ? `${CLOUD_FUNCTION_ROOT}/login 有 index.js 与 package.json，上传时选「云端安装依赖」`
      : `缺少 ${path.relative(APP_DIR, hasIndex ? loginPackage : loginIndex)}：云函数要在仓库里维护，才能在开发者工具里右键上传`,
  );

  const usesWxContext = hasIndex && /getWXContext\s*\(/.test(readText(loginIndex));
  report(
    usesWxContext ? "ok" : "fail",
    "云函数用 getWXContext 取 openid",
    usesWxContext
      ? "cloudfunctions/login 用 cloud.getWXContext() 拿调用者 openid，不需要 AppSecret"
      : "cloudfunctions/login 里没看到 getWXContext()，这样拿不到调用者 openid",
  );

  const cloudRoot = String((readJson(PROJECT_CONFIG_PATH) || {}).cloudfunctionRoot || "");
  report(
    cloudRoot.replace(/\/+$/, "") === CLOUD_FUNCTION_ROOT ? "ok" : "fail",
    "工程已声明 cloudfunctionRoot",
    cloudRoot
      ? `project.config.json 的 cloudfunctionRoot = ${cloudRoot}`
      : "project.config.json 里没有 cloudfunctionRoot：开发者工具不会把 cloudfunctions/ 认成云函数目录",
  );
}

function checkCloudDatabase() {
  const userDb = readText(USER_DB_PATH);
  const collectionOk = new RegExp(`const\\s+USER_COLLECTION\\s*=\\s*"${USER_COLLECTION}"`).test(
    userDb,
  );
  report(
    collectionOk ? "ok" : "fail",
    "云数据库集合名一致",
    collectionOk
      ? `services/user-db.ts 读写集合 ${USER_COLLECTION}`
      : `services/user-db.ts 里的集合名不是 ${USER_COLLECTION}，与云开发控制台、README 会对不上`,
  );

  const cloudInit = /wx\.cloud\.init\(/.test(readText(APP_TS_PATH));
  report(
    cloudInit ? "ok" : "fail",
    "启动时初始化云环境",
    cloudInit
      ? "app.ts 已调用 wx.cloud.init"
      : "app.ts 里没有 wx.cloud.init，读写云数据库会直接失败",
  );

  const readmeOk = readText(README_PATH).includes(USER_COLLECTION);
  report(
    readmeOk ? "ok" : "fail",
    "README 与代码集合名一致",
    readmeOk
      ? `README 里也写着 ${USER_COLLECTION}`
      : `README 里没提到 ${USER_COLLECTION}，文档与代码已经漂移`,
  );
}

function checkProject() {
  const project = readJson(PROJECT_CONFIG_PATH) || {};
  const appid = String(project.appid || "");
  report(
    appid ? "ok" : "fail",
    "appid 已填",
    appid
      ? `project.config.json 的 appid = ${appid}（需确认属于你自己的小程序）`
      : "project.config.json 里没有 appid，上传会失败",
  );

  const ignore = (project.packOptions && project.packOptions.ignore) || [];
  const keys = new Set(ignore.map((item) => `${item.type}:${item.value}`));
  const missing = REQUIRED_IGNORES.filter(([type, value]) => !keys.has(`${type}:${value}`));
  report(
    missing.length ? "fail" : "ok",
    "上传包排除项齐全",
    missing.length
      ? `project.config.json 的 packOptions.ignore 缺少：${missing.map(([, value]) => value).join("、")}，不排除会把网页版、脚本、文档、题库与图片打进主包`
      : "web、scripts、docs、prompts、templates、outputs、data/images、pages/quiz、dist、data/topic-*.ts 与 .md / .cjs / .py 均已排除",
  );

  const appJson = readJson(APP_JSON_PATH) || {};
  const pages = Array.isArray(appJson.pages) ? appJson.pages : [];
  const subPackages = Array.isArray(appJson.subPackages)
    ? appJson.subPackages
    : Array.isArray(appJson.subpackages)
      ? appJson.subpackages
      : [];
  const subPagePaths = [];
  subPackages.forEach((sub) => {
    const root = String((sub && sub.root) || "").replace(/\/+$/, "");
    ((sub && sub.pages) || []).forEach((page) => subPagePaths.push(`${root}/${page}`));
  });
  const missingFiles = [];
  pages.concat(subPagePaths).forEach((page) => {
    ["wxml", "ts"].forEach((extension) => {
      if (!fs.existsSync(path.join(APP_DIR, `${page}.${extension}`)))
        missingFiles.push(`${page}.${extension}`);
    });
  });
  report(
    pages.length && !missingFiles.length ? "ok" : "fail",
    "页面文件齐全",
    missingFiles.length
      ? `缺少：${missingFiles.join("、")}（分包页面由 npm run build:mp 生成）`
      : `app.json 声明的 ${pages.length} 个主包页面 + ${subPagePaths.length} 个分包页面都有 wxml 与 ts`,
  );
}

// 按 project.config.json 的 packOptions.ignore 与 app.json 的分包声明，估算主包体积：
// 只数微信允许上传的后缀，跳过依赖目录、云函数目录与各分包根目录。
const UPLOADABLE_SUFFIXES = [
  ".wxml",
  ".wxss",
  ".js",
  ".json",
  ".wxs",
  ".ts",
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".svg",
  ".ico",
];
const SKIP_DIRS = new Set(["node_modules", ".git", ".venv", ".workbuddy"]);

function buildIgnoreMatcher(rules) {
  const normalized = rules.map((rule) => ({
    type: String(rule.type || ""),
    value: String(rule.value || "")
      .replace(/\\/g, "/")
      .toLowerCase(),
  }));

  return function ignored(relativePath, isDirectory) {
    const lower = relativePath.toLowerCase();
    const base = lower.split("/").pop();
    return normalized.some((rule) => {
      if (rule.type === "folder") return lower === rule.value || lower.startsWith(`${rule.value}/`);
      if (rule.type === "file") return !isDirectory && lower === rule.value;
      if (rule.type === "suffix") return !isDirectory && lower.endsWith(rule.value);
      if (rule.type === "prefix") return base.startsWith(rule.value);
      return false;
    });
  };
}

function estimateMainPackageBytes(project, appJson) {
  const ignore = (project.packOptions && project.packOptions.ignore) || [];
  const ignored = buildIgnoreMatcher(ignore);
  const subPackages = Array.isArray(appJson.subPackages)
    ? appJson.subPackages
    : Array.isArray(appJson.subpackages)
      ? appJson.subpackages
      : [];
  const subRoots = subPackages.map((sub) => String((sub && sub.root) || "").replace(/\/+$/, ""));
  const cloudRoot = String(project.cloudfunctionRoot || "").replace(/\/+$/, "");
  const uploadable = new Set(UPLOADABLE_SUFFIXES);
  let bytes = 0;

  function walk(absolute, relative) {
    fs.readdirSync(absolute, { withFileTypes: true }).forEach((entry) => {
      const rel = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) return;
        if (subRoots.includes(rel)) return;
        if (cloudRoot && rel === cloudRoot) return;
        if (ignored(rel, true)) return;
        walk(path.join(absolute, entry.name), rel);
        return;
      }
      if (!entry.isFile()) return;
      if (ignored(rel, false)) return;
      const dot = entry.name.lastIndexOf(".");
      if (dot < 0) return;
      if (!uploadable.has(entry.name.slice(dot).toLowerCase())) return;
      bytes += fs.statSync(path.join(absolute, entry.name)).size;
    });
  }

  walk(APP_DIR, "");
  return bytes;
}

function checkPackageSizes() {
  const project = readJson(PROJECT_CONFIG_PATH) || {};
  const appJson = readJson(APP_JSON_PATH) || {};
  const { verifyMiniprogramPackages } = require("./build-miniprogram-packages.ts");
  const result = verifyMiniprogramPackages();
  const sizes = result.packages
    .map((pkg) => `${pkg.id} ${(pkg.bytes / 1024).toFixed(0)} KB`)
    .join("、");
  report(
    result.ok ? "ok" : "fail",
    "分包已生成且与源一致、单包不超 2MB",
    result.ok
      ? `${result.packages.length} 个课程分包均已生成：${sizes}`
      : `${result.problems.join("；")}${sizes ? `（当前：${sizes}）` : ""}`,
  );

  const mainBytes = estimateMainPackageBytes(project, appJson);
  report(
    mainBytes <= PACKAGE_LIMIT_BYTES ? "ok" : "fail",
    "主包体积（估算）不超 2MB",
    mainBytes <= PACKAGE_LIMIT_BYTES
      ? `主包约 ${(mainBytes / 1024).toFixed(0)} KB（上限 ${PACKAGE_LIMIT_BYTES / 1024} KB；已排除题库、图片与各分包）`
      : `主包估算 ${(mainBytes / 1024).toFixed(0)} KB，超过 ${PACKAGE_LIMIT_BYTES / 1024} KB 上限：检查 packOptions.ignore 与是否有大文件漏排`,
  );
}

function runAllChecks() {
  // 同一个报告器会被反复使用（测试里调用多次），所以清空而不是重建。
  reporter.results.length = 0;
  checkProductionConfig();
  checkAuthorizationSource();
  checkCloudFunction();
  checkCloudDatabase();
  checkProject();
  checkPackageSizes();
  return reporter.results;
}

function printReport() {
  reporter.print();
}

function main() {
  console.log("小程序发布前自检（对应 docs/development.md 的「部署清单 · 小程序」）\n");
  runAllChecks();
  printReport();
}

if (require.main === module) main();

module.exports = {
  MANUAL_ITEMS,
  estimateMainPackageBytes,
  parseRuntimeConfigBlock,
  printReport,
  runAllChecks,
};
