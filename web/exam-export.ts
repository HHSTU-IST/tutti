// 「导出试卷」的服务端能力：列候选 → 组卷 → 渲染可直接打印的 HTML。
//
// 三条刻意的设计约束：
// 1. 只出 Markdown + 自包含 HTML，不出 docx。仓库里那条 docx 链路（scripts/generate-exam-docx.ts）
//    要 spawn pandoc，Markdown 格式化还要 spawn rumdl，并且依赖 jszip / @xmldom/xmldom——
//    它们全是 devDependencies。单文件 exe 卖点是「拷走就能用」，把出卷绑到外部可执行文件上就破了这条承诺。
// 2. 题量与分值只取自 templates/examif.json 的 layout，不接受请求覆盖。否则任何人都能要一份
//    「单选 5000 道」的卷子把进程拖死；真要改题量应该改模板文件本身。
// 3. 卷面文本（课程名、试卷代码、适用对象）来自输入框，会被写进 Markdown 和 HTML，
//    所以统一走 sanitizeLabel；下载文件名也只由服务端用白名单字段拼接。
const banks = require("./banks.ts");
const { COURSES, createCourseGenerator } = require("../scripts/exam-courses.ts");
const { listExamTemplates } = require("../scripts/generate-exam.ts");

const MAX_COURSE_NAME = 40;
const MAX_PAPER_CODE = 32;
const MAX_TARGET = 60;

// 一份题库对应一个组卷工厂（工厂闭包里持有题库），建一次反复用。
const generatorCache = new Map();

// 参数不合法用它：路由按 status 直接回 400，不必逐条判断。
class ExamExportError extends Error {
  constructor(message) {
    super(message);
    this.name = "ExamExportError";
    this.status = 400;
  }
}

function generatorFor(courseCode) {
  if (!generatorCache.has(courseCode)) {
    generatorCache.set(courseCode, createCourseGenerator(courseCode));
  }
  return generatorCache.get(courseCode);
}

// 控制字符（换行、制表、退格等）会被原样写进卷面与文件名，直接把整份试卷的排版顶坏，
// 统一换成空格；用码点判断而不用 \x00 之类的正则转义，是为了让这段在任何编辑器里都可读。
function stripControlChars(text) {
  let out = "";
  for (const ch of text) {
    const code = ch.codePointAt(0);
    out += code < 32 || code === 127 ? " " : ch;
  }
  return out;
}

