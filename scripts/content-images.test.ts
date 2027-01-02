const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const { normalizeQuestion } = require("../services/quiz-engine.ts");
const { loadTopicBank } = require("./load-topic-bank.ts");

const DATA_DIR = path.join(__dirname, "../data");
const IMAGE_TOKEN = /!\[([^\]]*)\]\(([^)\s]+)\)/g;

function collectContentImages(text) {
  return Array.from(String(text || "").matchAll(IMAGE_TOKEN), (match) => match[2]);
}

function stripContentImages(text) {
  return String(text || "").replace(IMAGE_TOKEN, "");
}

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
