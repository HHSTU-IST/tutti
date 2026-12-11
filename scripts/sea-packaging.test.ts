// 单文件二进制（Node SEA）打包链的回归。
//
// 这里刻意**不**注入可执行文件（那一步要 postject + 平台差异，CI 上三平台各跑一次才合理），
// 而是把「构建产物 app.cjs + 资产目录」直接跑起来验：
// 资产读取、课程发现、静态文件、鉴权分级、组卷判题全走的是 exe 里同一份代码分支
// （web/lib/packaged.ts 的 TUTTI_ASSET_DIR 模式），所以这条测试红了就等于 exe 一定坏。
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const util = require("util");
const { spawn, spawnSync } = require("child_process");
const { Module } = require("node:module");

const ROOT = path.join(__dirname, "..");
const BUILD_SCRIPT = path.join(__dirname, "build-sea.ts");
const { bankToJson, collectGraph, esmToCjs, resolveModule } = require("./build-sea.ts");
const { loadTopicBank } = require("./load-topic-bank.ts");
const { listCourseIds } = require("../web/lib/catalog.ts");

let workDir = "";
let appFile = "";
let assetDir = "";

function buildBundle() {
  const result = spawnSync(
    process.execPath,
    [BUILD_SCRIPT, "--bundle-only", "--out", path.join(workDir, "sea")],
    { cwd: ROOT, encoding: "utf8", timeout: 120000 },
  );
  assert.equal(
    result.status,
    0,
    `build-sea.ts --bundle-only 应当成功：\n${result.stdout || ""}${result.stderr || ""}`,
  );
  return result.stdout;
}

test.before(() => {
  workDir = fs.mkdtempSync(path.join(os.tmpdir(), "tutti-sea-"));
  const stdout = buildBundle();
  appFile = path.join(workDir, "sea", "app.cjs");
  assetDir = path.join(workDir, "sea", "assets");
  assert.match(stdout, /模块: \d+ 个/, "构建日志应给出模块数");
});

test.after(() => {
  fs.rmSync(workDir, { recursive: true, force: true });
});

function runBundle(args, env = {}) {
  return spawnSync(process.execPath, [appFile].concat(args), {
    cwd: ROOT,
    encoding: "utf8",
    timeout: 60000,
    env: Object.assign({}, process.env, { TUTTI_ASSET_DIR: assetDir }, env),
  });
}

test("产物结构：单一脚本 + sea-config + 资产目录齐全", () => {
  assert.ok(fs.existsSync(appFile), "缺 app.cjs");
  assert.ok(fs.existsSync(path.join(workDir, "sea", "sea-config.json")), "缺 sea-config.json");

  const config = JSON.parse(fs.readFileSync(path.join(workDir, "sea", "sea-config.json"), "utf8"));
  assert.equal(config.disableExperimentalSEAWarning, true, "成品不该向用户喷 SEA 实验警告");
  assert.equal(config.main, appFile, "SEA main 必须指向 app.cjs");

  const courseIds = listCourseIds();
  const expectedKeys = [
    "packaged-info.json",
    "data/course-ids.json",
    // 出卷链路的两份配置：exe 里没有 templates/ 目录，web/lib/exam-export.ts 全靠这两项资产。
    "templates/exam-template.md",
    "templates/examif.json",
  ]
    .concat(["index.html", "app.js", "style.css"].map((file) => `public/${file}`))
    .concat(courseIds.map((id) => `data/topic-${id}.json`))
    .sort();
  assert.deepEqual(Object.keys(config.assets).sort(), expectedKeys);

  Object.entries(config.assets).forEach(([key, file]) => {
    assert.ok(fs.existsSync(file), `资产 ${key} 指向的文件不存在: ${file}`);
  });
});

