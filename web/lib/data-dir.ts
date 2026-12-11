const fs = require("fs");
const path = require("path");
const os = require("os");

const { RUNNING_AS_EXECUTABLE } = require("./packaged.ts");

// 运行期「可写」数据目录：会话文件、上传规则、学员作业都落在这里。
// 与题库、账号表（data/ 下的只读真源）分开：这份数据是运行期长出来的，不能跟着代码走。
const APP_DIR = path.join(__dirname, "..");
const EXE_DIR = path.dirname(process.execPath);

// 各平台约定的用户数据目录。单文件二进制没有「仓库」可依附，落盘位置必须换一套口径：
//   · 首选 exe 旁边的 data/ —— 绿色分发时用户一眼能找到自己的账号表与作业，U 盘拷贝也带得走；
//   · 装进 C:\Program Files 之类只读位置时 exe 目录写不进去，退回系统用户数据目录，
//     而不是像以前那样指向 web/data（那个目录在快照里根本不存在，写会失败、告警还看不出根因）。
function platformDataDir() {
  const home = os.homedir();
  if (process.platform === "win32") {
    return path.join(process.env.LOCALAPPDATA || path.join(home, "AppData", "Local"), "tutti");
  }
  if (process.platform === "darwin") {
    return path.join(home, "Library", "Application Support", "tutti");
  }
  return path.join(process.env.XDG_DATA_HOME || path.join(home, ".local", "share"), "tutti");
}

function canWriteHere(dir) {
  try {
    fs.accessSync(dir, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

function packagedDefaultDataDir() {
  const beside = path.join(EXE_DIR, "data");
  return canWriteHere(EXE_DIR) ? beside : platformDataDir();
}

const DEFAULT_DATA_DIR = RUNNING_AS_EXECUTABLE
  ? packagedDefaultDataDir()
  : path.join(APP_DIR, "data");

// 开发态默认落在 web/data：单机跑够用，但更新代码时容易被一并覆盖，
// 长期使用或换机器时用 TUTTI_DATA_DIR 指到应用目录之外的固定位置。
const DATA_DIR = path.resolve(process.env.TUTTI_DATA_DIR || DEFAULT_DATA_DIR);

function isInsideAppDir(dir = DATA_DIR) {
  // 单文件里「应用目录」就是 exe 所在目录，数据本就该落在它旁边（或用户目录），
  // 这条「随应用一起被覆盖」的告警只在开发态有意义，别在成品里报假警。
  if (RUNNING_AS_EXECUTABLE) return false;
  const relative = path.relative(APP_DIR, dir);
  return Boolean(relative) && !relative.startsWith("..") && !path.isAbsolute(relative);
}

// 探针写文件再删掉：比 existsSync 更能反映「真的能写」。
function ensureWritable(dir = DATA_DIR) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const probe = path.join(dir, `.write-probe-${process.pid}`);
    fs.writeFileSync(probe, "");
    fs.unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

module.exports = {
  DATA_DIR,
  ensureWritable,
  isInsideAppDir,
};
