const el = (id) => document.getElementById(id);

const TYPE_LABELS = {
  single: "单选",
  judge: "判断",
  fill: "填空",
  essay: "解答",
};

// 平铺答题：每页 20 题，页内按题型分组（单选 → 判断 → 填空 → 解答）。
const PAGE_SIZE = 20;
const TYPE_ORDER: any = { single: 0, judge: 1, fill: 2, essay: 3 };

// —— 题目正文里的内嵌图片：`![图](images/xxx.png)`（路径相对 data/）——
// 题库正文是纯文本 + 这段 markdown 图片标记；网页端统一把 `images/...` 解析成同源 `/images/...`，
// 用文本节点与 <img> 交替填充容器，不走 innerHTML（题库文本里就算出现尖括号也只会当文字）。
const CONTENT_IMAGE_PATTERN = /!\[([^\]]*)\]\(([^)\s]+)\)/g;

function appendContent(container, text, prefix = "") {
  const source = `${prefix}${text == null ? "" : String(text)}`;
  let cursor = 0;
  let match = null;
  CONTENT_IMAGE_PATTERN.lastIndex = 0;

  while ((match = CONTENT_IMAGE_PATTERN.exec(source))) {
    if (match.index > cursor) {
      container.append(document.createTextNode(source.slice(cursor, match.index)));
    }
    const image = document.createElement("img");
    image.className = "content-image";
    image.src = `/${String(match[2]).replace(/^\/+/, "")}`;
    image.alt = match[1] || "图";
    image.loading = "lazy";
    image.decoding = "async";
    container.append(image);
    cursor = match.index + match[0].length;
  }

  if (cursor < source.length) {
    container.append(document.createTextNode(source.slice(cursor)));
  }
}

// 字号调节：倍率写进 CSS 变量 --font-scale，全部 font-size 用 calc 跟随；选择存本地。
const FONT_SCALE_KEY = "tutti.fontScale";
const FONT_SCALE_MIN = 0.8;
const FONT_SCALE_MAX = 1.5;
const FONT_SCALE_STEP = 0.1;

const VIEWS = [
  "login-view",
  "courses-view",
  "topics-view",
  "quiz-view",
  "summary-view",
  "wrong-book-view",
  "export-view",
];

