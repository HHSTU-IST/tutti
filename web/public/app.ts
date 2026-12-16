const el = (id) => document.getElementById(id);

const TYPE_LABELS = {
  all: "全部",
  single: "单选",
  judge: "判断",
  fill: "填空",
};

const VIEWS = [
  "login-view",
  "courses-view",
  "topics-view",
  "quiz-view",
  "summary-view",
  "export-view",
];

const dateTimeFormatter = new Intl.DateTimeFormat("zh-CN", {
  dateStyle: "medium",
  timeStyle: "short",
});

const state = {
  user: null,
  rules: null,
  course: null,
  topics: [],
  topicKey: null,
  count: 10,
  type: "all",
  questions: [],
  index: 0,
  correct: 0,
  view: "login-view",
  // 请求进行中标记：挡住判题的重复提交。
  answering: false,
  // 上传规则被改过但还没保存，离开前要确认。
  rulesDirty: false,
  // 导出试卷：候选（课程/模板/年级）、最近一次生成的内容、预览用的 blob 地址。
  export: {
    options: null,
    files: null,
    course: "",
    frameUrl: "",
  },
};

async function api(path: string, options: any = {}) {
  const response = await fetch(path, {
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    ...options,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    const error = new Error((data && data.error) || `请求失败（${response.status}）`);
    error.status = response.status;
    throw error;
  }

  return data;
}

// 请求期间把按钮置灰并换文案，避免连点重复提交。
function setBusy(button, busyText) {
  const label = button.textContent;
  button.disabled = true;
  button.textContent = busyText;
  return () => {
    button.disabled = false;
    button.textContent = label;
  };
}

async function withBusy(button, busyText, task) {
  const restore = setBusy(button, busyText);
  try {
    return await task();
  } finally {
    restore();
  }
}

// 统一的异步反馈：错误常驻，成功几秒后自动收起。
function flash(target, text, kind = "error") {
  clearTimeout(target.hideTimer);
  target.className = kind === "ok" ? "ok-text" : "error";
  target.textContent = text;
  target.hidden = false;

  if (kind === "ok") {
    target.hideTimer = setTimeout(() => {
      target.hidden = true;
    }, 4000);
  }
}

// 视图、课程、专题、题量、题型都写进查询参数：可刷新、可深链、可后退。
function buildUrl(viewId) {
  const params = new URLSearchParams();
  if (viewId !== "login-view") {
    params.set("view", viewId.replace("-view", ""));
    if (state.course && (viewId === "topics-view" || viewId === "quiz-view")) {
      params.set("course", state.course.id);
      params.set("count", String(state.count));
      params.set("type", state.type);
      if (viewId === "quiz-view" && state.topicKey) params.set("topic", state.topicKey);
    }
    // 导出页只记选了哪门课：刷新后还能接着导出，但不把卷面文本塞进地址栏。
    if (viewId === "export-view" && state.export.course) {
      params.set("course", state.export.course);
    }
  }

  const query = params.toString();
  return query ? `${location.pathname}?${query}` : location.pathname;
}

function show(viewId: string, options: any = {}) {
  state.view = viewId;
  VIEWS.forEach((id) => {
    el(id).hidden = id !== viewId;
  });

  if (options.fromHistory) return;

  const url = buildUrl(viewId);
  if (options.replace) history.replaceState({ view: viewId }, "", url);
  else history.pushState({ view: viewId }, "", url);
}

// 题量/题型这类就地改动用 replaceState，不往历史里塞记录。
function syncUrl() {
  if (!state.user || state.view === "login-view") return;
  history.replaceState({ view: state.view }, "", buildUrl(state.view));
}

function quizInProgress() {
  return state.view === "quiz-view" && state.index < state.questions.length;
}

function confirmLeaveRules() {
  if (!state.rulesDirty) return true;
  return window.confirm("上传规则还没保存，确定离开吗？");
}

function confirmLeaveQuiz() {
  if (!quizInProgress()) return true;
  return window.confirm("本次练习还没做完，确定返回吗？");
}

// chip 只在首次构建，之后只改选中态：整组重建会把键盘焦点丢掉。
function syncChipGroup(container, entries, activeValue, onSelect) {
  if (container.children.length !== entries.length) {
    container.replaceChildren(
      ...entries.map((entry) => {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "chip";
        chip.dataset.value = entry.value;
        chip.textContent = entry.label;
        chip.addEventListener("click", () => onSelect(chip.dataset.value));
        return chip;
      }),
    );
  }

  Array.from(container.children).forEach((chip: any) => {
    const active = chip.dataset.value === activeValue;
    chip.classList.toggle("active", active);
    chip.setAttribute("aria-pressed", String(active));
  });
}

function renderChips() {
  syncChipGroup(
    el("count-chips"),
    [10, 20, 30].map((count) => ({ value: String(count), label: `${count} 题` })),
    String(state.count),
    (value) => {
      state.count = Number(value);
      renderChips();
      syncUrl();
    },
  );

  syncChipGroup(
    el("type-chips"),
    Object.keys(TYPE_LABELS).map((key) => ({ value: key, label: TYPE_LABELS[key] })),
    state.type,
    (value) => {
      state.type = value;
      renderChips();
      syncUrl();
    },
  );
}

function renderCourses(courses) {
  const hint = state.user.isAdmin
    ? "管理员账号：全部题库已解锁。"
    : `已开通 ${courses.filter((course) => course.unlocked).length} / ${courses.length} 个题库，未开通的题库不可进入。`;
  el("courses-hint").textContent = hint;

  el("course-grid").replaceChildren(
    ...courses.map((course) => {
      const card = document.createElement("button");
      card.type = "button";
      card.className = `course-card${course.unlocked ? "" : " locked"}`;

      const title = document.createElement("div");
      title.className = "card-title";
      title.textContent = course.title;

      const meta = document.createElement("div");
      meta.className = "card-meta";
      meta.textContent = `${course.topicCount} 个专题 · ${course.questionTotal} 道题`;

      card.append(title, meta);

      const badge = document.createElement("div");
      badge.className = `tag ${course.unlocked ? "tag-soft" : "tag-locked"}`;
      badge.style.marginTop = "10px";
      badge.textContent = course.unlocked ? "进入练习" : "未开通";
      card.append(badge);

      if (course.unlocked) {
        card.addEventListener("click", () => openCourse(course.id));
      } else {
        // 用 aria-disabled 而不是 disabled：disabled 的按钮不会触发 click，
        // 「尚未开通」的提示就永远出不来。
        card.setAttribute("aria-disabled", "true");
        card.addEventListener("click", () => {
          flash(el("courses-msg"), `「${course.title}」尚未开通，请联系管理员。`);
        });
      }

      return card;
    }),
  );
}

async function loadUploadRules() {
  const data = await api("/api/settings/upload");
  state.rules = data.rules;

  el("rules-panel").hidden = !data.canEdit;
  if (data.canEdit) {
    el("rule-ext").value = data.rules.allowedExtensions.join(",");
    el("rule-pattern").value = data.rules.filenamePattern;
    el("rule-hint").value = data.rules.filenameHint;
    el("rule-size").value = String(data.rules.maxSizeMb);
    state.rulesDirty = false;
  }

  applyUploadAccept();
  renderUploadHint();
}

// accept 跟着规则走：选文件时就能看出允许什么格式（服务端仍会再校验一次）。
function applyUploadAccept() {
  if (!state.rules || !state.rules.allowedExtensions) return;
  el("upload-input").accept = state.rules.allowedExtensions.join(",");
}

function renderUploadHint() {
  if (!state.rules) return;
  const rules = state.rules;
  const parts = [`允许格式：${rules.extensionsText}`, `大小上限 ${rules.maxSizeMb}\u00A0MB`];
  if (rules.filenameHint) parts.push(`命名要求：${rules.filenameHint}`);
  el("upload-rules").textContent = parts.join(" · ");
}

function formatSize(sizeBytes) {
  return sizeBytes >= 1024 * 1024
    ? `${(sizeBytes / 1024 / 1024).toFixed(1)}\u00A0MB`
    : `${Math.max(1, Math.round(sizeBytes / 1024))}\u00A0KB`;
}

function renderUploads(uploads) {
  if (!uploads.length) {
    const empty = document.createElement("li");
    empty.className = "empty muted";
    empty.textContent = "还没有上传记录。";
    el("upload-list").replaceChildren(empty);
    return;
  }

  el("upload-list").replaceChildren(
    ...uploads.map((upload) => {
      const item = document.createElement("li");

      const text = document.createElement("span");
      text.textContent = `${upload.originalName} · ${formatSize(upload.sizeBytes)} · ${dateTimeFormatter.format(new Date(upload.uploadedAt))}`;

      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "link-btn";
      remove.textContent = "删除";
      remove.addEventListener("click", () => removeUpload(upload, remove));

      item.append(text, remove);
      return item;
    }),
  );
}

// 删掉盘上的文件不可恢复，先问一句再发请求；撤回后列表按服务端返回重拉，不做本地假删除。
async function removeUpload(upload, button) {
  if (!window.confirm(`将删除《${upload.originalName}》，删除后无法恢复，需要重新上传。确定删除？`))
    return;

  try {
    await withBusy(button, "删除中…", () =>
      api(`/api/uploads/${encodeURIComponent(upload.id)}`, { method: "DELETE" }),
    );
    await loadUploads();
    flash(el("upload-msg"), "已删除。", "ok");
  } catch (error) {
    flash(el("upload-msg"), error.message);
  }
}

async function loadUploads() {
  try {
    const data = await api("/api/uploads");
    renderUploads(data.uploads.filter((upload) => upload.courseId === state.course.id));
  } catch (error) {
    renderUploads([]);
    flash(el("upload-msg"), error.message);
  }
}

async function openCourses(options = {}) {
  try {
    const data = await api("/api/courses");
    renderCourses(data.courses);
    show("courses-view", options);
  } catch (error) {
    flash(el("courses-msg"), error.message);
  }
}

async function openCourse(courseId, options = {}) {
  let data;
  try {
    data = await api(`/api/courses/${courseId}/topics`);
  } catch (error) {
    // 深链指到未开通课程时退回题库列表，并说清为什么。
    flash(el("courses-msg"), error.message);
    await openCourses({ fromHistory: true });
    history.replaceState({ view: "courses-view" }, "", buildUrl("courses-view"));
    return false;
  }

  state.course = data;
  state.topics = data.topics;
  el("topics-title").textContent = `${data.title} · 选择专题`;
  renderChips();
  renderTopics();
  renderUploads([]);
  loadUploads();
  show("topics-view", options);
  return true;
}

function renderTopics() {
  el("topic-list").replaceChildren(
    ...state.topics.map((topic) => {
      const total = topic.single + topic.judge + topic.fill;
      const card = document.createElement("button");
      card.type = "button";
      card.className = "topic-card";

      const title = document.createElement("div");
      title.className = "card-title";
      title.textContent = topic.name;

      const meta = document.createElement("div");
      meta.className = "card-meta";
      meta.textContent = `单选 ${topic.single} · 判断 ${topic.judge} · 填空 ${topic.fill} · 共 ${total} 题`;

      card.append(title, meta);
      card.addEventListener("click", () => startQuiz(topic.key));
      return card;
    }),
  );
}

async function startQuiz(topicKey, options = {}) {
  state.topicKey = topicKey;
  state.correct = 0;
  state.index = 0;
  state.answering = false;

  const types = state.type === "all" ? ["single", "judge", "fill"] : [state.type];

  try {
    const data = await withBusy(el("retry-btn"), "组卷中…", () =>
      api("/api/quiz", {
        method: "POST",
        body: { courseId: state.course.id, topicKey, count: state.count, types },
      }),
    );
    state.questions = data.questions;
    renderQuestion();
    show("quiz-view", options);
    return true;
  } catch (error) {
    flash(el("topics-msg"), error.message);
    return false;
  }
}

function renderProgress() {
  const total = state.questions.length;
  const done = Math.min(state.index, total);
  el("progress-text").textContent = `${done} / ${total}`;
  // 用 transform 而不是 width：走合成器，不触发重排。
  el("progress-fill").style.transform = `scaleX(${total ? done / total : 0})`;
  el("progress-bar").setAttribute("aria-valuemax", String(total));
  el("progress-bar").setAttribute("aria-valuenow", String(done));
}

function renderQuestion() {
  const question = state.questions[state.index];
  if (!question) return;

  renderProgress();
  el("q-type").textContent = question.typeName;
  el("q-topic").textContent = question.topicName;
  el("q-text").textContent = question.question;
  el("q-result").hidden = true;
  el("next-btn").hidden = true;

  const optionsBox = el("q-options");
  const fillBox = el("q-fill");
  optionsBox.replaceChildren();

  if (question.type === "fill") {
    fillBox.hidden = false;
    optionsBox.hidden = true;
    const input = el("fill-input");
    input.value = "";
    input.disabled = false;
    input.classList.remove("correct", "wrong");
    input.removeAttribute("aria-invalid");
    input.focus();
    return;
  }

  fillBox.hidden = true;
  optionsBox.hidden = false;

  question.options.forEach((option) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "option-btn";
    button.textContent = `${option.value}. ${option.text}`;
    button.addEventListener("click", () => submitAnswer(option.value, button));
    optionsBox.append(button);
  });
}

