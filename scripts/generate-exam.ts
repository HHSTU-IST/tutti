const fs = require("fs");
const path = require("path");
// Resolved at call time so callers (and tests) can stub child_process.spawnSync.
const childProcess = require("child_process");
const { deriveTopicOrder } = require("../web/lib/catalog.ts");
const packaged = require("../web/lib/packaged.ts");
// Template is shared by every course: course-specific values are {{placeholders}}.
const templatePath = path.join(__dirname, "../templates/exam-template.md");
const examifPath = path.join(__dirname, "../templates/examif.json");
const docxScriptPath = path.join(__dirname, "generate-exam-docx.ts");
// docx 导出由 Node 版脚本完成，使用当前 Node 解释器执行，不再依赖 Python/.venv。

// 单文件版（Node SEA）里没有 templates/ 目录可读：这两份配置在构建期被打成快照资产，
// key 与 scripts/build-sea.ts 的 ASSET_KEYS 必须一致。以前 examif 是在模块加载时
// 直接 readFileSync 的——exe 里 require 到这一行就整条链路崩，且只在成品上复现。
const TEMPLATE_ASSET_KEY = "templates/exam-template.md";
const EXAMIF_ASSET_KEY = "templates/examif.json";

function readTemplateSource(assetKey, filePath, label) {
  if (packaged.PACKAGED) {
    const text = packaged.readAssetString(assetKey);
    if (!text) {
      throw new Error(
        `单文件版缺少${label}资产「${assetKey}」，请用当前的 scripts/build-sea.ts 重新打包。`,
      );
    }
    return text;
  }

  if (!fs.existsSync(filePath)) {
    throw new Error(`未找到${label}：${filePath}`);
  }
  return fs.readFileSync(filePath, "utf8");
}

let templateCache = null;

function getTemplate() {
  if (templateCache !== null) return templateCache;

  const text = readTemplateSource(
    TEMPLATE_ASSET_KEY,
    templatePath,
    "试卷模板 templates/exam-template.md",
  );
  if (!text.includes("{{singleQuestions}}")) {
    // 占位符被误删时宁可在这里停住：否则模板会原样导出，卷面上留下 {{...}} 却 exit 0。
    throw new Error("试卷模板缺少 {{singleQuestions}} 占位符，无法填充试题内容。");
  }

  templateCache = text;
  return templateCache;
}

let examifCache = null;

function loadExamif() {
  if (examifCache !== null) return examifCache;

  const raw = readTemplateSource(EXAMIF_ASSET_KEY, examifPath, "考试配置 templates/examif.json");
  let parsed = null;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(`考试配置不是合法 JSON：${error.message}`);
  }

  if (
    !parsed ||
    typeof parsed !== "object" ||
    Array.isArray(parsed) ||
    !Object.keys(parsed).length
  ) {
    throw new Error(`未读取到考试配置：${examifPath}`);
  }

  examifCache = parsed;
  return examifCache;
}

// 给 GUI 列模板用：只回「能安全填进模板」的字段，按 courseCode 归组。
function listExamTemplates() {
  const entries = Object.entries(loadExamif());

  return entries.map(([key, record]: [string, any]) => ({
    key,
    courseCode: String(record.courseCode || "").toLowerCase(),
    courseName: record.courseName || "",
    yearRaw: Number(record.yearRaw) || null,
    termRaw: Number(record.termRaw) || null,
    versionRaw: record.versionRaw || "A",
    paperCode: record.paperCode || "",
    targetMajor: record.targetMajor || "",
    layout: record.layout || {},
  }));
}

const CN_ORDINALS = ["一", "二", "三", "四", "五", "六", "七", "八", "九", "十", "十一", "十二"];

function cnOrdinal(index) {
  return CN_ORDINALS[index - 1] || String(index);
}

const NUMBERED_SECTION_RE = /^##\s*[一二三四五六七八九十]+、/;