const state = {
  user: null,
  course: null,
  topics: [],
  topicKey: null,
  count: 20,
  type: "single",
  questions: [],
  // 平铺展示顺序（存服务端下标）：按题型分组，组内保持组卷顺序。
  order: [],
  page: 0,
  // 每题作答记录，按服务端下标存，未作答为 null。翻页回看旧题靠它还原对错与解析。
  answers: [],
  view: "login-view",
  fontScale: 1,
  // 当前练习的来源：专题练习（topic）还是错题重练（wrong-book）。决定返回按钮与重练去向。
  quizSource: "topic",
  // 错题本：条目（含正确答案与解析，仅当前账号可见）、按课程筛选值（all 或课程 id）与当前页码。
  wrongBook: {
    entries: [],
    filter: "all",
    page: 0,
  },
  // 导出试卷：候选（课程/模板/年级）、最近一次生成的内容，
  // 以及导出格式（内置「黄河科技学院」+ 自定义）与格式助手的临时状态。
  export: {
    options: null,
    files: null,
    course: "",
    formats: [],
    formatId: "",
    fonts: [],
    pageSizes: [],
    formatsLoaded: false,
    assistant: {
      open: false,
      id: "",
      previewTimer: null as any,
    },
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
  // 错题重练的地址不落「进行中的练习」：刷新后回到错题本列表，而不是重新抽一批题。
  if (viewId === "quiz-view" && state.quizSource === "wrong-book") {
    viewId = "wrong-book-view";
  }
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
  // 离开导出页时回收预览的 blob 地址：否则每次来回都留一个没人引用的 URL。
  if (state.view === "export-view" && viewId !== "export-view") {
    releaseExportFrame();
    if (state.export.assistant.open) closeFormatAssistant();
  }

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

function answeredCount() {
  return state.answers.filter((record) => record && record.result).length;
}

function quizInProgress() {
  return (
    state.view === "quiz-view" &&
    state.questions.length > 0 &&
    answeredCount() < state.questions.length
  );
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
    [20, 40, 60].map((count) => ({ value: String(count), label: `${count} 题` })),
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
  show("topics-view", options);
  return true;
}

function renderTopics() {
  el("topic-list").replaceChildren(
    ...state.topics.map((topic) => {
      const total = topic.single + topic.judge + topic.fill + topic.essay;
      const card = document.createElement("button");
      card.type = "button";
      card.className = "topic-card";

      const title = document.createElement("div");
      title.className = "card-title";
      title.textContent = topic.name;

      const meta = document.createElement("div");
      meta.className = "card-meta";
      meta.textContent = `单选 ${topic.single} · 判断 ${topic.judge} · 填空 ${topic.fill} · 解答 ${topic.essay} · 共 ${total} 题`;

      card.append(title, meta);
      card.addEventListener("click", async () => {
        if (startingQuiz) return;
        card.disabled = true;
        try {
          await startQuiz(topic.key);
        } finally {
          card.disabled = false;
        }
      });
      return card;
    }),
  );
}

// 练习页的返回/完成/重练文案跟着来源变：错题重练做完回到错题本，而不是回某个专题。
function syncQuizChrome() {
  const fromWrongBook = state.quizSource === "wrong-book";
  el("back-to-topics").textContent = fromWrongBook ? "← 返回错题本" : "← 返回专题";
  el("retry-btn").textContent = fromWrongBook ? "再练一批" : "再练一次";
  el("finish-btn").textContent = fromWrongBook ? "返回错题本" : "返回专题";
}

// 组卷请求进行中：挡住专题卡片 / 再练一次的连点，避免并发出多次 /api/quiz。
let startingQuiz = false;

async function startQuiz(topicKey, options = {}) {
  if (startingQuiz) return false;
  startingQuiz = true;
  state.topicKey = topicKey;
  state.quizSource = "topic";
  state.page = 0;
  syncQuizChrome();

  const types = [state.type];

  try {
    const data = await api("/api/quiz", {
      method: "POST",
      body: { courseId: state.course.id, topicKey, count: state.count, types },
    });
    state.questions = data.questions;
    state.answers = data.questions.map(() => null);
    state.order = buildQuizOrder(data.questions);
    renderQuizPage();
    show("quiz-view", options);
    return true;
  } catch (error) {
    flash(el("topics-msg"), error.message);
    return false;
  } finally {
    startingQuiz = false;
  }
}

function renderProgress() {
  const total = state.questions.length;
  // 进度按「已判分的题」算：可以自由翻页后，走到第几题不再等于做了几题。
  const done = Math.min(state.answers.filter((record) => record && record.result).length, total);
  el("progress-text").textContent = `${done} / ${total}`;
  // 用 transform 而不是 width：走合成器，不触发重排。
  el("progress-fill").style.transform = `scaleX(${total ? done / total : 0})`;
  el("progress-bar").setAttribute("aria-valuemax", String(total));
  el("progress-bar").setAttribute("aria-valuenow", String(done));
}

// 平铺展示顺序：按题型分组（单选 → 判断 → 填空），组内保持原顺序。
// 答题页存的是服务端下标（判题接口按它取题，展示可以重排、下标不能改）；错题本直接存条目下标。
function groupOrderByType(items) {
  return items
    .map((item, index) => ({ type: item.type, index }))
    .sort((a, b) => {
      const group = (TYPE_ORDER[a.type] ?? 99) - (TYPE_ORDER[b.type] ?? 99);
      return group !== 0 ? group : a.index - b.index;
    })
    .map((entry) => entry.index);
}

function buildQuizOrder(questions) {
  return groupOrderByType(questions);
}

function pageCount() {
  return Math.max(1, Math.ceil(state.order.length / PAGE_SIZE));
}

function findCard(index) {
  return el("question-list").querySelector(`.question-card[data-index="${index}"]`);
}

function renderQuizPage() {
  renderProgress();
  renderQuestionList();
  renderPager();
}

function renderQuestionList() {
  const list = el("question-list");
  const start = state.page * PAGE_SIZE;
  const entries = state.order.slice(start, start + PAGE_SIZE);

  const nodes = [];
  let group = null;
  let lastType = null;

  entries.forEach((index, offset) => {
    const question = state.questions[index];
    if (question.type !== lastType) {
      lastType = question.type;

      const section = document.createElement("section");
      section.className = "type-section";
      section.dataset.type = question.type;

      const heading = document.createElement("h2");
      heading.className = "type-heading";
      const name = document.createElement("span");
      name.textContent = question.typeName || TYPE_LABELS[question.type] || question.type;
      const count = document.createElement("span");
      count.className = "type-count";
      const pageTypeCount = entries.filter((item) => state.questions[item].type === question.type).length;
      count.textContent = `本页 ${pageTypeCount} 题`;
      heading.append(name, count);

      group = document.createElement("div");
      group.className = "question-group";
      section.append(heading, group);
      nodes.push(section);
    }

    group.append(buildQuestionCard(question, index, start + offset + 1));
  });

  list.replaceChildren(...nodes);
}

function renderPager() {
  const totalPages = pageCount();
  const start = state.order.length ? state.page * PAGE_SIZE + 1 : 0;
  const end = Math.min((state.page + 1) * PAGE_SIZE, state.order.length);
  const text = `第 ${state.page + 1} / ${totalPages} 页 · 第 ${start}–${end} 题`;

  document.querySelectorAll(".page-info").forEach((node) => {
    node.textContent = text;
  });
  document.querySelectorAll(".pager-btn").forEach((node: any) => {
    const action = node.dataset.pageAction;
    node.disabled = action === "prev" ? state.page <= 0 : state.page >= totalPages - 1;
  });
}

function goToPage(page) {
  const target = Math.min(pageCount() - 1, Math.max(0, page));
  if (target === state.page) return;
  state.page = target;
  renderQuizPage();
  window.scrollTo(0, 0);
}

function buildQuestionCard(question, index, number) {
  const card = document.createElement("article");
  card.className = "card question-card";
  card.dataset.index = String(index);

  const meta = document.createElement("div");
  meta.className = "question-meta";

  const no = document.createElement("span");
  no.className = "question-no";
  no.textContent = `第 ${number} 题`;

  const typeTag = document.createElement("span");
  typeTag.className = "tag";
  typeTag.textContent = question.typeName;

  const topicTag = document.createElement("span");
  topicTag.className = "tag tag-soft";
  topicTag.textContent = question.topicName;

  meta.append(no, typeTag, topicTag);
  card.append(meta);

  const text = document.createElement("p");
  text.className = "question-text";
  appendContent(text, question.question);
  card.append(text);

  const record = state.answers[index] || null;

  if (question.type === "fill") {
    const area = document.createElement("div");
    area.className = "fill-area";

    const input = document.createElement("input");
    input.type = "text";
    input.className = "fill-input";
    input.autocomplete = "off";
    input.spellcheck = false;
    input.placeholder = "请输入答案…";
    input.setAttribute("aria-label", `第 ${number} 题答案`);
    input.value = record ? record.value : "";
    input.disabled = Boolean(record);

    const button = document.createElement("button");
    button.type = "button";
    button.className = "primary-btn fill-submit";
    button.textContent = "提交";
    button.disabled = Boolean(record);
    button.addEventListener("click", () => submitFill(index));
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        submitFill(index);
      } else {
        hideFillHint(card);
      }
    });

    area.append(input, button);
    card.append(area);
  } else if (question.type === "essay") {
    // 解答题不自动判分：先「查看参考答案」，再由学员对照自评（对 / 错）。
    const revealed = Boolean(record && record.revealed);
    const assessed = Boolean(record && record.result);
    const area = document.createElement("div");
    area.className = "essay-area";

    const revealButton = document.createElement("button");
    revealButton.type = "button";
    revealButton.className = "primary-btn essay-reveal";
    revealButton.textContent = revealed ? "已显示参考答案" : "查看参考答案";
    revealButton.disabled = revealed;
    revealButton.addEventListener("click", () => revealEssay(index));
    area.append(revealButton);

    const reference = document.createElement("div");
    reference.className = "essay-reference";
    reference.hidden = !revealed;
    const refTitle = document.createElement("p");
    refTitle.className = "essay-reference-title";
    refTitle.textContent = "参考答案";
    const refBody = document.createElement("p");
    refBody.className = "essay-reference-body";
    appendContent(refBody, revealed ? record.answer : "");
    reference.append(refTitle, refBody);
    area.append(reference);

    if (revealed && !assessed) {
      const assess = document.createElement("div");
      assess.className = "essay-assess";
      [
        ["right", "我答对了"],
        ["wrong", "我答错了"],
      ].forEach(([mark, label]) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "ghost-btn essay-assess-btn";
        button.dataset.mark = mark;
        button.textContent = label;
        button.addEventListener("click", () => submitEssayMark(index, mark));
        assess.append(button);
      });
      area.append(assess);
    }

    card.append(area);
  } else {
    const options = document.createElement("div");
    options.className = "options";
    question.options.forEach((option) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "option-btn";
      button.dataset.value = option.value;
      if (option.text === option.value) appendContent(button, option.value);
      else appendContent(button, option.text, `${option.value}. `);
      button.disabled = Boolean(record);
      button.addEventListener("click", () => submitAnswer(index, option.value));
      options.append(button);
    });
    card.append(options);
  }

  const hint = document.createElement("p");
  hint.className = "fill-hint";
  hint.setAttribute("role", "status");
  hint.setAttribute("aria-live", "polite");
  hint.hidden = true;
  card.append(hint);

  const resultBox = document.createElement("div");
  resultBox.className = "result";
  resultBox.setAttribute("role", "status");
  resultBox.setAttribute("aria-live", "polite");
  resultBox.hidden = true;
  card.append(resultBox);

  // 回看已作答的题：把当初的对错标记与解析原样还原，而不是当成没做过。
  if (record && record.result) paintResult(card, question, record.value, record.result);

  return card;
}

