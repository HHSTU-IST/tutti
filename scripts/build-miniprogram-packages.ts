#!/usr/bin/env node
// 生成小程序按课程拆分的分包（images/<课程>/）：每个分包自带答题页副本、该课程的题库与插图，
// 主包只剩首页、共享服务与一份轻量课程目录（data/catalog.ts）。
//
// 为什么这么拆：微信规定「分包不能使用其它分包的资源，主包也不能引用分包私有资源」，
// 所以答题页必须和它要渲染的图片待在同一个分包里；而 data/ 是网页端、组卷脚本与 SEA
// 的真源，原地不动，分包内容由本脚本复制生成（images/ 不入库，改完题库/图片/答题页后重跑）。
//
// 用法：npm run build:mp
// 另导出 verifyMiniprogramPackages() 给发布自检用：核对分包是否已生成、是否过期、单包是否超 2MB。
const fs = require("fs");
const path = require("path");

const { loadTopicBank } = require("./load-topic-bank.ts");
const { MINIPROGRAM_PACKAGE_ROOT } = require("../services/content.ts");

const ROOT = path.join(__dirname, "..");
const DATA_DIR = path.join(ROOT, "data");
const IMAGE_DIR = path.join(DATA_DIR, "images");
const QUIZ_SRC_DIR = path.join(ROOT, "pages", "quiz");
const PACKAGE_DIR = path.join(ROOT, MINIPROGRAM_PACKAGE_ROOT);
const CATALOG_PATH = path.join(DATA_DIR, "catalog.ts");

const QUIZ_FILES = ["quiz.json", "quiz.ts", "quiz.wxml", "quiz.wxss"];

// 首页课程卡片的展示顺序（与原 services/registry.ts 的注册顺序一致）。
// 新增课程忘了写进这里也不会丢：未登记的 topic-*.ts 按字母序追加到末尾。
const COURSE_ORDER = ["py", "408-ac", "408-al", "ai-cv", "ai-ml", "408-nw", "408-os"];

// 微信限制：单个分包 / 主包都不能超过 2MB（整个小程序所有分包合计不超过 20MB）。
const PACKAGE_LIMIT_BYTES = 2 * 1024 * 1024;
const IMAGE_REF_PATTERN = /images\/[A-Za-z0-9._-]+\.(png|jpg)/g;

function courseIds() {
  const onDisk = fs
    .readdirSync(DATA_DIR)
    .filter((file) => /^topic-.*\.ts$/.test(file))
    .map((file) => file.replace(/^topic-/, "").replace(/\.ts$/, ""));
  const ordered = COURSE_ORDER.filter((id) => onDisk.includes(id));
  const extra = onDisk.filter((id) => !COURSE_ORDER.includes(id)).sort();
  return ordered.concat(extra);
}

// 题库正文里的插图引用（`![图](images/xxx.png)`），去重排序后返回 `images/xxx.png` 形式。
function referencedImages(courseId) {
  const source = fs.readFileSync(path.join(DATA_DIR, `topic-${courseId}.ts`), "utf8");
  const pattern = new RegExp(IMAGE_REF_PATTERN.source, "g");
  return Array.from(new Set(Array.from(source.matchAll(pattern), (match) => match[0]))).sort();
}

function isTopicBank(value) {
  return Boolean(value && typeof value === "object" && ("single" in value || "judge" in value));
}

// 与原先 services/registry.ts 的 listAgentCourses 口径一致：专题按 _config.topicOrder 取名，
// 题量分母含全部题型（single / judge / fill / essay）。
function summarizeBank(bank) {
  const config = bank._config || {};
  const order = Array.isArray(config.topicOrder) && config.topicOrder.length ? config.topicOrder : Object.keys(bank);
  const keys = order.filter((key) => key !== "_config" && isTopicBank(bank[key]));
  const questionTotal = keys.reduce((total, key) => {
    const topic = bank[key];
    return (
      total +
      (topic.single || []).length +
      (topic.judge || []).length +
      (topic.fill || []).length +
      (topic.essay || []).length
    );
  }, 0);

  return {
    title: config.title || "",
    topicCount: keys.length,
    questionTotal,
  };
}

function buildCatalogEntries() {
  return courseIds().map((id) => {
    const bank = loadTopicBank(id);
    const summary = summarizeBank(bank);
    return {
      id,
      title: summary.title || id.toUpperCase(),
      topicCount: summary.topicCount,
      questionTotal: summary.questionTotal,
    };
  });
}

