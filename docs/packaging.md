# 单文件二进制分发（Go）

把网页版服务端打成一个**免装任何运行时**的可执行文件，发给同事或院校自托管使用。本页记录构建方式、产物形态、落盘规则与已实测的限制。

相关代码：`cmd/tutti`（exe 入口与子命令）、`internal/httpapi`（HTTP 服务层，`web/server.ts` 的逐字节对应移植）、`internal/openwindow`（借系统浏览器开应用窗口）、仓库根 `embed.go` + `internal/assets`（内嵌资产）。历史背景：这一位子在 v1.4 之前由 Node SEA 承担（84 MB 产物），阶段 2 起整体换成 Go。

## 一、能打包的是哪几样

| 组成 | 能否二进制分发 | 说明 |
| --- | --- | --- |
| 网页版服务端 `internal/httpapi` | **可以** | 纯标准库，题库/前端/图片/模板全部 `go:embed` 进二进制 |
| 账号 CLI `cmd/tutti/accounts.go` | 可以 | 作为子命令 `tutti accounts …` 并入同一个 exe |
| 出卷导出 `internal/examexport` | 可以 | 纯内存组卷（Markdown + 自包含 HTML），零外部进程 |
| 微信小程序 `miniprogram/` `pages/` | **不行** | 分发通道只有开发者工具上传 + 平台审核，与本机格式无关 |
| 云函数 `cloudfunctions/login/` | 不适用 | 部署在微信云开发 |
| `.docx` 试卷（`scripts/generate-exam-docx.ts`） | **不带** | 外部依赖 `pandoc`，属于源码仓库那条 CLI 链路；exe 走的是 HTML/Markdown 导出 |

## 二、快速开始

```bash
npm run build   # 生成前端产物 web/app.js（.gitignore，不入库；go:embed 的输入，缺了构建直接失败）
go build -trimpath \
  -ldflags "-s -w -X github.com/HHSTU-IST/tutti/internal/assets.Version=$(node -p "require('./package.json').version") -X github.com/HHSTU-IST/tutti/internal/assets.BuildTime=$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
  -o dist/tutti-<版本>-<平台>-<架构>[.exe] ./cmd/tutti
```

不带 ldflags 也能构建，只是 `tutti version` 报 `dev`、启动日志少一行「运行形态」——分发件务必带上。

本机实测（Windows 11 / x64 / Go 1.27.5）：

| 项 | 实测值 |
| --- | --- |
| 成品体积 | **约 17.2 MB**（同功能的 SEA 产物 83.5 MB，大头内嵌 Node 运行时没了） |
| 构建耗时 | 秒级 |
| 运行依赖 | 无。不需要 Node，不需要 `node_modules`，磁盘上没有 `data/` 与 `web/` 也能起服务 |

## 三、子命令

```text
tutti serve [--port=3000] [--host=127.0.0.1] [--open|--no-open]  启动网页版（直接运行 tutti 等价）
tutti gui                                                       等价于 serve --open，强制开应用窗口
tutti accounts <init|list|add|courses|passwd|remove> [参数]
tutti version                                 版本、构建时间、构建目标、运行数据目录
tutti help
```

`--port` 同时接受 `--port=8080` 与 `--port 8080` 两种写法：拿到 exe 的人最常漏等号，静默回落到 3000 会被误判成「改了没生效」。`--open` / `--no-open` 是开关，**不吃后面的值**（`--open 8151` 里的 `8151` 不会被当成它的参数）。

### 桌面窗口（GUI）

做法是**让系统里已有的 Chromium 内核浏览器充当窗口宿主**：`msedge.exe --app=http://127.0.0.1:PORT --window-size=1240,860 --no-first-run --no-default-browser-check --user-data-dir=<数据目录>/browser-profile` 开出来的是没有地址栏、没有标签页的独立窗口，视觉上就是原生 app，实现只在 `internal/openwindow` 里起子进程——不引任何窗口库依赖，三平台 CI 都不受影响，回归是一整份纯依赖注入的用例（`openwindow_test.go`）。