function setCardDisabled(card, disabled) {
  Array.from(
    card.querySelectorAll(".option-btn, .fill-input, .fill-submit, .essay-assess-btn"),
  ).forEach((node: any) => {
    node.disabled = disabled;
  });
}

async function submitAnswer(index, value) {
  // 每题独立在途：按题目下标分别记账，不必因为上一题还没判回来就挡住这一题。
  if (state.answers[index]) return;

  const question = state.questions[index];
  state.answers[index] = { value, result: null };

  const card = findCard(index);
  if (card) setCardDisabled(card, true);

  try {
    const result = await api("/api/quiz/check", {
      method: "POST",
      body: { index, value },
    });

    state.answers[index] = { value, result };
    renderProgress();
    const current = findCard(index);
    if (current) paintResult(current, question, value, result);
  } catch (error) {
    // 判题失败就放开输入让学员重试，别卡在「已作答」状态。
    state.answers[index] = null;
    const current = findCard(index);
    if (current) {
      setCardDisabled(current, false);
      showCardError(current, `判题失败：${error.message}`);
    }
  }
}

// 解答题：先向服务端取参考答案（答案照旧只在校验后下发），再让学员自评。
async function revealEssay(index) {
  const question = state.questions[index];
  if (!question || question.type !== "essay") return;

  const record = state.answers[index];
  if (record && record.revealed) return;

  const card = findCard(index);
  const button = card ? (card.querySelector(".essay-reveal") as any) : null;
  if (button) button.disabled = true;

  try {
    const data = await api("/api/quiz/reveal", { method: "POST", body: { index } });
    state.answers[index] = { revealed: true, answer: data.answer, value: "", result: null };
    renderQuizPage();
  } catch (error) {
    // 取答案失败就恢复按钮让学员重试，别卡在「已显示」状态。
    if (button) button.disabled = false;
    const current = findCard(index);
    if (current) showCardError(current, `获取参考答案失败：${error.message}`);
  }
}

async function submitEssayMark(index, mark) {
  const question = state.questions[index];
  const record = state.answers[index];
  if (!question || question.type !== "essay" || !record || !record.revealed || record.result) return;

  const card = findCard(index);
  if (card) setCardDisabled(card, true);

  try {
    const result = await api("/api/quiz/check", {
      method: "POST",
      body: { index, value: mark },
    });
    state.answers[index] = { revealed: true, answer: record.answer, value: mark, result };
    renderQuizPage();
  } catch (error) {
    state.answers[index] = record;
    const current = findCard(index);
    if (current) {
      setCardDisabled(current, false);
      showCardError(current, `提交失败：${error.message}`);
    }
  }
}

function showCardError(card, message) {
  const box = card.querySelector(".result") as any;
  if (!box) return;
  box.hidden = false;
  box.className = "result bad";
  const text = document.createElement("p");
  text.textContent = message;
  box.replaceChildren(text);
}

function hideFillHint(card) {
  const hint = card.querySelector(".fill-hint") as any;
  if (!hint) return;
  clearTimeout(hint.hideTimer);
  hint.hidden = true;
}

function showFillHint(card, message) {
  const hint = card.querySelector(".fill-hint") as any;
  if (!hint) return;
  clearTimeout(hint.hideTimer);
  hint.textContent = message;
  hint.hidden = false;
  hint.hideTimer = setTimeout(() => {
    hint.hidden = true;
  }, 2400);
}

// 空提交不该算「答错」：先拦下来提示，把题留在可作答状态。
function submitFill(index) {
  const card = findCard(index);
  if (!card) return;
  const input = card.querySelector(".fill-input") as any;
  const value = input ? input.value.trim() : "";
  if (!value) {
    showFillHint(card, "请先输入答案再提交");
    if (input) input.focus();
    return;
  }
  hideFillHint(card);
  submitAnswer(index, value);
}

// 平铺页面的键盘流：左右箭头翻页。焦点在输入框时让位给原生输入（Enter 提交填空）。
document.addEventListener("keydown", (event) => {
  const inQuiz = state.view === "quiz-view";
  const inWrongBook = state.view === "wrong-book-view";
  if (!inQuiz && !inWrongBook) return;
  if (event.ctrlKey || event.metaKey || event.altKey) return;

  const target = event.target as any;
  if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;

  const key = event.key.toLowerCase();
  if (key === "arrowright") {
    event.preventDefault();
    if (inWrongBook) goToWrongPage(state.wrongBook.page + 1);
    else goToPage(state.page + 1);
  } else if (key === "arrowleft") {
    event.preventDefault();
    if (inWrongBook) goToWrongPage(state.wrongBook.page - 1);
    else goToPage(state.page - 1);
  }
});

// 对错不能只靠颜色：给按钮补一句读屏能听到的说明。
function markOption(button, kind) {
  button.classList.add(kind);
  button.setAttribute(
    "aria-label",
    `${button.textContent}（${kind === "correct" ? "正确答案" : "你的选择，错误"}）`,
  );
}

