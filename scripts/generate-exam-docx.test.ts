const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const JSZip = require("jszip");

const { generateDocx } = require("./generate-exam-docx.ts");

const FIXTURE = `# 测试学院2026-2027学年第一学期期末考试

## 《测试课程》试题（A卷）

试卷代码：TEST001

### 注意事项

1. 请在答题纸上书写答案。

### 一、单项选择题（每小题1分，共2分）

1. 第一道题的正确选项是什么？

(A)错误一 (B)正确选项 (C)错误二 (D)错误三

2. 第二道题的正确选项是什么？

(A)正确选项 (B)错误一 (C)错误二 (D)错误三

### 二、判断题（每小题1分，共1分）

1. 这是一道判断题。

(A)正确 (B)错误
`;

// 用真实的 pandoc 链路导出，再解包检查 OOXML 产物——确保移植后的改写不是空跑。
async function exportFixture(dir) {
  const inputMd = path.join(dir, "fixture.md");
  const outputDocx = path.join(dir, "fixture.docx");
  fs.writeFileSync(inputMd, FIXTURE, "utf8");
  await generateDocx(inputMd, outputDocx);
  const zip = await JSZip.loadAsync(fs.readFileSync(outputDocx));
  return {
    document: await zip.file("word/document.xml").async("string"),
    footer: await zip.file("word/footer1.xml").async("string"),
    styles: await zip.file("word/styles.xml").async("string"),
    rels: await zip.file("word/_rels/document.xml.rels").async("string"),
    contentTypes: await zip.file("[Content_Types].xml").async("string"),
  };
}

test("docx 产物含选项表格、连续题号、页脚域代码与页脚关系", async (t) => {
  // 该测试依赖本机 pandoc（与导出流程同一前提）；缺失时跳过而非误报。
  const { spawnSync } = require("node:child_process");
  const probe = spawnSync(process.env.PANDOC || "pandoc", ["--version"], { encoding: "utf8" });
  if (probe.error || probe.status !== 0) {
    // CI 里 pandoc 是显式安装的前置条件；缺失说明环境配置坏了，不能静默跳过。
    if (process.env.CI) {
      throw new Error("CI 未找到 pandoc，docx 产物测试无法执行；检查工作流的安装步骤");
    }
    t.skip("本机未安装 pandoc");
    return;
  }

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tutti-docx-test-"));
  try {
    const out = await exportFixture(dir);

    // 选项被改写成表格：至少 3 道题 × 每道一张选项表。
    const optionTables = (out.document.match(/<w:tbl>/g) || []).length;
    assert.ok(optionTables >= 3, `选项表格数不足：${optionTables}`);

    // 题号全局连续：单选 1、2 之后判断题应为 3。
    assert.match(out.document, /3[\s\S]{0,200}这是一道判断题/);

    // 页脚含 PAGE / NUMPAGES 域代码，显示「第 X 页 共 Y 页」。
    assert.match(out.footer, /PAGE/);
    assert.match(out.footer, /NUMPAGES/);
    assert.match(out.footer, /第/);
    assert.match(out.footer, /页/);

    // 页脚部件已在关系表与 Content_Types 中登记，Word 才能找到它。
    assert.match(out.rels, /footer1\.xml/);
    assert.match(out.contentTypes, /footer/);
    assert.ok(out.styles.length > 0, "styles.xml 不应为空");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
