const fs = require("fs");
const path = require("path");

// 课程 id 与题库文件名对齐：`data/topic-<课程码>.ts`，课程码即文件名去掉
// `topic-` 前缀（py / 408-ac / 408-al / ai-cv / ai-ml / 408-nw / 408-os）。
// 授权（data/access.ts、data/accounts.json、小程序 user_profiles.agents）、
// 组卷配置（templates/examif.json）与产物命名都按同一个课程码走，只此一份。

// 题库是纯数据：`.ts` 里只有 `module.exports = { …JSON 文本… }`，Node 原生类型剥离可直接 require。
// 所以这条链路不需要构建步骤——改完题库重跑即生效。
// （小程序端 services/registry.ts require 的也是同一个文件，两端共用一份真源。
//   单文件版是另一条路：同一份文件由 go:embed 编进 exe，见仓库根 embed.go 与 internal/assets。）

// 题库指纹：网页端把它写进「进行中的练习」引用里，复原时比对。题库一旦被改（插题、删题、改顺序），
// 老的 qid 就指向另一道题，指纹不符即整份作废重新组卷，而不是拿别的题判分。
// 记的是「本进程正在服务的那份题库」：题库加载后即便磁盘文件被改，本进程仍按缓存的旧内容判题，
// 指纹就该保持旧值——引用与判题始终对得上。进程重启后指纹换新，改动前的引用自然作废。
const bankStamps = new Map();

function repoStamp(courseCode) {
  try {
    const stat = fs.statSync(path.join(__dirname, `../data/topic-${courseCode}.ts`));
    return `${stat.mtimeMs}:${stat.size}`;
  } catch {
    // 读不到指纹＝题库不可用，交给调用方按「引用作废」处理（loadTopicBank 同样会报错）。
    return "";
  }
}

function topicBankStamp(courseCode) {
  const code = String(courseCode || "");
  if (!/^[\w-]+$/.test(code)) return "";
  if (bankStamps.has(code)) return bankStamps.get(code);

  const stamp = repoStamp(code);
  bankStamps.set(code, stamp);
  return stamp;
}

function loadTopicBank(courseCode) {
  const bank = loadRawBank(courseCode);
  topicBankStamp(courseCode);
  return bank;
}

function loadRawBank(courseCode) {
  if (!/^[\w-]+$/.test(String(courseCode || ""))) {
    throw new Error(`课程 id 不合法：${courseCode}`);
  }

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
  topicBankStamp,
};
