// 源码只允许 .ts，.js 只能是 build-runtime-assets.ts 生成的产物（浏览器与云函数运行时
// 不认 .ts，但真源必须只有一份）。防止有人直接改 .js 产物、或新写一个 .js 绕过 typecheck。
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.join(__dirname, "..");
const { TARGETS } = require("./build-runtime-assets.ts");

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

test("CI 的产物一致性校验覆盖 TARGETS 全集", () => {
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
    [...ARTIFACTS].sort(),
    [...checked].sort(),
    "新增 TARGETS 要同步补进 ci.yml 的 git diff 校验，否则该产物失去与真源的一致性门禁",
  );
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
