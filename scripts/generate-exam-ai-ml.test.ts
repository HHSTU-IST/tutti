const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const childProcess = require("child_process");

const scriptPath = path.join(__dirname, "generate-exam-ai-ml.ts");

function withMocks(testFn, options: any = {}) {
  return (t) => {
    delete require.cache[require.resolve(scriptPath)];

    const writes = [];
    const spawns = [];
    const logs = [];
    const mkdirs = [];
    const orig = {
      write: fs.writeFileSync,
      spawn: childProcess.spawnSync,
      log: console.log,
      mkdir: fs.mkdirSync,
      exists: fs.existsSync,
      lstat: fs.lstatSync,
    };
    const docxScript = path.join(__dirname, "generate-exam-docx.ts");

    fs.writeFileSync = (filePath, content) => writes.push({ filePath, content });
    // 桩掉建目录：测试用 /tmp 假路径，真跑 mkdirSync 会在本机乱建目录。
    fs.mkdirSync = (dirPath, options) => {
      mkdirs.push({ dirPath, options });
      return undefined;
    };
    // 只把 outputs/ 目录下的存在性判断一律当作「不存在」，让 resolveOutputPaths 在既有用例里
    // 稳定选到干净原名（不受本机磁盘上是否留有历史试卷影响）；其余 existsSync 走真实现。
    fs.existsSync = (p) =>
      typeof p === "string" && p.split(path.sep).join("/").includes("/outputs/")
        ? false
        : orig.exists(p);
    // N14 后 resolveOutputPaths 走 lstatSync + isPathVacant：outputs 路径要模拟 ENOENT 才算「空位」，
    // 真跑的话本机上历史 ai-ml-*/*.md 会让候选序号一路递增，测试里断的就是 baseName 原名——所以必须桩。
    fs.lstatSync = (p) => {
      if (typeof p === "string" && p.split(path.sep).join("/").includes("/outputs/")) {
        const error = new Error(`ENOENT: no such file or directory, lstat '${p}'`);
        error.code = "ENOENT";
        throw error;
      }
      return orig.lstat(p);
    };
    childProcess.spawnSync = (command, args, options2) => {
      spawns.push({ command, args, input: options2 && options2.input });
      // docx 导出可以被测试注入失败结果，用来断言报错信息够不够可操作。
      if (typeof options.docxResult === "function" && (args || []).includes(docxScript)) {
        return options.docxResult({ command, args });
      }
      // rumdl fmt - 从 stdin 读取正文并把格式化结果输出到 stdout，这里回显输入以模拟真实行为。
      const echoed = options2 && typeof options2.input === "string" ? options2.input : "";
      return { status: 0, stdout: echoed, stderr: "" };
    };
    console.log = (value) => logs.push(value);

    try {
      testFn({ t, examModule: require(scriptPath), writes, spawns, logs, mkdirs });
    } finally {
      fs.writeFileSync = orig.write;
      fs.mkdirSync = orig.mkdir;
      fs.existsSync = orig.exists;
      fs.lstatSync = orig.lstat;
      childProcess.spawnSync = orig.spawn;
      console.log = orig.log;
      delete require.cache[require.resolve(scriptPath)];
    }
  };
}

// docx 导出用当前 Node 解释器跑 generate-exam-docx.ts，
// 所以按「参数里带了 generate-exam-docx.ts」认这条 spawn，而不是认命令名。
function findDocxSpawn(spawns) {
  return spawns.find((s) => (s.args || []).includes(path.join(__dirname, "generate-exam-docx.ts")));
}

// 自建 TS 加载器已删除，组卷链路直接 require .ts 真源；这些约束由 loaders.test.ts 覆盖。