async function submitAnswer(value, button) {
  if (questionLocked() || state.answering) return;
  state.answering = true;

  const question = state.questions[state.index];
  if (question.type !== "fill") {
    Array.from(el("q-options").children).forEach((child: any) => {
      child.disabled = true;
    });
  } else {
    el("fill-input").disabled = true;
  }

  try {
    const result = await api("/api/quiz/check", {
      method: "POST",
      body: { index: state.index, value },
    });

    if (result.correct) state.correct += 1;
    showResult(result, question, button);
  } catch (error) {
    // 判题失败就放开选项让学员重试，别卡在「已作答」状态。
    if (question.type !== "fill") {
      Array.from(el("q-options").children).forEach((child: any) => {
        child.disabled = false;
      });
    } else {
      el("fill-input").disabled = false;
    }
    showResultError(`判题失败：${error.message}`);
  } finally {
    state.answering = false;
  }
}

function showResultError(message) {
  const box = el("q-result");
  box.hidden = false;
  box.className = "result bad";
  const text = document.createElement("p");
  text.textContent = message;
  box.replaceChildren(text);
}

function questionLocked() {
  return !el("next-btn").hidden;
}

// 对错不能只靠颜色：给按钮补一句读屏能听到的说明。
function markOption(button, kind) {
  button.classList.add(kind);
  button.setAttribute(
    "aria-label",
    `${button.textContent}（${kind === "correct" ? "正确答案" : "你的选择，错误"}）`,
  );
}

