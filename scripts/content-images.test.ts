const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const {
  parseContentSegments,
  collectContentImages,
  stripContentImages,
  resolveMiniProgramImage,
} = require("../services/content.ts");
const { normalizeQuestion } = require("../services/quiz-engine.ts");
const { loadTopicBank } = require("./load-topic-bank.ts");

const DATA_DIR = path.join(__dirname, "../data");

test("正文图片标记切成文本 / 图片片段，图片路径可由两端各自解析", () => {
  const text = "题干第一行\n![图](images/408-2024-4-1.png)\n后半句";
  const segments = parseContentSegments(text);
  assert.deepEqual(segments, [
    { kind: "text", text: "题干第一行\n" },
    { kind: "image", src: "images/408-2024-4-1.png", alt: "图" },
    { kind: "text", text: "\n后半句" },
  ]);

  const resolved = parseContentSegments(text, (src) => resolveMiniProgramImage(src, "408-al"));
  assert.equal(resolved[1].src, "/images/408-al/images/408-2024-4-1.png");

  assert.deepEqual(collectContentImages("a ![图](images/a.png) b ![x](images/b.jpg) ![again](images/a.png)"), [
    "images/a.png",
    "images/b.jpg",
  ]);
  assert.equal(stripContentImages("前文\n![图](images/a.png)\n后文"), "前文\n\n后文");
  assert.deepEqual(parseContentSegments("没有图片的纯文本"), [{ kind: "text", text: "没有图片的纯文本" }]);
});

test("fixedOptions 的单选题不打乱选项顺序，直接按原下标判分", () => {
  const raw = {
    question: "下列二叉排序树中，满足平衡二叉树定义的是（ ）。\n![图](images/408-2009-4-1.png)",
    options: ["A", "B", "C", "D"],
    answer: 1,
    explain: "只有 B 平衡。",
    fixedOptions: true,
  };
  const normalized = normalizeQuestion(raw, "single", "树");
  assert.deepEqual(
    normalized.options.map((option) => option.text),
    ["A", "B", "C", "D"],
  );
  assert.equal(normalized.correctAnswer, "B");
  assert.equal(normalized.options.find((option) => option.isCorrect).text, "B");

  // 没打 fixedOptions 的题照旧走打乱路径：选项文本集合不变、正确项仍是原下标对应的文本。
  const shuffled = normalizeQuestion(
    { question: "1+1=?", options: ["1", "2", "3", "4"], answer: 1, explain: "2" },
    "single",
    "数学",
  );
  assert.deepEqual(shuffled.options.map((option) => option.text).sort(), ["1", "2", "3", "4"]);
  assert.equal(shuffled.options.find((option) => option.isCorrect).text, "2");
});

test("408 题库引用的插图都在 data/images 里，且不再残留旧的 [图] 占位符", () => {
  const referenced = new Set();
  ["408-al", "408-ac", "408-os", "408-nw"].forEach((courseId) => {
    const bank = loadTopicBank(courseId);
    const config = bank._config || {};
    const topicKeys = Array.isArray(config.topicOrder) ? config.topicOrder : Object.keys(bank);
    topicKeys.filter((key) => key !== "_config").forEach((topicKey) => {
      const topic = bank[topicKey] || {};
      ["single", "judge", "fill", "essay"].forEach((type) => {
        (topic[type] || []).forEach((question) => {
          const texts = [question.question, question.explain, question.explanation, question.answer].concat(
            Array.isArray(question.options) ? question.options : [],
          );
          texts.forEach((text) => {
            if (typeof text !== "string") return;
            assert.equal(
              stripContentImages(text).includes("[图]"),
              false,
              `${courseId}.${topicKey} 残留 [图] 占位符：${text.slice(0, 60)}`,
            );
            collectContentImages(text).forEach((src) => referenced.add(src));
          });
        });
      });
    });
  });

  assert.ok(referenced.size >= 200, `正文插图引用数偏少：${referenced.size}`);
  referenced.forEach((src) => {
    assert.match(src, /^images\/[A-Za-z0-9._-]+\.(png|jpg)$/, `插图路径格式不合法：${src}`);
    assert.ok(fs.existsSync(path.join(DATA_DIR, src)), `题库引用的插图不存在：data/${src}`);
  });
});