| 项 | 行为 |
| --- | --- |
| 什么时候自动开 | **单文件二进制 且 stdout 是终端**（判定见 `openwindow.ResolveOpenChoice`）。双击 exe、在命令行里直接跑都会开；CI / `nohup` / 容器里 stdout 是管道，不会莫名弹浏览器——这条同时是 `release.yml` 冒烟能在 runner 上跑的前提。 |
| 优先级顺序 | `--open` / `--no-open` > 环境变量 `TUTTI_OPEN=0|1` > 默认判定。 |
| 宿主查找 | Windows：Edge（`Program Files`、`Program Files (x86)`、`%LOCALAPPDATA%`）→ Chrome → Brave → Vivaldi → Opera → 360 极速/360 安全/QQ/搜狗/CentBrowser；macOS：Chrome → Edge → Chromium → Brave 的 `/Applications` 本体；Linux：`google-chrome*` / `microsoft-edge*` / `brave-browser` / `chromium*` / `/snap/bin/chromium`。**只查绝对安装位置，不做 PATH 查找**（学员机器上浏览器基本不在 PATH，但在这些目录里）。Windows 一栏特意带上国产壳：它们都是 Chromium 内核、认 `--app`。 |
| 一个都没找到 | 退回系统默认浏览器（Windows 走 `cmd.exe /c start "" <url>`——`start` 是 cmd 内建命令且首参是窗口标题，两个细节漏一个就静默失败；macOS `open`；Linux `xdg-open`）。 |
| 还是失败 | 只打印一行中文提示并给出可复制的网址，**服务照常可用**；宿主不存在、spawn 失败、路径写错全部兜住，不会把服务带崩。 |
| 浏览器配置 | 默认给窗口单开一份隔离 profile：`<运行数据目录>/browser-profile`，并带 `--no-first-run --no-default-browser-check`。**不复用用户自己的浏览器配置**，理由有三条：机房里那是别人的电脑，程序不该读写人家的账号/扩展/历史；共用同一个 user-data-dir 时 Chromium 会把 `--app` 并进已经开着的浏览器实例（无地址栏的设计失效或变成「点了没反应」）；隔离目录出问题删掉即可复位，而复用配置想复位只能重置整个浏览器。代价是这份 profile 会占 100 MB 上下磁盘。 |
| 绑 `0.0.0.0` 时 | 窗口里访问的是 `127.0.0.1` 而不是 `localhost`——Windows 上 `localhost` 会先解析成 `::1`，而服务只监听 IPv4，用 `localhost` 会白屏。 |

| 环境变量 | 作用 |
| --- | --- |
| `TUTTI_OPEN` | `0` / `1` 覆盖自动开窗口判定（服务部署在服务器上想彻底关掉就设 `0`） |
| `TUTTI_WINDOW_SIZE` | 形如 `1240x860`，默认 `1240x860` |
| `TUTTI_BROWSER_PATH` | 直接指定宿主浏览器本体（便携版/绿色版走这条；指向 `.bat`/`.cmd` 包装脚本会明确报错——Node 18.20+ 起不允许直接 spawn 批处理，Go 的 `os/exec` 同样走 `CreateProcess`，认不了批处理壳） |
| `TUTTI_BROWSER_PROFILE_DIR` | 改 `--user-data-dir` 落点；写 `browser` / `default` / `shared` / `reuse` / `none` / `off` 才退回复用浏览器自身配置 |

### 免登录（开放模式）

单文件版打开即用：没有会话时服务端**自动补发一个本机会话**（用户名 `本机`，权限等同管理员，全部题库可用），前端据此隐藏「退出登录」。判定与实现分别在 `assets.ResolveOpenLogin` 与 `httpapi.issueOpenSession`。

关键是它**不是绕过鉴权**，而是走与登录完全相同的会话通道——随机 `sid` token、12 小时 TTL、`TUTTI_SESSION_STORE` 落盘、按 token 存进行中的练习、按 `username` 记练习归属全都照旧。组卷→判题这条依赖会话连续性的链路在路由级测试（`internal/httpapi/api_test.go` 的免登录组用例）里被真跑过一遍。

