const fs = require("fs");
const path = require("path");

const { PACKAGED, readAssetString } = require("../web/lib/packaged.ts");

// 题库是纯数据：`data/topic-<id>.ts` 里只有 `module.exports = { …JSON 文本… }`，Node 原生类型剥离可直接 require。
// 所以这条链路不需要构建步骤——改完题库重启服务即生效。
// （小程序端 services/registry.ts require 的也是同一个文件，两端共用一份真源。）
//
// 单文件二进制里是另一套：SEA 快照里不能 require 磁盘上不存在的 .ts，构建期已把同样的数据
// 转成 JSON 资产（data/topic-<id>.json，见 scripts/build-sea.ts）。这里只解析 JSON，
// 不 eval、不 new Function——题库里一旦出现 JSON 装不下的东西，构建脚本会直接失败而不是悄悄丢题。
function loadPackagedBank(courseCode) {
  if (!/^[\w-]+$/.test(String(courseCode || ""))) {
    throw new Error(`课程 id 不合法：${courseCode}`);
  }

  const text = readAssetString(`data/topic-${courseCode}.json`);
  if (!text) {
    throw new Error(
      `单文件里缺少「${courseCode}」的题库资产 data/topic-${courseCode}.json。` +
        "说明这份二进制构建时没带这门课，需要用 scripts/build-sea.ts 重新构建。",
    );
  }

  return JSON.parse(text);
}

function loadTopicBank(courseCode = "ml") {
  if (PACKAGED) return loadPackagedBank(courseCode);

  const bankPath = path.join(__dirname, `../data/topic-${courseCode}.ts`);

  if (!fs.existsSync(bankPath)) {
    throw new Error(
      `未找到课程「${courseCode}」的题库：${bankPath}。题库文件名必须是 data/topic-<课程id>.ts，且只写纯数据（见 docs/development.md 的「新增课程」）。`,
    );
  }

  return require(bankPath);
}

module.exports = {
  loadTopicBank,
};