// 按「选了什么、判对没有」渲染作答反馈。首答与回看旧题共用这一份，两处不会走形。
function paintResult(card, question, submitted, result) {
  if (question.type === "essay") {
    const revealButton = card.querySelector(".essay-reveal") as any;
    if (revealButton) revealButton.disabled = true;
    Array.from(card.querySelectorAll(".essay-assess-btn")).forEach((node: any) => {
      node.disabled = true;
    });

    const box = card.querySelector(".result") as any;
    if (!box) return;
    box.hidden = false;
    box.className = `result ${result.correct ? "ok" : "bad"}`;
    box.replaceChildren();

    const headline = document.createElement("p");
    headline.textContent = result.correct ? "自评：已掌握" : "自评：未掌握";
    box.append(headline);

    const reference = document.createElement("p");
    reference.className = "explain essay-answer";
    appendContent(reference, result.correctText, "参考答案：");
    box.append(reference);

    if (result.explain) {
      const explain = document.createElement("p");
      explain.className = "explain essay-answer";
      appendContent(explain, result.explain, "解析：");
      box.append(explain);
    }

    if (!result.correct && result.addedToWrongBook) {
      const note = document.createElement("p");
      note.className = "wrong-book-note";
      note.textContent = "已收录到错题本";
      box.append(note);
    }
    return;
  }

  if (question.type === "fill") {
    const input = card.querySelector(".fill-input") as any;
    if (input) {
      input.classList.remove("correct", "wrong");
      input.classList.add(result.correct ? "correct" : "wrong");
      input.setAttribute("aria-invalid", String(!result.correct));
      input.disabled = true;
    }
    const button = card.querySelector(".fill-submit") as any;
    if (button) button.disabled = true;
  } else {
    Array.from(card.querySelectorAll(".option-btn")).forEach((child: any) => {
      child.disabled = true;
      if (child.dataset.value === submitted) {
        markOption(child, result.correct ? "correct" : "wrong");
      } else if (!result.correct && result.correctValue && child.dataset.value === result.correctValue) {
        markOption(child, "correct");
      }
    });
  }

  const box = card.querySelector(".result") as any;
  if (!box) return;
  box.hidden = false;
  box.className = `result ${result.correct ? "ok" : "bad"}`;
  box.replaceChildren();

  const headline = document.createElement("p");
  headline.textContent = result.correct ? "回答正确" : `回答错误，正确答案：${result.correctText}`;
  box.append(headline);

  const explain = document.createElement("p");
  explain.className = "explain";
  appendContent(explain, result.explain, "解析：");
  box.append(explain);

  if (!result.correct && result.addedToWrongBook) {
    const note = document.createElement("p");
    note.className = "wrong-book-note";
    note.textContent = "已收录到错题本";
    box.append(note);
  }
}

function showSummary() {
  const total = state.questions.length;
  const correct = state.answers.filter((record) => record && record.result && record.result.correct).length;
  const answered = state.answers.filter((record) => record && record.result).length;
  const rate = total ? Math.round((correct / total) * 100) : 0;
  const unanswered = total - answered;
  el("progress-fill").style.transform = "scaleX(1)";
  el("progress-text").textContent = `${total} / ${total}`;
  el("progress-bar").setAttribute("aria-valuenow", String(total));
  el("summary-text").textContent =
    `答对 ${correct} / ${total} 题，正确率 ${rate}%` +
    (unanswered > 0 ? `（未作答 ${unanswered} 题）` : "");
  show("summary-view");
}

// ---- 错题本 ----

const WRONG_BOOK_IMPORT_MAX_BYTES = 4 * 1024 * 1024;