function showResult(result, question, button) {
  if (question.type === "fill") {
    const input = el("fill-input");
    input.classList.remove("correct", "wrong");
    input.classList.add(result.correct ? "correct" : "wrong");
    input.setAttribute("aria-invalid", String(!result.correct));
  } else {
    if (button) markOption(button, result.correct ? "correct" : "wrong");
    if (!result.correct && result.correctValue) {
      Array.from(el("q-options").children).forEach((child: any) => {
        if (child.textContent.startsWith(`${result.correctValue}.`)) markOption(child, "correct");
      });
    }
  }

  const box = el("q-result");
  box.hidden = false;
  box.className = `result ${result.correct ? "ok" : "bad"}`;
  box.replaceChildren();

  const headline = document.createElement("p");
  headline.textContent = result.correct ? "回答正确" : `回答错误，正确答案：${result.correctText}`;
  box.append(headline);

  const explain = document.createElement("p");
  explain.className = "explain";
  explain.textContent = `解析：${result.explain}`;
  box.append(explain);

  const next = el("next-btn");
  next.hidden = false;
  next.textContent = state.index + 1 >= state.questions.length ? "查看成绩" : "下一题";
}

function nextQuestion() {
  state.index += 1;
  if (state.index >= state.questions.length) {
    showSummary();
    return;
  }
  renderQuestion();
}

