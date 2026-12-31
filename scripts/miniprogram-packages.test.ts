const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const Module = require("module");
const path = require("path");

const {
  PACKAGE_LIMIT_BYTES,
  buildCatalogEntries,
  courseIds,
  planPackages,
  renderCatalogSource,
  verifyMiniprogramPackages,
} = require("./build-miniprogram-packages.ts");
const { runAllChecks } = require("./miniprogram-release-check.ts");
const { resolveMiniProgramImage } = require("../services/content.ts");

const ROOT = path.join(__dirname, "..");
const APP_JSON_PATH = path.join(ROOT, "app.json");
const CATALOG_PATH = path.join(ROOT, "data", "catalog.ts");
const IMAGE_REF_PATTERN = /!\[[^\]]*\]\((images\/[^)\s]+)\)/g;

// 小程序按课程拆了分包（images/<课程>/，scripts/build-miniprogram-packages.ts 生成，不入库）。
// 这里守四件事：分包已生成且不过期、每包自包含（答题页 + 题库 + 该课程图片）、引用不跨包、单包不超 2MB。

test("分包已生成且与源一致，单包不超过 2MB", () => {
  const result = verifyMiniprogramPackages();
  assert.deepEqual(
    result.problems,
    [],
    `分包缺失或过期：${result.problems.join("；")}（运行 npm run build:mp）`,
  );
  assert.equal(result.packages.length, courseIds().length);
  result.packages.forEach((pkg) => {
    assert.ok(
      pkg.bytes <= PACKAGE_LIMIT_BYTES,
      `images/${pkg.id} 约 ${(pkg.bytes / 1024).toFixed(0)} KB，超过单包 2MB 上限`,
    );
  });
});

test("每个分包自带答题页、题库副本与该课程引用的全部插图", () => {
  planPackages().forEach((pkg) => {
    ["quiz.json", "quiz.ts", "quiz.wxml", "quiz.wxss"].forEach((name) => {
      assert.ok(pkg.files.has(`pages/quiz/${name}`), `images/${pkg.id} 缺少 pages/quiz/${name}`);
    });

    const bankRel = `data/topic-${pkg.id}.ts`;
    assert.ok(pkg.files.has(bankRel), `images/${pkg.id} 缺少题库副本 ${bankRel}`);
    assert.ok(
      pkg.files.get(bankRel).equals(fs.readFileSync(path.join(ROOT, "data", `topic-${pkg.id}.ts`))),
      `images/${pkg.id} 的题库副本必须与 data/topic-${pkg.id}.ts 完全一致`,
    );

    const bankSource = pkg.files.get(bankRel).toString("utf8");
    const referenced = Array.from(
      new Set(Array.from(bankSource.matchAll(new RegExp(IMAGE_REF_PATTERN.source, "g")), (match) => match[1])),
    ).sort();
    const packagedImages = Array.from(pkg.files.keys())
      .map(String)
      .filter((file) => file.startsWith("images/"))
      .sort();
    assert.deepEqual(
      packagedImages,
      referenced,
      `images/${pkg.id} 的 images/ 必须恰好是题库引用到的那些图（多带会白占 2MB 配额，少带则裂图）`,
    );
  });
});

test("分包答题页的导入只指向主包或本包数据，不会跨分包引用", () => {
  planPackages().forEach((pkg) => {
    const quizTs = pkg.files.get("pages/quiz/quiz.ts").toString("utf8");

    assert.doesNotMatch(
      quizTs,
      /from "\.\.\/\.\.\/(services|types)\//,
      `images/${pkg.id} 的答题页仍按主包深度写相对导入，运行时会找不到模块`,
    );

    Array.from(quizTs.matchAll(/from "([^"]+)"/g), (match) => String(match[1])).forEach((spec) => {
      assert.ok(
        spec.startsWith("../../../../services/") || spec.startsWith("../../../../types/"),
        `images/${pkg.id} 出现了可疑导入：${spec}（分包只能用主包或本包的资源）`,
      );
    });

    assert.ok(
      quizTs.includes(`__registerPackageBank(${JSON.stringify(pkg.id)}, require("../../data/topic-${pkg.id}"));`),
      `images/${pkg.id} 的答题页缺少「把自己这门课的题库注册进主包注册表」的注入`,
    );

    assert.doesNotThrow(
      () => Module.stripTypeScriptTypes(quizTs),
      `images/${pkg.id} 的答题页副本语法解析失败`,
    );

    assert.ok(
      pkg.files.get("pages/quiz/quiz.wxml").equals(fs.readFileSync(path.join(ROOT, "pages/quiz/quiz.wxml"))),
      `images/${pkg.id} 的 quiz.wxml 必须与源文件一致`,
    );
  });
});