test(
  "generate-exam-ai-ml exports testable paper generation helpers",
  withMocks(({ examModule }) => {
    for (const fn of [
      "loadExamSpec",
      "makePaper",
      "buildManifestEntry",
      "buildVersionArtifacts",
      "publishGeneratedArtifacts",
    ]) {
      assert.equal(typeof examModule[fn], "function");
    }

    const spec = examModule.loadExamSpec("ai-ml-2026-1-A.md");
    const { paper, answer, counts } = examModule.makePaper(spec);
    const manifestEntry = examModule.buildManifestEntry({
      spec,
      version: "A",
      outPaper: "/tmp/ai-ml-2025-2-A.md",
      outAnswer: "/tmp/ai-ml-2025-2-Ak.md",
      paper,
      answer,
      counts,
    });

    assert.match(paper, /机器学习概论/);
    assert.doesNotMatch(paper, /\{\{[a-zA-Z]+\}\}/);
    assert.match(answer, /参考答案/);
    assert.equal(manifestEntry.version, "A");
    assert.equal(manifestEntry.courseCode, "ai-ml");
    assert.equal(manifestEntry.outPaper, "/tmp/ai-ml-2025-2-A.md");
    assert.deepEqual(manifestEntry.counts, counts);

    assert.equal(
      examModule.publishGeneratedArtifacts({ manifestEntry, paper, answer }),
      manifestEntry,
    );

    const versionArtifacts = examModule.buildVersionArtifacts({ spec, version: "A" });
    assert.equal(versionArtifacts.manifestEntry.version, "A");
    assert.equal(versionArtifacts.manifestEntry.courseCode, "ai-ml");
    assert.match(versionArtifacts.paper, /机器学习概论/);
    assert.match(versionArtifacts.answer, /参考答案/);
  }),
);

test("fillTemplate keeps replacement-pattern characters and rejects missing values", () => {
  delete require.cache[require.resolve(scriptPath)];
  const { fillTemplate } = require(scriptPath);

  // 题干含 LaTeX（$P(Y|X)$ 等）时，字符串形式的替换值会把这些序列当成替换模式并静默改写题干。
  assert.equal(fillTemplate("a {{x}} b", { x: "$&" }), "a $& b");
  assert.equal(fillTemplate("{{a}}/{{b}}", { a: "$1", b: "$$" }), "$1/$$");
  assert.equal(fillTemplate("[{{a}}]", { a: "$`" }), "[$`]");
  assert.equal(fillTemplate("f(x)={{expr}}", { expr: "$P(Y|X)$" }), "f(x)=$P(Y|X)$");
  assert.equal(fillTemplate("n={{n}}", { n: 42 }), "n=42");

  assert.throws(() => fillTemplate("{{paperCode}}", { paperCode: undefined }), /没有取值/);

  delete require.cache[require.resolve(scriptPath)];
});

test(
  "publishGeneratedArtifacts writes files, logs paths, and triggers docx export",
  withMocks(({ examModule, writes, spawns, logs }) => {
    const manifestEntry = { outPaper: "/tmp/ai-ml-2025-2-A.md", outAnswer: "/tmp/ai-ml-2025-2-Ak.md" };
    const result = examModule.publishGeneratedArtifacts({
      manifestEntry,
      paper: "paper body",
      answer: "answer body",
    });

    assert.equal(result, manifestEntry);

    // 每个产物只写一次：排版在内存中完成后落盘，不存在「先写原文再写格式化结果」的重复写。
    assert.deepEqual(writes, [
      { filePath: "/tmp/ai-ml-2025-2-A.md", content: "paper body" },
      { filePath: "/tmp/ai-ml-2025-2-Ak.md", content: "answer body" },
    ]);
    const writtenPaths = writes.map((w) => w.filePath);
    assert.equal(new Set(writtenPaths).size, writtenPaths.length, "同一个文件不应被写入多次");

    assert.deepEqual(logs, ["/tmp/ai-ml-2025-2-A.md", "/tmp/ai-ml-2025-2-Ak.md"]);

    // 2 次 rumdl（正文 + 答案）+ 1 次 node（docx 导出）
    assert.equal(spawns.length, 3);
    const rumdlSpawns = spawns.filter((s) => s.command === "rumdl");
    assert.equal(rumdlSpawns.length, 2);
    assert.deepEqual(
      rumdlSpawns.map((s) => s.args),
      [
        ["format", "-"],
        ["format", "-"],
      ],
    );
    assert.deepEqual(
      rumdlSpawns.map((s) => s.input),
      ["paper body", "answer body"],
    );

    const docxSpawn = findDocxSpawn(spawns);
    assert.ok(docxSpawn, "应触发 docx 导出");
    assert.equal(docxSpawn.command, process.execPath, "docx 导出要用当前 Node 解释器");
    assert.deepEqual(docxSpawn.args.slice(-2), [
      path.join(__dirname, "generate-exam-docx.ts"),
      "/tmp/ai-ml-2025-2-A.md",
    ]);
  }),
);

