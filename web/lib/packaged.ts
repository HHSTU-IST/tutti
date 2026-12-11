// 单文件二进制（Node SEA）运行时的资产读取层。全项目只有这一处碰 `node:sea`。
//
// 为什么需要这层抽象：SEA 把网页静态文件（web/public）和题库（data/topic-*.json）塞进了
// 可执行文件内部，磁盘上并不存在这些路径。沿 `__dirname` 拼出来的 readFileSync/readdirSync
// 在 exe 里会全部落空——课程列表变空、首页 404，而且只在成品上复现，开发态一点看不见。
//
// 同时给测试留了一个真入口：把 TUTTI_ASSET_DIR 指着一个按同样 key 组织的目录时，
// 走的是和 exe 完全相同的分支。于是「打包后才执行」的代码能在 `npm test` 里被真的跑一遍
// （见 scripts/sea-packaging.test.ts），而不是只能靠人肉双击 exe 去点。
//
// 安全边界：资产只读、只按构建期写死的 key 取，取回的是数据（HTML/CSS/JS/JSON 文本），
// 本模块不 eval、不 new Function——题库在构建期已被转成 JSON，不需要执行任意代码。
const fs = require("fs");
const path = require("path");

// Node < 20.12 没有 `node:sea`，普通 `node web/server.ts` 跑的时候也拿不到；
// 这两种情况都退回真实文件系统，行为与打包前完全一致。
let sea = null;
try {
  sea = require("node:sea");
} catch {
  sea = null;
}

// TUTTI_ASSET_DIR：只用它把「资产模式」打开，供测试与（极少见的）现场排障使用。
const ASSET_DIR = String(process.env.TUTTI_ASSET_DIR || "").trim();

function assetSource() {
  if (sea && typeof sea.isSea === "function" && sea.isSea()) return "sea";
  if (ASSET_DIR) return "dir";
  return "none";
}

const ASSETS = assetSource();
const PACKAGED = ASSETS !== "none";

// 只在「真的是单文件可执行文件」时为 true。
// 区分它和 PACKAGED 很有必要：读资产（public/、题库）这两条路都该走，但**改默认落盘目录**
// 只应该在成品 exe 里发生——否则测试用 TUTTI_ASSET_DIR 打开资产模式时，
// 会话、上传、账号会被写进开发机真实的用户数据目录去。
const RUNNING_AS_EXECUTABLE = ASSETS === "sea";

// key 统一用正斜杠（与构建脚本写 sea-config 时的键一致），并挡掉越界：
// dir 模式下 key 会被拼进操作者能指定的目录，`..` 就成了目录穿越。
function normalizeKey(key) {
  const clean = String(key || "").replace(/\\/g, "/");
  if (!clean || clean.startsWith("/") || clean.split("/").includes("..")) return "";
  return clean;
}

function toBuffer(value) {
  if (!value) return null;
  if (Buffer.isBuffer(value)) return value;
  if (typeof value === "string") return Buffer.from(value, "utf8");
  if (value instanceof Uint8Array) return Buffer.from(value);
  // getRawAsset 那类返回 ArrayBuffer 的实现。
  if (value instanceof ArrayBuffer) return Buffer.from(new Uint8Array(value));
  return null;
}

function readAssetBuffer(key) {
  const assetKey = normalizeKey(key);
  if (!assetKey) return null;

  if (ASSETS === "sea") {
    try {
      const raw = typeof sea.getAsset === "function" ? sea.getAsset(assetKey) : undefined;
      return toBuffer(raw);
    } catch {
      // key 不存在时不同 Node 版本有的返回 undefined、有的抛错，一律按「没有这份资产」处理，
      // 由调用方给出中文可诊断的错误（别让一个 Undefined 资产把请求打成裸栈）。
      return null;
    }
  }

  if (ASSETS === "dir") {
    try {
      return fs.readFileSync(path.join(ASSET_DIR, assetKey));
    } catch {
      return null;
    }
  }

  return null;
}

function readAssetString(key) {
  const buffer = readAssetBuffer(key);
  return buffer ? buffer.toString("utf8") : "";
}

function packagedInfo() {
  return { packaged: PACKAGED, source: ASSETS, assetDir: ASSET_DIR };
}

module.exports = {
  PACKAGED,
  RUNNING_AS_EXECUTABLE,
  assetSource,
  packagedInfo,
  normalizeKey,
  readAssetBuffer,
  readAssetString,
};
