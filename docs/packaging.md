# 单文件二进制分发（Node SEA）

把网页版服务端打成一个**免装 Node** 的可执行文件，发给同事或院校自托管使用。本页记录构建方式、产物形态、落盘规则与已实测的限制。

相关代码：`scripts/build-sea.ts`（打包器）、`web/sea-entry.ts`（exe 入口与子命令）、`web/lib/packaged.ts`（资产读取层）、回归见 `scripts/sea-packaging.test.ts`。

## 一、能打包的是哪几样

| 组成 | 能否二进制分发 | 说明 |
| --- | --- | --- |
| 网页版服务端 `web/` | **可以** | `package.json` 无 `dependencies`，运行期只用 Node 内置模块 |
| 账号 CLI `scripts/manage-accounts.ts` | 可以 | 作为子命令 `tutti accounts …` 并入同一个 exe |
| 微信小程序 `miniprogram/` `pages/` | **不行** | 分发通道只有开发者工具上传 + 平台审核，与本机格式无关 |
| 云函数 `cloudfunctions/login/` | 不适用 | 部署在微信云开发 |
| 试卷导出 `scripts/generate-exam-docx.ts` | **打不完整** | 内部 `spawn` 外部 `pandoc`（`PANDOC` 环境变量），exe 里带不走；需要导卷的机器仍要装 pandoc |

## 二、快速开始

```bash
npm ci                    # 装 postject（打包注入用，devDependency）
npm run build             # 生成前端产物 web/public/app.js（不入库；build:sea 也会按源码自动补）
node scripts/build-sea.ts # 产出 dist/tutti-<版本>-<平台>-<架构>[.exe]
```

只想验包不注入（CI/本地排障更快）：`npm run build:sea:bundle`，产物是 `dist/sea/app.cjs` + `dist/sea/assets/`，可直接 `node dist/sea/app.cjs version` 跑。

本机实测（Windows 11 / x64 / Node v22.23.2）：

| 项 | 实测值 |
| --- | --- |
| 打进快照的模块 | 25 个，`app.cjs` 164,219 字节 |
| 打进快照的资产 | 11 项（前端 3 + 题库 JSON 4 + 课程清单 + 构建信息 + 出卷模板 2） |
| 成品体积 | 83.5 MB |
| 构建耗时 | 约 11 秒 |

体积大头是内嵌的 Node 运行时本身，与题库大小基本无关。

## 三、子命令

```text
tutti serve [--port=3000] [--host=127.0.0.1] [--open|--no-open]  启动网页版（直接运行 tutti 等价）
tutti gui                                                       等价于 serve --open，强制开应用窗口
tutti accounts <init|list|add|courses|passwd|remove> [参数]
tutti version                                 版本、构建时间、打包用 Node、运行数据目录
tutti help
```

`--port` 同时接受 `--port=8080` 与 `--port 8080` 两种写法：拿到 exe 的人最常漏等号，静默回落到 3000 会被误判成「改了没生效」。`--open` / `--no-open` 是开关，**不吃后面的值**（`--open 8151` 里的 `8151` 不会被当成它的参数）。

### 桌面窗口（GUI）

做法是**让系统里已有的 Chromium 内核浏览器充当窗口宿主**：`msedge.exe --app=http://127.0.0.1:PORT --window-size=1240,860 --no-first-run --no-default-browser-check --user-data-dir=<数据目录>/browser-profile` 开出来的是没有地址栏、没有标签页的独立窗口，视觉上就是原生 app，而实现只用内置的 `child_process`——一行依赖都不加，SEA 打包链与三平台 CI 都不受影响，回归只需为这一层补几条纯依赖注入的用例（全套现在 180 条）。

**为什么不是 Electron / Tauri**（这条是硬约束逼出来的，不是嫌麻烦）：实测 SEA 快照内 `require()` 读不到 exe 旁边的磁盘文件（`No such built-in module: <绝对路径>`），所以任何原生窗口插件（`.node`）都进不了单文件；要嵌窗口就必须再带一个宿主进程，等于把「一个 exe 交付」这个卖点推翻，还要给三平台 CI 加 Rust 或 Electron 工具链。

