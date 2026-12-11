// 「桌面窗口」这一层用系统里已有的浏览器充当宿主，而不是给 Node 塞一个嵌窗口库。
//
// 理由不是省事，是 SEA 的硬限制：实测快照内 require() 读不到 exe 旁边的磁盘文件
// （报 `No such built-in module: <绝对路径>`），所以任何 .node 原生插件（webview/napi、
// node-gtk 之类）都没法打进单文件；要窗口就只能再带一个宿主进程，那等于把刚建好的
// 「一个 exe 交付」推翻，还得给三平台 CI 加 Rust 或 Electron。
// 而 Edge / Chrome 的 `--app=<url>` 能开出一个没有地址栏、没有标签页的独立窗口，
// 视觉上就是原生 app，且只用到内置的 child_process——工程复杂度几乎为零。
//
// 一条铁律：这一层的任何失败都**不许影响服务启动**。用户机器上可能只有 Firefox、
// 也可能干脆没装 Chrome；起不来窗口至少还能自己复制网址访问。
const fs = require("fs");
const path = require("path");
const childProcess = require("child_process");

const { DATA_DIR } = require("./data-dir.ts");
const { RUNNING_AS_EXECUTABLE } = require("./packaged.ts");

// 独立窗口默认尺寸。太小会挤压题面里的代码块，太大在 1080p 笔记本上会被任务栏切掉。
const DEFAULT_WINDOW_SIZE = "1240x860";

// 浏览器配置的默认落点，挂在运行数据目录下（和账号表、会话、作业同一处，好找也好清）。
const PROFILE_SUBDIR = "browser-profile";

// 显式写这几个值才回去用浏览器自己的配置。默认是隔离，理由见 resolveProfileDir。
const REUSE_BROWSER_VALUES = new Set(["browser", "default", "shared", "reuse", "none", "off"]);

const TRUTHY = new Set(["1", "true", "yes", "on"]);
const FALSY = new Set(["0", "false", "no", "off", ""]);

// Windows 路径必须显式用反斜杠拼：`path.join` 的分隔符取决于**当前进程**的平台，
// 在 Linux 上会拼出 `C:\Program Files/Microsoft/Edge/...` 这种两边都不是的串——
// 既查不到真文件，也会让跨平台注入的测试断言失效（CI 就是这么红的）。
// 根目录取不到（例如服务在系统账户下跑，没有 LOCALAPPDATA）时直接不产出候选，
// 否则拼出 `360se6\Application\360se.exe` 这种相对路径会去当前工作目录找浏览器。
function winJoin(root: string, ...parts: string[]) {
  return root ? [root].concat(parts).join("\\") : null;
}

// 取文件名同理不能直接用 path.basename：POSIX 下它不认反斜杠，
// 会把整条 `C:\...\msedge.exe` 当文件名打给用户。
function baseName(target: string) {
  return String(target).split(/[\\/]/).pop() || String(target);
}

// 各平台「能当 app 宿主」的可执行文件位置。只列绝对路径，不做 PATH 查找：
// 分发给别人用的机器上 `chrome` 通常不在 PATH 里，但一定在这些安装位置。
//
// Windows 一栏特意带上 360 / QQ / 搜狗 / CentBrowser 这些国产壳：它们都是 Chromium 内核、
// 认 `--app`，而学员机器上装它们的概率明显高于原版 Chrome。顺序即优先级——Edge 最先，
// Win10/11 自带，命中率最高。
function appHostCandidates(platform: string, env: any) {
  const localAppData = env.LOCALAPPDATA || "";
  const roaming = env.APPDATA || "";
  const programFiles = env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)";
  const programFilesW64 = env.ProgramFiles || "C:\\Program Files";

  if (platform === "win32") {
    return [
      winJoin(programFilesW64, "Microsoft", "Edge", "Application", "msedge.exe"),
      winJoin(programFiles, "Microsoft", "Edge", "Application", "msedge.exe"),
      winJoin(localAppData, "Microsoft", "Edge", "Application", "msedge.exe"),
      winJoin(programFilesW64, "Google", "Chrome", "Application", "chrome.exe"),
      winJoin(programFiles, "Google", "Chrome", "Application", "chrome.exe"),
      winJoin(localAppData, "Google", "Chrome", "Application", "chrome.exe"),
      winJoin(programFilesW64, "BraveSoftware", "Brave-Browser", "Application", "brave.exe"),
      winJoin(programFiles, "Chrome", "Application", "chrome.exe"),
      winJoin(localAppData, "CentBrowser", "Application", "chrome.exe"),
      winJoin(localAppData, "360ChromeX", "Chrome", "Application", "360ChromeX.exe"),
      winJoin(roaming, "360se6", "Application", "360se.exe"),
      winJoin(programFiles, "360", "360se6", "Application", "360se.exe"),
      winJoin(programFiles, "Tencent", "QQBrowser", "QQBrowser.exe"),
      winJoin(roaming, "SogouExplorer", "SogouExplorer", "SogouExplorer.exe"),
      winJoin(localAppData, "Programs", "Opera", "opera.exe"),
      winJoin(localAppData, "Vivaldi", "Application", "vivaldi.exe"),
    ].filter(Boolean);
  }

  if (platform === "darwin") {
    return [
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
      "/Applications/Chromium.app/Contents/MacOS/Chromium",
      "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
    ];
  }

  return [
    "/usr/bin/google-chrome-stable",
    "/usr/bin/google-chrome",
    "/usr/bin/microsoft-edge",
    "/usr/bin/microsoft-edge-stable",
    "/usr/bin/brave-browser",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/snap/bin/chromium",
  ];
}

