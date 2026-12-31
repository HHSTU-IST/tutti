const fs = require("fs");
const path = require("path");

const { loadTopicBank } = require("../scripts/load-topic-bank.ts");

const REPO_DATA_DIR = path.join(__dirname, "../data");

// 已登记的课程码：与 data/access.ts 的键一一对应（scripts/topic-bank.test.ts 会校验它和题库文件、
// registry 三者一致）。目录扫描必须按它过滤——平台发布是「解包覆盖、不删旧文件」，改名/删除过的
// 旧题库（如 topic-ml.ts、topic-ac.ts）会留在部署目录里，只扫目录会把同一门课重复列成两张卡片。
const KNOWN_COURSE_IDS = new Set(Object.keys(require("../data/access.ts")));

// 课程 id 从仓库目录扫出（Go 单文件版不经过这里：同一份扫描结果在构建期由 go:embed 固化，
// 见仓库根 embed.go 与 internal/assets）。
function listCourseIds() {
  return selectCourseIds(fs.readdirSync(REPO_DATA_DIR));
}

function selectCourseIds(files) {
  return files
    .filter((file) => /^topic-.*\.ts$/.test(file))
    .map((file) => file.replace(/^topic-/, "").replace(/\.ts$/, ""))
    .filter((id) => KNOWN_COURSE_IDS.has(id))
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
    essay: (topic.essay || []).length,
  };
}

function summarize(topics) {
  return {
    topicCount: topics.length,
    questionTotal: topics.reduce(
      (total, topic) => total + topic.single + topic.judge + topic.fill + topic.essay,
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
        if (counts.single + counts.judge + counts.fill + counts.essay === 0) return;
        topics.push(Object.assign({ key, name: nameMap[key] || key }, counts));
        bankSlice[key] = {
          single: bank[key].single || [],
          judge: bank[key].judge || [],
          fill: bank[key].fill || [],
          essay: bank[key].essay || [],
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
  selectCourseIds,
  summarize,
};