function showSummary() {
  const total = state.questions.length;
  const rate = total ? Math.round((state.correct / total) * 100) : 0;
  el("progress-fill").style.transform = "scaleX(1)";
  el("progress-text").textContent = `${total} / ${total}`;
  el("progress-bar").setAttribute("aria-valuenow", String(total));
  el("summary-text").textContent = `答对 ${state.correct} / ${total} 题，正确率 ${rate}%`;
  show("summary-view");
}

// ---- 导出试卷 ----

const EXPORT_TYPE_LABELS = {
  single: "单选",
  judge: "判断",
  fill: "填空",
  calc: "计算",
  essay: "简答",
};

// 首屏预热与「直接进导出页」可能同时发起，这里复用同一个在途请求，免得打两次接口。
let exportOptionsRequest = null;

async function loadExportOptions() {
  if (state.export.options) return state.export.options;

  if (!exportOptionsRequest) {
    exportOptionsRequest = api("/api/exam/options")
      .then((options) => {
        state.export.options = options;
        renderExportCourses();
        return options;
      })
      .finally(() => {
        exportOptionsRequest = null;
      });
  }

  return exportOptionsRequest;
}

function fillSelect(id, values, selected) {
  const select = el(id);
  select.textContent = "";
  values.forEach((value) => {
    const option = document.createElement("option");
    option.value = String(value);
    option.textContent = String(value);
    if (String(value) === String(selected)) option.selected = true;
    select.append(option);
  });
}

