// 单文件二进制（Node SEA）的入口。开发态请继续 `node web/server.ts`，本文件不进那条路径。
//
// 为什么要单独一个入口：SEA 一份配置只能带一个 main 脚本，可分发出去的 exe 至少要干两件事——
// 起服务、管账号表。所以这里做一层子命令分发，而不是把 CLI 逻辑塞进服务端。
//
// 实测过的一条 Node 行为：exe 的 process.argv 形如 [exe, exe, ...用户参数]
// （argv[1] 重复了可执行文件路径，不是脚本名），分发逻辑按 argv[2] 起算才对。
const path = require("path");

const { boot, reportBootFailure, readPackagedInfo } = require("./server.ts");
const { DATA_DIR } = require("./lib/data-dir.ts");
const { ACCOUNTS_CLI } = require("./lib/cli-hint.ts");
const auth = require("./lib/auth.ts");
const openLogin = require("./lib/open-login.ts");
const manageAccounts = require("../scripts/manage-accounts.ts");

const CLI = "tutti";

function usage() {
  console.log(`刷题助手（${CLI}）单文件版

用法:
  ${CLI} serve [--port=3000] [--host=127.0.0.1] [--open|--no-open]
      启动网页版服务。不带参数直接运行 ${CLI} 时等价于 serve。
      在终端里双击/运行本程序会自动开一个应用窗口（优先用已装的 Edge/Chrome 起
      无地址栏的独立窗口，没有则退回系统默认浏览器）；不想要窗口就加 --no-open。
      默认只监听 127.0.0.1（本机）。要让同一网络里别人也能访问，显式写 --host=0.0.0.0。

  ${CLI} gui
      等价于 ${CLI} serve --open，强制开窗口（CI/管道里也开）。

  ${CLI} accounts <init|list|add|courses|passwd|remove> [参数]
      管理账号表（与 ${ACCOUNTS_CLI} 同一份数据、同一套规则）。
      免登录模式下可以完全不碰这条命令。

  ${CLI} version
      打印打包版本、构建时间与运行数据目录。

  ${CLI} help
      显示本帮助。

运行数据目录: ${DATA_DIR}
  会话、上传规则、学员作业与浏览器窗口配置都在这里；换目录用环境变量 TUTTI_DATA_DIR。
  登录校验: ${openLogin.OPEN_LOGIN ? "已关闭（打开浏览器即用）" : "已启用（需要 accounts init 生成的口令）"}

环境变量与源码部署一致，常用几项：
  PORT / HOST / TUTTI_DATA_DIR / TUTTI_SESSION_STORE / TUTTI_COOKIE_SECURE /
  TUTTI_TRUST_PROXY / TUTTI_REQUEST_TIMEOUT_SEC
登录开关：
  TUTTI_OPEN_LOGIN=0 恢复账号口令校验（单文件版默认免登录，源码部署默认要登录）；
  TUTTI_OPEN_LOGIN=1 反过来强制免登录。
窗口相关另有四项：
  TUTTI_OPEN=0|1 覆盖自动开窗口的判定；TUTTI_WINDOW_SIZE=1240x860 改窗口尺寸；
  TUTTI_BROWSER_PATH=<可执行文件> 指定宿主浏览器（便携版/绿色版走这条）；
  TUTTI_BROWSER_PROFILE_DIR=<目录> 改浏览器配置落点；写 browser 则复用浏览器自身配置
  （默认是数据目录下的独立配置，不去读写用户浏览器里的账号、扩展与历史）。
完整清单见仓库 README 的「部署与运行」。`);
}