// 去掉控制字符、会破坏卷面结构的 Markdown 记号与 {{占位符}}，压缩空白并限长。
// 中文、字母、数字、括号和常用标点原样保留（如「2024级普本计算机科学与技术」）。
function sanitizeLabel(value, { max = MAX_TARGET, label = "字段" } = {}) {
  const text = stripControlChars(String(value == null ? "" : value))
    .replace(/[#*`<>|[\]]/g, "")
    .replace(/\{\{[^}]*\}\}/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (text.length > max) {
    throw new ExamExportError(
      `${label}过长（${text.length} 字，上限 ${max} 字）：${text.slice(0, 20)}…`,
    );
  }
  return text;
}

function courseTitle(courseCode) {
  const course = banks.catalog.find((item) => item.id === courseCode);
  return course ? course.title || course.id : courseCode;
}

// 年级是 targetMajor 的前缀（如「2024级普本计算机科学与技术」），换年级时保留后面的专业名。
function applyGrade(targetMajor, grade) {
  const major = String(targetMajor || "");
  if (!grade) return major;
  const match = major.match(/\d{4}级/);
  // 模板没写年份前缀时（新增课程很容易这么填）必须把专业名留着、把年级补在最前面。
  // 原来这里 suffix 取空串，卷面「适用对象」就只剩一个孤零零的「2026级」，专业名整段消失，
  // 而这既不报错也不明显——教师拿到的是抬头缺信息的正式试卷。
  if (!match) return `${grade}${major}`;
  return `${grade}${major.slice(match.index + match[0].length)}`;
}

function gradeFrom(targetMajor) {
  const match = String(targetMajor || "").match(/(\d{4})级/);
  return match ? Number(match[1]) : null;
}

// 年级候选 = 模板里真实出现过的 + 近五年的，倒序（老师多半在最新的几届里挑）。
function gradeCandidates(templates, nowYear) {
  const found = new Set();
  templates.forEach((item) => {
    const grade = gradeFrom(item.targetMajor);
    if (grade) found.add(grade);
  });
  for (let year = nowYear; year >= nowYear - 4; year -= 1) found.add(year);
  return [...found].sort((a, b) => Number(b) - Number(a)).map((year) => `${year}级`);
}

// GUI 的候选清单：课程 / 模板 / 年级 / 卷别。
// 只有同时「有题库」且「在 exam-courses 登记了组卷参数」的课程才可导出，
// 缺任何一样都在 courses 里不可见（templateKeys 为空），避免选了必报错的课。
function examCandidates({ now = new Date() } = {}) {
  const templates = listExamTemplates();

  const courses = banks.catalog
    .map((course) => ({
      id: course.id,
      title: course.title || course.id,
      questionTotal: course.questionTotal,
      templateKeys: templates
        .filter((item) => item.courseCode === course.id)
        .map((item) => item.key),
    }))
    .filter((course) => COURSES[course.id] && course.templateKeys.length);

  return {
    courses,
    templates: templates
      .filter((item) => courses.some((course) => course.id === item.courseCode))
      .map((item) => ({ ...item, courseTitle: courseTitle(item.courseCode) })),
    grades: gradeCandidates(templates, now.getFullYear()),
    versions: ["A", "B"],
  };
}

function normalizeYear(value, fallback) {
  if (value === undefined || value === null || String(value).trim() === "") return fallback;
  const year = Number(value);
  // 学年只收 2000–2099：文件名与抬头都会用它，超出范围基本是填错（202、20260）。
  if (!Number.isInteger(year) || year < 2000 || year > 2099) {
    throw new ExamExportError("学年非法，应为 2000–2099 的整数");
  }
  return year;
}

function normalizeTerm(value, fallback) {
  if (value === undefined || value === null || String(value).trim() === "") return fallback;
  const term = Number(value);
  if (term !== 1 && term !== 2) throw new ExamExportError("学期只能是 1 或 2");
  return term;
}

// 卷别与既有 CLI 保持同一套规则（只认 A/B）：非法值顶回去，不悄悄改成 A——
// 教师拿错卷别的卷子比拿不到卷子更难发现。
function normalizeVersion(value, fallback) {
  const raw = String(value == null ? "" : value)
    .trim()
    .toUpperCase();
  if (!raw) return fallback;
  if (raw !== "A" && raw !== "B")
    throw new ExamExportError(`未识别的卷别：${value}（只支持 A / B）`);
  return raw;
}

function normalizeGrade(value) {
  const raw = String(value == null ? "" : value).trim();
  if (!raw) return "";
  const match = raw.match(/(\d{4})/);
  if (!match) throw new ExamExportError(`年级无法识别：${raw}（形如「2024级」）`);
  const year = Number(match[1]);
  if (year < 2000 || year > 2099) throw new ExamExportError("年级超出合理范围");
  return `${year}级`;
}

// 目标题量 vs 实际题量的差异。题库本来就那么多题，缺题时按实际数出卷并说明，
// 而不是抛错——教师端最常见的情形正是「这门课的填空题只有 12 道」。
function collectWarnings(layout, counts) {
  const names = {
    single: "单项选择题",
    judge: "判断题",
    fill: "填空题",
    calc: "计算题",
    essay: "简答题",
  };
  const warnings = [];
  let total = 0;

  for (const type of Object.keys(names)) {
    const wanted = Number(layout[`${type}Count`]) || 0;
    const got = Number(counts[type]) || 0;
    total += got * (Number(layout[`${type}Score`]) || 0);

    if (wanted && !got) {
      warnings.push(`${names[type]}：题库里没有可用题目，该大题已整段省略`);
    } else if (got < wanted) {
      warnings.push(
        `${names[type]}：模板要求 ${wanted} 道，题库只够 ${got} 道，已按实际题数重新排号`,
      );
    }
  }

  if (total !== 100) {
    warnings.push(`全卷合计 ${total} 分，与常见的 100 分不符，请检查模板里的题量与分值`);
  }
  return warnings;
}

// 下载名只用服务端掌握的白名单字段拼，任何输入框内容都进不了文件名。
// 形态与 CLI 产物一致（generate-exam.ts 的 makePaperFileName）。
function buildFileBaseName({ courseCode, yearRaw, termRaw, version }) {
  const safeVersion = /^[A-Za-z]$/.test(String(version)) ? String(version).toUpperCase() : "A";
  // 课程码可含连字符与数字（408-al / ai-ml），只剥空白与符号，保留 [a-z0-9-]，
  // 与 CLI 侧 makePaperFileName 的 `${courseCode}-年-学期-卷别` 保持同一形态。
  return `${String(courseCode).replace(/[^a-z0-9-]/g, "")}-${Number(yearRaw)}-${Number(termRaw)}-${safeVersion}`;
}

/**
 * 按 GUI 提交的表单出一份卷。
 * @param {{courseCode: string, templateKey: string, courseName?: string, paperCode?: string,
 *          grade?: string, targetMajor?: string, yearRaw?: number|string, termRaw?: number|string,
 *          version?: string}} input
 * @returns {{baseName: string, markdown: string, answerMarkdown: string, html: string,
 *            counts: object, totalScore: number, warnings: string[], spec: object}}
 */
function buildExamPaper(input: any = {}) {
  const courseCode = String(input.courseCode || "")
    .trim()
    .toLowerCase();
  if (!COURSES[courseCode]) {
    const known = Object.keys(COURSES).join("、");
    throw new ExamExportError(`不支持导出的课程：${courseCode || "(未选择)"}（可选：${known}）`);
  }

  const templateKey = String(input.templateKey || "").trim();
  const templates = listExamTemplates();
  // 不传 templateKey 时，只有「该课程恰好一份模板」才敢替用户选定；一份课程有多份模板时
  // 必须显式选，否则会静默按 Object.keys 顺序出卷（年份/卷别都可能不是老师要的那份）。
  const courseTemplates = templates.filter((item) => item.courseCode === courseCode);
  const effectiveTemplateKey =
    templateKey || (courseTemplates.length === 1 ? courseTemplates[0].key : "");
  const template = templates.find((item) => item.key === effectiveTemplateKey);
  if (!template) {
    const known = courseTemplates.map((item) => item.key).join("、");
    throw new ExamExportError(
      `未找到试卷模板：${templateKey || "(未选择)"}（该课程可用：${known || "无"}）`,
    );
  }
  // 课程与模板必须自洽：选了「Python 课程」却带 machine-learning 模板，卷面抬头会写错课名，
  // 文件名却按课程码走，属于最容易被忽略的静默错卷。
  if (template.courseCode !== courseCode) {
    throw new ExamExportError(
      `模板「${effectiveTemplateKey}」属于 ${template.courseCode}，与所选课程「${courseCode}」不一致`,
    );
  }

  const generator = generatorFor(courseCode);
  // 传 effective 值而不是原始入参：上一行已经按「唯一模板自动选定」定过一份模板，
  // 这里若再让 loadExamSpec 走它自己的「按 courseCode 找第一条」兜底，两处解析规则
  // 就是两套——examif.json 里同一课程出现第二条记录时，卷面抬头与文件名会各说各话。
  const spec = generator.loadExamSpec(effectiveTemplateKey);

  spec.courseName =
    sanitizeLabel(input.courseName, { max: MAX_COURSE_NAME, label: "课程名称" }) || spec.courseName;
  spec.paperCode =
    sanitizeLabel(input.paperCode, { max: MAX_PAPER_CODE, label: "试卷代码" }) || spec.paperCode;

  const grade = normalizeGrade(input.grade);
  const targetMajor = sanitizeLabel(applyGrade(spec.targetMajor, grade), {
    max: MAX_TARGET,
    label: "适用对象",
  });
  if (!targetMajor) throw new ExamExportError("适用对象不能为空");
  spec.targetMajor = targetMajor;

  spec.yearRaw = normalizeYear(input.yearRaw, spec.yearRaw);
  spec.termRaw = normalizeTerm(input.termRaw, spec.termRaw);
  spec.versionRaw = normalizeVersion(input.version, spec.versionRaw);
  spec.paperVersion = spec.versionRaw;
  // 抬头里的「20XX-20XX学年第X学期」必须跟着改，否则改了年份卷面还是旧学年。
  spec.academicYear = generator.calculateAcademicYear(spec.yearRaw, spec.termRaw);
  spec.term = generator.calculateTermLabel(spec.termRaw);

  const { paper, answer, counts } = generator.makePaper(spec);
  const layout = spec.layout || {};
  const totalScore = ["single", "judge", "fill", "calc", "essay"].reduce(
    (sum, type) => sum + (Number(counts[type]) || 0) * (Number(layout[`${type}Score`]) || 0),
    0,
  );

  const baseName = buildFileBaseName({
    courseCode,
    yearRaw: spec.yearRaw,
    termRaw: spec.termRaw,
    version: spec.paperVersion,
  });

  return {
    baseName,
    markdown: paper,
    answerMarkdown: answer,
    html: renderPrintableHtml({
      paper,
      answer,
      title: `${spec.courseName}（${spec.paperVersion}卷）`,
    }),
    counts,
    totalScore,
    warnings: collectWarnings(layout, counts),
    spec: {
      courseCode,
      courseName: spec.courseName,
      paperCode: spec.paperCode,
      targetMajor: spec.targetMajor,
      academicYear: spec.academicYear,
      term: spec.term,
      paperVersion: spec.paperVersion,
      templateKey: effectiveTemplateKey,
    },
  };
}

// ---- 自包含打印 HTML ----
// 为什么不挂 Markdown 库、也不接 MathJax：产物要能在没网的机房电脑上直接双击打开并打印，
// 引 CDN 就等于「不出卷则已，一出卷先看有没有网」。这里只需要认 makePaper 实际会写出的
// 那几种行（标题 / 题干 / 选项 / 答案分组），够用且可控。

const HTML_ENTITIES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };

function escapeHtml(text) {
  return String(text).replace(/[&<>"]/g, (ch) => HTML_ENTITIES[ch]);
}

// 数学式的降级显示：把常见 LaTeX 命令换成人能直接读的字符。
// 不追求完备渲染，目标是「$O(n\log n)$」「$\sqrt{x+1}$」这种不至于印成反斜杠串。
const MATH_SYMBOLS = {
  alpha: "α",
  approx: "≈",
  beta: "β",
  cdots: "…",
  cdot: "·",
  cong: "≅",
  cup: "∪",
  cap: "∩",
  circ: "∘",
  delta: "δ",
  degree: "°",
  div: "÷",
  epsilon: "ε",
  equiv: "≡",
  exp: "exp",
  ge: "≥",
  geq: "≥",
  gt: "&gt;",
  in: "∈",
  infty: "∞",
  int: "∫",
  ln: "ln",
  log: "log",
  lambda: "λ",
  ldots: "…",
  le: "≤",
  leq: "≤",
  leftarrow: "←",
  lt: "&lt;",
  mapsto: "↦",
  max: "max",
  mid: "∣",
  min: "min",
  mp: "∓",
  mu: "μ",
  nabla: "∇",
  ne: "≠",
  neq: "≠",
  notin: "∉",
  oplus: "⊕",
  otimes: "⊗",
  pi: "π",
  pm: "±",
  partial: "∂",
  propto: "∝",
  rightarrow: "→",
  sigma: "σ",
  sim: "∼",
  star: "★",
  subset: "⊂",
  subseteq: "⊆",
  sum: "∑",
  theta: "θ",
  times: "×",
  to: "→",
  angle: "∠",
  perp: "⊥",
  Leftrightarrow: "↔",
  Rightarrow: "⇒",
};

function wrapMathPart(part) {
  const text = String(part).trim();
  return /[-+]/.test(text) ? `(${text})` : text;
}

function renderMathBody(source) {
  let text = source;
  // 先啃带花括号的复合命令，再处理裸符号，否则 \frac{a+1}{b} 会被后面的规则拆散。
  text = text.replace(
    /\\(?:frac|dfrac|tfrac)\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g,
    (all, numerator, denominator) => `${wrapMathPart(numerator)}/${wrapMathPart(denominator)}`,
  );
  text = text.replace(/\\sqrt\s*\{([^{}]*)\}/g, "√($1)");
  text = text.replace(/\\(?:text|mathrm|mathbf|mathit|operatorname)\s*\{([^{}]*)\}/g, "$1");
  text = text.replace(/\^\s*\{([^{}]*)\}/g, "<sup>$1</sup>");
  text = text.replace(/\^([0-9A-Za-z])/g, "<sup>$1</sup>");
  text = text.replace(/_\s*\{([^{}]*)\}/g, "<sub>$1</sub>");
  text = text.replace(/_([0-9A-Za-z])/g, "<sub>$1</sub>");
  text = text.replace(/\\([A-Za-z]+)/g, (all, command) => MATH_SYMBOLS[command] || command);
  text = text.replace(/\\,/g, " ");
  return text.replace(/[{}]/g, "");
}

function renderInline(text) {
  const escaped = escapeHtml(text);
  return escaped
    .replace(/\$\$([^$]+)\$\$/g, (all, body) => `<span class="m">${renderMathBody(body)}</span>`)
    .replace(/\$([^$\n]+)\$/g, (all, body) => `<span class="m">${renderMathBody(body)}</span>`);
}

function renderMarkdownBlock(block) {
  const trimmed = block.trim();
  if (!trimmed) return "";

  if (trimmed.startsWith("### ")) return `<h3>${renderInline(trimmed.slice(4))}</h3>`;
  if (trimmed.startsWith("## ")) return `<h2>${renderInline(trimmed.slice(3))}</h2>`;
  if (trimmed.startsWith("# ")) return `<h1>${renderInline(trimmed.slice(2))}</h1>`;

  // 题干与选项都是「顶格的短行」：题干挂 .q 做悬挂缩进，选项行跟着缩进对齐题号后的文字。
  const firstLine = trimmed.split("\n")[0];
  let className = "";
  if (/^\d+[.、]\s?/.test(firstLine)) className = "q";
  else if (/^\([A-Za-z]\)/.test(firstLine)) className = "opt";

  const html = trimmed.split("\n").map(renderInline).join("<br>");
  return className ? `<p class="${className}">${html}</p>` : `<p>${html}</p>`;
}

function renderMarkdownSections(markdown) {
  return String(markdown)
    .split(/\n{2,}/)
    .map(renderMarkdownBlock)
    .filter(Boolean)
    .join("\n");
}

const PRINT_CSS = [
  // 纸张与页边距对齐 docs/design.md 的 Word 格式要求（B5 JIS，上下 1 inch、右 2.5 cm、左 3.5 cm），
  // 这样教师直接打印 HTML 与走 pandoc 出的 Word 版分页感受一致。
  "@page { size: B5; margin: 25.4mm 25mm 25.4mm 35mm; }",
  "* { box-sizing: border-box; }",
  'body { margin: 0; background: #f2f3f5; color: #1f2328; font-family: "SimSun", "Songti SC", "Noto Serif CJK SC", serif; }',
  ".toolbar { position: sticky; top: 0; display: flex; justify-content: flex-end; gap: 8px; padding: 8px 16px; background: #f2f3f5; }",
  ".toolbar button { font: inherit; font-size: 14px; padding: 6px 14px; border: 1px solid #c8ccd4; border-radius: 6px; background: #fff; cursor: pointer; }",
  ".sheet { max-width: 182mm; margin: 0 auto 24px; padding: 25.4mm 25mm 25.4mm 35mm; background: #fff; box-shadow: 0 1px 6px rgba(0,0,0,.12); font-size: 12pt; line-height: 1.6; }",
  "h1 { margin: 0 0 6px; font-size: 16pt; text-align: center; letter-spacing: .5px; }",
  "h2 { margin: 18px 0 6px; font-size: 12pt; }",
  "h3 { margin: 12px 0 4px; font-size: 12pt; }",
  "p { margin: 5px 0; word-break: break-word; }",
  "p.q { padding-left: 2.4em; text-indent: -2.4em; }",
  "p.opt { padding-left: 2.4em; }",
  '.m { font-family: "Cambria Math", "Times New Roman", serif; }',
  ".m sup, .m sub { font-size: .72em; }",
  ".answer { page-break-before: always; margin-top: 24px; padding-top: 12px; border-top: 1px dashed #c8ccd4; }",
  "@media print { .toolbar { display: none; } .sheet { max-width: none; margin: 0; padding: 0; box-shadow: none; } }",
].join("\n");

function renderPrintableHtml({ paper, answer, title }) {
  const safeTitle = escapeHtml(String(title || "试卷"));
  return [
    "<!DOCTYPE html>",
    '<html lang="zh-CN">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${safeTitle}</title>`,
    `<style>\n${PRINT_CSS}\n</style>`,
    "</head>",
    "<body>",
    '<div class="toolbar"><button type="button" onclick="window.print()">打印 / 存为 PDF</button></div>',
    '<main class="sheet">',
    renderMarkdownSections(paper),
    `<section class="answer">\n${renderMarkdownSections(answer)}\n</section>`,
    "</main>",
    "</body>",
    "</html>",
    "",
  ].join("\n");
}

module.exports = {
  ExamExportError,
  applyGrade,
  buildExamPaper,
  buildFileBaseName,
  examCandidates,
  gradeCandidates,
  renderMarkdownSections,
  renderPrintableHtml,
  sanitizeLabel,
};