// 单选框由候选生成：题库开通情况是每个账号不同的，写死在 HTML 里迟早和权限打架。
function renderExportCourses(preferred = "") {
  const box = el("export-courses");
  box.textContent = "";

  (state.export.options.courses || []).forEach((course, index) => {
    const label = document.createElement("label");
    label.className = "radio-item";

    const input = document.createElement("input");
    input.type = "radio";
    input.name = "export-course";
    input.value = course.id;
    input.checked = course.id === preferred || (!preferred && index === 0);
    input.addEventListener("change", () => {
      syncExportTemplates();
      syncUrl();
    });

    const text = document.createElement("span");
    text.textContent = `${course.title} · ${course.questionTotal} 题`;

    label.append(input, text);
    box.append(label);
  });

  syncExportTemplates();
}

function selectedExportCourse() {
  // querySelector 只回 Element，取表单值要收窄类型（本仓其余处同理用 as，不用 JSDoc 断言——
  // `/** @type */ (x)` 这种写法在 .ts 文件里不生效）。
  const checked = document.querySelector('input[name="export-course"]:checked') as any;
  return checked ? String(checked.value) : "";
}

function currentTemplate() {
  const key = el("export-template").value;
  return (state.export.options.templates || []).find((item) => item.key === key) || null;
}

function templateTargetGrade(targetMajor) {
  const match = String(targetMajor || "").match(/(\d{4})级/);
  return match ? `${match[1]}级` : "";
}

function syncExportTemplates() {
  const courseCode = selectedExportCourse();
  const templates = (state.export.options.templates || []).filter(
    (item) => item.courseCode === courseCode,
  );

  fillSelect(
    "export-template",
    templates.map((item) => item.key),
    templates.length ? templates[0].key : "",
  );
  // 下拉里显示课程名比 examif 的英文键名有用，但 value 仍是键名（服务端按它取模板）。
  const select = el("export-template") as any;
  Array.from(select.options).forEach((option: any) => {
    const template = templates.find((item) => item.key === option.value);
    if (template) {
      option.textContent = `${template.courseName} · ${template.yearRaw}/${template.termRaw} ${template.versionRaw}卷`;
    }
  });

  state.export.course = courseCode;
  fillExportFields();
}