// `--port=8080` 与 `--port 8080` 都收：命令行里少写一个等号就静默回到 3000，
// 是分发出去后最常见的现场问题。
function parseServeOptions(args: string[]) {
  const options: any = {};

  for (let index = 0; index < args.length; index += 1) {
    const token = String(args[index] || "");
    const match = /^--(port|host|open|no-open)(?:=(.*))?$/.exec(token);
    if (!match) continue;

    const [, name, inlineValue] = match;

    if (name === "open" || name === "no-open") {
      // 这两个是开关，不吃后面的值：写成 `--open 8080` 时 8080 不能被当成参数吞掉。
      const wantOpen = name === "open";
      const negated =
        inlineValue !== undefined &&
        ["0", "false", "no", "off"].includes(inlineValue.toLowerCase());
      options.open = negated ? !wantOpen : wantOpen;
      continue;
    }

    const value = inlineValue === undefined ? String(args[index + 1] || "") : inlineValue;
    if (inlineValue === undefined && value) index += 1;
    if (!value) continue;

    if (name === "port") {
      const port = Number(value);
      if (!Number.isInteger(port) || port < 0 || port > 65535) {
        console.error(`--port 需要 0–65535 的整数，收到：${value}`);
        process.exitCode = 1;
        return null;
      }
      options.port = port;
    } else {
      options.host = value;
    }
  }

  return options;
}

function runServe(args) {
  const options = parseServeOptions(args);
  if (!options) return Promise.resolve();

  // 打包后没有仓库可读，账号表是运行期生成的。仅在校验口令时这才是拦路问题：
  // 一个账号都没有 = 谁都登录不了，现场最容易误判成「程序坏了」，所以直接给出下一步命令。
  // 免登录模式下没有这件事，提示反而会把人支去建一个用不上的账号。
  if (!openLogin.OPEN_LOGIN) {
    let noAccounts = false;
    try {
      noAccounts = !auth.readAccounts().users.length;
    } catch {
      noAccounts = true;
    }
    if (noAccounts) {
      console.warn(`未发现任何账号，先执行：${CLI} accounts init`);
      console.warn(`账号表位置: ${path.join(DATA_DIR, "accounts.json")}`);
      console.warn("");
    }
  }

  return boot(options).catch((error) => reportBootFailure(error, options));
}

function runVersion() {
  const info = readPackagedInfo();
  if (!info) {
    // 源码态跑到这里说明入口被直接 require 了（正常分发路径不会这样）。
    console.log(`${CLI} version: 非单文件运行（Node ${process.version}）`);
    return;
  }
  console.log(`${CLI} ${info.version}`);
  console.log(`  构建时间: ${info.builtAt || "未知"}`);
  console.log(`  打包 Node: ${info.nodeVersion || "未知"}（运行期 Node ${process.version}）`);
  console.log(`  构建目标: ${info.platform || "未知"}/${info.arch || "未知"}`);
  console.log(`  运行数据目录: ${DATA_DIR}`);
}

function dispatch() {
  const args = process.argv.slice(2);
  const command = String(args[0] || "serve");
  const rest = args.slice(1);

  switch (command) {
    case "serve":
    case "start":
      return runServe(rest);

    case "gui":
      // 语义糖：gui = serve --open。放在同一个 runServe 里，避免两份参数解析漂移。
      return runServe(rest.concat("--open"));

    case "accounts":
      // 复用 scripts/manage-accounts.ts 的实现：两端共用同一份读写逻辑，
      // 不在 exe 里另写一套账号操作，免得口令策略、会话吊销这些行为两处漂移。
      // 位次对齐：把 [exe, exe, accounts, ...] 还原成 [exe, 脚本名, <子命令>, ...]。
      return manageAccounts.main([process.argv[0], "manage-accounts.ts"].concat(rest));

    case "version":
    case "--version":
    case "-v":
      runVersion();
      return Promise.resolve();

    case "help":
    case "--help":
    case "-h":
      usage();
      return Promise.resolve();

    default:
      console.error(`未知命令: ${command}`);
      usage();
      process.exitCode = 1;
      return Promise.resolve();
  }
}

// 打包脚本把本模块当作 SEA main 直接执行；源码态 `node web/sea-entry.ts` 同样能跑。
if (require.main === module || require.main === undefined) {
  dispatch();
}

module.exports = { dispatch, parseServeOptions, usage };