test("依赖图覆盖 web 运行链，且 ESM 服务模块的导出没被漏掉", () => {
  const { modules } = collectGraph("web/sea-entry.ts");
  const ids = [...modules.keys()];

  [
    "web/server.ts",
    "web/lib/auth.ts",
    "web/lib/banks.ts",
    "web/lib/catalog.ts",
    "web/lib/packaged.ts",
    "web/lib/upload-rules.ts",
    "web/lib/data-dir.ts",
    "web/lib/cli-hint.ts",
    "web/lib/exam-export.ts",
    "scripts/load-topic-bank.ts",
    "scripts/manage-accounts.ts",
    // 导出试卷链路：漏任何一个都会在 exe 里以「点导出才报错」的形式暴露，源码态测不出来。
    "scripts/exam-courses.ts",
    "scripts/generate-exam.ts",
    "services/quiz-engine.ts",
    "services/upload-rules.ts",
  ].forEach((id) => assert.ok(ids.includes(id), `依赖图缺模块 ${id}`));

  // ESM 文件转 CJS 后，导出名必须和原始模块一致——漏一个就是「exe 里跑到那行才报 undefined」。
  // 先按打包器同样的顺序剥类型：`import type {...}` 是被类型剥离吃掉的，不归 esmToCjs 管。
  ["services/quiz-engine.ts", "services/upload-rules.ts"].forEach((id) => {
    const raw = fs.readFileSync(path.join(ROOT, id), "utf8");
    const stripped = Module.stripTypeScriptTypes(raw, { mode: "strip" });
    const { source, esmNames } = esmToCjs(stripped, id);
    const runtimeExports = Object.keys(require(path.join(ROOT, id)));
    assert.deepEqual(
      esmNames.slice().sort(),
      runtimeExports.sort(),
      `${id} 的 ESM 导出与改写名单不一致`,
    );
    esmNames.forEach((name) =>
      assert.match(source, new RegExp(`exports\\.${name} = ${name};`), `${id} 未挂出 ${name}`),
    );
  });

  // 内置模块不该被当作仓库文件解析。
  assert.equal(resolveModule("web/lib/packaged.ts", "node:sea"), null);
  assert.equal(resolveModule("web/server.ts", "http"), null);
});

test("题库资产是纯 JSON，且与源码 require 的结果逐字段相同", () => {
  const courseIds = listCourseIds();
  assert.ok(courseIds.length >= 4, "至少应发现四门课");

  courseIds.forEach((id) => {
    const json = bankToJson(id);
    const assetFile = path.join(assetDir, "data", `topic-${id}.json`);
    assert.ok(fs.existsSync(assetFile), `缺资产 data/topic-${id}.json`);
    assert.equal(fs.readFileSync(assetFile, "utf8"), json, `${id} 资产与构建结果不一致`);
    assert.ok(
      util.isDeepStrictEqual(JSON.parse(json), loadTopicBank(id)),
      `${id} 题库资产与 require 源码的结果不一致`,
    );
  });

  const staged = JSON.parse(
    fs.readFileSync(path.join(assetDir, "data", "course-ids.json"), "utf8"),
  );
  assert.deepEqual(staged, courseIds, "course-ids 资产应与仓库扫描结果一致");
});

test("单文件形态下的题库走资产而不是磁盘", () => {
  // 资产模式下（TUTTI_ASSET_DIR）读到的题库应与源码态完全等价，
  // 否则 exe 里会出现「课程在、题目空」这类只在成品上暴露的问题。
  const result = spawnSync(
    process.execPath,
    [
      "-e",
      `const p=require(${JSON.stringify(path.join(ROOT, "web/lib/packaged.ts"))});
       const {loadTopicBank}=require(${JSON.stringify(path.join(ROOT, "scripts/load-topic-bank.ts"))});
       const bank=loadTopicBank("ml");
       process.stdout.write(JSON.stringify({packaged:p.PACKAGED, source:p.assetSource(), title:bank._config.title, base:bank.base.single.length}));`,
    ],
    {
      cwd: ROOT,
      encoding: "utf8",
      env: Object.assign({}, process.env, { TUTTI_ASSET_DIR: assetDir }),
    },
  );
  assert.equal(result.status, 0, result.stderr);
  const value = JSON.parse(result.stdout);
  assert.equal(value.packaged, true);
  assert.equal(value.source, "dir");
  assert.equal(value.title, "机器学习课程");
  assert.ok(value.base > 0, "资产题库应能取到题目");
  assert.equal(value.base, loadTopicBank("ml").base.single.length, "资产与源码题量不一致");
});