test(
  "docx 导出始终用 Node 脚本，且不受 PYTHON/.venv 环境变量影响",
  withMocks(({ examModule, spawns }) => {
    const manifestEntry = { outPaper: "/tmp/ai-ml-2025-2-A.md", outAnswer: "/tmp/ai-ml-2025-2-Ak.md" };
    const originalPython = process.env.PYTHON;

    try {
      process.env.PYTHON = "/opt/custom/python-3.14";
      examModule.publishGeneratedArtifacts({ manifestEntry, paper: "p", answer: "a" });
      const docx = findDocxSpawn(spawns);
      assert.equal(docx.command, process.execPath, "PYTHON 环境变量不再影响 docx 导出");
      assert.equal(docx.args[0], path.join(__dirname, "generate-exam-docx.ts"));
      assert.equal(docx.args[1], "/tmp/ai-ml-2025-2-A.md");

      spawns.length = 0;
      delete process.env.PYTHON;
      examModule.publishGeneratedArtifacts({ manifestEntry, paper: "p", answer: "a" });
      assert.equal(findDocxSpawn(spawns).command, process.execPath, "没有 PYTHON 时同样用 Node");
    } finally {
      if (originalPython === undefined) delete process.env.PYTHON;
      else process.env.PYTHON = originalPython;
    }
  }),
);

test(
  "docx 导出失败要把脚本的报错原样端出来",
  withMocks(
    ({ examModule }) => {
      const manifestEntry = { outPaper: "/tmp/ai-ml-2025-2-A.md", outAnswer: "/tmp/ai-ml-2025-2-Ak.md" };

      assert.throws(
        () => examModule.publishGeneratedArtifacts({ manifestEntry, paper: "p", answer: "a" }),
        (error) => {
          assert.match(error.message, /DOCX转换失败/);
          assert.match(error.message, /找不到 pandoc/, "pandoc 缺失的可操作提示不能被吞掉");
          return true;
        },
      );
    },
    {
      docxResult: () => ({ status: 1, stdout: "", stderr: "找不到 pandoc，请先安装并加入 PATH。" }),
    },
  ),
);

test(
  "docx 导出解释器起不来时报错要指名启动失败，不能只说 unknown error",
  withMocks(
    ({ examModule }) => {
      const manifestEntry = { outPaper: "/tmp/ai-ml-2025-2-A.md", outAnswer: "/tmp/ai-ml-2025-2-Ak.md" };

      assert.throws(
        () => examModule.publishGeneratedArtifacts({ manifestEntry, paper: "p", answer: "a" }),
        (error) => {
          assert.doesNotMatch(error.message, /unknown error/, "启动失败必须报出原因");
          assert.match(error.message, /ENOENT/, "要带出 spawnSync 的错误码");
          return true;
        },
      );
    },
    {
      // 解释器路径不存在时 spawnSync 的形态：status null、两路输出皆空，线索只在 result.error。
      docxResult: ({ command }) => ({
        status: null,
        stdout: "",
        stderr: "",
        error: Object.assign(new Error("spawnSync ENOENT"), { code: "ENOENT", path: command }),
      }),
    },
  ),
);

test(
  "runCli returns a manifest for both generated paper versions",
  withMocks(({ examModule, writes, spawns, logs }) => {
    const manifest = examModule.runCli("ai-ml-2026-1-A.md");

    assert.equal(Array.isArray(manifest), true);
    assert.equal(manifest.length, 2);
    assert.deepEqual(
      manifest.map((m) => m.version),
      ["A", "B"],
    );
    assert.deepEqual(
      manifest.map((m) => path.basename(m.outPaper)),
      ["ai-ml-2025-2-A.md", "ai-ml-2025-2-B.md"],
    );
    assert.deepEqual(
      manifest.map((m) => path.basename(m.outAnswer)),
      ["ai-ml-2025-2-Ak.md", "ai-ml-2025-2-Bk.md"],
    );

    const m = manifest[0];
    assert.equal(typeof m.paperTitle, "string");
    assert.equal(typeof m.answerTitle, "string");
    assert.equal(typeof m.paperLength, "number");
    assert.equal(typeof m.answerLength, "number");
    assert.equal(typeof m.paperBytes, "number");
    assert.equal(typeof m.answerBytes, "number");
    assert.deepEqual(m.counts, { single: 20, judge: 10, fill: 10, calc: 2, essay: 3 });
    assert.equal(m.courseCode, "ai-ml");
    assert.equal(m.courseName, "机器学习概论");
    assert.equal(m.paperCode, "010822405");
    assert.equal(m.academicYear, "2025-2026");
    assert.equal(m.term, "第二");
    assert.match(m.targetMajor, /智能科学与技术/);
    assert.match(m.paperTitle, /机器学习概论/);
    assert.match(m.answerTitle, /参考答案/);
    assert.ok(m.paperLength > 0);
    assert.ok(m.answerLength > 0);
    assert.ok(m.paperBytes >= m.paperLength);
    assert.ok(m.answerBytes >= m.answerLength);
    // 2 个版本 x (正文 + 答案) = 4 次写；每次写对应 1 次 rumdl，外加每个版本 1 次 docx 导出。
    assert.equal(writes.length, 4);
    assert.equal(new Set(writes.map((w) => w.filePath)).size, 4, "每个版本的文件只写一次");
    assert.equal(spawns.filter((s) => s.command === "rumdl").length, 4);
    assert.equal(
      spawns.filter((s) => (s.args || []).includes(path.join(__dirname, "generate-exam-docx.ts")))
        .length,
      2,
    );
    assert.equal(logs.length, 4);
  }),
);