// 收缩空题型段：模板里的五大题是写死的，某门课没有计算题 / 简答题（al、py 就是）时会留下
// 「## 四、计算题（每小题15分，共0分）」顶着一段空白，卷面直接废掉。这里整段丢弃，
// 并把剩下的中文序号重排成连续的一、二、三……
// 各段都有内容时输出逐字符不变（连空格都不重排），ml/cv 的既有回归据此钉死。
function compactQuestionSections(text) {
  const lines = String(text).split("\n");
  const blocks = [];
  let current = { heading: null, body: [] };

  for (const line of lines) {
    if (line.startsWith("## ")) {
      blocks.push(current);
      current = { heading: line, body: [] };
    } else {
      current.body.push(line);
    }
  }
  blocks.push(current);

  let ordinal = 0;
  const kept = [];

  for (const block of blocks) {
    const heading = block.heading;
    const numbered = Boolean(heading) && NUMBERED_SECTION_RE.test(heading);
    const hasBody = block.body.some((line) => line.trim() !== "");

    if (numbered && !hasBody) continue; // 空的大题段整段丢弃
    if (numbered) {
      ordinal += 1;
      const fixed = heading.replace(NUMBERED_SECTION_RE, `## ${cnOrdinal(ordinal)}、`);
      kept.push(fixed); // 序号本来就正确时 fixed 与 heading 完全相同
    } else if (heading) {
      kept.push(heading); // 「## 注意事项」这类无序号段落原样保留
    }
    kept.push(...block.body);
  }

  return kept.join("\n");
}

const DEFAULT_EXAM_LAYOUT = {
  school: "黄河科技学院",
  singleCount: 20,
  judgeCount: 10,
  fillCount: 10,
  calcCount: 2,
  essayCount: 3,
  singleScore: 1,
  judgeScore: 1,
  fillScore: 1,
  calcScore: 15,
  essayScore: 10,
};

// examif.json 是手写的，而 layout 直接决定卷面题量与分值。四种写错法实测都是 exit 0：
// 键名拼错（singleCont）→ 覆盖被 Object.assign 原样带过，生效的仍是默认 20 道；
// 分值写成汉字 → sectionTotal 得 NaN，卷面上「每题 X 分」整段消失；
// 题量写成负数 → padToCount 反向截断（-5 抽出 3 道）；写成小数 → 悄悄少抽一道。
// 教师拿到的是抬头正确、内容错的正式试卷，比开不出卷难发现得多，所以在这里硬校验。
const LAYOUT_TYPES = ["single", "judge", "fill", "calc", "essay"];
const LAYOUT_MAX = 200;

function normalizeLayout(rawLayout, key) {
  const layout = Object.assign({}, DEFAULT_EXAM_LAYOUT, rawLayout || {});

  for (const name of Object.keys(layout)) {
    const known =
      name === "school" ||
      LAYOUT_TYPES.some((type) => name === `${type}Count` || name === `${type}Score`);
    if (!known) {
      throw new Error(
        `考试配置 ${key} 的 layout 里有不认识的键：${name}。` +
          ` 可用的键是 school 与 ${LAYOUT_TYPES.map((type) => `${type}Count/${type}Score`).join("、")}。`,
      );
    }
  }

  for (const type of LAYOUT_TYPES) {
    for (const suffix of ["Count", "Score"]) {
      const name = `${type}${suffix}`;
      const min = suffix === "Score" ? 1 : 0;
      const value = Number(layout[name]);
      if (!Number.isInteger(value) || value < min || value > LAYOUT_MAX) {
        throw new Error(
          `考试配置 ${key} 的 layout.${name} 应为 ${min}–${LAYOUT_MAX} 的整数，` +
            ` 实际是 ${JSON.stringify(layout[name])}。`,
        );
      }
      layout[name] = value;
    }
  }

  return layout;
}

