// 阶段 1 的契约夹具：把 Node 侧组卷产物写成黄金文件，供 Go 侧 internal/exam 逐字节比对。
//
// 用法：node scripts/exam-golden.ts <输出目录> [课程码...]
//
// 只写到 makePaper 为止（rumdl 排版与 .docx 是外部工具，不是移植对象），
// 所以黄金文件是没排版的原始 Markdown——两侧比的是组卷与渲染这段纯逻辑。
const fs = require("fs");
const path = require("path");
const { COURSES, createCourseGenerator } = require("./exam-courses.ts");
const { renderPrintableHtml } = require("../web/exam-export.ts");

// 组卷抽题与选项打乱走的是无种子的 Math.random，两侧要逐字节比对就必须共享同一个确定性选择。
// 钉成常量 0 而不是喂固定种子：floor(0 * n) 恒等于 0，JS 与 Go 的下标运算都不依赖浮点细节，
// 不会因为两侧浮点实现差异跑偏。代价是不再校验随机分布——那不是移植关注点，
// 抽题分布本身另有 scripts/ 下的引擎用例守着。
Math.random = () => 0;
Date.now = () => 0;

const outDir = process.argv[2];
if (!outDir) {
  console.error("用法：node scripts/exam-golden.ts <输出目录> [课程码...]");
  process.exit(2);
}

const codes = process.argv.slice(3).length ? process.argv.slice(3) : Object.keys(COURSES);
fs.mkdirSync(outDir, { recursive: true });

const manifest = [];
for (const courseCode of codes) {
  const generator = createCourseGenerator(courseCode);
  const spec = generator.loadExamSpec("");

  for (const version of ["A", "B"]) {
    const current = Object.assign({}, spec, { paperVersion: version, versionRaw: version });
    const { paper, answer, counts } = generator.makePaper(current);
    const baseName = generator.makePaperFileName(current, version);

    fs.writeFileSync(path.join(outDir, `${baseName}.paper.md`), paper);
    fs.writeFileSync(path.join(outDir, `${baseName}.answer.md`), answer);

    // 自包含打印 HTML 是纯字符串逻辑（不引 Markdown 库、不接 MathJax），
    // 正是 Go 侧要逐字节复刻的那段，所以无条件产出，不因外部工具缺席而跳过。
    const printHtml = renderPrintableHtml({ paper, answer, title: `${spec.courseName}（${version}卷）` });
    fs.writeFileSync(path.join(outDir, `${baseName}.print.html`), printHtml);

    // 排版产物是真正落盘的字节（rumdl + LaTeX 空行），值得一并比。rumdl 是外部工具，
    // 没装就跳过这一份：组卷逻辑的比对不该被外部工具卡住。
    let formatted = null;
    try {
      formatted = generator.formatMarkdownText(paper, baseName);
      fs.writeFileSync(path.join(outDir, `${baseName}.paper.fmt.md`), formatted);
    } catch (error) {
      console.log(`跳过排版产物 ${baseName}：${String(error.message).split("\n")[0]}`);
    }

    manifest.push({
      courseCode,
      version,
      baseName,
      counts,
      formatted: formatted !== null,
      paperBytes: Buffer.byteLength(paper, "utf8"),
      answerBytes: Buffer.byteLength(answer, "utf8"),
    });
  }
}

fs.writeFileSync(path.join(outDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`黄金卷已写入 ${outDir}：${manifest.length} 份（${codes.join("、")}）`);
