const fs = require("fs");
const path = require("path");

const { PACKAGED, readAssetString } = require("./packaged.ts");

const REPO_DATA_DIR = path.join(__dirname, "../../data");

// 课程 id 从哪来，取决于跑在磁盘上还是跑在单文件里。
// 打包后没有 data/ 目录可扫，构建期（scripts/build-sea.ts）会把 readdirSync 的结果固化成
// 资产 data/course-ids.json；也就是说 exe 里的课程集合等于打包那一刻仓库里的题库集合。
function listCourseIds() {
  if (PACKAGED) {
    const raw = readAssetString("data/course-ids.json");
    if (!raw) {
      throw new Error(
        "单文件里缺少课程清单资产 data/course-ids.json：这份二进制不是用 scripts/build-sea.ts 正常构建的，请重新构建。",
      );
    }
    const ids = JSON.parse(raw);
    if (!Array.isArray(ids) || ids.some((id) => typeof id !== "string" || !id)) {
      throw new Error("课程清单资产 data/course-ids.json 内容不合法（应为字符串数组）。");
    }
    return ids.slice().sort();
  }

  return fs
    .readdirSync(REPO_DATA_DIR)
    .filter((file) => /^topic-.*\.ts$/.test(file))
    .map((file) => file.replace(/^topic-/, "").replace(/\.ts$/, ""))
    .sort();
}

function isTopicBank(value) {
  return Boolean(value && typeof value === "object" && ("single" in value || "judge" in value));
}

function countTopic(topic) {
  return {
    single: (topic.single || []).length,
    judge: (topic.judge || []).length,
    fill: (topic.fill || []).length,
  };
}

function summarize(topics) {
  return {
    topicCount: topics.length,
    questionTotal: topics.reduce(
      (total, topic) => total + topic.single + topic.judge + topic.fill,
      0,
    ),
  };
}

// 从题库 _config.topicOrder 取专题顺序；没声明时退回「bank 上除 _config 外的所有键」。
// 网页构建（本文件 buildCatalogFromRepo）和 exam 生成（scripts/generate-exam.ts）共用，
// 避免两处各写一遍、日后其中一处改了 fallback 规则导致同 bank 两端口径不一致（审计 N13）。
function deriveTopicOrder(bank) {
  const config = bank._config || {};
  return Array.isArray(config.topicOrder) && config.topicOrder.length
    ? config.topicOrder
    : Object.keys(bank).filter((key) => key !== "_config");
}

// 直接从仓库的 data/topic-*.ts 构建课程清单（构建脚本与开发态回退共用这一份逻辑）。
// 课程标题、专题顺序与专题名都取自题库 `_config`——与小程序端 services/registry.ts 同源，
// 不再正则解析 registry.ts（那份元数据已下沉到题库）。
function buildCatalogFromRepo() {
  const { loadTopicBank } = require("../../scripts/load-topic-bank.ts");

  return listCourseIds().map((id) => {
    const bank = loadTopicBank(id);
    const config = bank._config || {};
    const nameMap = config.topicNameMap || {};
    const declaredKeys = deriveTopicOrder(bank);

    const topics = [];
    const bankSlice = {};

    declaredKeys
      .filter((key) => isTopicBank(bank[key]))
      .forEach((key) => {
        const counts = countTopic(bank[key]);
        if (counts.single + counts.judge + counts.fill === 0) return;
        topics.push(Object.assign({ key, name: nameMap[key] || key }, counts));
        bankSlice[key] = {
          single: bank[key].single || [],
          judge: bank[key].judge || [],
          fill: bank[key].fill || [],
        };
      });

    return {
      id,
      title: config.title || id.toUpperCase(),
      topics,
      bank: bankSlice,
    };
  });
}

module.exports = {
  buildCatalogFromRepo,
  deriveTopicOrder,
  isTopicBank,
  listCourseIds,
  summarize,
};