function fillExportFields() {
  const template = currentTemplate();
  const hint = el("export-template-hint");

  if (!template) {
    hint.textContent = "这门课还没有可用模板：请在 templates/examif.json 里补一条记录。";
    return;
  }

  el("export-course-name").value = template.courseName || "";
  el("export-paper-code").value = template.paperCode || "";
  fillSelect(
    "export-grade",
    state.export.options.grades,
    templateTargetGrade(template.targetMajor),
  );

  const years = [];
  for (let year = template.yearRaw - 2; year <= template.yearRaw + 2; year += 1) years.push(year);
  fillSelect("export-year", years, template.yearRaw);
  el("export-term").value = String(template.termRaw);
  el("export-version").value = template.versionRaw || "A";

  hint.textContent = `适用对象 ${template.targetMajor} · 题量与分值由模板决定，卷面内容如需改动请在下载后用 Markdown 编辑`;
}

function renderExportResult(data) {
  const counts = Object.keys(data.counts || {})
    .filter((type) => data.counts[type])
    .map((type) => `${EXPORT_TYPE_LABELS[type] || type} ${data.counts[type]} 题`);

  el("export-summary").textContent =
    `${data.spec.courseName}（${data.spec.paperVersion}卷）· ${data.spec.academicYear} ${data.spec.term}学期 · ` +
    `${data.spec.targetMajor} · ${counts.join("、")} · 全卷 ${data.totalScore} 分`;

  const list = el("export-warnings");
  list.textContent = "";
  (data.warnings || []).forEach((text) => {
    const item = document.createElement("li");
    item.textContent = text;
    list.append(item);
  });
  list.hidden = !(data.warnings || []).length;

  releaseExportFrame();
  el("export-result").hidden = false;
}

function releaseExportFrame() {
  const frame = el("export-frame");
  if (state.export.frameUrl) {
    URL.revokeObjectURL(state.export.frameUrl);
    state.export.frameUrl = "";
  }
  frame.removeAttribute("src");
  frame.hidden = true;
  el("export-preview").textContent = "预览";
}

