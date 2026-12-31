// 阶段 2 的前置件：答题引擎的跨语言契约夹具。
//
// 用法：node scripts/engine-golden.ts <输出目录> [课程码...]
//
// services/quiz-engine.ts 同时被小程序分包与 Node 服务端引用，「组卷引擎只有一个实现」
// 是项目不变量。把它移植成 Go 就等于允许两份实现，靠源码评审保证一致是不够的——
// 这个夹具把不变量换成可执行的东西：把服务端用到的那部分引擎行为在真实题库上导成 JSON，
// Go 侧逐字节比对（连键序与数字格式都比，因为这些 JSON 文本就是接口响应体）。
//
// 与 scripts/exam-golden.ts 同一套确定性前提：Math.random 钉成 0、Date.now 钉成 0。
// 只导服务端经过的 API：buildPracticeQueue 是小程序端的入口，不在比对范围内。
const fs = require("fs");
const path = require("path");

Math.random = () => 0;
Date.now = () => 0;

const banks = require("../web/banks.ts");
const engine = require("../services/quiz-engine.ts");
const { loadTopicBank } = require("../scripts/load-topic-bank.ts");

const outDir = process.argv[2];
if (!outDir) {
  console.error("用法：node scripts/engine-golden.ts <输出目录> [课程码...]");
  process.exit(2);
}

fs.mkdirSync(outDir, { recursive: true });

// JSON.stringify 的产物就是响应体的字节，所以不美化、不排序键。
function dump(name, value) {
  const text = JSON.stringify(value);
  fs.writeFileSync(path.join(outDir, name), text);
  return { name, bytes: Buffer.byteLength(text, "utf8") };
}

// 每个题型的提交样本要覆盖判分里的每条归一化分支：大小写、空白、空值、错值、多余字符。
function submissions(item) {
  const answer = String(item.correctAnswer);

  if (item.type === "fill") {
    return [answer, `  ${answer}\t`, answer.toUpperCase(), answer.toLowerCase(), "显然不对的答案", "", "   ", null];
  }
  if (item.type === "essay") {
    return ["right", "wrong", "RIGHT", " right ", "", null, 1, "随便写了点什么"];
  }

  const wrongLetter = ["A", "B", "C", "D", "E", "F"].find((value) => value !== answer) || "Z";
  return [answer, answer.toLowerCase(), ` ${answer} `, wrongLetter, "", null, "A和B", "1"];
}

// 磁盘上的引用可能被改坏（手改、版本错位、类型不对）：顺序不合法必须退回重新打乱，
// 因为正确答案是按最终顺序算的，绝不能拿伪造的顺序去判题。
const BROKEN_ORDERS = [[1, 1], [0, 99], [1.5, 0, 2], [2, 1], ["0", 1, 2], null, 3, "012"];

const SECTIONS = [
  ["all-40", 40, banks.TYPES],
  ["all-1", 1, banks.TYPES],
  ["judge-3", 3, ["judge"]],
  ["fill-2", 2, ["fill"]],
  ["essay-2", 2, ["essay"]],
  ["bogus-types", 5, ["single", "nope", ""]],
];

const manifest = [];

dump("catalog.json", banks.catalog);

// 夹具的输入也进基准：Go 侧照着这份输入跑，而不是把段表、qid 列表在两边各写一遍。
dump("sections.json", SECTIONS.map(([key, count, types]) => ({ key, count, types })));
dump("broken-orders.json", BROKEN_ORDERS);

const courseIds = process.argv.slice(3).length ? process.argv.slice(3) : banks.catalog.map((course) => course.id);
dump("course-ids.json", courseIds);

