// 「桌面窗口」这一层的回归。全部走依赖注入（platform / env / existsSync / spawn），
// 所以在 CI 的无界面 runner 上也能跑，绝不会真的把浏览器拉起来。
//
// 这一层最需要守住的不是「能不能开窗口」，而是两条反向性质：
//   1. 判定条件要窄——CI、nohup、容器里不许自动开（否则 Release 冒烟会在 runner 上弹浏览器）；
//   2. 任何失败都不许影响服务启动——用户机器上可能只有 Firefox，也可能一个 Chromium 系都没有。
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const {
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
} = require("../web/lib/open-window.ts");

const URL = "http://127.0.0.1:3000";
const NOTHING_EXISTS = () => false;

// 断言里不许用 path.basename / path.isAbsolute：它们在 Linux 上不认反斜杠，
// 会把 `C:\a\msedge.exe` 当成一个「相对路径的文件名」，而这条测试三个平台都要跑。
const baseOf = (target: string) => target.split(/[\\/]/).pop();
const isWinAbsolute = (target: string) => /^[A-Za-z]:\\/.test(target);

function fakeSpawn(records: any = { calls: [] }) {
  return (bin, args, options) => {
    records.calls.push({ bin, args, options });
    return { on() {}, unref() {} };
  };
}

test("自动开窗口的判定：参数 > 环境变量 > 默认（单文件二进制且是终端）", () => {
  const exe = { RUNNING_AS_EXECUTABLE: true, isTTY: true, env: {} };

  // 默认值这一支是整套设计的关键：双击 exe 的人要窗口，CI 不要。
  assert.equal(resolveOpenChoice({}, exe), true, "单文件 + 终端 → 自动开");
  assert.equal(
    resolveOpenChoice({}, { ...exe, isTTY: false }),
    false,
    "stdout 是管道（CI/nohup）→ 不开",
  );
  assert.equal(
    resolveOpenChoice({}, { RUNNING_AS_EXECUTABLE: false, isTTY: true, env: {} }),
    false,
    "源码态开发调试 → 不自动开，免得每次跑测试弹一个窗口",
  );

  // 显式参数压过环境变量，方向两侧都要成立。
  assert.equal(resolveOpenChoice({ open: false }, { ...exe, env: { TUTTI_OPEN: "1" } }), false);
  assert.equal(
    resolveOpenChoice(
      { open: true },
      { RUNNING_AS_EXECUTABLE: false, isTTY: false, env: { TUTTI_OPEN: "0" } },
    ),
    true,
  );

  // 环境变量的取值口径与仓库里其他开关一致。
  assert.equal(
    resolveOpenChoice({}, { ...exe, env: { TUTTI_OPEN: "0" } }),
    false,
    "TUTTI_OPEN=0 要能关掉",
  );
  assert.equal(resolveOpenChoice({}, { ...exe, isTTY: false, env: { TUTTI_OPEN: "true" } }), true);
  assert.equal(
    resolveOpenChoice(
      {},
      { RUNNING_AS_EXECUTABLE: false, isTTY: true, env: { TUTTI_OPEN: "yes" } },
    ),
    true,
  );
  assert.equal(
    resolveOpenChoice({}, { ...exe, env: { TUTTI_OPEN: "随便写点什么" } }),
    true,
    "无法识别的取值落回默认判定，不静默关掉",
  );
});

test("给浏览器的地址一律走 127.0.0.1，不写 localhost", () => {
  // 绑 0.0.0.0 时用 localhost 会被解析成 ::1 而连不上（Windows 上是默认行为），窗口直接白屏。
  assert.equal(loopbackUrl("0.0.0.0", 3000), "http://127.0.0.1:3000");
  assert.equal(loopbackUrl("", 8080), "http://127.0.0.1:8080");
  assert.equal(loopbackUrl("::", 3000), "http://127.0.0.1:3000");
  assert.equal(loopbackUrl("localhost", 3000), "http://127.0.0.1:3000");
  assert.equal(loopbackUrl("::1", 3000), "http://127.0.0.1:3000");
  // 显式绑到某个网卡地址时，就用那个地址开——不然本机双网卡时窗口连的是另一张卡。
  assert.equal(loopbackUrl("192.168.1.20", 3000), "http://192.168.1.20:3000");
});