function formatWrongTime(ms) {
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function wrongBookCourses() {
  const courses = new Map();
  state.wrongBook.entries.forEach((entry) => {
    if (!courses.has(entry.courseId)) {
      courses.set(entry.courseId, entry.courseTitle || entry.courseId);
    }
  });
  return Array.from(courses, ([id, title]) => ({ id, title }));
}

function filteredWrongEntries() {
  const { entries, filter } = state.wrongBook;
  if (filter === "all") return entries;
  return entries.filter((entry) => entry.courseId === filter);
}

function applyWrongBook(entries) {
  state.wrongBook.entries = Array.isArray(entries) ? entries : [];
  const courses = wrongBookCourses();
  const filterStillExists =
    state.wrongBook.filter === "all" ||
    courses.some((course) => course.id === state.wrongBook.filter);
  if (!filterStillExists) state.wrongBook.filter = "all";
  renderWrongBook();
}

function wrongPageCount(entries) {
  return Math.max(1, Math.ceil(entries.length / PAGE_SIZE));
}

function renderWrongList(entries) {
  const list = el("wrong-list");
  if (!entries.length) {
    const empty = document.createElement("p");
    empty.className = "muted wrong-empty";
    empty.textContent = state.wrongBook.entries.length
      ? "当前筛选条件下没有错题。"
      : "错题本还是空的。答题时做错的题会自动收进来，也可以导入之前导出的错题本文件。";
    list.replaceChildren(empty);
    return;
  }

  // 与答题页同一套平铺方式：按题型分组（单选 → 判断 → 填空），每页 20 题。
  const ordered = groupOrderByType(entries).map((index) => entries[index]);
  const start = state.wrongBook.page * PAGE_SIZE;
  const pageEntries = ordered.slice(start, start + PAGE_SIZE);

  const nodes = [];
  let group = null;
  let lastType = null;

  pageEntries.forEach((entry, offset) => {
    if (entry.type !== lastType) {
      lastType = entry.type;

      const section = document.createElement("section");
      section.className = "type-section";
      section.dataset.type = entry.type || "";

      const heading = document.createElement("h2");
      heading.className = "type-heading";
      const name = document.createElement("span");
      name.textContent = entry.typeName || TYPE_LABELS[entry.type] || entry.type || "其他";
      const count = document.createElement("span");
      count.className = "type-count";
      const pageTypeCount = pageEntries.filter((item) => item.type === entry.type).length;
      count.textContent = `本页 ${pageTypeCount} 题`;
      heading.append(name, count);

      group = document.createElement("div");
      group.className = "question-group";
      section.append(heading, group);
      nodes.push(section);
    }

    group.append(buildWrongCard(entry, start + offset + 1));
  });

  list.replaceChildren(...nodes);
}

function buildWrongCard(entry, number) {
  const card = document.createElement("article");
  card.className = "card wrong-card";

  const meta = document.createElement("div");
  meta.className = "question-meta";
  const no = document.createElement("span");
  no.className = "question-no";
  no.textContent = `第 ${number} 题`;
  const typeTag = document.createElement("span");
  typeTag.className = "tag";
  typeTag.textContent = entry.typeName || TYPE_LABELS[entry.type] || entry.type;
  const topicTag = document.createElement("span");
  topicTag.className = "tag tag-soft";
  topicTag.textContent = `${entry.courseTitle || entry.courseId} · ${entry.topicName || entry.topicKey}`;
  const countTag = document.createElement("span");
  countTag.className = "tag tag-admin";
  countTag.textContent = `错 ${entry.wrongCount} 次`;
  meta.append(no, typeTag, topicTag, countTag);

  const question = document.createElement("p");
  question.className = "question-text";
  appendContent(question, entry.question);

  card.append(meta, question);

  if (Array.isArray(entry.options) && entry.options.length) {
    const options = document.createElement("ul");
    options.className = "wrong-options";
    entry.options.forEach((option) => {
      const item = document.createElement("li");
      if (option.value === entry.correctValue) item.classList.add("correct");
      else if (option.value === entry.lastWrongValue) item.classList.add("wrong");
      if (option.text === option.value) appendContent(item, option.value);
      else appendContent(item, option.text, `${option.value}. `);
      options.append(item);
    });
    card.append(options);
  }

  const answer = document.createElement("div");
  answer.className = "wrong-answer";
  const yours = document.createElement("p");
  yours.textContent = `你的答案：${entry.lastWrongText || "（空）"}`;
  const correct = document.createElement("p");
  correct.textContent = `正确答案：${entry.correctText}`;
  const explain = document.createElement("p");
  explain.className = "explain";
  appendContent(explain, entry.explain || "暂无解析", "解析：");
  answer.append(yours, correct, explain);
  card.append(answer);

  const foot = document.createElement("div");
  foot.className = "wrong-card-foot";
  const time = document.createElement("span");
  time.className = "muted";
  time.textContent = `最近答错：${formatWrongTime(entry.lastWrongAt)}`;
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "link-btn";
  remove.textContent = "移除";
  remove.addEventListener("click", () => removeWrongEntry(entry, remove));
  foot.append(time, remove);
  card.append(foot);

  return card;
}

function renderWrongPager(entries) {
  const totalPages = wrongPageCount(entries);
  const page = state.wrongBook.page;
  const start = entries.length ? page * PAGE_SIZE + 1 : 0;
  const end = Math.min((page + 1) * PAGE_SIZE, entries.length);
  const text = `第 ${page + 1} / ${totalPages} 页 · 第 ${start}–${end} 题`;

  document.querySelectorAll(".wrong-page-info").forEach((node) => {
    node.textContent = text;
  });
  document.querySelectorAll(".wrong-pager-btn").forEach((node: any) => {
    node.disabled = node.dataset.wrongPageAction === "prev" ? page <= 0 : page >= totalPages - 1;
  });
  // 没有错题时整个分页栏收起，别留一条「第 1 / 1 页 · 第 0–0 题」。
  document.querySelectorAll(".wrong-pager-bar").forEach((node: any) => {
    node.hidden = entries.length === 0;
  });
}

function goToWrongPage(page) {
  const entries = filteredWrongEntries();
  const target = Math.min(wrongPageCount(entries) - 1, Math.max(0, page));
  if (target === state.wrongBook.page) return;
  state.wrongBook.page = target;
  renderWrongBook();
  window.scrollTo(0, 0);
}

function renderWrongBook() {
  const total = state.wrongBook.entries.length;
  const entries = filteredWrongEntries();
  // 删题或换筛选后页数可能变少：把页码收回到最后一页，避免停在空页上。
  state.wrongBook.page = Math.min(state.wrongBook.page, wrongPageCount(entries) - 1);

  el("wrong-summary").textContent = total
    ? state.wrongBook.filter === "all"
      ? `共 ${total} 道错题，按题型分组，组内按最近答错时间排序。`
      : `共 ${total} 道错题，当前筛选 ${entries.length} 道。`
    : "错题本还是空的：答题时做错的题会自动收进来。";

  const courses = wrongBookCourses();
  const chipBox = el("wrong-course-chips");
  chipBox.hidden = courses.length <= 1;
  if (courses.length > 1) {
    const wanted = [{ value: "all", label: "全部" }].concat(
      courses.map((course) => ({ value: course.id, label: course.title })),
    );
    // 课程集合会随错题增删变化：chip 组结构对不上时清空重建，否则 syncChipGroup 只改选中态。
    const existing = Array.from(chipBox.children).map((chip: any) => chip.dataset.value);
    const sameShape =
      existing.length === wanted.length && wanted.every((entry, i) => entry.value === existing[i]);
    if (!sameShape) chipBox.textContent = "";

    syncChipGroup(chipBox, wanted, state.wrongBook.filter, (value) => {
      state.wrongBook.filter = value;
      state.wrongBook.page = 0;
      renderWrongBook();
    });
  }

  el("wrong-practice").disabled = entries.length === 0;
  el("wrong-export").disabled = total === 0;
  el("wrong-clear").disabled = total === 0;

  renderWrongList(entries);
  renderWrongPager(entries);
}

let wrongBookRequest = null;

// 首屏跳转与「返回错题本」可能并发出两次请求，复用同一个在途请求。
function loadWrongBook() {
  if (!wrongBookRequest) {
    wrongBookRequest = api("/api/wrong-book").finally(() => {
      wrongBookRequest = null;
    });
  }
  return wrongBookRequest;
}

async function openWrongBook(options = {}) {
  show("wrong-book-view", options);
  try {
    const data = await loadWrongBook();
    applyWrongBook(data.entries);
    el("wrong-msg").hidden = true;
  } catch (error) {
    flash(el("wrong-msg"), error.message);
  }
}

async function removeWrongEntry(entry, button) {
  const message = el("wrong-msg");
  message.hidden = true;
  try {
    const data = await withBusy(button, "移除中…", () =>
      api("/api/wrong-book/remove", { method: "POST", body: { id: entry.id } }),
    );
    applyWrongBook(data.entries);
  } catch (error) {
    flash(message, error.message);
  }
}

async function clearWrongBook() {
  const message = el("wrong-msg");
  message.hidden = true;
  if (!state.wrongBook.entries.length) return;
  if (!window.confirm(`确定清空错题本里的全部 ${state.wrongBook.entries.length} 道错题吗？此操作不可撤销。`)) {
    return;
  }

  try {
    const data = await withBusy(el("wrong-clear"), "清空中…", () =>
      api("/api/wrong-book/clear", { method: "POST" }),
    );
    applyWrongBook(data.entries);
    flash(message, "错题本已清空。", "ok");
  } catch (error) {
    flash(message, error.message);
  }
}

function buildWrongBookExport() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, "0");
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
  return {
    fileName: `错题本-${stamp}.json`,
    payload: {
      app: "tutti",
      kind: "wrong-book",
      version: 1,
      exportedAt: now.toISOString(),
      entries: state.wrongBook.entries,
    },
  };
}