function findAppHost(deps: any = {}) {
  const platform = deps.platform || process.platform;
  const env = deps.env || process.env;
  const existsSync = deps.existsSync || fs.existsSync;

  const found = appHostCandidates(platform, env).filter((candidate) => existsSync(candidate));
  return found.length ? found[0] : null;
}

// 默认给这个窗口单开一份浏览器配置，**不碰用户自己浏览器里的数据**。
//
// 之前默认复用现有配置，理由是「关掉窗口重开还在登录态」；但免登录版把这条理由抽掉了
// （会话是服务端自动发的，跟浏览器配置无关），而复用的代价是实的：
//   1. `--app` 窗口与用户日常那个浏览器实例共用 user-data-dir，Chromium 会把它当成
//      同一个浏览器的又一个标签页进程——已经开着浏览器时新窗口经常起不来，或退化成
//      在现有窗口里开标签，无地址栏的设计直接失效；
//   2. 学员机房里这是别人的电脑，程序不该读写人家的账号、扩展与历史；
//   3. 隔离目录出问题时删掉即可复位，复用配置时想复位只能重置整个浏览器。
// 需要退回旧行为（例如要求保留浏览器里的登录态）时显式写 TUTTI_BROWSER_PROFILE_DIR=browser。
function resolveProfileDir(env: any = process.env, dataDir: string = DATA_DIR) {
  const raw = String((env ? env.TUTTI_BROWSER_PROFILE_DIR : "") || "").trim();

  if (raw) {
    return REUSE_BROWSER_VALUES.has(raw.toLowerCase()) ? "" : raw;
  }
  // 数据目录取不到（异常环境）时不隔离，退回浏览器自身配置，至少窗口能开出来。
  return dataDir ? path.join(dataDir, PROFILE_SUBDIR) : "";
}

// `--no-first-run` / `--no-default-browser-check` 是给隔离配置兜底的：新 profile 第一次启动时
// Edge/Chrome 会插一个「欢迎使用 / 设为默认浏览器」的引导窗口，把 app 窗口盖在后面，
// 现场看起来就像「双击没反应」。这两个参数在已有配置上是空操作。
function buildAppArgs(url: string, env: any = process.env, dataDir: string = DATA_DIR) {
  const size = String((env ? env.TUTTI_WINDOW_SIZE : "") || DEFAULT_WINDOW_SIZE).replace(/x/i, ",");
  const args = [
    `--app=${url}`,
    `--window-size=${size}`,
    "--no-first-run",
    "--no-default-browser-check",
  ];

  const profileDir = resolveProfileDir(env, dataDir);
  if (profileDir) {
    args.push(`--user-data-dir=${profileDir}`);
  }
  return args;
}

// 找不到 Chromium 系内核时退回系统默认浏览器。这里不能用 shell 的 start 语法糖——
// Windows 上 `start` 是 cmd 的内建命令，spawn 不出它，必须显式跑 cmd.exe；
// 且第一个引号参数是「窗口标题」占位，漏掉会把 URL 当成标题而什么都不打开。
function fallbackLauncher(platform: string, url: string, existsSync = fs.existsSync) {
  if (platform === "win32") {
    return {
      bin: process.env.ComSpec || "C:\\Windows\\System32\\cmd.exe",
      args: ["/c", "start", "", url],
    };
  }
  if (platform === "darwin") {
    return { bin: "/usr/bin/open", args: [url] };
  }
  if (existsSync("/usr/bin/xdg-open") || existsSync("/bin/xdg-open")) {
    return { bin: "xdg-open", args: [url] };
  }
  return null;
}