test("宿主查找只认已知安装位置，查不到就返回 null", () => {
  const winEnv = {
    LOCALAPPDATA: "C:\\Users\\a\\AppData\\Local",
    ProgramFiles: "C:\\Program Files",
  };
  const candidates = appHostCandidates("win32", winEnv);
  assert.ok(candidates.length >= 4, "Windows 应同时覆盖 Edge 与 Chrome 的三个常见安装根");
  candidates.forEach((candidate) =>
    assert.ok(isWinAbsolute(candidate), `候选必须是带盘符的绝对路径: ${candidate}`),
  );

  const edge = candidates.find((candidate) => candidate.endsWith("msedge.exe"));
  const chrome = candidates.find((candidate) => candidate.endsWith("chrome.exe"));
  assert.ok(edge && chrome);

  // 拿不到某个安装根目录（服务在系统账户下跑就没有 LOCALAPPDATA）时必须整条不产出，
  // 而不是拼出 `360se6\Application\360se.exe` 这种相对路径去当前工作目录找浏览器。
  // 这条正是 CI 第一次红的时候暴露出来的。
  appHostCandidates("win32", {}).forEach((candidate) =>
    assert.ok(isWinAbsolute(candidate), `缺环境变量时也必须绝对路径: ${candidate}`),
  );
  assert.ok(
    appHostCandidates("win32", {}).length >= 4,
    "Program Files 的默认值要顶上，不能只剩几条",
  );
  // 两个都在时优先 Edge：Win10/11 自带，命中率高于 Chrome。
  assert.equal(
    findAppHost({ platform: "win32", env: winEnv, existsSync: (p) => p === edge || p === chrome }),
    edge,
  );
  assert.equal(
    findAppHost({ platform: "win32", env: winEnv, existsSync: (p) => p === chrome }),
    chrome,
  );
  assert.equal(
    findAppHost({ platform: "linux", env: {}, existsSync: NOTHING_EXISTS }),
    null,
    "一个都没有就是没有",
  );
});

test("app 模式的参数写法：无地址栏窗口 + 默认隔离浏览器配置", () => {
  const args = buildAppArgs(URL, {}, "/tmp/tutti-data");
  assert.equal(args[0], `--app=${URL}`, "--app 必须是第一个参数");
  assert.equal(args[1], "--window-size=1240,860", "Chrome 系只吃逗号分隔的尺寸，x 要换掉");

  // 隔离出来的 profile 是全新的，不压掉首启引导就会盖出一个「欢迎使用 / 设为默认浏览器」窗口，
  // 现场看起来像「双击没反应」。
  assert.ok(args.includes("--no-first-run"), "要压掉浏览器首次运行引导");
  assert.ok(args.includes("--no-default-browser-check"), "要压掉默认浏览器询问");

  // 比较前把分隔符归一化：path.join 按当前平台拼，这条测试三个平台都要跑。
  const profileArg = args.find((arg) => arg.startsWith("--user-data-dir=")) || "";
  assert.equal(
    profileArg.replace(/[\\/]/g, "/"),
    `--user-data-dir=/tmp/tutti-data/${PROFILE_SUBDIR}`,
    "默认给窗口单开一份配置，不碰用户浏览器里的账号与历史",
  );

  // 显式指定目录时原样透传，不再拼到数据目录下面。
  assert.ok(
    buildAppArgs(
      URL,
      { TUTTI_BROWSER_PROFILE_DIR: "D:\\tmp\\profile" },
      "/tmp/tutti-data",
    ).includes("--user-data-dir=D:\\tmp\\profile"),
  );

  // 尺寸参数与隔离互不影响。
  assert.ok(
    buildAppArgs(URL, { TUTTI_WINDOW_SIZE: "1000x700" }, "/tmp/tutti-data").includes(
      "--window-size=1000,700",
    ),
  );
  assert.equal(DEFAULT_WINDOW_SIZE, "1240x860");
});