// 文件名由服务端拼（课程码-学年-学期-卷别），前端只补扩展名，用户输入进不了文件名。
// .md 带 BOM：教师端第一步常是记事本/Word 打开，无 BOM 的 UTF-8 中文在记事本旧版本里会乱码。
function downloadText(fileName, text, mime, withBom) {
  const parts = withBom ? [String.fromCharCode(0xfeff), text] : [text];
  const url = URL.createObjectURL(new Blob(parts, { type: `${mime};charset=utf-8` }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  // 立即 revoke 会让部分浏览器只下载到半截文件，留 10 秒再回收。
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function exportDownload(kind) {
  const data = state.export.files;
  if (!data) return;

  if (kind === "paper") downloadText(`${data.baseName}.md`, data.markdown, "text/markdown", true);
  else if (kind === "answer")
    downloadText(`${data.baseName}-答案.md`, data.answerMarkdown, "text/markdown", true);
  else downloadText(`${data.baseName}.html`, data.html, "text/html", false);
}

function toggleExportPreview() {
  const data = state.export.files;
  const frame = el("export-frame");
  if (!data) return;

  if (!frame.hidden) {
    releaseExportFrame();
    return;
  }

  state.export.frameUrl = URL.createObjectURL(
    new Blob([data.html], { type: "text/html;charset=utf-8" }),
  );
  frame.src = state.export.frameUrl;
  frame.hidden = false;
  el("export-preview").textContent = "收起预览";
}

async function submitExport() {
  const message = el("export-msg");
  message.hidden = true;

  const courseCode = selectedExportCourse();
  if (!courseCode) {
    flash(message, "请先选一门课程");
    message.focus();
    return;
  }

  try {
    const data = await withBusy(el("export-btn"), "组卷中…", () =>
      api("/api/exam/export", {
        method: "POST",
        body: {
          courseCode,
          templateKey: el("export-template").value,
          courseName: el("export-course-name").value,
          paperCode: el("export-paper-code").value,
          grade: el("export-grade").value,
          yearRaw: el("export-year").value,
          termRaw: el("export-term").value,
          version: el("export-version").value,
        },
      }),
    );
    state.export.files = data;
    renderExportResult(data);
    flash(message, `已生成 ${data.baseName}，点下面的按钮下载。`, "ok");
  } catch (error) {
    state.export.files = null;
    el("export-result").hidden = true;
    flash(message, error.message);
    message.focus();
  }
}

async function openExport(options = {}) {
  const message = el("export-msg");

  try {
    await loadExportOptions();
    message.hidden = true;
  } catch (error) {
    flash(message, `读取试卷模板失败：${error.message}`);
  }

  show("export-view", options);
}

async function loadMe() {
  try {
    const me = await api("/api/me");
    state.user = me;
    await enterApp();
  } catch {
    show("login-view", { replace: true });
  }
}

async function enterApp() {
  // 免登录版（单文件 exe）没有「本机」之外的身份：标签直说用途，退出按钮收掉——
  // 服务端会在下一个请求自动补回会话，留着按钮只会让人以为退出没生效。
  const open = Boolean(state.user.openMode);

  el("user-tag").hidden = false;
  el("user-tag").textContent = open
    ? "本机使用 · 全部题库"
    : state.user.isAdmin
      ? `${state.user.username} · 管理员`
      : `${state.user.username} · 已开通 ${state.user.unlocked.length} 个题库`;
  el("user-tag").classList.toggle("tag-admin", Boolean(state.user.isAdmin) && !open);
  el("logout-btn").hidden = open;

  await loadUploadRules();
  setupExportEntry();
  await restoreFromUrl();
}

// 导出入口只在「至少有一门课能出卷」时出现：学员没开通任何带模板的题库时，
// 点进去是个填不动的表单，不如干脆没有这个按钮。
function setupExportEntry() {
  loadExportOptions()
    .then((options) => {
      el("open-export").hidden = !(options.courses || []).length;
    })
    .catch(() => {
      el("open-export").hidden = true;
    });
}

// 首屏与浏览器前进/后退都走这里：按 URL 还原视图，刷新不再掉回登录页。
async function restoreFromUrl() {
  const params = new URLSearchParams(location.search);
  const view = params.get("view") || "courses";
  const count = Number(params.get("count"));
  const type = params.get("type");

  // 服务端把题量收在 100；深链也要同步收口，否则 URL 写 9999 时 chip 全不亮、实际只出 100 题。
  if (Number.isInteger(count) && count > 0) state.count = Math.min(count, 100);
  if (type && TYPE_LABELS[type]) state.type = type;

  if (view === "export") {
    await openExport({ fromHistory: true });
    // 深链回来的：把之前选的课程勾回去。取值先跟候选清单比一遍再拼选择器，
    // 不让 URL 里的任意字符串直接进 querySelector。
    const wanted = params.get("course");
    if (state.export.options && wanted) {
      const allowed = (state.export.options.courses || []).some((item) => item.id === wanted);
      const input = (
        allowed ? document.querySelector(`input[name="export-course"][value="${wanted}"]`) : null
      ) as any;
      if (input) {
        input.checked = true;
        syncExportTemplates();
      }
    }
    return;
  }

  const courseId = params.get("course");
  const topicKey = params.get("topic");

  if (!courseId) {
    await openCourses({ fromHistory: true });
    return;
  }

  const opened = await openCourse(courseId, { fromHistory: true });
  if (!opened) return;

  if (view === "quiz" && topicKey) await startQuiz(topicKey, { fromHistory: true });
  else show("topics-view", { fromHistory: true });
}

el("login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const error = el("login-error");
  error.hidden = true;

  try {
    await withBusy(el("login-btn"), "登录中…", () =>
      api("/api/login", {
        method: "POST",
        body: { username: el("username").value, password: el("password").value },
      }),
    );
    await loadMe();
  } catch (loginError) {
    error.textContent = loginError.message;
    error.hidden = false;
    error.focus();
  }
});

el("logout-btn").addEventListener("click", async () => {
  if (!confirmLeaveQuiz()) return;

  try {
    await api("/api/logout", { method: "POST" });
  } catch {
    // 会话本来就已经失效也照样回登录页。
  }

  state.user = null;
  state.questions = [];
  el("user-tag").hidden = true;
  el("logout-btn").hidden = true;
  el("password").value = "";
  show("login-view", { replace: true });
});

el("back-to-courses").addEventListener("click", () => {
  if (!confirmLeaveRules()) return;
  openCourses();
});

el("rules-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const message = el("rules-msg");
  message.hidden = true;

  try {
    const data = await withBusy(el("rules-btn"), "保存中…", () =>
      api("/api/settings/upload", {
        method: "PUT",
        body: {
          allowedExtensions: el("rule-ext")
            .value.split(",")
            .map((item) => item.trim())
            .filter(Boolean),
          filenamePattern: el("rule-pattern").value,
          filenameHint: el("rule-hint").value,
          maxSizeMb: Number(el("rule-size").value),
        },
      }),
    );
    state.rules = data.rules;
    state.rulesDirty = false;
    applyUploadAccept();
    renderUploadHint();
    flash(message, "规则已保存，对所有学员立即生效。", "ok");
  } catch (error) {
    flash(message, error.message);
  }
});

// 规则表单一改就标记「未保存」，切视图或关页面前会拦一下。
["rule-ext", "rule-pattern", "rule-hint", "rule-size"].forEach((id) => {
  el(id).addEventListener("input", () => {
    state.rulesDirty = true;
  });
});

el("upload-btn").addEventListener("click", async () => {
  const input = el("upload-input");
  const message = el("upload-msg");
  const file = input.files && input.files[0];

  if (!file) {
    flash(message, "请先选择文件");
    return;
  }

  try {
    const base64 = await withBusy(
      el("upload-btn"),
      "读取中…",
      () =>
        new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(",").pop());
          reader.onerror = () => reject(new Error("读取文件失败"));
          reader.readAsDataURL(file);
        }),
    );

    await withBusy(el("upload-btn"), "上传中…", () =>
      api("/api/upload", {
        method: "POST",
        body: { courseId: state.course.id, fileName: file.name, contentBase64: base64 },
      }),
    );

    input.value = "";
    await loadUploads();
    flash(message, "上传成功。", "ok");
  } catch (error) {
    flash(message, error.message);
  }
});

