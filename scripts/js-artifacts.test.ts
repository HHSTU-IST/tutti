// 源码只允许 .ts，.js 只能是 build-runtime-assets.ts 生成的产物（浏览器与云函数运行时
// 不认 .ts，但真源必须只有一份）。防止有人直接改 .js 产物、或新写一个 .js 绕过 typecheck。
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.join(__dirname, "..");
const { TARGETS, ensureRuntimeAssets } = require("./build-runtime-assets.ts");

// 产物里有一部分不入库（见 .gitignore），干净 clone 上单跑本文件时先补出来，
// 否则下面「产物非空」报的是找不到文件，而不是真的一致性问题。
ensureRuntimeAssets();

// build-runtime-assets.ts 是 CJS 导出，require 回来的 TARGETS 没有类型声明，
// 先逐项收成 string，否则下面 .replace() 会被判成 unknown。
const PAIRS: string[][] = TARGETS.map((pair) => [String(pair[0]), String(pair[1])]);
const ARTIFACTS = new Set(PAIRS.map((pair) => pair[1]));
const SOURCES = new Set(PAIRS.map((pair) => pair[0]));
const JS_FILE = /\.(js|cjs|mjs)$/;
// 本地生成目录，整目录不入库，不参与源码卫生判定
const LOCAL_DIRS = /^(?:_site|dist|miniprogram_npm|performance|\.tmp[^/]*|web\/data)\//;

function gitList(args) {
  return execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).split("\0").filter(Boolean);
}

// git check-ignore 的退出码就是答案：0 被忽略、1 没被忽略（非 0 会抛错，正好走 catch）。
function isIgnored(file) {
  try {
    execFileSync("git", ["check-ignore", "-q", file], { cwd: ROOT, stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

test("入库的 .js 只能是构建产物", () => {
  const strays = gitList(["ls-files", "-z"]).filter((f) => JS_FILE.test(f) && !ARTIFACTS.has(f));
  assert.deepEqual(strays, [], `不在 TARGETS 里的手写 .js，应改写成 .ts：${strays.join("、")}`);
});

test("每个产物的同名 .ts 真源也在 TARGETS 里", () => {
  for (const out of ARTIFACTS) {
    const src = out.replace(/\.js$/, ".ts");
    assert.ok(SOURCES.has(src), `${out} 的真源应是 ${src}，但它不在 TARGETS 中`);
    assert.ok(fs.existsSync(path.join(ROOT, src)), `缺少真源 ${src}`);
  }
});

test("TARGETS 两端文件都存在，产物非空", () => {
  for (const out of ARTIFACTS) {
    const file = path.join(ROOT, out);
    assert.ok(fs.existsSync(file), `缺少产物 ${out}，先跑 npm run build`);
    assert.ok(fs.readFileSync(file, "utf8").trim().length > 0, `产物 ${out} 是空的`);
  }
});

test("入库的产物全部被 CI 的一致性校验覆盖", () => {
  // 不变式是「**入库**的产物必须有 git diff 门禁」，不是「TARGETS 里每个产物都必须入库」：
  // web/public/app.js 已改为不入库（服务启动与打包前会按源码自动补建），它没有提交副本，
  // 也就没有「提交的产物和真源不一致」可校验，硬要它出现在 ci.yml 里反而会让 CI 空跑。
  // 反过来，新加的产物如果既入了库又忘了进 ci.yml，仍然会在这里红。
  const tracked = new Set(gitList(["ls-files", "-z"]).filter((file) => ARTIFACTS.has(file)));
  const wf = fs.readFileSync(path.join(ROOT, ".github", "workflows", "ci.yml"), "utf8");
  const checked = new Set();
  for (const line of wf.split(/\r?\n/)) {
    const match = line.match(/git diff --exit-code -- (.+)/);
    if (match)
      match[1]
        .trim()
        .split(/\s+/)
        .forEach((f) => checked.add(f));
  }
  assert.deepEqual(
    [...tracked].sort(),
    [...checked].sort(),
    "入库的产物要同步补进 ci.yml 的 git diff 校验，否则它失去与真源的一致性门禁",
  );
});

test("不入库的产物必须被 gitignore 覆盖", () => {
  // 这条只在「产物不入库」的路线上有意义：漏写 ignore，谁本地跑一次 build 就会把上千行
  // 机器产物带进下一个提交——正是这次改动想消掉的东西。
  const tracked = new Set(gitList(["ls-files", "-z"]));
  for (const [, out] of PAIRS) {
    if (!tracked.has(out)) {
      assert.ok(isIgnored(out), `${out} 既没入库也没写进 .gitignore，跑一次 build 就会被误提交`);
    }
  }
});

test("没有游离的 .js（未入库也未被忽略）", () => {
  const strays = gitList(["ls-files", "-z", "--others", "--exclude-standard"]).filter(
    (f) => JS_FILE.test(f) && !LOCAL_DIRS.test(f),
  );
  assert.deepEqual(
    strays,
    [],
    `本地存在未入库的 .js，改写成 .ts 或补进 .gitignore：${strays.join("、")}`,
  );
});
