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
const childProcess = require("child_process");

const { RUNNING_AS_EXECUTABLE } = require("./packaged.ts");

// 独立窗口默认尺寸。太小会挤压题面里的代码块，太大在 1080p 笔记本上会被任务栏切掉。
const DEFAULT_WINDOW_SIZE = "1240x860";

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

// `--user-data-dir` 默认不传：用浏览器现有配置，学员的登录状态在窗口重开后还在。
// 需要给 exe 单开一份隔离配置时再设 TUTTI_BROWSER_PROFILE_DIR。
function buildAppArgs(url: string, env: any = process.env) {
  const size = String(env.TUTTI_WINDOW_SIZE || DEFAULT_WINDOW_SIZE).replace(/x/i, ",");
  const args = [`--app=${url}`, `--window-size=${size}`];

  if (env.TUTTI_BROWSER_PROFILE_DIR) {
    args.push(`--user-data-dir=${env.TUTTI_BROWSER_PROFILE_DIR}`);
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
    ? { bin: appHost, args: buildAppArgs(url, env), mode: "app" }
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
    return { ok: true, mode: plan.mode, detail: baseName(plan.bin) };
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
  appHostCandidates,
  buildAppArgs,
  fallbackLauncher,
  findAppHost,
  loopbackUrl,
  openLocalUi,
  resolveOpenChoice,
};