function renderCatalogSource(entries) {
  return [
    "export interface CourseCatalogEntry {",
    "  id: string;",
    "  title: string;",
    "  topicCount: number;",
    "  questionTotal: number;",
    "}",
    "",
    "// 本文件由 scripts/build-miniprogram-packages.ts 依据 data/topic-*.ts 生成，勿手改（改完题库跑 npm run build:mp）。",
    "// 小程序主包只带这份轻量课程目录（标题 / 专题数 / 题量）；完整题库在各自分包 images/<id>/data/ 下，",
    "// 网页端与组卷脚本仍直接读 data/topic-*.ts，不依赖本文件。",
    "export const COURSE_CATALOG: CourseCatalogEntry[] = [",
    ...entries.map((entry) => `  ${JSON.stringify(entry)},`),
    "];",
    "",
  ].join("\n");
}

// 分包里的答题页副本比源码多两层目录（images/<id>/pages/quiz/），相对导入要相应加两级；
// 同时在 import 块之后注入一行：把本分包的题库注册进主包的注册表。
function renderQuizTs(source, courseId, depth) {
  const nl = source.includes("\r\n") ? "\r\n" : "\n";
  const relocated = source.replace(/from "\.\.\/\.\.\//g, `from "${depth}`);
  const injection = [
    `import { registerAgentBank as __registerPackageBank } from "${depth}services/registry";`,
    `__registerPackageBank(${JSON.stringify(courseId)}, require("../../data/topic-${courseId}"));`,
    "",
  ].join(nl);
  const header = `// 本文件由 scripts/build-miniprogram-packages.ts 生成（源：pages/quiz/quiz.ts），勿手改；改源后重新 npm run build:mp。${nl}`;

  // quiz.ts 顶部是连续的 import 块，到第一个空行结束（源文件可能是 CRLF，两种换行都要认）。
  const headerEnd = /\r?\n\r?\n/.exec(relocated);
  if (!headerEnd) return header + relocated + nl + nl + injection + nl;

  return (
    header +
    relocated.slice(0, headerEnd.index) +
    nl +
    nl +
    injection +
    relocated.slice(headerEnd.index)
  );
}

// 计算每个分包应包含的全部文件（路径相对 images/<课程>/），构建与校验共用这一份计划。
function planPackages() {
  return courseIds().map((courseId) => {
    const quizDirInPackage = path.join(PACKAGE_DIR, courseId, "pages", "quiz");
    const depth = path.relative(quizDirInPackage, ROOT).split(path.sep).join("/") + "/";
    const files = new Map();

    QUIZ_FILES.forEach((name) => {
      const sourcePath = path.join(QUIZ_SRC_DIR, name);
      if (!fs.existsSync(sourcePath)) {
        throw new Error(`缺少答题页源文件：${path.relative(ROOT, sourcePath)}`);
      }
      const raw = fs.readFileSync(sourcePath);
      files.set(
        `pages/quiz/${name}`,
        name === "quiz.ts" ? Buffer.from(renderQuizTs(raw.toString("utf8"), courseId, depth), "utf8") : raw,
      );
    });

    files.set(`data/topic-${courseId}.ts`, fs.readFileSync(path.join(DATA_DIR, `topic-${courseId}.ts`)));

    referencedImages(courseId).forEach((ref) => {
      const imagePath = path.join(DATA_DIR, ref);
      if (!fs.existsSync(imagePath)) {
        throw new Error(`题库 topic-${courseId}.ts 引用的插图不存在：data/${ref}`);
      }
      files.set(ref, fs.readFileSync(imagePath));
    });

    const bytes = Array.from(files.values()).reduce((total, buffer) => total + buffer.length, 0);
    return { id: courseId, files, bytes };
  });
}

function writePackages() {
  const plan = planPackages();
  fs.rmSync(PACKAGE_DIR, { recursive: true, force: true });

  plan.forEach((pkg) => {
    pkg.files.forEach((content, relativePath) => {
      const target = path.join(PACKAGE_DIR, pkg.id, relativePath);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content);
    });
  });

  fs.writeFileSync(CATALOG_PATH, renderCatalogSource(buildCatalogEntries()), "utf8");
  return plan;
}