for (const courseId of courseIds) {
  const course = banks.getCourse(courseId);
  if (!course) continue;

  const entries = [];

  for (const [key, count, types] of SECTIONS) {
    const quiz = banks.createQuiz(courseId, banks.ALL_TOPICS, count, types);
    if (!quiz || !quiz.items.length) continue;

    entries.push(dump(`${courseId}-${key}.quiz.json`, quiz));
    entries.push(dump(`${courseId}-${key}.client.json`, quiz.items.map(banks.toClientQuestion)));
    // 提交样本本身也进基准：Go 侧照样本判分，而不是把 submissions() 的样本表在两边各写一遍。
    const submits = quiz.items.map((item) => submissions(item));
    entries.push(dump(`${courseId}-${key}.submit.json`, submits));
    entries.push(
      dump(
        `${courseId}-${key}.grade.json`,
        quiz.items.map((item, index) => submits[index].map((submitted) => banks.gradeAnswer(item, submitted))),
      ),
    );

    // 引用落盘 → 从盘上复原：「换进程接着答」那条链路，键序与选项顺序都不能变。
    const reference = banks.quizReference(quiz);
    entries.push(dump(`${courseId}-${key}.reference.json`, reference));
    // 过一遍 JSON 往返，夹具喂给 Go 的是磁盘上真正会有的那些值（含 undefined 被丢掉的效果）。
    entries.push(
      dump(`${courseId}-${key}.restored.json`, banks.restoreQuiz(JSON.parse(JSON.stringify(reference)))),
    );
    entries.push(
      dump(
        `${courseId}-${key}.broken-order.json`,
        BROKEN_ORDERS.map((order) => {
          const copy = JSON.parse(JSON.stringify(reference));
          copy.items = copy.items.map((item) => Object.assign(item, { optionOrder: order }));
          return banks.restoreQuiz(copy);
        }),
      ),
    );
    // 指纹不符与缺字段是磁盘上最常见两种坏引用，必须复原成 null 而不是错判。
    const broken = JSON.parse(JSON.stringify(reference));
    broken.stamps = Object.keys(broken.stamps || {}).reduce(
      (acc, code) => Object.assign(acc, { [code]: "0:0" }),
      {},
    );
    entries.push(dump(`${courseId}-${key}.stale.json`, banks.restoreQuiz(broken)));
    delete broken.stamps;
    entries.push(dump(`${courseId}-${key}.nostamp.json`, banks.restoreQuiz(broken)));

    manifest.push({ courseId, key, items: quiz.items.length, files: entries.map((entry) => entry.name) });
  }

  // 逐 qid 复原：错题本导入与错题重练都按 qid 回到题库取题，对不上就必须取不到。
  const bank = loadTopicBank(courseId);
  const qids = [];
  for (const topic of course.topics) {
    for (const type of banks.TYPES) {
      const length = (bank[topic.key] && bank[topic.key][type] && bank[topic.key][type].length) || 0;
      // 全导会让夹具跑到分钟级；首、中、尾加越界与畸形 qid 已足够钉住索引与校验逻辑。
      for (const index of new Set([0, Math.floor(length / 2), Math.max(0, length - 1), length, length + 3])) {
        qids.push(`${topic.key}:${type}:${index}`);
      }
    }
  }
  const firstTopic = course.topics[0].key;
  qids.push(
    `${firstTopic}:nope:0`,
    "unknown-topic:single:0",
    "single:0",
    `${firstTopic}:single:-1`,
    `${firstTopic}:single:01`,
    `${firstTopic}:single:1.5`,
    `${firstTopic}:single:`,
    `${firstTopic}::0`,
    `:single:0`,
    "",
    null,
    undefined,
    `${firstTopic}:SINGLE:0`,
    `__all__:judge:0`,
  );
  dump(`${courseId}.resolve-input.json`, qids);
  dump(`${courseId}.resolve.json`, qids.map((qid) => banks.resolveQid(courseId, qid)));

  // 题型与专题子集：单专题练习与「只判类型」的练习是导出页之外的主要入口。
  const topicSpec = { topics: course.topics.slice(0, 3).map((topic) => topic.key), count: 4, types: banks.TYPES };
  dump(`${courseId}.topic-quiz-input.json`, topicSpec);
  dump(
    `${courseId}.topic-quiz.json`,
    topicSpec.topics.map((key) => banks.createQuiz(courseId, key, topicSpec.count, topicSpec.types)),
  );
}

// 错题本条目原先在 Node 侧由 web/wrong-book.ts 的 sanitizeEntry 重建成固定键序（该模块已删，
// 现由 Go 侧 internal/wrongbook 承接，字节口径钉在 internal/wrongbook/golden_test.go）；
// 引擎里的 dedupeWrongQuestions / upsertWrongQuestion 只有小程序端在用（与 buildPracticeQueue 同），
// 所以这里只导服务端真正经过的两段引擎行为：解答题自评口令判定、选项打乱的下标退化。
const ESSAY_MARK_VALUES = ["right", "wrong", "RIGHT", "", null, 1, undefined];
const SHUFFLE_SIZES = [0, 1, 2, 3, 6];
dump("engine-surface.json", {
  essayMarkValues: ESSAY_MARK_VALUES,
  essayMarks: ESSAY_MARK_VALUES.map((value) => engine.isEssaySelfMark(value)),
  shuffleSizes: SHUFFLE_SIZES,
  shuffled: SHUFFLE_SIZES.map((size) => engine.shuffle(Array.from({ length: size }, (unused, index) => index))),
});

fs.writeFileSync(path.join(outDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`引擎基准已写入 ${outDir}：${manifest.length} 组练习，外加 catalog 与引擎取值基准`);