| 项 | 行为 |
| --- | --- |
| 默认取值 | **免登录**。Go 形态 `assets.RunningAsExecutable` 恒为真，不存在旧 Node 链路「源码部署默认要口令」的分界；默认方向靠「默认只监听 `127.0.0.1`」兜底——不显式放开监听就出不了本机。 |
| 显式覆盖 | `TUTTI_OPEN_LOGIN=1` 强制免登录，`=0` 强制要登录（压过运行形态）。把 exe 当小型服务器用、需要口令时就设 `0`。 |
| 写错值 | 一律收口到「保持登录」并打印一行说明——误关只是多跑一次 `accounts init`，误开等于把付费题库和管理权交给整个网段，代价不对等。 |
| 监听地址 | 单文件版默认 **`127.0.0.1`**。`--host=0.0.0.0` 或 `HOST=0.0.0.0` 可放开到局域网，此时若仍是免登录，日志会给一条 `[安全告警]`。 |
| 账号表 | 免登录时账号表（运行数据目录下的 `user.json`）可以整份不存在；`tutti accounts *` 仍可用来建账号，但只要开关是开的，谁连上端口都是管理员，账号表形同虚设。 |
| 历史口令阻断 | 免登录时**不再检查** `admin2026` / `demo2026` 那条：口令本来就没在用，报了只会误导。恢复 `TUTTI_OPEN_LOGIN=0` 后该检查照旧生效。 |
| 小程序 | 完全不受影响。小程序走微信云函数 + openid，与网页版的 `/api` 无交集。 |

首次使用不再必须 `tutti accounts init`。要恢复口令校验的完整步骤：设 `TUTTI_OPEN_LOGIN=0` → 重启 → `tutti accounts init`（随机口令**只打印一次**）。历史泄露口令（`admin2026` / `demo2026`）在要登录的形态下仍然被拒绝。

### 导出试卷