test("app.cjs 独立可跑：version / help / 未知命令", () => {
  const version = runBundle(["version"]);
  assert.equal(version.status, 0, version.stderr);
  assert.match(version.stdout, /^tutti \d+\.\d+\.\d+/);
  assert.match(version.stdout, /构建时间/);
  assert.match(version.stdout, /打包 Node/);

  const help = runBundle(["help"]);
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /tutti serve \[--port=/);
  assert.match(help.stdout, /tutti accounts/);
  // 窗口相关的入口要在打包后的帮助里看得见：exe 用户没有仓库文档可查。
  assert.match(help.stdout, /tutti gui/, "帮助里要写出 gui 子命令");
  assert.match(help.stdout, /--open/);
  assert.match(help.stdout, /TUTTI_BROWSER_PATH/);
  // 免登录开关与窗口配置隔离都得在帮助里看得见：exe 用户手上没有仓库文档，
  // 「为什么还要口令 / 浏览器配置被写到哪了」只能靠 help 自查。
  assert.match(help.stdout, /TUTTI_OPEN_LOGIN/, "帮助要给出免登录开关");
  assert.match(help.stdout, /TUTTI_BROWSER_PROFILE_DIR/);
  assert.match(help.stdout, /登录校验: /, "帮助要如实报出当前是免登录还是要口令");

  // 顺带一条隐性门禁：本文件所有 runBundle 的 stdout 都是管道，若哪天自动开窗口不再受
  // isTTY 约束，这几条测试会在每台开发机/CI runner 上真弹出浏览器——那时这些断言会先红。
  assert.equal(help.stdout.includes("已打开应用窗口"), false, "help 不该触发开窗逻辑");

  const bogus = runBundle(["frobnicate"]);
  assert.equal(bogus.status, 1, "未知命令必须非 0 退出");
  assert.match(bogus.stderr, /未知命令: frobnicate/);
});