function exportWrongBook() {
  if (!state.wrongBook.entries.length) return;
  const { fileName, payload } = buildWrongBookExport();
  downloadText(fileName, `${JSON.stringify(payload, null, 2)}\n`, "application/json", false);
  flash(el("wrong-msg"), `已导出 ${payload.entries.length} 道错题。`, "ok");
}

function triggerWrongBookImport() {
  el("wrong-msg").hidden = true;
  const input = el("wrong-import-file") as any;
  input.value = "";
  input.click();
}

async function handleWrongBookImportFile(event) {
  const input = event.target as any;
  const file = input.files && input.files[0];
  input.value = "";
  if (!file) return;

  const message = el("wrong-msg");
  message.hidden = true;
  if (file.size > WRONG_BOOK_IMPORT_MAX_BYTES) {
    flash(message, "文件过大（上限 4 MB），请确认选择的是错题本导出的 JSON 文件。");
    return;
  }

  let parsed;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    flash(message, "读取失败：文件不是合法的 JSON。");
    return;
  }
  if (!parsed || typeof parsed !== "object") {
    flash(message, "导入文件格式不正确。");
    return;
  }
  const entries = Array.isArray(parsed) ? parsed : parsed.entries;
  if (!Array.isArray(entries)) {
    flash(message, "导入文件格式不正确：缺少错题列表（entries）。");
    return;
  }

  try {
    const data = await withBusy(el("wrong-import"), "导入中…", () =>
      api("/api/wrong-book/import", { method: "POST", body: parsed }),
    );
    applyWrongBook(data.entries);
    flash(
      message,
      `导入完成：新增 ${data.added} 题，合并 ${data.merged} 题，跳过 ${data.skipped} 题。`,
      "ok",
    );
  } catch (error) {
    flash(message, error.message);
  }
}