function createExamGenerator({ bank, engine, courseCode, fillPerTopic, defaultFileName }) {
  // 传错参数时在入口处说清楚，而不是等到解构 engine 时才抛「Cannot destructure property」。
  if (!bank || !engine || !courseCode) {
    throw new Error(
      `createExamGenerator 需要 { bank, engine, courseCode }，实际收到 ` +
        `bank=${Boolean(bank)} / engine=${Boolean(engine)} / courseCode=${JSON.stringify(courseCode)}。` +
        ` 按课程出卷请走 scripts/exam-courses.ts 的 createCourseGenerator。`,
    );
  }

  const { getQuestions, pickRandomMany, normalizeQuestion, getQuestionText } = engine;
  const config = bank._config || {};
  // 专题顺序与专题名取自题库 _config，与小程序端、网页端构建脚本同源（deriveTopicOrder 单点定义）。
  const topicOrder = deriveTopicOrder(bank);
  const topicNames = config.topicNameMap || {};

  function fillTemplate(text, values) {
    return Object.keys(values).reduce((result, key) => {
      const value = values[key];

      if (value === undefined || value === null) {
        throw new Error(
          `试卷模板占位符 {{${key}}} 没有取值，请检查 templates/examif.json 中的配置。`,
        );
      }

      // 使用函数式 replacement：字符串形式的替换值会把题干里的 $& / $1 / $$ / $` 当成替换模式，
      // 导致含 LaTeX 的题干被静默改写。
      return result.replaceAll(`{{${key}}}`, () => String(value));
    }, text);
  }

  function uniqueByQuestion(list) {
    const seen = new Set();
    return list.filter((item) => {
      const key = item.question;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function collectTopicQuestions(type, perTopicCount) {
    const result = [];
    topicOrder.forEach((topic) => {
      result.push(...pickRandomMany(getQuestions(bank, topic, type), perTopicCount));
    });
    return result;
  }

  function collectAllQuestions(type) {
    return topicOrder.flatMap((topic) => getQuestions(bank, topic, type));
  }

  function padToCount(current, allQuestions, targetCount) {
    if (current.length >= targetCount) return current.slice(0, targetCount);

    const existing = new Set(current.map((item) => item.question));
    const paddingPool = allQuestions.filter((item) => !existing.has(item.question));
    return current.concat(pickRandomMany(paddingPool, targetCount - current.length));
  }

  function calculateAcademicYear(yearRaw, termRaw) {
    const academicYearStart = termRaw % 2 === 1 ? yearRaw - 1 : yearRaw;
    return `${academicYearStart}-${academicYearStart + 1}`;
  }

  function calculateTermLabel(termRaw) {
    return termRaw % 2 === 0 ? "第二" : "第一";
  }

  function normalizeVersionRaw(versionRaw) {
    const version = versionRaw.toUpperCase();
    if (version !== "A" && version !== "B") {
      throw new Error(`未识别的卷别：${versionRaw}`);
    }
    return version;
  }

  function loadExamSpec(inputArg) {
    const examif = loadExamif();
    const entries = Object.entries(examif);
    if (!entries.length) {
      throw new Error(`未读取到考试配置：${examifPath}`);
    }

    let key = inputArg && !inputArg.endsWith(".md") ? inputArg : "";
    let record: any = key ? examif[key] : null;

    if (!record) {
      const matchedEntry = entries.find(
        ([, value]) => value && (value as any).courseCode === courseCode,
      );
      if (!matchedEntry) {
        // 以前这里会退回 entries[0][1]——一旦 examif.json 里漏了本课程的记录，就会拿别的
        // 课程（courseName/yearRaw/termRaw/school 全都不是本课的）去出卷，产物看上去文件名对、
        // 内容全错，还是 exit 0。审计 N20 的"静默走偏"典型；改成显式抛错并列出手上现有哪些键。
        const availableKeys = entries.map(([k]) => k).join("、");
        throw new Error(
          `templates/examif.json 里没找到课程代码为 "${courseCode}" 的记录（现有键：${availableKeys}）。` +
            ` 请补一条 courseCode=${courseCode} 的记录再重跑，或直接指定要用的 examif 键名。`,
        );
      }
      record = matchedEntry[1];
      key = matchedEntry[0];
    }

    const actualCourseCode = String(record.courseCode || "").toLowerCase();
    const courseName = record.courseName;
    const yearRaw = Number(record.yearRaw);
    const termRaw = Number(record.termRaw);
    const versionRaw = normalizeVersionRaw(String(record.versionRaw || "A"));

    if (!actualCourseCode || !courseName) {
      throw new Error(`考试配置缺少 courseCode/courseName：${key}`);
    }

    if (!Number.isFinite(yearRaw) || !Number.isFinite(termRaw)) {
      throw new Error(`考试配置中的 yearRaw/termRaw 非法：${key}`);
    }

    return {
      key,
      courseCode: actualCourseCode,
      yearRaw,
      termRaw,
      versionRaw,
      paperVersion: versionRaw,
      courseName,
      paperCode: record.paperCode || (DEFAULT_EXAM_LAYOUT as any).paperCode,
      targetMajor: record.targetMajor || (DEFAULT_EXAM_LAYOUT as any).targetMajor,
      // 组卷参数允许按课程覆盖（如 cv 把客观题压到 30 分），未写的字段沿用默认值。
      layout: normalizeLayout(record.layout, key),
      academicYear: calculateAcademicYear(yearRaw, termRaw),
      term: calculateTermLabel(termRaw),
    };
  }

  function makePaperFileName(spec, version) {
    return `${spec.courseCode}-${spec.yearRaw}-${spec.termRaw}-${version}`;
  }

  // lstatSync-based vacancy check：fs.existsSync 会把 ENOENT 之外的错误（EACCES/ELOOP/坏 symlink）
  // 也吞成 false——审计 N14：权限一坏，resolveOutputPaths 就误报「这个序号还空着」，
  // 下一步 writeFormattedMarkdown 直接把上一版试卷盖掉，「不覆盖旧版」这条承诺就漏了。
  // 只有 ENOENT 才算真空位；其他错误说明磁盘状态读不懂，硬失败让运维去修权限。
  function isPathVacant(target) {
    try {
      fs.lstatSync(target);
      return false;
    } catch (error) {
      if (error && error.code === "ENOENT") return true;
      throw error;
    }
  }

  // 生成物不覆盖此前的版本：先试干净的原名，只要「试卷 .md」或「答案卷 .md」任一已存在，
  // 就在 baseName 后追加 _1、_2… 直到两者都还没被占用为止——试卷与答案卷共用同一无冲突序号，
  // 保持配对（否则 ml-2025-2-A.md 与 ml-2025-2-Ak.md 会错开到不同序号）。
  function resolveOutputPaths(baseName, dir = path.join(__dirname, "../outputs"), maxTries = 1000) {
    for (let i = 0; i < maxTries; i += 1) {
      const candidate = i === 0 ? baseName : `${baseName}_${i}`;
      const outPaper = path.join(dir, `${candidate}.md`);
      const outAnswer = path.join(dir, `${candidate}k.md`);
      if (isPathVacant(outPaper) && isPathVacant(outAnswer)) {
        return { resolvedBase: candidate, outPaper, outAnswer };
      }
    }
    throw new Error(`outputs 里 ${baseName} 系列的可用序号已用尽`);
  }

  function ensureLatexBlankLines(text) {
    // For every non-empty line that contains a LaTeX formula ($...$ or $$...$$),
    // ensure it is followed by a blank line so the formula is visually separated
    // from the next line of content.
    const lines = text.split("\n");
    const result = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      result.push(line);
      const isLaTeXLine = line.includes("$");
      const nextLine = lines[i + 1];
      const hasNextBlank = nextLine === undefined || nextLine.trim() === "";
      if (isLaTeXLine && !hasNextBlank) {
        result.push("");
      }
    }
    return result.join("\n");
  }

  // rumdl 支持 "-" 从 stdin 读取：格式化后的正文输出到 stdout，诊断信息输出到 stderr。
  // 因此排版可以完全在内存中完成，每个产物只落盘一次（原实现是「写原文 -> rumdl 就地改 -> 读回 -> 再写」，
  // 同一文件被写两次，且第二次写覆盖第一次）。
  function formatMarkdownText(text, label) {
    const rumdlBin = process.env.RUMDL || "rumdl";
    const result = childProcess.spawnSync(rumdlBin, ["format", "-"], {
      input: text,
      encoding: "utf8",
      stdio: "pipe",
    });

    if (result.error || result.status !== 0) {
      const stderr = (result.stderr || "").trim();
      const stdout = (result.stdout || "").trim();
      throw new Error(
        `Markdown格式化失败：${label}\n${stderr || stdout || result.error?.message || "unknown error"}`,
      );
    }

    const formatted = typeof result.stdout === "string" ? result.stdout : "";
    if (!formatted.trim()) {
      throw new Error(
        `Markdown格式化未返回内容：${label}。请确认 rumdl 版本支持 \`rumdl fmt -\` 读取标准输入。`,
      );
    }

    // Apply LaTeX blank-line spacing after rumdl so it survives formatting.
    const spaced = ensureLatexBlankLines(formatted);

    const diagnostics = (result.stderr || "").trim();
    if (diagnostics) console.log(diagnostics);

    return spaced;
  }

  function writeFormattedMarkdown(mdPath, content) {
    fs.writeFileSync(mdPath, formatMarkdownText(content, mdPath));
  }

  function generateDocx(mdPath) {
    const nodeBin = process.execPath;
    const result = childProcess.spawnSync(nodeBin, [docxScriptPath, mdPath], {
      encoding: "utf8",
      stdio: "pipe",
    });

    if (result.status !== 0) {
      const stderr = (result.stderr || "").trim();
      const stdout = (result.stdout || "").trim();
      // 解释器起不来时 status 为 null 且两路输出皆空，线索在 result.error。
      const launchError = result.error ? `${result.error.message}（解释器：${nodeBin}）` : "";
      const details = launchError || stderr || stdout || `未知失败（退出码 ${result.status}）`;
      throw new Error(`DOCX转换失败（解释器：${nodeBin}）：${mdPath}\n${details}`);
    }

    const output = (result.stdout || "").trim();
    if (output) console.log(output);
  }

  function renderSingle(question, index) {
    return `${index}. ${getQuestionText(question, "single")}\n\n${question.options.map((option) => `(${option.value})${option.text}`).join(" ")}\n`;
  }

  function renderJudge(question, index) {
    return `${index}. ${getQuestionText(question, "judge")}( )`;
  }

  function renderFill(question, index) {
    return `${index}. ${getQuestionText(question, "fill")}`;
  }

  function renderCalc(question, index) {
    return `${index}. ${question.question}`;
  }

  function ensureSentenceEnding(text) {
    return /[。！？!?；;]$/.test(text) ? text : `${text}。`;
  }

  function renderEssay(question, index) {
    return `${index}. ${ensureSentenceEnding(question.question)}`;
  }

  function joinGrouped(items, perLine) {
    const lines = [];
    for (let i = 0; i < items.length; i += perLine) {
      lines.push(items.slice(i, i + perLine).join(" "));
    }
    return lines.join("\n");
  }

  function sectionTotal(count, score) {
    return count * score;
  }

  function makePaper(spec) {
    // 组卷参数按课程取：examif.json 里的 layout 覆盖默认值，没写的字段沿用 DEFAULT_EXAM_LAYOUT。
    const layout = spec.layout || DEFAULT_EXAM_LAYOUT;
    const questionSets = ["single", "judge", "fill"].map((type) =>
      padToCount(
        uniqueByQuestion(collectTopicQuestions(type, type === "fill" ? fillPerTopic : 1)),
        uniqueByQuestion(collectAllQuestions(type)),
        layout[`${type}Count`],
      ),
    );
    const [singleRaw, judgeRaw, fillRaw] = questionSets;
    const single = singleRaw.map((question) =>
      normalizeQuestion(
        question,
        "single",
        topicNames[question.topic || ""] || "",
        question.topic || "",
      ),
    );
    const judge = judgeRaw.map((question) =>
      normalizeQuestion(
        question,
        "judge",
        topicNames[question.topic || ""] || "",
        question.topic || "",
      ),
    );
    const fill = fillRaw.map((question) =>
      normalizeQuestion(
        question,
        "fill",
        topicNames[question.topic || ""] || "",
        question.topic || "",
      ),
    );
    const calcQuestions = pickRandomMany(bank.calcQuestions || [], layout.calcCount);
    const essayQuestions = pickRandomMany(bank.combined || [], layout.essayCount);

    // 题号与分值一律按**实际抽到的题数**推：题库某一类题不够（或压根没有，如 al/py 没有计算题）时，
    // 按 layout 的目标数排号会留下空档——第 4 大题 0 道题却占 2 个号，简答题从 43 开始、
    // 卷面总分也凑不回 100。
    const singleStart = 1;
    const judgeStart = singleStart + single.length;
    const fillStart = judgeStart + judge.length;
    const calcStart = fillStart + fill.length;
    const essayStart = calcStart + calcQuestions.length;
    const singleBlock = single
      .map((question, index) => renderSingle(question, index + singleStart))
      .join("\n");
    const judgeBlock = judge
      .map((question, index) => renderJudge(question, index + judgeStart))
      .join("\n");
    const fillBlock = fill
      .map((question, index) => renderFill(question, index + fillStart))
      .join("\n");
    const calcBlock = calcQuestions
      .map((question, index) => renderCalc(question, index + calcStart))
      .join("\n\n");
    const essayBlock = essayQuestions
      .map((question, index) => renderEssay(question, index + essayStart))
      .join("\n\n");

    const filledPaper = fillTemplate(getTemplate(), {
      school: layout.school,
      academicYear: spec.academicYear,
      term: spec.term,
      courseName: spec.courseName,
      paperVersion: spec.paperVersion,
      paperCode: spec.paperCode,
      targetMajor: spec.targetMajor,
      // 各题型的单题分值与总分由「实际题量 × 分值」派生，试题页与答案页两处同源，不再写死。
      singleScore: layout.singleScore,
      singleTotal: sectionTotal(single.length, layout.singleScore),
      judgeScore: layout.judgeScore,
      judgeTotal: sectionTotal(judge.length, layout.judgeScore),
      fillScore: layout.fillScore,
      fillTotal: sectionTotal(fill.length, layout.fillScore),
      calcScore: layout.calcScore,
      calcTotal: sectionTotal(calcQuestions.length, layout.calcScore),
      essayScore: layout.essayScore,
      essayTotal: sectionTotal(essayQuestions.length, layout.essayScore),
      singleQuestions: singleBlock,
      judgeQuestions: judgeBlock,
      fillQuestions: fillBlock,
      calcQuestions: calcBlock,
      essayQuestions: essayBlock,
    });

    const paper = compactQuestionSections(filledPaper);

    const answerSections = [
      {
        title: "单项选择题",
        score: layout.singleScore,
        total: sectionTotal(single.length, layout.singleScore),
        body: joinGrouped(
          single.map((q, i) => `${i + singleStart}. ${q.correctAnswer}`),
          5,
        ),
      },
      {
        title: "判断题",
        score: layout.judgeScore,
        total: sectionTotal(judge.length, layout.judgeScore),
        body: joinGrouped(
          judge.map((q, i) => `${i + judgeStart}. ${q.correctAnswer === "A" ? "T" : "F"}`),
          5,
        ),
      },
      {
        title: "填空题",
        score: layout.fillScore,
        total: sectionTotal(fill.length, layout.fillScore),
        body: joinGrouped(
          fill.map((q, i) => `${i + fillStart}. ${q.correctAnswer}`),
          5,
        ),
      },
      {
        title: "计算题",
        score: layout.calcScore,
        total: sectionTotal(calcQuestions.length, layout.calcScore),
        body: calcQuestions
          .map((q, i) => `### ${i + calcStart}. ${q.prompt || "计算题"}\n\n${q.answer}`)
          .join("\n\n"),
      },
      {
        title: "简答题",
        score: layout.essayScore,
        total: sectionTotal(essayQuestions.length, layout.essayScore),
        body: essayQuestions
          .map((q, i) => `### ${i + essayStart}. ${q.prompt || "简答题"}\n\n${q.answer}`)
          .join("\n\n"),
      },
    ].filter((section) => String(section.body || "").trim());

    const answerLines = answerSections.flatMap((section, index) => [
      `## ${cnOrdinal(index + 1)}、${section.title}（每小题${section.score}分，共${section.total}分）`,
      ``,
      section.body,
      ``,
    ]);
    answerLines.pop();

    const answer = [
      `# ${layout.school}${spec.academicYear}学年${spec.term}学期期末考试`,
      ``,
      `《${spec.courseName}》试题（${spec.paperVersion}卷）参考答案`,
      ``,
      ...answerLines,
    ].join("\n");

    return {
      paper,
      answer,
      counts: {
        single: single.length,
        judge: judge.length,
        fill: fill.length,
        calc: calcQuestions.length,
        essay: essayQuestions.length,
      },
    };
  }

  function getTitlePreview(text) {
    return text
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(0, 2)
      .join(" ");
  }

  function buildManifestEntry({ spec, version, outPaper, outAnswer, paper, answer, counts }) {
    return {
      version,
      courseCode: spec.courseCode,
      courseName: spec.courseName,
      paperCode: spec.paperCode,
      academicYear: spec.academicYear,
      term: spec.term,
      targetMajor: spec.targetMajor,
      outPaper,
      outAnswer,
      paperTitle: getTitlePreview(paper),
      answerTitle: getTitlePreview(answer),
      paperLength: paper.length,
      answerLength: answer.length,
      paperBytes: Buffer.byteLength(paper, "utf8"),
      answerBytes: Buffer.byteLength(answer, "utf8"),
      counts,
    };
  }

  function publishGeneratedArtifacts({ manifestEntry, paper, answer }) {
    fs.mkdirSync(path.dirname(manifestEntry.outPaper), { recursive: true });
    writeFormattedMarkdown(manifestEntry.outPaper, paper);
    writeFormattedMarkdown(manifestEntry.outAnswer, answer);
    console.log(manifestEntry.outPaper);
    console.log(manifestEntry.outAnswer);
    generateDocx(manifestEntry.outPaper);
    return manifestEntry;
  }

  function buildVersionArtifacts({ spec, version }) {
    const currentSpec = Object.assign({}, spec, { paperVersion: version, versionRaw: version });
    const { paper, answer, counts } = makePaper(currentSpec);
    const baseName = makePaperFileName(currentSpec, version);
    const { outPaper, outAnswer } = resolveOutputPaths(baseName);

    return {
      manifestEntry: buildManifestEntry({
        spec: currentSpec,
        version,
        outPaper,
        outAnswer,
        paper,
        answer,
        counts,
      }),
      paper,
      answer,
    };
  }

  function runCli(fileName = process.argv[2] || defaultFileName, versions = ["A", "B"]) {
    const spec = loadExamSpec(fileName);
    return versions.map((version) => {
      const { manifestEntry, paper, answer } = buildVersionArtifacts({ spec, version });
      return publishGeneratedArtifacts({ manifestEntry, paper, answer });
    });
  }

  return {
    buildManifestEntry,
    buildVersionArtifacts,
    calculateAcademicYear,
    calculateTermLabel,
    fillTemplate,
    formatMarkdownText,
    loadExamSpec,
    makePaper,
    makePaperFileName,
    publishGeneratedArtifacts,
    resolveOutputPaths,
    runCli,
  };
}

module.exports = {
  DEFAULT_EXAM_LAYOUT,
  compactQuestionSections,
  createExamGenerator,
  listExamTemplates,
  normalizeLayout,
};