// 校验已生成的 images/ 是否与当前仓库一致（缺文件 / 内容过期 / 多出旧文件 / 单包超限 / catalog 过期）。
function verifyMiniprogramPackages() {
  const problems = [];
  const packages = [];
  const plan = planPackages();

  if (!fs.existsSync(PACKAGE_DIR)) {
    return {
      ok: false,
      problems: [`${MINIPROGRAM_PACKAGE_ROOT}/ 尚未生成：先运行 npm run build:mp`],
      packages,
    };
  }

  const planIds = new Set(plan.map((pkg) => pkg.id));
  fs.readdirSync(PACKAGE_DIR).forEach((entry) => {
    if (!planIds.has(entry)) problems.push(`${MINIPROGRAM_PACKAGE_ROOT}/${entry} 不在课程清单里（旧分包残留？）`);
  });

  plan.forEach((pkg) => {
    const baseDir = path.join(PACKAGE_DIR, pkg.id);
    const actualFiles = new Map();
    if (fs.existsSync(baseDir)) {
      fs.readdirSync(baseDir, { recursive: true }).forEach((entry) => {
        const absolute = path.join(baseDir, String(entry));
        if (!fs.statSync(absolute).isFile()) return;
        const relativePath = path.relative(baseDir, absolute).split(path.sep).join("/");
        actualFiles.set(relativePath, fs.readFileSync(absolute));
      });
    }

    pkg.files.forEach((expected, relativePath) => {
      const actual = actualFiles.get(relativePath);
      if (!actual) {
        problems.push(`${MINIPROGRAM_PACKAGE_ROOT}/${pkg.id}/${relativePath} 缺失`);
      } else if (!actual.equals(expected)) {
        problems.push(`${MINIPROGRAM_PACKAGE_ROOT}/${pkg.id}/${relativePath} 与源文件不一致（过期）`);
      }
    });
    actualFiles.forEach((_, relativePath) => {
      if (!pkg.files.has(relativePath)) {
        problems.push(`${MINIPROGRAM_PACKAGE_ROOT}/${pkg.id}/${relativePath} 多出（源里已删除？）`);
      }
    });

    if (pkg.bytes > PACKAGE_LIMIT_BYTES) {
      problems.push(
        `${MINIPROGRAM_PACKAGE_ROOT}/${pkg.id} 约 ${(pkg.bytes / 1024).toFixed(0)} KB，超过单包 2MB 上限（${PACKAGE_LIMIT_BYTES / 1024} KB）`,
      );
    }
    packages.push({
      id: pkg.id,
      bytes: pkg.bytes,
      fileCount: pkg.files.size,
      overLimit: pkg.bytes > PACKAGE_LIMIT_BYTES,
    });
  });

  const expectedCatalog = renderCatalogSource(buildCatalogEntries());
  const actualCatalog = fs.existsSync(CATALOG_PATH) ? fs.readFileSync(CATALOG_PATH, "utf8") : "";
  if (actualCatalog !== expectedCatalog) {
    problems.push("data/catalog.ts 与题库不一致（过期）：运行 npm run build:mp 重新生成");
  }

  if (problems.length && !problems.some((item) => item.includes("npm run build:mp"))) {
    problems.push("修复方式：运行 npm run build:mp 重新生成分包与课程目录");
  }

  return { ok: problems.length === 0, problems, packages };
}

function main() {
  const plan = writePackages();
  console.log("小程序分包已生成（images/<课程>/）：\n");
  plan.forEach((pkg) => {
    const sizeKb = (pkg.bytes / 1024).toFixed(0).padStart(5);
    const flag = pkg.bytes > PACKAGE_LIMIT_BYTES ? "  ← 超 2MB 上限" : "";
    console.log(`  ${pkg.id.padEnd(8)} ${sizeKb} KB  ${String(pkg.files.size).padStart(3)} 个文件${flag}`);
  });
  const total = plan.reduce((sum, pkg) => sum + pkg.bytes, 0);
  console.log(`\n合计 ${(total / 1024 / 1024).toFixed(2)} MB（上限 20 MB）；主包不含题库与图片`);
  console.log(`课程目录已写入 ${path.relative(ROOT, CATALOG_PATH)}`);

  const check = verifyMiniprogramPackages();
  if (!check.ok) {
    console.error("\n分包校验未通过：\n" + check.problems.map((item) => `  - ${item}`).join("\n"));
    process.exitCode = 1;
  }
}

if (require.main === module) main();

module.exports = {
  CATALOG_PATH,
  PACKAGE_DIR,
  PACKAGE_LIMIT_BYTES,
  buildCatalogEntries,
  courseIds,
  planPackages,
  renderCatalogSource,
  verifyMiniprogramPackages,
  writePackages,
};
