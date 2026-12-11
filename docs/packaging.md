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
npm run build             # 生成前端产物 web/public/app.js（打包必需，缺了会直接报错）
node scripts/build-sea.ts # 产出 dist/tutti-<版本>-<平台>-<架构>[.exe]
```

只想验包不注入（CI/本地排障更快）：`npm run build:sea:bundle`，产物是 `dist/sea/app.cjs` + `dist/sea/assets/`，可直接 `node dist/sea/app.cjs version` 跑。

本机实测（Windows 11 / x64 / Node v22.23.2）：

| 项 | 实测值 |
| --- | --- |
| 打进快照的模块 | 20 个，`app.cjs` 106,775 字节 |
| 打进快照的资产 | 9 项（前端 3 + 题库 JSON 4 + 课程清单 + 构建信息） |
| 成品体积 | 83.4 MB |
| 构建耗时 | 约 11 秒 |

体积大头是内嵌的 Node 运行时本身，与题库大小基本无关。

## 三、子命令

```text
tutti serve [--port=3000] [--host=0.0.0.0]   启动网页版（直接运行 tutti 等价）
tutti accounts <init|list|add|courses|passwd|remove> [参数]
tutti version                                 版本、构建时间、打包用 Node、运行数据目录
tutti help
```

`--port` 同时接受 `--port=8080` 与 `--port 8080` 两种写法：拿到 exe 的人最常漏等号，静默回落到 3000 会被误判成「改了没生效」。

首次使用必须先 `tutti accounts init`——它随机生成 `admin` / `demo` 两个账号的口令并**只打印一次**。源码里没有可用口令，历史泄露口令（`admin2026` / `demo2026`）仍然被登录层拒绝。

## 四、构建原理与几个绕不过去的事实

1. **必须整体打成一个脚本。** 实测：SEA 快照里 `require("<exe 旁边的绝对路径>")` 报 `No such built-in module`，也就是「exe + 源码目录」这种半打包形态在 Node SEA 上不成立。所以 `build-sea.ts` 沿 `require()` 的字符串字面量走完整张依赖图，逐模块剥类型、包成 CJS 模块，产出一个 `app.cjs`。
2. **不引入第三方打包器。** 类型剥离复用 Node 自带的 `Module.stripTypeScriptTypes`（与 `scripts/build-runtime-assets.ts` 同一做法）；ESM 模块（`services/quiz-engine.ts`、`services/upload-rules.ts`）只出现 `export function` 与 `import type` 两种形态，打包器只实现这两种转换，遇到 `export {…}` / `export default` / 值 `import` **直接构建失败**而不是猜。
3. **题库改成 JSON 资产，而不是把 `.ts` 塞进快照。** `data/topic-<id>.ts` 的契约就是「`module.exports =` 一段严格 JSON」，构建期 require 后 `JSON.stringify` 落资产，并用 `util.isDeepStrictEqual` 校验往返无损——这样运行期只需 `JSON.parse`，**不引入 `eval` / `new Function`**（回归里专门有一条守住这一点）。
4. **课程发现从扫目录改为资产清单。** 开发态靠 `fs.readdirSync(data)` 发现课程；exe 里没有 `data/` 目录可扫，构建期把目录扫描结果固化成资产 `data/course-ids.json`。也就是说：**exe 里的课程集合等于打包那一刻仓库里的题库集合**，新增课程后要重新出包。
5. **`__dirname` 在 exe 里指向 exe 所在目录**，快照里并没有 `web/public`、`data/accounts.json`。因此静态文件走资产层（`web/server.ts` 的 `packaged.PACKAGED` 分支），账号表走运行数据目录。
6. **不能交叉编译。** SEA 注入的是「当前这台机器上的 node 二进制」，所以三平台产物必须由 `.github/workflows/release.yml` 的矩阵各跑一次；macOS 还要先 `codesign --remove-signature` 再注入、注入后 ad-hoc 重签。

## 五、落盘位置

| 内容 | 位置 |
| --- | --- |
| 账号表 `accounts.json`、会话 `sessions/`、上传规则 `upload-rules.json`、学员作业 `uploads/`、启动计数 `runtime-state.json` | 默认 **exe 旁边的 `data/`**；该目录不可写（例如装进 `C:\Program Files`）时退回系统用户数据目录：Windows `%LOCALAPPDATA%\tutti`、macOS `~/Library/Application Support/tutti`、Linux `$XDG_DATA_HOME 或 ~/.local/share/tutti` |
| 环境变量 | 与源码部署完全一致：`PORT` / `HOST` / `TUTTI_DATA_DIR` / `TUTTI_SESSION_STORE` / `TUTTI_COOKIE_SECURE` / `TUTTI_TRUST_PROXY` / `TUTTI_REQUEST_TIMEOUT_SEC` …，清单见 README |

**口令哈希不会被打进 exe**——`data/accounts.json` 是运行期私密数据，只落在上面的可写目录里。

注意：单文件版请用 `TUTTI_DATA_DIR` 指定数据目录，不要单独设 `TUTTI_ACCOUNTS_PATH`，以免「起服务的进程」和「管账号的进程」指向两份账号表。

## 六、发布与校验

推 `v*` tag → `.github/workflows/release.yml` 在三个 runner 上各构建一次，每个平台都会：跑 typecheck + 全量测试 → 出产物 → **真的把产物跑起来**做 HTTP 冒烟（首页、`app.js`、`style.css`、未登录健康检查不得含 `dataDirBoots`、启动日志里的四门课程题量）→ 生成 `SHA256SUMS-<平台>.txt` → 汇总成 GitHub Release 附件。没有 tag 时也可手动 dispatch 跑一次，只出 Actions artifact 不发 Release。

矩阵：`windows-latest`（win32-x64）、`ubuntu-latest`（linux-x64）、`macos-15`（darwin-arm64）。

**下面这几处镜像与依赖选择都是 CI 实测撞出来的，不是随手写的：**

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
5. **试卷导出不在 exe 里。** 需要导卷请从源码仓库跑 `scripts/generate-exam.ts` 并安装 pandoc。
6. **换 runtime 的路线未采纳。** Bun `--compile` 能一条命令交叉出多平台产物，但会把 HTTP 超时语义、`crypto.pbkdf2` 时序、Cookie 行为搬到另一套 runtime 上，本仓 147 条安全与功能回归需要在 Bun 上重跑一遍才可信；Docker 反而要求对方装 Docker Desktop。因此选 SEA。

## 八、排障速查

| 症状 | 先看 |
| --- | --- |
| 双击 exe 一闪而过 | 用命令行跑 `tutti serve` 看输出；`启动失败: …` 那句已带根因与处置（端口占用 / 权限 / 地址不存在） |
| 首页能开但样式脚本 404 | 说明用的是**旧包**（资产里没有 `public/app.js`）；先 `npm run build` 再重新打包 |
| 登录 403「已公开的默认密码」 | 该账号还在用泄露过的口令，`tutti accounts passwd <账号> --random` |
| 一个账号都登不上 | 没跑过 `tutti accounts init`，或 `TUTTI_DATA_DIR` 指到了别的目录导致读的是另一份账号表（`tutti version` 会打印当前数据目录） |
| 重启后学员作业丢了 | 数据目录在只读位置或随分发目录被覆盖，用 `TUTTI_DATA_DIR` 指到固定可写目录 |
| SmartScreen 拦截 | 见上一节第 1 条；发布页同时给出 SHA256 供校验 |