async function startWrongBookQuiz(options = {}) {
  if (startingQuiz) return false;
  startingQuiz = true;
  try {
    const body =
      state.wrongBook.filter === "all" ? {} : { courseId: state.wrongBook.filter };
    const data = await api("/api/wrong-book/quiz", { method: "POST", body });
    state.quizSource = "wrong-book";
    state.topicKey = null;
    state.questions = data.questions;
    state.answers = data.questions.map(() => null);
    state.order = buildQuizOrder(data.questions);
    state.page = 0;
    syncQuizChrome();
    renderQuizPage();
    show("quiz-view", options);
    return true;
  } catch (error) {
    flash(el("wrong-msg"), error.message);
    return false;
  } finally {
    startingQuiz = false;
  }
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

// ---- 试卷导出格式（预设「黄河科技学院」+ 可视化格式助手） ----

function currentExportFormat() {
  return (state.export.formats || []).find((item) => item.id === state.export.formatId) || null;
}

function formatFontLabel(fontId) {
  const font = (state.export.fonts || []).find((item) => item.id === fontId);
  return font ? font.name : fontId || "";
}

function renderExportFormatHint() {
  const hint = el("export-format-hint");
  const format = currentExportFormat();
  if (!format) {
    hint.textContent = "还没有可用的导出格式，请新建一个格式。";
    return;
  }
  const style = format.style || {};
  const adminNote = state.user && state.user.isAdmin ? "" : " · 仅管理员可新建或修改导出格式";
  hint.textContent =
    `${format.name}（${format.builtin ? "内置格式" : "自定义格式"}）· ${style.pageSize} 纸张 · ` +
    `正文 ${formatFontLabel(style.bodyFont)} ${style.bodySizePT}pt · 行距 ${style.lineHeight} · ` +
    `标题 ${style.titleSizePT}pt · 段间距 ${style.paragraphSpacingPX}px${adminNote}`;
}

function updateFormatActions() {
  const format = currentExportFormat();
  const isAdmin = Boolean(state.user && state.user.isAdmin);

  const edit = el("format-edit") as any;
  edit.hidden = !format || Boolean(format.builtin);
  edit.disabled = !isAdmin;
  edit.title = isAdmin ? "" : "只有管理员可以修改导出格式";

  const remove = el("format-delete") as any;
  remove.hidden = !format || Boolean(format.builtin) || !isAdmin;

  const create = el("format-new") as any;
  create.disabled = !isAdmin;
  create.title = isAdmin ? "" : "只有管理员可以新建导出格式";

  (el("export-format") as any).disabled = !(state.export.formats || []).length;
}

function renderExportFormats() {
  const select = el("export-format") as any;
  select.textContent = "";

  const formats = state.export.formats || [];
  formats.forEach((format) => {
    const option = document.createElement("option");
    option.value = format.id;
    option.textContent = format.builtin ? `${format.name}（内置）` : format.name;
    select.append(option);
  });

  if (!formats.some((format) => format.id === state.export.formatId)) {
    const builtin = formats.find((format) => format.builtin) || formats[0];
    state.export.formatId = builtin ? builtin.id : "";
  }
  select.value = state.export.formatId;
  renderExportFormatHint();
  updateFormatActions();
}

function populateFormatSelect(id, items) {
  const select = el(id) as any;
  select.textContent = "";
  (items || []).forEach((item) => {
    const option = document.createElement("option");
    option.value = item.id;
    option.textContent = item.name;
    select.append(option);
  });
}

function populateFormatAssistantOptions() {
  const fonts = state.export.fonts || [];
  ["fmt-titleFont", "fmt-sectionFont", "fmt-subsectionFont", "fmt-bodyFont"].forEach((id) => {
    populateFormatSelect(id, fonts);
  });

  const pageSelect = el("fmt-pageSize") as any;
  pageSelect.textContent = "";
  (state.export.pageSizes || []).forEach((size) => {
    const option = document.createElement("option");
    option.value = size;
    option.textContent = size;
    pageSelect.append(option);
  });
}

async function loadExportFormats(force = false) {
  if (state.export.formatsLoaded && !force) return;
  const data = await api("/api/exam/formats");
  state.export.formats = data.formats || [];
  state.export.fonts = data.fonts || [];
  state.export.pageSizes = data.pageSizes || [];
  state.export.formatsLoaded = true;
  populateFormatAssistantOptions();
  renderExportFormats();
}

function clearExportResult() {
  if (!state.export.files) return;
  state.export.files = null;
  el("export-result").hidden = true;
  releaseExportFrame();
}

function readAssistantStyle() {
  const style: any = {};
  document.querySelectorAll("#format-controls [data-style]").forEach((node: any) => {
    const key = node.dataset.style;
    if (!key) return;
    if (node.type === "checkbox") style[key] = Boolean(node.checked);
    else if (node.tagName === "SELECT") style[key] = String(node.value);
    else style[key] = Number(node.value);
  });
  return style;
}

function fillAssistantControls(name, style) {
  el("fmt-name").value = name || "";
  document.querySelectorAll("#format-controls [data-style]").forEach((node: any) => {
    const key = node.dataset.style;
    if (!key) return;
    const value = style ? style[key] : undefined;
    if (node.type === "checkbox") node.checked = Boolean(value);
    else node.value = value === undefined || value === null ? "" : String(value);
  });
}

function releaseFormatPreview() {
  const assistant = state.export.assistant;
  if (assistant.previewTimer) {
    clearTimeout(assistant.previewTimer);
    assistant.previewTimer = null;
  }
  // 置成 about:blank 才能立刻清掉旧预览页；只 removeAttribute("src") 会留着上一份文档。
  (el("format-preview-frame") as any).src = "about:blank";
  el("format-preview-state").textContent = "";
}

function closeFormatAssistant() {
  state.export.assistant.open = false;
  state.export.assistant.id = "";
  releaseFormatPreview();
  el("format-assistant").hidden = true;
  el("format-msg").hidden = true;
}

function openFormatAssistant(mode) {
  const format = currentExportFormat();
  if (!format) return;

  const base = JSON.parse(JSON.stringify(format.style || {}));
  let id = "";
  let name = format.name;
  if (mode === "edit") {
    if (format.builtin) return;
    id = format.id;
  } else {
    name = `${format.name} 副本`.slice(0, 40);
  }

  populateFormatAssistantOptions();
  fillAssistantControls(name, base);
  state.export.assistant.open = true;
  state.export.assistant.id = id;
  el("format-assistant").hidden = false;
  el("format-assistant-title").textContent =
    mode === "edit" ? "编辑试卷导出格式" : "新建试卷导出格式";
  el("format-assistant-note").textContent =
    "调整页面、标题字体与字号、行间距、段间距等，右侧实时预览；保存后即可在导出试卷时选用。";
  el("format-msg").hidden = true;
  updateFormatActions();
  refreshFormatPreview();
  const section = el("format-assistant") as any;
  if (section.scrollIntoView) section.scrollIntoView({ behavior: "smooth", block: "start" });
}

function scheduleFormatPreview() {
  const assistant = state.export.assistant;
  if (!assistant.open) return;
  if (assistant.previewTimer) clearTimeout(assistant.previewTimer);
  assistant.previewTimer = setTimeout(() => {
    assistant.previewTimer = null;
    refreshFormatPreview();
  }, 300);
}

// 预览走同源独立页面（服务端带专属 CSP 放行内联样式）：blob:/srcdoc 文档会继承主应用的
// style-src 'self'，打印样式表会被拦掉，iframe 里只剩未排版的裸文本。
function refreshFormatPreview() {
  const assistant = state.export.assistant;
  if (!assistant.open) return;
  el("format-preview-state").textContent = "预览更新中…";
  const style = encodeURIComponent(JSON.stringify(readAssistantStyle()));
  (el("format-preview-frame") as any).src = `/api/exam/formats/preview?style=${style}`;
}

// 预览页加载完读它自己的状态：正常渲染的卷面没有标记，校验失败页带 data-preview-status="error"。
function onFormatPreviewLoad() {
  const assistant = state.export.assistant;
  if (!assistant.open) return;
  const status = el("format-preview-state");
  let doc: any = null;
  try {
    doc = (el("format-preview-frame") as any).contentDocument;
  } catch (error) {
    doc = null;
  }
  if (!doc || !doc.documentElement || !doc.body || !doc.body.children.length) return;
  if (doc.documentElement.dataset.previewStatus === "error") {
    const detail = doc.getElementById("preview-error");
    status.textContent = `预览失败：${detail ? detail.textContent : "样式不合法"}`;
    return;
  }
  status.textContent = "已更新";
}

async function saveFormat() {
  const message = el("format-msg");
  message.hidden = true;
  if (!state.user || !state.user.isAdmin) {
    flash(message, "只有管理员可以保存导出格式");
    return;
  }

  const name = String(el("fmt-name").value || "").trim();
  if (!name) {
    flash(message, "请先填写格式名称");
    (el("fmt-name") as any).focus();
    return;
  }

  const body: any = { name, style: readAssistantStyle() };
  if (state.export.assistant.id) body.id = state.export.assistant.id;

  try {
    const data = await withBusy(el("format-save"), "保存中…", () =>
      api("/api/exam/formats", { method: "POST", body }),
    );
    state.export.formats = data.formats || [];
    state.export.formatsLoaded = true;
    state.export.formatId = data.format.id;
    state.export.assistant.id = data.format.id;
    renderExportFormats();
    el("format-assistant-title").textContent = "编辑试卷导出格式";
    clearExportResult();
    flash(message, `已保存「${data.format.name}」，并切换为当前导出格式。`, "ok");
  } catch (error) {
    flash(message, error.message);
    message.focus();
  }
}

async function deleteFormat() {
  const format = currentExportFormat();
  if (!format || format.builtin) return;
  if (!confirm(`确定删除导出格式「${format.name}」吗？`)) return;

  const message = el("export-msg");
  try {
    const data = await api("/api/exam/formats/delete", {
      method: "POST",
      body: { id: format.id },
    });
    state.export.formats = data.formats || [];
    renderExportFormats();
    if (state.export.assistant.open) closeFormatAssistant();
    clearExportResult();
    flash(message, `已删除导出格式「${format.name}」。`, "ok");
  } catch (error) {
    flash(message, error.message);
    message.focus();
  }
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

  // 同一份 HTML 在服务端按会话暂存，这里以同源独立响应打开（理由同格式预览的 refreshFormatPreview）。
  frame.src = "/api/exam/export/preview";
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
          formatId: state.export.formatId,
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
    await Promise.all([loadExportOptions(), loadExportFormats()]);
    message.hidden = true;
  } catch (error) {
    flash(message, `读取试卷模板或导出格式失败：${error.message}`);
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
  // 错题本入口在顶栏、跟着登录态显隐：未登录时点进去只会撞 401。
  el("back-to-courses").hidden = false;
  el("open-wrong-book").hidden = false;
  el("logout-btn").hidden = open;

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

  if (view === "wrong-book") {
    await openWrongBook({ fromHistory: true });
    return;
  }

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
  state.order = [];
  state.answers = [];
  state.page = 0;
  state.quizSource = "topic";
  state.wrongBook.entries = [];
  state.wrongBook.filter = "all";
  el("user-tag").hidden = true;
  el("back-to-courses").hidden = true;
  el("open-wrong-book").hidden = true;
  el("open-export").hidden = true;
  el("logout-btn").hidden = true;
  el("password").value = "";
  show("login-view", { replace: true });
});