// 到底开不开窗口的判定，单独抽出来才能被测试逐条覆盖（否则只能靠真开浏览器验证）。
//
// 优先级：显式参数 --open / --no-open > 环境变量 TUTTI_OPEN > 默认值。
// 默认值是「单文件二进制 且 stdout 是终端」才开：双击 exe 的人要的就是一个窗口；
// 而 CI、nohup、容器里的 stdout 是管道，不满足条件——否则 Release 冒烟会在 runner 上
// 弹出真浏览器，服务器部署也会莫名多出个进程。
function resolveOpenChoice(options: any = {}, context: any = {}) {
  if (options.open === true) return true;
  if (options.open === false) return false;

  const raw = context.env ? context.env.TUTTI_OPEN : process.env.TUTTI_OPEN;
  if (raw !== undefined && raw !== null && TRUTHY.has(String(raw).toLowerCase())) return true;
  if (raw !== undefined && raw !== null && FALSY.has(String(raw).toLowerCase())) return false;

  const isExecutable =
    context.RUNNING_AS_EXECUTABLE === undefined
      ? RUNNING_AS_EXECUTABLE
      : context.RUNNING_AS_EXECUTABLE;
  const isTTY =
    context.isTTY === undefined ? Boolean(process.stdout.isTTY) : Boolean(context.isTTY);
  return Boolean(isExecutable && isTTY);
}

// 浏览器里访问的地址：绑 0.0.0.0 时不能用 localhost——现代 Windows 上 localhost
// 会先解析成 ::1，而服务只监听 IPv4，窗口会直接白屏；这里统一换成 127.0.0.1。
function loopbackUrl(host: string, port: number) {
  const wildcard = !host || host === "0.0.0.0" || host === "::" || host === "0::0" || host === "*";
  const target = wildcard || host === "localhost" || host === "::1" ? "127.0.0.1" : host;
  return `http://${target}:${port}`;
}

function openLocalUi(url: string, deps: any = {}) {
  if (!url) return { ok: false, mode: "none", detail: "没有可用的访问地址" };

  const platform = deps.platform || process.platform;
  const env = deps.env || process.env;
  const existsSync = deps.existsSync || fs.existsSync;
  const spawn = deps.spawn || childProcess.spawn;
  const dataDir = deps.dataDir === undefined ? DATA_DIR : deps.dataDir;

  // 逃生通道：绿色版/便携版浏览器、或像开发机这种根本没注册安装位置的情况，
  // 直接指到可执行文件即可，不必让用户为了一个窗口去装软件。
  const override = env.TUTTI_BROWSER_PATH;
  const appHost = override
    ? existsSync(override)
      ? override
      : undefined
    : findAppHost({ platform, env, existsSync });

  if (override && appHost === undefined) {
    return { ok: false, mode: "none", detail: `TUTTI_BROWSER_PATH 指向的文件不存在：${override}` };
  }

  const plan = appHost
    ? { bin: appHost, args: buildAppArgs(url, env, dataDir), mode: "app" }
    : (() => {
        const fallback = fallbackLauncher(platform, url, existsSync);
        return fallback ? { ...fallback, mode: "browser" } : null;
      })();

  if (!plan) {
    return {
      ok: false,
      mode: "none",
      detail: "本机没有可用的浏览器宿主（Chromium 系与 xdg-open 都没找到）",
    };
  }

  try {
    const child = spawn(plan.bin, plan.args, {
      stdio: "ignore",
      detached: true,
      windowsHide: true,
      env,
    });

    // spawn 的 ENOENT 是异步以 'error' 事件抛的，不接住会变成 unhandled error 把服务带崩。
    if (child && typeof child.on === "function") {
      child.on("error", () => {});
      if (typeof child.unref === "function") child.unref();
    }
    return {
      ok: true,
      mode: plan.mode,
      detail: baseName(plan.bin),
      // 只有 app 宿主这条路能隔离；退回系统默认浏览器（可能是 Firefox）时不认这些参数。
      isolated: plan.mode === "app" && Boolean(resolveProfileDir(env, dataDir)),
    };
  } catch (error: any) {
    // Node 18.20+ 出于安全修复拒绝直接 spawn .bat/.cmd（EINVAL），所以把 TUTTI_BROWSER_PATH
    // 指到包装脚本只会得到这条错误——提前说清根因，免得现场怀疑是安全软件拦的。
    const batchHint = /\.(bat|cmd)$/i.test(plan.bin)
      ? "（请指向浏览器本体，.bat/.cmd 包装脚本不能直接启动）"
      : "";
    return {
      ok: false,
      mode: plan.mode,
      detail: `启动浏览器失败：${error && error.message ? error.message : error}${batchHint}`,
    };
  }
}

module.exports = {
  DEFAULT_WINDOW_SIZE,
  PROFILE_SUBDIR,
  appHostCandidates,
  buildAppArgs,
  fallbackLauncher,
  findAppHost,
  loopbackUrl,
  openLocalUi,
  resolveOpenChoice,
  resolveProfileDir,
};