| 项 | 行为 |
| --- | --- |
| 什么时候自动开 | **单文件二进制 且 stdout 是终端**（判定见 `web/lib/open-window.ts` 的 `resolveOpenChoice`）。双击 exe、在命令行里直接跑都会开；CI / `nohup` / 容器里 stdout 是管道，不会莫名弹浏览器——这条同时是 `release.yml` 冒烟能在 runner 上跑的前提。 |
| 优先级顺序 | `--open` / `--no-open` > 环境变量 `TUTTI_OPEN=0|1` > 默认判定。 |
| 宿主查找 | Windows：Edge（`Program Files`、`Program Files (x86)`、`%LOCALAPPDATA%`）→ Chrome → Brave → Vivaldi → Opera → 360 极速/360 安全/QQ/搜狗/CentBrowser；macOS：Chrome → Edge → Chromium → Brave 的 `/Applications` 本体；Linux：`google-chrome*` / `microsoft-edge*` / `brave-browser` / `chromium*` / `/snap/bin/chromium`。**只查绝对安装位置，不做 PATH 查找**（学员机器上浏览器基本不在 PATH，但在这些目录里）。 |
| 一个都没找到 | 退回系统默认浏览器（Windows 走 `cmd.exe /c start "" <url>`——`start` 是 cmd 内建命令且首参是窗口标题，两个细节漏一个就静默失败；macOS `open`；Linux `xdg-open`）。 |
| 还是失败 | 只打印一行中文提示并给出可复制的网址，**服务照常可用**；`spawn` 同步抛错、子进程 `error` 事件、路径写错全部兜住，不会把服务带崩。 |
| 浏览器配置 | 默认给窗口单开一份隔离 profile：`<运行数据目录>/browser-profile`，并带 `--no-first-run --no-default-browser-check`。**不复用用户自己的浏览器配置**，理由有三条：机房里那是别人的电脑，程序不该读写人家的账号/扩展/历史；共用同一个 user-data-dir 时 Chromium 会把 `--app` 并进已经开着的浏览器实例（无地址栏的设计失效或变成「点了没反应」）；隔离目录出问题删掉即可复位，而复用配置想复位只能重置整个浏览器。代价是这份 profile 会占 100 MB 上下磁盘。 |
| 绑 `0.0.0.0` 时 | 窗口里访问的是 `127.0.0.1` 而不是 `localhost`——Windows 上 `localhost` 会先解析成 `::1`，而服务只监听 IPv4，用 `localhost` 会白屏。 |

| 环境变量 | 作用 |
| --- | --- |
| `TUTTI_OPEN` | `0` / `1` 覆盖自动开窗口判定（服务部署在服务器上想彻底关掉就设 `0`） |
| `TUTTI_WINDOW_SIZE` | 形如 `1240x860`，默认 `1240x860` |
| `TUTTI_BROWSER_PATH` | 直接指定宿主浏览器本体（便携版/绿色版走这条；指向 `.bat`/`.cmd` 包装脚本会明确报错，Node 18.20+ 不允许直接 spawn 批处理） |
| `TUTTI_BROWSER_PROFILE_DIR` | 改 `--user-data-dir` 落点；写 `browser` / `default` / `shared` / `reuse` / `none` / `off` 才退回复用浏览器自身配置 |

开发态（`node web/server.ts`）默认**不**自动开——否则每跑一次测试就弹一个窗口；要开就 `TUTTI_OPEN=1 node web/server.ts` 或 `node web/server.ts` 后自己访问。

### 免登录（开放模式）

单文件版打开即用：没有会话时服务端**自动补发一个本机会话**（用户名 `本机`，权限等同管理员，全部题库可用），前端据此隐藏「退出登录」。判定与实现分别在一处：`web/lib/open-login.ts`（判定）、`web/server.ts` 的 `issueOpenSession`（补发）。

关键是它**不是绕过鉴权**，而是走与登录完全相同的会话通道——随机 `sid` token、12 小时 TTL、`TUTTI_SESSION_STORE` 落盘、按 token 存进行中的练习、按 `username` 记作业归属全都照旧。所以「退出后又回到页面」不会发生（按钮直接收掉），而组卷→判题这种依赖会话连续性的链路在回归里被真跑过一遍（`scripts/open-login.test.ts`）。