test("TUTTI_BROWSER_PROFILE_DIR 写 browser 才复用浏览器自身配置", () => {
  // 复用是明确选项而不是默认：机房里那是别人的电脑，且共用 user-data-dir 时 Chromium 会把
  // app 窗口并进已经开着的浏览器实例，无地址栏的设计就失效了。
  ["browser", "default", "shared", "reuse", "none", "off", "BROWSER"].forEach((value) => {
    assert.deepEqual(resolveProfileDir({ TUTTI_BROWSER_PROFILE_DIR: value }, "/tmp/d"), "");
  });

  assert.equal(resolveProfileDir({}, "/tmp/d"), path.join("/tmp/d", PROFILE_SUBDIR));
  assert.equal(
    resolveProfileDir({ TUTTI_BROWSER_PROFILE_DIR: "   " }, "/tmp/d"),
    path.join("/tmp/d", PROFILE_SUBDIR),
  );
  assert.equal(
    resolveProfileDir({ TUTTI_BROWSER_PROFILE_DIR: "E:\\edge-profile" }, "/tmp/d"),
    "E:\\edge-profile",
  );

  // 取不到数据目录（异常环境）时退回「不传 --user-data-dir」，至少窗口能开出来，
  // 而不是拼出一个以分隔符开头的怪路径让浏览器去根目录建配置。
  assert.equal(resolveProfileDir({}, ""), "");
  assert.ok(
    !buildAppArgs(URL, {}, "").some((arg) => arg.startsWith("--user-data-dir")),
    "空数据目录时不该产出半截路径",
  );
});

test("退回系统默认浏览器的三条路径都成立", () => {
  const win = fallbackLauncher("win32", URL);
  // `start` 是 cmd 的内建命令，spawn 不出来，必须走 cmd.exe /c；
  // 且 start 的第一个参数是「窗口标题」，漏掉那对空引号会把 URL 当标题，什么都不打开。
  assert.equal(win.args[0], "/c");
  assert.deepEqual(win.args.slice(1), ["start", "", URL]);

  assert.deepEqual(fallbackLauncher("darwin", URL), { bin: "/usr/bin/open", args: [URL] });

  assert.deepEqual(
    fallbackLauncher("linux", URL, (p) => p === "/usr/bin/xdg-open"),
    {
      bin: "xdg-open",
      args: [URL],
    },
  );
  assert.equal(fallbackLauncher("linux", URL, NOTHING_EXISTS), null);
});

test("开窗口这条路径不阻塞、不上抛，失败只留一行提示", () => {
  // 正常路径：注入假 spawn，断言参数与 detached/stdio——服务绝不能因为等浏览器而挂住。
  const records = { calls: [] };
  const spawnStub = fakeSpawn(records);
  const edgePath = "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe";
  const ok = openLocalUi(URL, {
    platform: "win32",
    env: {},
    dataDir: "/tmp/tutti-data",
    existsSync: (p) => p === edgePath,
    spawn: spawnStub,
  });
  assert.deepEqual(
    { ok: ok.ok, mode: ok.mode, detail: ok.detail, isolated: ok.isolated },
    { ok: true, mode: "app", detail: "msedge.exe", isolated: true },
    "成功时要报出用的是哪个宿主、有没有隔离配置，现场才好自查",
  );
  assert.equal(records.calls.length, 1);
  assert.equal(records.calls[0].bin, edgePath);
  assert.equal(records.calls[0].args[0], `--app=${URL}`);
  assert.equal(
    records.calls[0].args.filter((arg) => arg.startsWith("--user-data-dir=")).length,
    1,
    "app 宿主必须带上隔离配置参数",
  );
  assert.equal(records.calls[0].options.detached, true, "必须脱管，浏览器退出不能带走服务");
  assert.equal(records.calls[0].options.stdio, "ignore");
  assert.ok(records.calls[0].options.windowsHide, "不要额外弹一个控制台窗口");

  // spawn 同步抛错（例如 cmd.exe 被安全策略拦掉）只能变成一行提示，不许冒到 boot()。
  const throwing = openLocalUi(URL, {
    platform: "win32",
    env: {},
    existsSync: (p) => p === edgePath,
    spawn: () => {
      throw new Error("spawn EPERM");
    },
  });
  assert.equal(throwing.ok, false);
  assert.match(throwing.detail, /spawn EPERM/);

  // 一个宿主都没有：给中文根因，让现场知道是「没浏览器」而不是「程序坏了」。
  const none = openLocalUi(URL, {
    platform: "linux",
    env: {},
    existsSync: NOTHING_EXISTS,
    spawn: spawnStub,
  });
  assert.equal(none.ok, false);
  assert.equal(none.mode, "none");
  assert.match(none.detail, /没有可用的浏览器宿主/);

  assert.equal(openLocalUi("", { spawn: spawnStub }).ok, false);
  assert.equal(records.calls.length, 1, "以上失败路径都不该真的 spawn");
});