test("打包形态的 HTTP 行为与源码部署一致", async () => {
  const dataDir = path.join(workDir, "http-data");
  const accountsFile = path.join(workDir, "accounts.json");
  const auth = require("../web/lib/auth.ts");
  const salt = auth.generateSalt();
  fs.writeFileSync(
    accountsFile,
    JSON.stringify({
      version: 1,
      users: [
        {
          username: "seaadmin",
          role: "admin",
          courses: [],
          salt,
          hash: auth.hashPassword("Sea-Admin-2026", salt),
          createdAt: new Date().toISOString(),
        },
      ],
    }),
    "utf8",
  );

  const child = spawn(process.execPath, [appFile, "serve", "--port=0", "--host=127.0.0.1"], {
    cwd: ROOT,
    env: Object.assign({}, process.env, {
      TUTTI_ASSET_DIR: assetDir,
      TUTTI_DATA_DIR: dataDir,
      TUTTI_ACCOUNTS_PATH: accountsFile,
      TUTTI_COOKIE_SECURE: "0",
    }),
  });

  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk) => {
    stdout += chunk;
  });
  child.stderr.on("data", (chunk) => {
    stderr += chunk;
  });
  child.on("error", (error) => {
    stdout += `spawn-error ${error.message}`;
  });

  try {
    // 等它把端口打出来（--port=0 由系统分配，只能从日志里读）。
    const deadline = Date.now() + 20000;
    while (!/http:\/\/localhost:\d+/.test(stdout) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const port = Number((/http:\/\/localhost:(\d+)/.exec(stdout) || [])[1]);
    assert.ok(port, `没拿到监听端口\n${stdout}\n${stderr}`);
    const base = `http://127.0.0.1:${port}`;

    const index = await fetch(`${base}/`);
    assert.equal(index.status, 200, "打包形态的首页应能从资产里取到");
    assert.match(index.headers.get("content-type") || "", /text\/html/);
    assert.match(await index.text(), /<title>/);
    assert.ok(index.headers.get("content-security-policy"), "安全响应头必须随打包一起生效");

    const script = await fetch(`${base}/app.js`);
    assert.equal(script.status, 200);
    assert.match(script.headers.get("content-type") || "", /javascript/);

    const anonymous = await fetch(`${base}/api/health`);
    const anonymousBody = await anonymous.json();
    assert.equal(anonymousBody.status, "ok");
    assert.equal("dataDirBoots" in anonymousBody, false, "未登录不该拿到部署画像");
    assert.equal("courses" in anonymousBody, false);

    const login = await fetch(`${base}/api/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "seaadmin", password: "Sea-Admin-2026" }),
    });
    assert.equal(login.status, 200, `登录应成功：${await login.text()}`);
    const cookie = (login.headers.get("set-cookie") || "").split(";")[0];
    assert.ok(cookie.startsWith("sid="), "登录应下发会话 Cookie");

    const courses = await (await fetch(`${base}/api/courses`, { headers: { cookie } })).json();
    // 本测试进程跑在源码态（没设 TUTTI_ASSET_DIR），banks.catalog 就是「磁盘真值」；
    // 打包形态报出来的课程与题量必须和它逐项相同，否则说明资产化过程中丢了东西。
    const sourceCatalog = require("../web/lib/banks.ts").catalog;
    assert.equal(courses.courses.length, sourceCatalog.length, "打包后课程数量应与源码态一致");
    courses.courses.forEach((course) => {
      const original = sourceCatalog.find((item) => item.id === course.id);
      assert.ok(original, `打包后多出了源码里没有的课程 ${course.id}`);
      assert.equal(course.questionTotal, original.questionTotal, `${course.id} 题量不一致`);
      assert.equal(course.topicCount, original.topicCount, `${course.id} 专题数不一致`);
      assert.equal(course.title, original.title, `${course.id} 标题不一致`);
    });

    const quiz = await (
      await fetch(`${base}/api/quiz`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({ courseId: "ml", count: 3 }),
      })
    ).json();
    assert.equal(quiz.total, 3);
    assert.equal(quiz.questions.length, 3);
    assert.equal("correctAnswer" in quiz.questions[0], false, "答案不该下发给浏览器");

    const check = await (
      await fetch(`${base}/api/quiz/check`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({ index: 0, value: "__definitely_wrong__" }),
      })
    ).json();
    assert.equal(check.correct, false);
    assert.ok(check.correctText, "判题应给出正确答案");

    const health = await (await fetch(`${base}/api/health`, { headers: { cookie } })).json();
    assert.equal(health.courses, sourceCatalog.length, "登录后应能看到课程数");
    assert.ok(health.dataDirBoots >= 1, "登录后应能看到数据目录启动计数");

    const badMethod = await fetch(`${base}/api/health`, { method: "POST" });
    assert.equal(badMethod.status, 405);
  } finally {
    child.kill();
  }
});

test("打包链没有引入 eval / new Function（保持审计里的无动态求值结论）", () => {
  const scanned = [
    "web/sea-entry.ts",
    "web/lib/packaged.ts",
    "web/lib/cli-hint.ts",
    "web/lib/catalog.ts",
    "web/lib/data-dir.ts",
    "scripts/load-topic-bank.ts",
    "scripts/build-sea.ts",
  ];

  scanned.forEach((file) => {
    const source = fs.readFileSync(path.join(ROOT, file), "utf8");
    assert.doesNotMatch(source, /\beval\s*\(/, `${file} 不应出现 eval`);
    assert.doesNotMatch(source, /new\s+Function\s*\(/, `${file} 不应出现 new Function`);
  });
});

test("注入命令的参数写法在各平台都成立（macOS 只认长选项）", () => {
  const source = fs.readFileSync(path.join(ROOT, "scripts", "build-sea.ts"), "utf8");

  // macOS CI 实测：postject 1.0.0-alpha.6 没有 -m 短选项，传了会 `error: unknown option '-m'`，
  // 而本机是 Windows，这条分支只有 CI 才会走到，所以用源码断言把它钉住。
  assert.match(
    source,
    /darwin"[\s\S]{0,200}--macho-segment-name/,
    "darwin 分支的 Mach-O 段名必须用 --macho-segment-name 长选项",
  );
  assert.doesNotMatch(source, /\[\s*"-m"\s*,/, "不应出现 postject 不支持的 -m 短选项写法");

  // sentinel fuse 写错的话 postject 会「注入成功但运行时读不到资产」，属于最难查的一类失败，
  // 这里把它与 Node 文档里的固定值一起钉住。
  assert.match(
    source,
    /NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2/,
    "sentinel fuse 必须是 Node 22 约定的固定值",
  );
});