| 项 | 行为 |
| --- | --- |
| 默认取值 | 只看运行形态：**单文件二进制 → 免登录；源码 / 服务器部署 → 仍要账号口令**。同一段代码两种形态都能跑，且默认方向对危险的那一侧（公网）保守。 |
| 显式覆盖 | `TUTTI_OPEN_LOGIN=1` 强制免登录，`=0` 强制要登录（压过运行形态）。把 exe 当小型服务器用、需要口令时就设 `0`。 |
| 写错值 | 一律收口到「保持登录」并打印一行说明——误关只是多跑一次 `accounts init`，误开等于把付费题库和管理权交给整个网段，代价不对等。 |
| 监听地址 | 单文件版默认 **`127.0.0.1`**（源码部署仍默认 `0.0.0.0`）。`--host=0.0.0.0` 或 `HOST=0.0.0.0` 可放开到局域网，此时若仍是免登录，日志会给一条 `[安全告警]`。 |
| 账号表 | 免登录时 `data/accounts.json` 可以整份不存在；`tutti accounts *` 仍可用来建账号，但只要开关是开的，谁连上端口都是管理员，账号表形同虚设。 |
| 历史口令阻断 | 免登录时**不再检查** `admin2026` / `demo2026` 那条：口令本来就没在用，报了只会误导。恢复 `TUTTI_OPEN_LOGIN=0` 后该检查照旧生效。 |
| 小程序 | 完全不受影响。小程序走微信云函数 + openid，与网页版的 `/api` 无交集（代码里没有任何一处 `wx.request` 打这个服务）。 |

首次使用不再必须 `tutti accounts init`。要恢复口令校验的完整步骤：设 `TUTTI_OPEN_LOGIN=0` → 重启 → `tutti accounts init`（随机口令**只打印一次**）。历史泄露口令（`admin2026` / `demo2026`）在要登录的形态下仍然被拒绝。

### 导出试卷