test("app.json 的分包与课程清单一一对应，答题页只存在于各课程分包里", () => {
  const appJson = JSON.parse(fs.readFileSync(APP_JSON_PATH, "utf8"));
  const subPackages = appJson.subPackages || appJson.subpackages || [];
  const roots = subPackages.map((sub) => String(sub.root).replace(/\/+$/, "")).sort();

  assert.deepEqual(
    roots,
    courseIds()
      .map((id) => `images/${id}`)
      .sort(),
    "app.json 的 subPackages 必须覆盖全部课程（新增课程后运行 npm run build:mp）",
  );
  assert.deepEqual(appJson.pages, ["pages/index/index"], "主包只留首页；答题页随课程分包下发");
  subPackages.forEach((sub) => {
    assert.deepEqual(sub.pages, ["pages/quiz/quiz"], `分包 ${sub.root} 的答题页路径应为 pages/quiz/quiz`);
  });

  const indexSource = fs.readFileSync(path.join(ROOT, "pages/index/index.ts"), "utf8");
  assert.match(indexSource, /getCourseEntryUrl\(kind\)/, "首页必须用注册表给的入口地址跳分包答题页");
  const registrySource = fs.readFileSync(path.join(ROOT, "services/registry.ts"), "utf8");
  assert.match(
    registrySource,
    /getCourseEntryUrl[\s\S]*?\/\$\{MINIPROGRAM_PACKAGE_ROOT\}\/\$\{kind\}\/pages\/quiz\/quiz/,
    "getCourseEntryUrl 必须指向 images/<课程>/pages/quiz/quiz",
  );
});

test("data/catalog.ts 与题库一致（改完题库要重新 npm run build:mp）", () => {
  assert.equal(
    fs.readFileSync(CATALOG_PATH, "utf8"),
    renderCatalogSource(buildCatalogEntries()),
    "data/catalog.ts 已过期：运行 npm run build:mp 重新生成",
  );
});

test("小程序端图片路径落在本课程分包里，且图片确实被打进该包", () => {
  planPackages().forEach((pkg) => {
    const images = Array.from(pkg.files.keys())
      .map(String)
      .filter((file) => file.startsWith("images/"));
    images.forEach((ref) => {
      const resolved = resolveMiniProgramImage(ref, pkg.id);
      assert.equal(resolved, `/images/${pkg.id}/${ref}`, "图片必须解析到本课程分包内的路径");
      assert.ok(pkg.files.has(ref), `images/${pkg.id} 缺少图片 ${ref}`);
    });
    assert.ok(images.length > 0 || ["py", "ai-ml", "ai-cv"].includes(pkg.id), `${pkg.id} 应有插图`);
    assert.equal(resolveMiniProgramImage("https://example.com/a.png", pkg.id), "https://example.com/a.png");
  });
});

test("发布自检里分包与主包体积项全绿", () => {
  const levels = Object.fromEntries(runAllChecks().map((item) => [item.title, item.level]));
  assert.equal(levels["分包已生成且与源一致、单包不超 2MB"], "ok");
  assert.equal(levels["主包体积（估算）不超 2MB"], "ok");
  assert.equal(levels["页面文件齐全"], "ok");
  assert.equal(levels["上传包排除项齐全"], "ok");
});