GUI 里的「导出试卷」是纯 exe 内完成的：组卷逻辑（`internal/engine` + `internal/exam`，与 `scripts/generate-exam.ts` 逐字节对齐）只吃内存里的题库与模板，服务端封装在 `internal/examexport`，接口 `GET /api/exam/options` / `POST /api/exam/export`，产物三份（试卷 `.md`、答案 `.md`、自包含打印 `.html`）。用法与边界见 [README · 导出试卷](../README.md#导出试卷)。

- **不依赖外部程序**：`.docx` 那条 CLI 链路要 spawn `pandoc`/`rumdl`，单文件版走纯内存 Markdown/HTML，出卷不要求装机。
- **打印 HTML 自带样式**：不引 MathJax、不引 CDN，数学式做降级替换（`\frac{a}{b}` → `a/b`、`x_i` → 下标、`\log` → `log`），机房断网也能打印。
- `templates/exam-template.md` 与 `templates/examif.json` 是 `go:embed` 的**只读快照**——现场改 `examif.json` 不会生效，必须重新出包；GUI 能改的只是卷面字段（课程名、试卷代码、年级、学年学期、卷别）。

## 四、构建原理与几个绕不过去的事实

1. **一切资产走 `go:embed`。** 仓库根 `embed.go` 嵌入 `data/topic-*.ts`、`data/catalog.ts`、`data/access.ts`、`data/images/`、`templates/`（出卷两件套）与 `web/index.html`、`web/app.js`、`web/style.css`（前端三件套）。`web/app.js` 是 `npm run build` 的产物且 `.gitignore` 不入库——CI 里必须先 `npm run build` 再 `go build`，否则报 `pattern web/app.js: no matching files found`。
2. **题库读的是 `.ts` 原文里的 JSON。** `data/topic-*.ts` 的契约就是「`module.exports =` 一段严格 JSON」，Go 侧按同一契约取 `=` 之后的部分解析，不引 JS 引擎；课程发现从内嵌文件清单推导，等于**打包那一刻仓库里的题库集合**，新增课程后要重新出包。
3. **响应体逐字节对齐 Node。** 键序、中文错误文案、Set-Cookie 形态都是接口契约（前端 `web/app.js` 按它们分支），移植时用 `internal/jsjson`（插入序 JSON）与 `internal/jsrand` 等小库复刻 JS 语义；跨语言差异由各层的差分测试钉住（`go test ./...` 会 shell 回 Node 取基准，无 Node 时跳过——所以 `ci.yml` 的 go job 两者都装）。
4. **交叉编译能力有，但矩阵留着。** Go 可以一台机器出三平台，可冒烟必须**真的跑起这个平台的二进制**才算数，`release.yml` 因此仍按平台各建各的。Linux 产物无 glibc 依赖（纯静态），Windows 产物加 `.exe` 后缀。
5. **`__dirname` 时代终结，路径解析看运行数据目录。** 账号表、会话、`runtime-state.json`、浏览器 profile 全部落在运行数据目录（见第五节），与 exe 摆放位置解耦；`tutti version` / 启动日志都会打印当前数据目录。

## 五、落盘位置

| 内容 | 位置 |
| --- | --- |
| 账号表、会话 `sessions/`、启动计数 `runtime-state.json` | 默认 **exe 旁边的 `data/`**；该目录不可写（例如装进 `C:\Program Files`）时退回系统用户数据目录：Windows `%LOCALAPPDATA%\tutti`、macOS `~/Library/Application Support/tutti`、Linux `$XDG_DATA_HOME 或 ~/.local/share/tutti` |
| 进行中的练习 | `<数据目录>/quiz-progress/<会话 token>.json`——只存题号与选项顺序，**磁盘上没有可抄的答案** |
| 应用窗口用的浏览器配置 | `<上面那个数据目录>/browser-profile`（首个窗口时由浏览器自己创建，约 100 MB 起）。删掉它等于给窗口重置环境，不影响用户自己浏览器里的配置 |
| 导出的试卷 | **不落在服务器上**。`/api/exam/export` 只在内存里组卷并把文本还给浏览器，下载由浏览器决定存哪儿；因此多开几个窗口出卷不会往数据目录堆文件，也不需要备份它们 |
| 环境变量 | 与仓库开发态（`go run ./cmd/tutti`）完全一致：`PORT` / `HOST` / `TUTTI_DATA_DIR` / `TUTTI_SESSION_STORE` / `TUTTI_COOKIE_SECURE` / `TUTTI_TRUST_PROXY` / `TUTTI_REQUEST_TIMEOUT_SEC` / `TUTTI_OPEN_LOGIN` …，清单见 [开发文档 · 运行期环境变量](./development.md#运行期环境变量) |

**口令哈希不会被打进 exe**——账号表（运行数据目录下的 `user.json`）是运行期私密数据，只落在上面的可写目录里。

注意：单文件版请用 `TUTTI_DATA_DIR` 指定数据目录，不要单独设 `TUTTI_ACCOUNTS_PATH`，以免「起服务的进程」和「管账号的进程」指向两份账号表。

## 六、发布与校验

推 `v*` tag → `.github/workflows/release.yml` 在三个 runner 上各构建一次，每个平台都会：跑 typecheck + Node 测试套件 → `go build` 出产物（ldflags 注入 `package.json` 版本与 tag 提交时刻，同一 tag 重跑指纹一致）→ **真的把产物跑起来**做 HTTP 冒烟（首页、`app.js`、`style.css`、题目插图 `/images/408-2009-4-1.png` 的 PNG 魔数、缺图与路径穿越 404、未登录健康检查不得含 `dataDirBoots`、启动日志里的各课程题量、管道 stdout 不得弹窗口）→ 生成 `SHA256SUMS-<平台>.txt` → 汇总成 GitHub Release 附件。没有 tag 时也可手动 dispatch 跑一次，只出 Actions artifact 不发 Release。

矩阵：`windows-latest`（windows-x64）、`ubuntu-latest`（linux-x64）、`macos-15`（darwin-arm64）。

下面这几处镜像与依赖选择都是 CI 实测撞出来的，不是随手写的：

| 现象 | 结论 |
| --- | --- |
| `macos-14` 的 job 一秒即挂，annotation 原文 `The configuration 'macos-14-arm64-us-default' is not supported` | arm64 镜像已下线。改用固定的 `macos-15`，不用 `macos-latest`——否则哪天 latest 漂了，同一个 tag 重跑会产出不同的系统环境。 |
| `ubuntu-22.04` 在 `npm test` 就红：`The extension tex_math_dollars is not supported for gfm` | 该发行版 apt 装的是 pandoc 2.9.2.1，太旧。`scripts/generate-exam-ai-ml.test.ts` 会真跑 pandoc 出 docx 再断产物，于是流水线在打包之前就断了。直接用与 `ci.yml` 一致的 `ubuntu-latest`。 |
| 三个平台都必须装 pandoc | 同一条测试不接受「环境里没有就悄悄跳过」，缺了判失败。Windows 还要把 `C:/Program Files/Pandoc` 写进 `GITHUB_PATH`，否则同一个 job 的后续步骤看不到它。 |
| go job 里也要装 Node | Go↔Node 的逐字节差分测试要现跑脚本取基准；没有 Node 时那些测试只是跳过，门禁等于没设（见 `ci.yml` 的 go job 注释）。 |

接收方拿到文件后：

```powershell
# Windows
Get-FileHash .\tutti-1.4.0-windows-x64.exe -Algorithm SHA256
```

与 Release 里的 `SHA256SUMS.txt` 比对一致再运行。

## 七、已知的坑

1. **未签名。** 没有代码签名证书，Windows 首次运行会弹 SmartScreen「已保护你的电脑」，需「更多信息 → 仍要运行」；部分杀软也会把陌生的单文件 exe 报成可疑。要彻底消掉这两条只能买证书（OV 约千元/年）并加签名步骤。**当前决策：明确接受未签名**，Release 说明里写清 SmartScreen 处理方式，靠 `SHA256SUMS.txt` 让接收方自己校验来源；将来若真要分发到不特定人群再考虑签名（届时在 `release.yml` 的构建步骤后加 `sigclient`/`azuresign` 环节即可，产物本身不用改）。
2. **换机器 = 换数据。** 题库在 exe 里是**只读快照**，收到新题库文件不会自动生效，必须重新打包；账号与会话在数据目录里，拷 exe 时记得一起拷。
3. **不能远程更新。** Release 只是文件分发，没有自动升级通道，升级靠换 exe，`tutti version` 用来确认对方到底跑的是哪一版。
4. **组卷答案仍只在内存（磁盘上只有题目定位）。** 单实例设计：一个 exe 就是一台机器一个实例，别把它横向扩成多份再放负载均衡（否则答题会中途报「当前没有进行中的练习」）。
5. **exe 里能出「可打印的整卷」，出不了 `.docx`。** GUI 的导出试卷走纯内存组卷（Markdown + 自包含 HTML），零外部依赖；要 Word 版必须回源码仓库跑 `scripts/generate-exam-<课程码>.ts` 并装好 pandoc 与 devDependencies——这条边界是格式本身带的（OOXML 要拼包、要外部转换器），不是打包偷懒。
6. **HTTP 行为以 Node 版为准绳逐字节移植。** `internal/httpapi` 的响应体键序、中文文案、Cookie 形态、ETag/304、请求体上限都与 Node 实测对齐；发现任何一处「Go 版返回不一样」都算 bug，优先按 Node 口径修 Go 侧（有意不一致只有 `decodeURIComponent` 坏转义那处，注释在 `internal/httpapi/static.go`）。

## 八、排障速查

| 症状 | 先看 |
| --- | --- |
| 双击 exe 一闪而过 | 用命令行跑 `tutti serve` 看输出；`启动失败: …` 那句已带根因与处置（端口占用 / 权限 / 地址不存在） |
| 首页能开但样式脚本 404 | 说明用的是**旧包**（资产里没有 `public/app.js`）；手工跑 `npm run build` 再重新 `go build` |
| 登录 403「已公开的默认密码」 | 该账号还在用泄露过的口令，`tutti accounts passwd <账号> --random` |
| 一个账号都登不上 | 没跑过 `tutti accounts init`，或 `TUTTI_DATA_DIR` 指到了别的目录导致读的是另一份账号表（`tutti version` 会打印当前数据目录） |
| 重启后会话丢了 | 数据目录在只读位置或随分发目录被覆盖，用 `TUTTI_DATA_DIR` 指到固定可写目录；或确认 `TUTTI_SESSION_STORE` 没被设成 `memory` |
| SmartScreen 拦截 | 见上一节第 1 条；发布页同时给出 SHA256 供校验 |
| 服务起来了但没弹窗口 | 看那一行提示的措辞：`本机没有可用的浏览器宿主…` = 机器上确实没有 Chromium 系也没有 `xdg-open`，装一个或用 `TUTTI_BROWSER_PATH` 指到浏览器本体；`启动浏览器失败：…` = 路径存在但拉不起来（多为指向了 `.bat` 包装脚本或被安全策略拦） |
| 在服务器/CI 上跑却弹了浏览器 | 说明判定被改坏了：自动开窗口要求「单文件二进制 **且** stdout 是终端」，管道场景必须为 false；临时兜底可设 `TUTTI_OPEN=0` |
| 窗口打开是白屏 | 绑的是别的网卡地址而窗口用了 `localhost`（IPv6 先解析）。代码里已统一走 `127.0.0.1`；若手动改过 `LoopbackURL`，检查 `HOST` 与实际监听地址是否一致 |
| 双击没反应 / 只开了个普通标签页 | 多半是宿主与用户已开着的浏览器实例共用了配置。现在默认走隔离 profile，若你手动设了 `TUTTI_BROWSER_PROFILE_DIR=browser` 就会退回旧行为 |
| 浏览器窗口里冒出「欢迎使用 / 设为默认浏览器」引导 | 已带 `--no-first-run --no-default-browser-check`；若 `TUTTI_BROWSER_PATH` 指向的是非 Chromium 内核的壳（如某些精简版），换回 Edge/Chrome 本体 |
| 单文件版怎么还要口令 | 说明免登录被关掉了：环境里存在 `TUTTI_OPEN_LOGIN=0`（或非法值被收口成关闭）。看启动日志 `登录校验:` 那一行即可确认当前形态 |
| 局域网里别人也能连到我的 exe | 说明显式放开过 `--host=0.0.0.0` / `HOST=…`。默认值是 `127.0.0.1`；要么改回默认，要么同时设 `TUTTI_OPEN_LOGIN=0` 配账号口令 |
| `data/browser-profile` 越来越大 | 那是窗口自己的浏览器配置缓存，删掉即可复位（不影响用户自己的浏览器，也不影响题库） |
| 点「生成试卷」报「缺少试卷模板资产」 | 这个 exe 是用**旧的 SEA 打包链**打的（资产里没有 `templates/*`）。用现在的 `go build` 重新出包即可，报错文案里点了缺的是哪一项 |
| 导出页里某门课选不到 / 下拉是空的 | 该课程没在 `scripts/exam-courses.ts` 的 `COURSES` 里登记，或 `templates/examif.json` 没有它的记录；两条都补齐再重打包。没开通的题库同样不会出现（学员账号只列已购课程） |
| 卷面上「四、计算题」整段没了 | 这是**预期行为**：该课题库没有计算题时整段收缩、后面的大题序号与题号按实际题数重排，结果区会列出对应告警。要真出计算题得先补题 |
| 改了 `examif.json` 但 exe 里没变 | 模板与配置是构建时的只读快照（`go:embed`），改完必须重新出包；exe 运行期改磁盘上的 `templates/` 不起作用 |
| 导出的 HTML 双击没样式 / 打印没分页 | 检查有没有被反向代理或安全策略注入 CSP 拦掉内联 `<style>`——产物本身是**单文件内联样式**，不请求任何外部资源，离线必须可用 |