el("back-to-topics").addEventListener("click", () => {
  if (!confirmLeaveQuiz()) return;
  show("topics-view");
});

el("next-btn").addEventListener("click", nextQuestion);
el("retry-btn").addEventListener("click", () => startQuiz(state.topicKey, { replace: true }));
el("finish-btn").addEventListener("click", () => show("topics-view"));

el("fill-submit").addEventListener("click", () => submitAnswer(el("fill-input").value, null));
el("fill-input").addEventListener("keydown", (event) => {
  if (event.key === "Enter") submitAnswer(el("fill-input").value, null);
});

el("open-export").addEventListener("click", () => {
  if (!confirmLeaveRules()) return;
  openExport();
});

el("export-back").addEventListener("click", () => {
  releaseExportFrame();
  openCourses();
});

el("export-btn").addEventListener("click", submitExport);
el("export-template").addEventListener("change", fillExportFields);
["export-grade", "export-year", "export-term", "export-version"].forEach((id) => {
  el(id).addEventListener("change", syncUrl);
});
el("dl-paper").addEventListener("click", () => exportDownload("paper"));
el("dl-answer").addEventListener("click", () => exportDownload("answer"));
el("dl-html").addEventListener("click", () => exportDownload("html"));
el("export-preview").addEventListener("click", toggleExportPreview);

window.addEventListener("popstate", async () => {
  if (!state.user) return;

  // 后退会离开未保存的规则或没做完的练习：先问一句，拒绝就把历史推回去。
  if (state.rulesDirty && state.view === "courses-view" && !confirmLeaveRules()) {
    history.pushState({ view: state.view }, "", buildUrl(state.view));
    return;
  }

  if (quizInProgress() && !confirmLeaveQuiz()) {
    history.pushState({ view: state.view }, "", buildUrl(state.view));
    return;
  }

  // 离开导出页时回收预览的 blob 地址，不然每次来回都留一个没人引用的 URL。
  if (state.view === "export-view") releaseExportFrame();

  await restoreFromUrl();
});

// 练习做一半或规则没保存时关页面，交给浏览器弹确认。
window.addEventListener("beforeunload", (event) => {
  if (!state.rulesDirty && !quizInProgress()) return;
  event.preventDefault();
  event.returnValue = "";
});

loadMe();
