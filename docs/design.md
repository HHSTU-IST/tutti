# 试卷智能体

试卷智能体从题库按知识点权重随机组卷，导出符合高校考试格式的 Word 文档，并提供不依赖外部工具的网页端导出（Markdown + 自包含打印 HTML）。题库与 [`types/quiz-bank.ts`](../types/quiz-bank.ts) 由刷题智能体共用，试卷生成流水线见 [开发文档 · 试卷生成流水线](./development.md#试卷生成流水线)。

## 功能状态

- [x] 随机组卷（单选题、判断题、填空题、计算题、简答题）
- [x] Markdown 试卷与答案导出
- [x] Word 导出：字体、字号、纸张、页边距、页码等格式均已落实
- [x] 缺题自动收缩：某类题抽空时该大题整段省略，题号与中文序号按实际题数重排（`compactQuestionSections`）
- [x] 网页端 / 单文件版直接导出：试卷 `.md` + 答案 `.md` + 自包含打印 `.html`，不依赖 pandoc 与 rumdl
- [x] 全部七门课程（Python、数据结构、机器学习、图像处理、计算机网络、计算机组成原理、操作系统）可组卷

下文的**Word 导出格式**表约束的是 `scripts/generate-exam-docx.ts` 那条链路。网页端打印页只对齐其中可静态表达的部分——纸张 B5、上下 1 inch / 右 2.5 cm / 左 3.5 cm 的页边距、宋体正文、大题另起一页的答案区；数学式做**文本化降级**（`\frac{a}{b}` → `a/b`、下标上标用 `<sub>/<sup>`），不引 MathJax，因此在公式密集的卷面上排版精度低于 Word 版。要严格照下表逐字段交付，仍走 CLI 出 docx。

### Word 导出格式

| 项            | 要求                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 字体          | 第一个一级标题、大题及题注、「注意事项」用黑体；**第二个一级标题（《课程名》试题（X卷））、试卷代码、小题用宋体**；非汉字用罗马字体；仅大题标题与题注加粗，其余不加粗，颜色黑色                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 字号          | 第一个一级标题 16 pt；第二个一级标题分段：《》18 pt、课程名 16 pt、试题（X卷）14 pt；试卷代码 / 适用对象 14 pt；大题及题注 / 小题 / 选项 12 pt（选项与题目同字号同字体）；页脚五号（10.5 pt）                                                                                                                                                                                                                                                                                                                                                                                                               |
| 纸张 / 页边距 | B5（JIS，182×257 mm，10319×14572 twips）；上/下 1 inch（1440）、右 2.5 cm（1418）、左 3.5 cm（1985）、页眉 1.5 cm（851）、页脚 1.75 cm（992），与 `templates/final-sheet.docx` 一致                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 行距 / 页脚   | 与 `templates/final-sheet.docx` 一致：**单倍行距 + 文档网格**（`docGrid type="lines" linePitch="312"`，即每行 15.6 pt），全卷段前/段后一律 0，大题标题前不留空档、题与题之间无段间距；选项单元格关闭网格对齐（`snapToGrid=0`）、按选项字号固定 12 pt；页脚居中「（第 {page} 页 共 {total} 页）」，宋体五号（10.5 pt）                                                                                                                                                                                                                                                                                       |
| 缩进          | 「注意事项」标题不缩进、其条目首行缩进 1.91 字（`firstLine 458` / `firstLineChars 191`，去掉 md 列表编号后按 `1.` `2.` `3.` 落成文字）；大题标题与小题题干首行缩进 1.67 字（`firstLine 402` / `firstLineChars 167`），续行回落到左边界；卷头、试卷代码不缩进；选项表格整体右移 402 twips，使左栏标号与题干编号左端对齐（取值均取自 `templates/final-sheet.docx`）                                                                                                                                                                                                                                           |
| 大题 / 小题   | 二级标题、上方不留空行；小题编号全卷统一                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 选项          | 题干末尾带答题括号（　）；四选项默认两栏排列，**与题干同字号（12 pt 宋体）**；选项表整体右移 402 twips（`optionLayout.indentTwips`），使左栏标号与题干编号左端对齐；表格左对齐、宽 6514 twips（正文 6916 − 402）、等宽双栏（`firstColumnShare` 0.5）、单元格留白 0；栏宽 5.74 cm，放不下的超长选项**不再栏内折行，而是该题整题退成单栏**（其余题保持双栏，每卷约 2–4 题），判定用 `OPTION_WRAP_TOLERANCE`（1.02）估算宽度、与栏宽比较；单栏题与双栏题字号、行距、左端缩进完全一致；单元格顶端对齐以保证 A/B 阅读顺序；选项行距固定 14 pt（`lineTwips`），选项字号与正文相同故不做自适应缩小；题干与选项同页 |
| 表格          | 居中、全部实线边框                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

## 考试信息

考试信息从 `templates/examif.json` 读取，每个顶层键是一份考试配置：

```json
{
  "machine-learning": {
    "yearRaw": 2025,
    "termRaw": 2,
    "versionRaw": "A",
    "courseCode": "ai-ml",
    "courseName": "机器学习概论",
    "paperCode": "010822405",
    "targetMajor": "2024级计算机科学与技术"
  }
}
```

| 字段          | 含义                                                  | 取值规则                                                                                                                                                            |
| ------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `courseCode`  | 课程代码，与题库文件名对齐：`data/topic-<课程码>.ts` | 如 `ai-ml`、`ai-cv`、`408-al`                                                                                                                      |
| `courseName`  | 课程名称                                              | 原样写入试卷标题                                                                                                                                                    |
| `yearRaw`     | 年份原始值                                            | `2025` → 2025-2026 学年（`termRaw` 为奇数时回退一年）                                                                                                               |
| `termRaw`     | 学期原始值                                            | `1` → 第一学期，`2` → 第二学期                                                                                                                                      |
| `versionRaw`  | 卷别默认值                                            | `A` / `B`                                                                                                                                                           |
| `paperCode`   | 试卷代码                                              | 原样写入                                                                                                                                                            |
| `targetMajor` | 适用对象                                              | 原样写入                                                                                                                                                            |
| `layout`      | 可选，按课程覆盖组卷参数（题量、单题分值）            | 对象，未写的键沿用 `scripts/generate-exam.ts` 的 `DEFAULT_EXAM_LAYOUT`；例如 `computer-vision` 设 `singleCount/judgeCount/fillCount` 为 10，使三种客观题合计 30 分 |

当前已配置 `machine-learning` 与 `computer-vision` 两条。专题顺序与专题名不写在这里，取自题库 `_config`（见 [开发文档 · 课程元数据的唯一真源](./development.md#课程元数据的唯一真源)）。

## 产物命名

- 试卷：`{courseCode}-{yearRaw}-{termRaw}-{version}.md`
- 答案：`{courseCode}-{yearRaw}-{termRaw}-{version}k.md`
- Word：同名 `.docx`

全部写在仓库根目录 `outputs/` 下。默认一次生成 A、B 两卷，若目标文件已存在则往后找空位，不覆盖旧版。

## 配置与数据流程

```text
data/topic-*.ts        题库（_config 提供专题顺序与名称）
        ↓
templates/examif.json  考试基本信息 + 组卷参数（scripts/exam-courses.ts）
        ↓
scripts/generate-exam.ts  按知识点权重抽题、填充模板、计算分值
        ↓
templates/exam-template.md 试卷模板（课程相关值用 {{占位符}}）
        ↓
outputs/*.md   →   scripts/generate-exam-docx.ts（pandoc + OOXML 改写）  →   outputs/*.docx
                          ↑ 读取 templates/export.json 与 latex-replace.json
```

### 核心脚本

| 脚本                                       | 作用                                                                     |
| ------------------------------------------ | ------------------------------------------------------------------------ |
| `scripts/generate-exam.ts`                | 组卷工厂：按知识点权重抽题、分值计算、模板填充、不覆盖旧版的落盘         |
| `scripts/generate-exam-ai-ml.ts` / `-ai-cv.ts` | 各课程入口，把组卷参数交给工厂；直接执行时跑一次 CLI（生成 A、B 卷）     |
| `scripts/exam-courses.ts`                 | 各课程的组卷参数（每专题填空题数、默认文件名）                           |
| `scripts/generate-exam-docx.ts`           | 读 `export.json` 与 `latex-replace.json`，经 pandoc 转 docx 后改写 OOXML |

### 模板与配置

| 路径                           | 作用                                                        |
| ------------------------------ | ----------------------------------------------------------- |
| `templates/exam-template.md`   | 试卷模板，课程相关取值写成 `{{占位符}}`                     |
| `templates/examif.json`        | 考试基本信息（上表）                                        |
| `templates/export.json`        | Word 导出的纸张、页边距与各段样式配置                       |
| `templates/export-schema.json` | `export.json` 的必填键校验骨架（值为 `null`，只校验键存在） |
| `templates/latex-replace.json` | 数学式的文本化替换规则                                      |

## 使用

```bash
# 生成 A、B 两卷（正文 + 答案），并触发 docx 导出
node scripts/generate-exam-ai-ml.ts
node scripts/generate-exam-ai-cv.ts

# 显式指定 examif.json 里的配置键
node scripts/generate-exam-ai-ml.ts machine-learning

# 只把已有的 Markdown 导出成 Word（跨平台同一条命令）
node scripts/generate-exam-docx.ts outputs/ai-ml-2025-2-B.md
```

docx 导出有两个前提，缺一个就只在 Word 那步失败（Markdown 仍会生成）：`pandoc` 在 PATH 里；已执行 `npm install` 装好构建期依赖 `@xmldom/xmldom` 与 `jszip`。

## 待开发

- [ ] 更多课程接入自动组卷（新增课程的步骤见 [开发文档](./development.md#新增一门课程智能体)）
- [ ] 优化题目知识点覆盖率算法
- [ ] 试卷编辑态预览（导出页已能预览生成的卷子，缺的是「改了模板立刻看到效果」）