GUI 里的「导出试卷」是纯 exe 内完成的：组卷逻辑（`scripts/generate-exam.ts` 的 `makePaper`）只吃内存里的题库与模板，服务端封装在 `web/lib/exam-export.ts`，接口 `GET /api/exam/options` / `POST /api/exam/export`，产物三份（试卷 `.md`、答案 `.md`、自包含打印 `.html`）。用法与边界见 [README · 导出试卷](../README.md#导出试卷)。

走这条路而不是复用既有的 `scripts/generate-exam-*.ts` CLI，有两个硬理由：

- **CLI 那条链路要外部程序**：`formatMarkdownText()` spawn `rumdl`，`.docx` 要 spawn `pandoc` 且依赖 `jszip` / `@xmldom/xmldom`（三者都是 devDependencies，不会进 exe）。单文件版的卖点是「拷走就能用」，出卷不能反过来要求装机。
- **打印 HTML 自带样式**：不引 MathJax、不引 CDN，数学式做降级替换（`\frac{a}{b}` → `a/b`、`x_i` → 下标、`\log` → `log`），机房断网也能打印。

打包侧新增的一条硬约束：`templates/exam-template.md` 与 `templates/examif.json` 现在进了快照资产清单（`build-sea.ts` 的 `writeAssets`，key 与 `generate-exam.ts` 的读取端成对写死）。这两份文件是**只读快照**——现场改 `examif.json` 不会生效，必须重新出包；GUI 能改的只是卷面字段（课程名、试卷代码、年级、学年学期、卷别）。

## 四、构建原理与几个绕不过去的事实

1. **必须整体打成一个脚本。** 实测：SEA 快照里 `require("<exe 旁边的绝对路径>")` 报 `No such built-in module`，也就是「exe + 源码目录」这种半打包形态在 Node SEA 上不成立。所以 `build-sea.ts` 沿 `require()` 的字符串字面量走完整张依赖图，逐模块剥类型、包成 CJS 模块，产出一个 `app.cjs`。
2. **不引入第三方打包器。** 类型剥离复用 Node 自带的 `Module.stripTypeScriptTypes`（与 `scripts/build-runtime-assets.ts` 同一做法）；ESM 模块（`services/quiz-engine.ts`、`services/upload-rules.ts`）只出现 `export function` 与 `import type` 两种形态，打包器只实现这两种转换，遇到 `export {…}` / `export default` / 值 `import` **直接构建失败**而不是猜。
3. **题库改成 JSON 资产，而不是把 `.ts` 塞进快照。** `data/topic-<id>.ts` 的契约就是「`module.exports =` 一段严格 JSON」，构建期 require 后 `JSON.stringify` 落资产，并用 `util.isDeepStrictEqual` 校验往返无损——这样运行期只需 `JSON.parse`，**不引入 `eval` / `new Function`**（回归里专门有一条守住这一点）。
4. **课程发现从扫目录改为资产清单。** 开发态靠 `fs.readdirSync(data)` 发现课程；exe 里没有 `data/` 目录可扫，构建期把目录扫描结果固化成资产 `data/course-ids.json`。也就是说：**exe 里的课程集合等于打包那一刻仓库里的题库集合**，新增课程后要重新出包。
5. **`__dirname` 在 exe 里指向 exe 所在目录**，快照里并没有 `web/public`、`data/accounts.json`。因此静态文件走资产层（`web/server.ts` 的 `packaged.PACKAGED` 分支），账号表走运行数据目录。
6. **模块加载期的 `readFileSync` 是隐形炸弹，出卷链路为此改过写法。** `generate-exam.ts` 原来在**模块顶层**读 `templates/examif.json`：exe 里 `__dirname` 是 exe 所在目录、没有 `templates/`，于是 `require` 到这个模块的瞬间就抛裸栈，而且只在成品上复现（源码态永远正常）。现在两份模板都改成**首次使用时**再取，取值优先走资产层（`packaged.readAssetString`），读不到就抛一句点名资产 key 的中文错误。「谁在顶层读文件」这条以后加模块也要盯。
7. **不能交叉编译。** SEA 注入的是「当前这台机器上的 node 二进制」，所以三平台产物必须由 `.github/workflows/release.yml` 的矩阵各跑一次；macOS 还要先 `codesign --remove-signature` 再注入、注入后 ad-hoc 重签。

## 五、落盘位置

| 内容 | 位置 |
| --- | --- |
| 账号表 `accounts.json`、会话 `sessions/`、上传规则 `upload-rules.json`、学员作业 `uploads/`、启动计数 `runtime-state.json` | 默认 **exe 旁边的 `data/`**；该目录不可写（例如装进 `C:\Program Files`）时退回系统用户数据目录：Windows `%LOCALAPPDATA%\tutti`、macOS `~/Library/Application Support/tutti`、Linux `$XDG_DATA_HOME 或 ~/.local/share/tutti` |
| 应用窗口用的浏览器配置 | `<上面那个数据目录>/browser-profile`（首个窗口时由浏览器自己创建，约 100 MB 起）。删掉它等于给窗口重置环境，不影响用户自己浏览器里的配置 |
| 导出的试卷 | **不落在服务器上**。`/api/exam/export` 只在内存里组卷并把文本还给浏览器，下载由浏览器决定存哪儿（默认进系统「下载」目录）；因此多开几个窗口出卷不会往数据目录堆文件，也不需要备份它们 |
| 环境变量 | 与源码部署基本一致：`PORT` / `HOST` / `TUTTI_DATA_DIR` / `TUTTI_SESSION_STORE` / `TUTTI_COOKIE_SECURE` / `TUTTI_TRUST_PROXY` / `TUTTI_REQUEST_TIMEOUT_SEC` / `TUTTI_OPEN_LOGIN` …，清单见 README |

**口令哈希不会被打进 exe**——`data/accounts.json` 是运行期私密数据，只落在上面的可写目录里。

注意：单文件版请用 `TUTTI_DATA_DIR` 指定数据目录，不要单独设 `TUTTI_ACCOUNTS_PATH`，以免「起服务的进程」和「管账号的进程」指向两份账号表。

## 六、发布与校验

推 `v*` tag → `.github/workflows/release.yml` 在三个 runner 上各构建一次，每个平台都会：跑 typecheck + 全量测试 → 出产物 → **真的把产物跑起来**做 HTTP 冒烟（首页、`app.js`、`style.css`、未登录健康检查不得含 `dataDirBoots`、启动日志里的四门课程题量）→ 生成 `SHA256SUMS-<平台>.txt` → 汇总成 GitHub Release 附件。没有 tag 时也可手动 dispatch 跑一次，只出 Actions artifact 不发 Release。

矩阵：`windows-latest`（win32-x64）、`ubuntu-latest`（linux-x64）、`macos-15`（darwin-arm64）。

下面这几处镜像与依赖选择都是 CI 实测撞出来的，不是随手写的：

| 现象 | 结论 |
| --- | --- |
| `macos-14` 的 job 一秒即挂，annotation 原文 `The configuration 'macos-14-arm64-us-default' is not supported` | arm64 镜像已下线。改用固定的 `macos-15`，不用 `macos-latest`——否则哪天 latest 漂了，同一个 tag 重跑会产出不同的系统环境。 |
| `ubuntu-22.04` 在 `npm test` 就红：`The extension tex_math_dollars is not supported for gfm` | 该发行版 apt 装的是 pandoc 2.9.2.1，太旧。`scripts/generate-exam-ml.test.ts` 会真跑 pandoc 出 docx 再断产物，于是流水线在打包之前就断了。SEA 产物 = Node 官方预编译二进制 + 注入的 blob，**构建机上没有任何编译动作**，换新发行版不降低产物兼容范围，所以直接用与 `ci.yml` 一致的 `ubuntu-latest`。 |
| 三个平台都必须装 pandoc | 同一条测试不接受「环境里没有就悄悄跳过」，缺了判失败。Windows 还要把 `C:/Program Files/Pandoc` 写进 `GITHUB_PATH`，否则同一个 job 的后续步骤看不到它。 |
| macOS 上 postject 报 `error: unknown option '-m'` | postject 1.0.0-alpha.6 的 Mach-O 段名只有 `--macho-segment-name` 长选项（`--help` 实测）。本机是 Windows，这条分支只有 CI 会走到，所以 `sea-packaging.test.ts` 里加了一条源码断言把它钉住。 |

接收方拿到文件后：

```powershell
# Windows
Get-FileHash .\tutti-1.0.0-win32-x64.exe -Algorithm SHA256
```

与 Release 里的 `SHA256SUMS.txt` 比对一致再运行。

## 七、已知的坑

1. **未签名。** 没有代码签名证书，Windows 首次运行会弹 SmartScreen「已保护你的电脑」，需「更多信息 → 仍要运行」；部分杀软也会把内嵌 Node 的产物报成可疑。要彻底消掉这两条只能买证书（OV 约千元/年）并加签名步骤。**当前决策：v1.0.0 明确接受未签名**，Release 说明里写清 SmartScreen 处理方式，靠 `SHA256SUMS.txt` 让接收方自己校验来源；将来若真要分发到不特定人群再考虑签名（届时在 `release.yml` 的构建步骤后加 `sigclient`/`azuresign` 环节即可，产物本身不用改）。
2. **换机器 = 换数据。** 题库在 exe 里是**只读快照**，收到新题库文件不会自动生效，必须重新打包；账号与作业在 `data/` 里，拷 exe 时记得一起拷。
3. **不能远程更新。** Release 只是文件分发，没有自动升级通道，升级靠换 exe，`tutti version` 用来确认对方到底跑的是哪一版。
4. **组卷答案仍只在内存。** 与源码部署一样的单实例设计：一个 exe 就是一台机器一个实例，别把它横向扩成多份再放负载均衡（否则答题会中途报「当前没有进行中的练习」）。
5. **exe 里能出「可打印的整卷」，出不了 `.docx`。** GUI 的导出试卷走纯内存组卷（Markdown + 自包含 HTML），零外部依赖；要 Word 版必须回源码仓库跑 `scripts/generate-exam-<课程码>.ts` 并装好 pandoc 与 devDependencies——这条边界是格式本身带的（OOXML 要拼包、要外部转换器），不是打包偷懒。
6. **换 runtime 的路线未采纳。** Bun `--compile` 能一条命令交叉出多平台产物，但会把 HTTP 超时语义、`crypto.pbkdf2` 时序、Cookie 行为搬到另一套 runtime 上，本仓 180 条安全与功能回归需要在 Bun 上重跑一遍才可信；Docker 反而要求对方装 Docker Desktop。因此选 SEA。

## 八、排障速查

| 症状 | 先看 |
| --- | --- |
| 双击 exe 一闪而过 | 用命令行跑 `tutti serve` 看输出；`启动失败: …` 那句已带根因与处置（端口占用 / 权限 / 地址不存在） |
| 首页能开但样式脚本 404 | 说明用的是**旧包**（资产里没有 `public/app.js`）；现在打包前会自动按 `app.ts` 补建，仍出现这行就是补建失败（目录只读或权限不够），手工跑 `npm run build` 再重新打包 |
| 登录 403「已公开的默认密码」 | 该账号还在用泄露过的口令，`tutti accounts passwd <账号> --random` |
| 一个账号都登不上 | 没跑过 `tutti accounts init`，或 `TUTTI_DATA_DIR` 指到了别的目录导致读的是另一份账号表（`tutti version` 会打印当前数据目录） |
| 重启后学员作业丢了 | 数据目录在只读位置或随分发目录被覆盖，用 `TUTTI_DATA_DIR` 指到固定可写目录 |
| SmartScreen 拦截 | 见上一节第 1 条；发布页同时给出 SHA256 供校验 |
| 服务起来了但没弹窗口 | 看那一行提示的措辞：`本机没有可用的浏览器宿主…` = 机器上确实没有 Chromium 系也没有 `xdg-open`，装一个或用 `TUTTI_BROWSER_PATH` 指到浏览器本体；`启动浏览器失败：…` = 路径存在但拉不起来（多为指向了 `.bat` 包装脚本或被安全策略拦） |
| 在服务器/CI 上跑却弹了浏览器 | 说明判定被改坏了：自动开窗口要求「单文件二进制 **且** stdout 是终端」，管道场景必须为 false；临时兜底可设 `TUTTI_OPEN=0` |
| 窗口打开是白屏 | 绑的是别的网卡地址而窗口用了 `localhost`（IPv6 先解析）。代码里已统一走 `127.0.0.1`；若手动改过 `loopbackUrl`，检查 `HOST` 与实际监听地址是否一致 |
| 双击没反应 / 只开了个普通标签页 | 多半是宿主与用户已开着的浏览器实例共用了配置。现在默认走隔离 profile，若你手动设了 `TUTTI_BROWSER_PROFILE_DIR=browser` 就会退回旧行为 |
| 浏览器窗口里冒出「欢迎使用 / 设为默认浏览器」引导 | 已带 `--no-first-run --no-default-browser-check`；若被 `TUTTI_BROWSER_PATH` 指向的是非 Chromium 内核的壳（如某些精简版），换回 Edge/Chrome 本体 |
| 单文件版怎么还要口令 | 说明免登录被关掉了：环境里存在 `TUTTI_OPEN_LOGIN=0`（或非法值被收口成关闭）。看启动日志 `登录校验:` 那一行即可确认当前形态 |
| 局域网里别人也能连到我的 exe | 说明显式放开过 `--host=0.0.0.0` / `HOST=…`。默认值是 `127.0.0.1`；要么改回默认，要么同时设 `TUTTI_OPEN_LOGIN=0` 配账号口令 |
| `data/browser-profile` 越来越大 | 那是窗口自己的浏览器配置缓存，删掉即可复位（不影响用户自己的浏览器，也不影响题库与作业） |
| 点「生成试卷」报「单文件版缺少试卷模板资产」 | 这个 exe 是用**旧的 `build-sea.ts`** 打的（资产清单里没有 `templates/*`）。重新 `npm run build:sea` 出包即可，报错文案里点了缺的是哪一项 |
| 导出页里某门课选不到 / 下拉是空的 | 该课程没在 `scripts/exam-courses.ts` 的 `COURSES` 里登记，或 `templates/examif.json` 没有它的记录；两条都补齐再重打包。没开通的题库同样不会出现（学员账号只列已购课程） |
| 卷面上「四、计算题」整段没了 | 这是**预期行为**：该课题库没有计算题时整段收缩、后面的大题序号与题号按实际题数重排，结果区会列出对应告警。要真出计算题得先补题 |
| 改了 `examif.json` 但 exe 里没变 | 模板与配置是打包时的只读快照（见第四节第 6 条），改完必须重新出包；exe 运行期改磁盘上的 `templates/` 不起作用 |
| 导出的 HTML 双击没样式 / 打印没分页 | 检查有没有被反向代理或安全策略注入 CSP 拦掉内联 `<style>`——产物本身是**单文件内联样式**，不请求任何外部资源，离线必须可用 |