test("子进程 error 事件必须被注册，否则会炸掉服务", () => {
  const events: string[] = [];
  const result = openLocalUi(URL, {
    platform: "darwin",
    env: {},
    existsSync: (p) => p === "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    spawn: () => ({
      on: (event) => events.push(event),
      unref: () => {},
    }),
  });
  assert.equal(result.ok, true);
  assert.deepEqual(events, ["error"], "必须注册 error 监听（Node 对无监听器的 'error' 会抛出）");
});

test("TUTTI_BROWSER_PATH 是逃生通道：便携版浏览器直接指过去", () => {
  const records = { calls: [] };
  const portable = "D:\\Portable\\Chrome\\chrome.exe";

  const used = openLocalUi(URL, {
    platform: "win32",
    env: { TUTTI_BROWSER_PATH: portable },
    // 关键点：显式指定的路径必须优先于「已安装的 Edge」，否则用户指了也没用。
    existsSync: (p) => p === portable || p.endsWith("msedge.exe"),
    spawn: fakeSpawn(records),
  });
  assert.equal(used.ok, true);
  assert.equal(records.calls[0].bin, portable);

  const records2 = { calls: [] };
  const typo = openLocalUi(URL, {
    platform: "win32",
    env: { TUTTI_BROWSER_PATH: "D:\\nope\\chrome.exe" },
    existsSync: (p) => p.endsWith("msedge.exe"),
    spawn: fakeSpawn(records2),
  });
  // 指错了要直说，而不是悄悄退回默认浏览器——那样用户会以为开关没生效。
  assert.equal(typo.ok, false);
  assert.match(typo.detail, /TUTTI_BROWSER_PATH 指向的文件不存在/);
  assert.equal(records2.calls.length, 0);
});

test("Windows 候选覆盖国产 Chromium 壳，且 Edge 排最前", () => {
  const env = {
    LOCALAPPDATA: "C:\\U\\AppData\\Local",
    APPDATA: "C:\\U\\AppData\\Roaming",
    ProgramFiles: "C:\\Program Files",
  };
  const candidates = appHostCandidates("win32", env).map(baseOf);

  // 学员机器上这些的出现率明显高于原版 Chrome，漏一条就等于那台机器只能退回普通浏览器窗口。
  [
    "msedge.exe",
    "chrome.exe",
    "brave.exe",
    "360ChromeX.exe",
    "360se.exe",
    "QQBrowser.exe",
    "SogouExplorer.exe",
    "opera.exe",
    "vivaldi.exe",
  ].forEach((name) =>
    assert.ok(candidates.includes(name), `候选里应有 ${name}，实际: ${candidates.join(", ")}`),
  );
  assert.equal(candidates[0], "msedge.exe", "Edge 优先：Win10/11 自带，命中率最高");
});

test("serve 的 --open / --no-open 解析不吃掉后面的值", () => {
  const { parseServeOptions } = require("../web/sea-entry.ts");

  assert.deepEqual(parseServeOptions(["--open"]), { open: true });
  assert.deepEqual(parseServeOptions(["--no-open"]), { open: false });
  assert.deepEqual(parseServeOptions(["--open=false"]), { open: false });
  assert.deepEqual(parseServeOptions(["--no-open=false"]), { open: true });
  // `--open 8151` 里 8151 不是 --open 的值：开关后面的裸参数留给别的解析器，不能被吞。
  assert.deepEqual(parseServeOptions(["--open", "8151"]), { open: true });
  assert.deepEqual(parseServeOptions(["--port=8151", "--open"]), { port: 8151, open: true });
  assert.deepEqual(parseServeOptions(["--no-open", "--host=127.0.0.1"]), {
    open: false,
    host: "127.0.0.1",
  });
});