el("back-to-courses").addEventListener("click", () => {
  // 顶栏常驻入口：练习做到一半也能点，先按与其他入口一致的规则确认再离开。
  if (!confirmLeaveQuiz()) return;
  openCourses();
});

el("back-to-topics").addEventListener("click", () => {
  if (!confirmLeaveQuiz()) return;
  if (state.quizSource === "wrong-book") openWrongBook();
  else show("topics-view");
});

function clampFontScale(value) {
  return Math.min(FONT_SCALE_MAX, Math.max(FONT_SCALE_MIN, Math.round(value * 10) / 10));
}

function applyFontScale(scale, persist) {
  state.fontScale = clampFontScale(scale);
  document.documentElement.style.setProperty("--font-scale", String(state.fontScale));
  el("font-value").textContent = `${Math.round(state.fontScale * 100)}%`;
  el("font-dec").disabled = state.fontScale <= FONT_SCALE_MIN;
  el("font-inc").disabled = state.fontScale >= FONT_SCALE_MAX;
  if (!persist) return;
  try {
    localStorage.setItem(FONT_SCALE_KEY, String(state.fontScale));
  } catch {
    // 隐私模式下 localStorage 可能不可写：本轮照常生效，只是记不住。
  }
}

function restoreFontScale() {
  let stored = 0;
  try {
    stored = Number(localStorage.getItem(FONT_SCALE_KEY));
  } catch {
    stored = 0;
  }
  applyFontScale(stored > 0 ? stored : 1, false);
}

restoreFontScale();
el("font-dec").addEventListener("click", () => applyFontScale(state.fontScale - FONT_SCALE_STEP, true));
el("font-inc").addEventListener("click", () => applyFontScale(state.fontScale + FONT_SCALE_STEP, true));

document.querySelectorAll(".pager-btn").forEach((button: any) => {
  button.addEventListener("click", () => {
    goToPage(state.page + (button.dataset.pageAction === "prev" ? -1 : 1));
  });
});
document.querySelectorAll(".wrong-pager-btn").forEach((button: any) => {
  button.addEventListener("click", () => {
    goToWrongPage(state.wrongBook.page + (button.dataset.wrongPageAction === "prev" ? -1 : 1));
  });
});
el("summary-btn").addEventListener("click", showSummary);
el("retry-btn").addEventListener("click", () => {
  if (state.quizSource === "wrong-book") startWrongBookQuiz({ replace: true });
  else startQuiz(state.topicKey, { replace: true });
});
el("finish-btn").addEventListener("click", () => {
  if (state.quizSource === "wrong-book") openWrongBook();
  else show("topics-view");
});

el("open-export").addEventListener("click", () => {
  // 顶栏常驻入口：练习做到一半也能点，先按与其他入口一致的规则确认再离开。
  if (!confirmLeaveQuiz()) return;
  openExport();
});

el("open-wrong-book").addEventListener("click", () => {
  // 顶栏常驻入口：练习做到一半也能点，先按与其他入口一致的规则确认再离开。
  if (!confirmLeaveQuiz()) return;
  openWrongBook();
});
el("wrong-practice").addEventListener("click", () => {
  startWrongBookQuiz();
});
el("wrong-export").addEventListener("click", exportWrongBook);
el("wrong-import").addEventListener("click", triggerWrongBookImport);
el("wrong-import-file").addEventListener("change", handleWrongBookImportFile);
el("wrong-clear").addEventListener("click", clearWrongBook);

el("export-btn").addEventListener("click", submitExport);
el("export-template").addEventListener("change", fillExportFields);
el("export-format").addEventListener("change", () => {
  state.export.formatId = el("export-format").value;
  renderExportFormatHint();
  updateFormatActions();
  clearExportResult();
  if (state.export.assistant.open) closeFormatAssistant();
});
el("format-new").addEventListener("click", () => openFormatAssistant("new"));
el("format-edit").addEventListener("click", () => openFormatAssistant("edit"));
el("format-delete").addEventListener("click", deleteFormat);
el("format-close").addEventListener("click", closeFormatAssistant);
el("format-cancel").addEventListener("click", closeFormatAssistant);
el("format-save").addEventListener("click", saveFormat);
el("format-preview-refresh").addEventListener("click", () => {
  const assistant = state.export.assistant;
  if (assistant.previewTimer) {
    clearTimeout(assistant.previewTimer);
    assistant.previewTimer = null;
  }
  refreshFormatPreview();
});
const formatControls = el("format-controls");
const onFormatControlChange = (event) => {
  const target = event.target as any;
  if (target && target.dataset && target.dataset.style) scheduleFormatPreview();
};
formatControls.addEventListener("input", onFormatControlChange);
formatControls.addEventListener("change", onFormatControlChange);
(el("format-preview-frame") as any).addEventListener("load", onFormatPreviewLoad);
["export-grade", "export-year", "export-term", "export-version"].forEach((id) => {
  el(id).addEventListener("change", syncUrl);
});
el("dl-paper").addEventListener("click", () => exportDownload("paper"));
el("dl-answer").addEventListener("click", () => exportDownload("answer"));
el("dl-html").addEventListener("click", () => exportDownload("html"));
el("export-preview").addEventListener("click", toggleExportPreview);

window.addEventListener("popstate", async () => {
  if (!state.user) return;

  // 后退会离开没做完的练习：先问一句，拒绝就把历史推回去。
  if (quizInProgress() && !confirmLeaveQuiz()) {
    history.pushState({ view: state.view }, "", buildUrl(state.view));
    return;
  }

  await restoreFromUrl();
});

// 练习做一半时关页面，交给浏览器弹确认。
window.addEventListener("beforeunload", (event) => {
  if (!quizInProgress()) return;
  event.preventDefault();
  event.returnValue = "";
});

loadMe();