test(
  "runCli can generate a selected version list",
  withMocks(({ examModule, writes, spawns }) => {
    const manifest = examModule.runCli("ai-ml-2026-1-A.md", ["B"]);

    assert.equal(manifest.length, 1);
    assert.equal(manifest[0].version, "B");
    assert.equal(path.basename(manifest[0].outPaper), "ai-ml-2025-2-B.md");
    assert.equal(path.basename(manifest[0].outAnswer), "ai-ml-2025-2-Bk.md");
    assert.equal(writes.length, 2);
    assert.equal(spawns.length, 3);
  }),
);

test(
  "publishGeneratedArtifacts 先确保输出目录存在（新克隆 outputs/ 被清空也不会 ENOENT）",
  withMocks(({ examModule, mkdirs }) => {
    const manifestEntry = { outPaper: "/tmp/ai-ml-2025-2-A.md", outAnswer: "/tmp/ai-ml-2025-2-Ak.md" };
    examModule.publishGeneratedArtifacts({ manifestEntry, paper: "p", answer: "a" });

    assert.equal(mkdirs.length, 1, "写文件前应建一次输出目录");
    assert.equal(mkdirs[0].dirPath, "/tmp");
    assert.deepEqual(mkdirs[0].options, { recursive: true });
  }),
);

test("resolveOutputPaths 不覆盖此前生成物：原名优先，冲突时试卷与答案卷同步递增", () => {
  delete require.cache[require.resolve(scriptPath)];
  const os = require("os");
  const examModule = require(scriptPath);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tutti-exam-"));

  try {
    // 目录空：拿到干净原名，试卷/答案卷配对。
    const fresh = examModule.resolveOutputPaths("ai-ml-2025-2-A", dir);
    assert.equal(fresh.resolvedBase, "ai-ml-2025-2-A");
    assert.equal(path.basename(fresh.outPaper), "ai-ml-2025-2-A.md");
    assert.equal(path.basename(fresh.outAnswer), "ai-ml-2025-2-Ak.md");

    // 已有同名试卷：整体让位到 _1，答案卷也跟着走同一序号（不各自错开）。
    fs.writeFileSync(fresh.outPaper, "old paper");
    const afterPaper = examModule.resolveOutputPaths("ai-ml-2025-2-A", dir);
    assert.equal(afterPaper.resolvedBase, "ai-ml-2025-2-A_1");
    assert.equal(path.basename(afterPaper.outPaper), "ai-ml-2025-2-A_1.md");
    assert.equal(path.basename(afterPaper.outAnswer), "ai-ml-2025-2-A_1k.md");

    // 只有答案卷存在时同样应让位（否则会覆盖掉那份答案卷）。
    fs.writeFileSync(path.join(dir, "ai-cv-2025-2-Ak.md"), "old answer");
    const afterAnswer = examModule.resolveOutputPaths("ai-cv-2025-2-A", dir);
    assert.equal(afterAnswer.resolvedBase, "ai-cv-2025-2-A_1");

    // _1 也被占：继续递增到 _2。
    fs.writeFileSync(path.join(dir, "ai-cv-2025-2-A_1.md"), "taken");
    const afterBoth = examModule.resolveOutputPaths("ai-cv-2025-2-A", dir);
    assert.equal(afterBoth.resolvedBase, "ai-cv-2025-2-A_2");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    delete require.cache[require.resolve(scriptPath)];
  }
});
