# 开发文档

使用说明与部署入口在根目录 [README](../README.md)，试卷智能体的设计说明在 [design.md](./design.md)。

## 快速导航

| 想改什么                 | 章节                                                                             |
| ------------------------ | -------------------------------------------------------------------------------- |
| 题库、组卷、答题引擎     | [题库与答题引擎](#题库与答题引擎)、[课程元数据的唯一真源](#课程元数据的唯一真源) |
| 新增课程 / 改课程信息    | [新增一门课程](#新增一门课程智能体)                                              |
| 网页端权限、会话、接口   | [网页版实现](#网页版实现)                                                        |
| 小程序本地调试           | [本地开发](#本地开发)                                                            |
| 登录与授权、云数据库结构 | [微信登录与开通](#微信登录与开通云函数)、[用户数据库](#用户数据库)               |
| 账号 CLI、历史口令处置   | [账号管理](#账号管理)                                                            |
| 上线前核对               | [部署清单](#部署清单)                                                            |
| 组卷与 Word 导出         | [试卷生成流水线](#试卷生成流水线)                                                |

## 项目架构

仓库以网页端为主，另保留一个微信小程序入口；两者共用 `data/topic-*.ts` 题库与 `types/quiz-bank.ts` 类型，但答题与学习数据只在网页端产生。

### 两条通道

| 通道   | 入口       | 技术栈                                     | 登录 / 授权                                            | 数据落点                   |
| ------ | ---------- | ------------------------------------------ | ------------------------------------------------------ | -------------------------- |
| 网页版 | `cmd/tutti` | Go `net/http` 服务 + 内嵌前端（`web/` 三件套 `go:embed`） | 账号密码，服务端 `resolveEntitlements()` 判定          | 服务端 `${TUTTI_DATA_DIR}` |
| 小程序 | 仓库根目录 | 微信登录 + 授权展示 + `<web-view>` 承载页 | 微信登录，`login` 云函数按 `user_profiles.agents` 展示；实际答题授权以网页端为准 | 微信云数据库仅存 `user_profiles.agents` 授权展示 |

### 共用与关键约定

- **题库**: `data/topic-*.ts`（纯数据），网页端与 Go 单文件直接读 `data/`；小程序不再内置题库，只带轻量课程目录 `data/catalog.ts`；结构符合 `types/quiz-bank.ts`
- **运行开关**: 小程序 `services/runtime-config.ts` 按环境自动选开发 / 生产配置，其中 `webEntryUrl` 是 `web-view` 要打开的网页版 HTTPS 入口；本地测试开关 `data/access.ts` 只在开发配置生效，生产开通由后台 `agents` 决定
- **授权数据**: 微信云数据库集合 `user_profiles`（只读展示 `agents`）
- **Node 与 Go**: Node 统一要求 ≥ 22.6.0（根 `package.json` 的 `engines`），22.6.0 起内置 TS 类型剥离，脚本侧零构建；`npm install` 提供 tsc 类型检查与 docx 构建依赖。网页服务端与出题工具是 Go（`go.mod` 要求 ≥ 1.27），只吃标准库。浏览器 `web/app.ts` 与云函数 `cloudfunctions/login/index.ts` 的 `.js` 产物由 `npm run build` 生成。这两个 `.js` 不是残留，也不能改名成 `.ts`：浏览器与云函数运行时只加载 `.js`（`web/index.html` 引 `/app.js`，`cloudfunctions/login/package.json` 的 `main` 是 `index.js`）。但**入库策略不同**：`login/index.js` 入库，因为微信开发者工具是把整个目录打包上传、云端不会替你跑构建；`app.js` **不入库**，它是 1100 多行的机器产物，跟着 `app.ts` 提交既会在评审里盖住真实 diff，又留着「改了 `.ts` 忘了重跑 build、仓库里那份其实是旧的」这个窗口——线上表现是界面行为对不上源码，最难查。缺了它不是死路：`npm run build` 能补（`ensureRuntimeAssets()` 按 mtime 只在「产物缺失或比源码旧」时重建，`TUTTI_AUTO_BUILD=0` 可关）；Go 侧 `go:embed` 则要求构建前文件就位（CI 的 go job 先跑 `npm run build` 再 `go build`）。

`npm run typecheck` 用两份配置检查全部 `.ts` 文件：`tsconfig.json` 严格检查小程序侧，`tsconfig.node.json` 检查 Node 侧（放宽 `noImplicitAny`/`strictNullChecks`，因为源码从 JS 迁移而来；`types/node-extensions.d.ts` 集中声明 `Error.status` 等动态字段）。改完 `.ts` 源码要重跑 `npm run build`；其中**入库的那份产物**（现在只剩 `cloudfunctions/login/index.js`）CI 会用 `git diff --exit-code` 校验它与真源一致，不入库的 `web/app.js` 由构建现场补出。这份清单与入库的 `.js` 由 `scripts/js-artifacts.test.ts` 守着：多出手写 `.js`、产物没登记进 `TARGETS`、入库的产物忘了补进 CI 的 `git diff` 校验、或不入库的产物没写进 `.gitignore`，都会在这一步报错。CI 还会安装 pandoc，让 docx 产物测试真正执行；本地没装 pandoc 时该测试会跳过。另有一个 `go` job 守出题工具的 Go 移植：`gofmt` 检查、`go build`/`go vet`，以及把卷面、答案卷、打印页与 Node 现跑的基准逐字节比对（该 job 里也装了 Node，否则 Go 测试只是跳过、门禁等于没设上）。

`scripts/`、`web/`、`cloudfunctions/` 三个目录各自还有一个只有几行的 `tsconfig.json`，内容是 `extends` 根部的 `tsconfig.node.json`。**它们不是冗余，删掉编辑器就会红**：Node 侧源码写的是 CommonJS（`require` + `module.exports`，文件里没有 `import`/`export` 语法），TypeScript 判定「是不是模块」只看有没有 ESM 语法，所以这类文件在没有 `"moduleDetection": "force"` 的工程里会被当成**全局脚本**，几十个文件的顶层 `const` / `function` 互相「重复声明」。`tsconfig.node.json` 正是为此才带 `moduleDetection: force`，但那是个非标准文件名——编辑器的 TS 服务只沿目录向上找名叫 `tsconfig.json` 的文件，且只认它 `include` 覆盖到的路径。于是命令行全绿、编辑器里 `scripts/exam-courses.ts` 等 44 个文件报 334 条错。这三个影子配置的作用就一个：让编辑器把 Node 侧文件归到与命令行同一份配置。`data/topic-*.ts` 同理但**没有**加影子配置——`data/access.ts` 是被根部严格工程刻意包含的，加 `data/tsconfig.json` 会改变它在编辑器里归属哪份配置。

仓库根有一份 `.gitattributes`（`* text=auto eol=lf`，图片与 `templates/*.docx` 标 `binary`），用来钉死入库行尾。它跟上一段一样不是装饰：`cloudfunctions/login/index.js` 是 `npm run build` 以 LF 写出的**入库产物**，而开发机上 `core.autocrlf=true` 会在 checkout 时把它改写成 CRLF——同一现象早先在 `web/app.js` 上实测过：移除 `.gitattributes` 后重新 checkout，该文件从 23093 字节 / 0 处 CRLF 变成 23865 字节 / 772 处 CRLF，必须再跑一次 build 才恢复（该产物现已不入库，但 `app.ts` 的行尾同样靠这份配置钉住）。有了它，Windows 与 Linux CI 拿到的产物字节一致，`git diff --exit-code` 不会因为纯行尾差异假红。

## 目录结构

```text
├── cloudfunctions/ # 云函数：login（取 openid + 返回开通）
├── cmd/            # Go 命令行入口：tutti、tutti-exam
├── config/         # 开发态账号表 user.json（gitignore，不入库）
├── data/           # 题库 topic-*.ts、插图 images/、课程目录 catalog.ts
├── docs/           # 项目文档
├── internal/       # Go 内部包：httpapi、auth、banks、wrongbook 等
├── outputs/        # 试卷脚本的生成物
├── pages/          # 小程序页面：index（登录与授权展示）、webview（web-view 承载页）
├── prompts/        # 课程知识点提示
├── scripts/        # 工具脚本（Node）：构建、自检、组卷
├── services/       # 小程序登录/授权/运行时配置 + 网页端共用的答题引擎
├── templates/      # 试卷模板与配置
├── types/          # TypeScript 类型定义
└── web/            # 网页版前端 + Go 契约基线模块
```

## 题库与答题引擎

- **题库加载**：`data/topic-*.ts` 按课程存储题库，是纯数据文件（`module.exports = { …JSON 文本… }`），结构符合 `QuizBank` 接口
- **答题引擎**：`services/quiz-engine.ts` 提供题目抽取、洗牌、选项随机化等核心功能
- **页面渲染**：网页端 `web/app.ts` 按题型平铺作答（每页 20 题，页内按单选 → 判断 → 填空 → 解答分组），题干/选项/解析中的 `![图](images/xxx.png)` 由文本节点与 `<img>` 分段渲染，不使用 `innerHTML`
- **题型支持**：单选题、判断题、填空题、解答题（408 综合应用题；无自动判分，查看参考答案后由学员自评 right / wrong）

练习队列由 `services/quiz-engine.ts` 的 `buildPracticeQueue(bank, topicKeys, sections, resolveTopicName)` 生成，一次可传多段（试卷练习就是三段）；抽不满时把缺口写进返回值的 `shortfall`，**不静默截断**。题目选项顺序的随机化与 `fixedOptions`（图选项不能打乱）也在同一引擎里处理，网页侧 `web/banks.ts` 与 Go 侧 `internal/engine` 逐字节对齐。

错题本按「专题 + 题干」去重，支持按课程筛选、单条移除、清空、JSON 导入导出与错题重练；`types/quiz-bank.ts` 的 `WrongQuestionEntry` 保存可读形式的答案与解析。网页端另有「导出试卷」生成 Markdown + 打印 HTML。

`typings.d.ts` 按项目惯例只声明小程序端用得到的东西（事件、页面生命周期、云能力等），**用到新接口要同步补进去**，否则 `tsc --noEmit` 会先报错。

### 已支持课程

- [x] `py`：Python 课程
- [x] `al`：数据结构
- [x] `ml`：机器学习课程
- [x] `cv`：图像处理课程
- [x] `nw`：计算机网络
- [x] `ac`：计算机组成原理
- [x] `os`：操作系统课程

首页登录后列出所有课程（清单来自 `data/catalog.ts`）。后台 `agents` 中对应值为 `true` 的课程显示「进入练习」，点击后跳到 `pages/webview/webview?course=<课程 ID>`，由 `<web-view>` 打开 `services/runtime-config.ts` 的 `webEntryUrl`（`buildWebEntryUrl()` 保留入口原有 query 并追加 `view=topics&course=<课程 ID>`）；未开通课程置灰显示「未开通」，点击提示联系管理员。小程序只展示授权，实际答题权限由网页端账号表 `user.json` 决定。

### 小程序入口（web-view）

小程序已瘦身为「微信登录 + 授权展示 + web-view 承载页」，不再内置答题页、题库与插图，主包约 153 KB、无分包：

- `app.json` 只声明 `pages/index/index` 与 `pages/webview/webview`；`pages/webview` 只有一个铺满全屏的 `<web-view>`，通过 `binderror` 在加载失败时提示检查业务域名配置。
- `<web-view>` 要求**企业/组织主体**，且网页域名必须在小程序管理后台配置为「业务域名」并把校验文件放到域名根目录；`webEntryUrl` 留空时首页点击课程提示未配置。微信不支持个人主体使用 web-view。
- `data/` 原地不动：网页端、组卷脚本与 Go 单文件仍直接读 `data/topic-*.ts` 与 `data/images/`；`data/catalog.ts` 是入库的课程目录（由题库真源统计，与 `scripts/topic-bank.test.ts` 对齐）。
- `project.config.json` 的 `packOptions.ignore` 把 `data/images`、`dist` 与 7 个 `data/topic-*.ts` 排除出主包——漏掉任何一条，主包都会把题库或图片重新带进去。
- 图片路径：题库里仍是 `images/x.png`，网页端由 Go 服务端从 `/images/x.png` 提供。

首页顶部按钮随登录态变化：未登录（或登录失败）时是「微信登录 / 重新登录」，已登录后变成「**刷新授权**」并多出一个「退出登录」。刷新授权就是重跑一次 `resolveUserSession()`，把后台最新的 `agents` 拉下来——管理员刚开通某门课时，学员点一下即可，不必卸载重进。「退出登录」走 `wx.showModal` 确认后调 `services/purchase.ts` 的 `clearUserSession()`，清掉本地会话与本地测试 openid，页面回到未登录态。

### 课程元数据的唯一真源

课程标题、专题顺序、专题名（以及每个专题的单选/判断/填空内容）**只写在题库文件 `data/topic-*.ts` 的 `_config` 里**。题库是纯数据文件——`module.exports =` 之后必须是一段能被严格 `JSON.parse` 解析的 JSON 文本，不许注释、尾逗号、单引号字符串或 TypeScript 语法：

```js
// data/topic-py.ts
module.exports = {
  "_config": {
    "title": "Python 课程",
    "topicOrder": ["var", "flow", "func", "oop", "decorator", "magic", "generator", "thread", "code"],
    "topicNameMap": { "var": "变量", "flow": "控制流", "…": "…" }
  }
}
```

- 小程序端 `services/registry.ts` 只读 `data/catalog.ts`（标题 / 专题数 / 题量），不再静态 `require` 题库；`scripts/topic-bank.test.ts` 核对 `data/catalog.ts` 与 `data/topic-*.ts` 一一对应（改了题库没同步刷新 catalog 会在这里红）。
- 课程 id 与题库文件名对齐：`data/topic-<id>.ts` 的 `<id>` 就是课程码（`py` / `408-*` / `ai-*`）。授权（`data/access.ts`、账号表 `user.json`、小程序 `user_profiles.agents`）、组卷配置（`templates/examif.json`）与产物命名都按同一个课程码走。
- 网页端构建：`web/catalog.ts` 也直接读 `_config`（不再正则解析 `registry.ts`）。
- 组卷脚本：`scripts/generate-exam.ts` 从 `bank._config` 取专题顺序与名称。
- `scripts/topic-bank.test.ts` 会校验：`data/catalog.ts` 与 `data/topic-*.ts` 一一对应、题库正文能被严格 `JSON.parse` 解析且与 `require` 结果一致、`data/` 下不再留旧的 `topic-*.js`、`title` 非空、`topicOrder` 里的专题在题库中存在且 `topicNameMap` 有条目。

### 新增一门课程（智能体）

1. 新建题库 `data/topic-<id>.ts`（纯数据，`module.exports =` 之后必须是严格合法的 JSON 文本；文件名去掉 `topic-` 前缀就是课程 id），在 `_config` 里写好 `title`、`topicOrder`、`topicNameMap`；
2. 按新题库的 `_config` 刷新 `data/catalog.ts`（首页课程清单，标题 / 专题数 / 题量）；小程序不再需要新增分包或 `app.json` 条目；
3. 在 `data/access.ts` 里加该课程的本地测试开关（生产不受它影响，开通由后台 `agents` 与网页端账号表决定）；
4. 跑 `node --test`：`data/catalog.ts` 对齐、专题与题量校验在 `scripts/topic-bank.test.ts` 里；
5. 要出试卷的话，三处配套：`scripts/exam-courses.ts` 的 `COURSES` 加一行（`fillPerTopic` 与默认文件名）、`templates/examif.json` 补该课程的考试信息与 `layout`、新建入口 `scripts/generate-exam-<id>.ts`（照 `generate-exam-408-al.ts` 三行抄即可）。`layout` 要把「题量 × 分值」配平到 100 分；题库里缺哪类题就把该类题量写成 `0`，出卷时该大题会整段收缩（详见[试卷生成流水线](#试卷生成流水线)）。网页版「导出试卷」视图自动覆盖这门课，不用再改前端。

## 网页版实现

网页版把同一套 `data/topic-*.ts` 题库发布到浏览器，**题库权限由账号决定**：已付费课程可选，未付费课程不可选，管理员账号可进入全部题库。

### 题库来源

Go 服务读的是内嵌快照：仓库根 `embed.go` 把 `data/topic-*.ts` 编进二进制（`internal/assets` 出口、`internal/bank` 解析——去掉 `module.exports` 外壳后正文就是严格 JSON）。`go run` / `go build` 每次都带上当前 `data/`，开发形态下「改完题库重启即生效」仍然成立；分发出去的产物是编译期快照，改完要重新出包。`web/banks.ts`（经 `web/catalog.ts` 的 `buildCatalogFromRepo()` 现读仓库）不再跑在线上，它保留在仓库里，只作为 `internal/banks` 契约测试的 Node 基准做差分比对。

Node 侧现在靠 22.6+ 的原生类型剥离：`web/banks.ts` 直接 `require("../services/quiz-engine.ts")`，Node 只干「删类型标注」这一件事（strip 模式；会顺带改写模块格式的 transform 模式在新版 Node 上已经取消，别依赖它）。因此**被 Node 侧加载的 TS 文件只用这几种写法**：type-only import（`import type { X } from "..."`）、`export function` / `export class` / `export const`、`export = <标识符>;`（`data/access.ts` 的写法）。用了别的 ESM 语法或不可擦除语法（`enum`、`namespace`、构造函数参数属性、`export = 表达式`）会立刻抛错并指名文件，不会静默跑成半个模块。

旧版服务端有一条部署约束「`web/` 与 `data/` 必须一起存在」，资产内嵌之后二进制不带任何目录也能服务——代价是题库冻结在编译期，改题库必须重新出包。课程标题与专题顺序同样取自题库 `_config`，与小程序端 `services/registry.ts` 同源。

### 权限模型

- **判定在服务端完成**：`internal/auth` 的 `ResolveEntitlements()` 是唯一权限来源（Node 版 `web/auth.ts` 已删除，行为逐字节移植）。未开通课程的专题接口返回 403，题目根本不会下发到浏览器，前端改 JS 也拿不到。
- **管理员**：`role` 为 `admin`，自动解锁全部题库，账号上的 `courses` 被忽略。
- **普通用户**：只能用 `courses` 里登记的课程。
- **判题也在服务端**：下发的题目不含 `correctAnswer` 与 `explain`，答案留在服务端会话里，`POST /api/quiz/check` 返回对错、正确答案和解析。

### 会话与运行数据

- **会话默认落盘**：一个会话一个 JSON 文件，放在 `${TUTTI_DATA_DIR}/sessions/`，进程重启不掉线。多实例把 `TUTTI_DATA_DIR` 指向同一持久化目录即共用会话；每个请求都会核对文件，别处注销立即失效。权限也是每个请求按实时账号表重算的——`tutti accounts courses` 改课、或把账号提为管理员，进行中的会话下一个请求就生效，无需重新登录（删号则靠 `remove` 直接吊销该用户的会话文件）。
- 目录本身不共享时得自己接 Redis 之类共享存储，或设 `TUTTI_SESSION_STORE=memory` 退回单进程内存（重启掉线）。
- **免登录补发的会话有总量上限（200，先进先出吊销）**：`OPEN_LOGIN` 下不带 Cookie 的请求会就地补一个会话，浏览器回传 Cookie 后不再新增，所以正常使用只有一两个文件；但 curl、探活、扫端口的流量每请求都会拿到一个新会话，不设上限就是零成本的磁盘耗尽。这里刻意不按来源 IP 复用——复用会让匿名请求继承同机上另一个程序进行中的练习，破掉「按 token 隔离」的语义（`internal/httpapi` 的封顶实现与 `api_test.go` 分别钉住这两条）。
- **进行中的练习按会话 id 落盘，落的只是题目定位**：`${TUTTI_DATA_DIR}/quiz-progress/<会话 id>.json` 里只有每题的 `qid`（专题:题型:下标）、单选选项顺序与题库指纹；题干、正确答案、解析一概不进磁盘，判题时按 `qid` 回到 `data/` 现算，磁盘上没有可抄的答案。于是进程重启、以及共用同一 `TUTTI_DATA_DIR` 的多实例都能接着答同一份练习，已答题目与错题记录仍以浏览器端为准。组卷之后题库被改动（插题、删题、换顺序）会让 `qid` 指向另一道题，此时指纹不符、整份引用作废并重新组卷——宁可重开，也不会拿别的题的答案判这一道。只有不共用数据目录、或设 `TUTTI_SESSION_STORE=memory` 时练习才退回各进程内存，那种部署下多实例轮询须开**会话粘滞**，否则「在 A 实例组卷、判题打到 B 实例」会报「当前没有进行中的练习」。启动日志（`internal/httpapi/boot.go` 按 `datadir.DeploymentWarnings` 的结果）按当前存储模式给对应提示。
- **会话落磁盘**：登录会话在 `${TUTTI_DATA_DIR}/sessions/`，数据目录默认落在 exe 旁 `data/` 或平台用户数据目录——该位置可能随发布方式被覆盖，线上必须把 `TUTTI_DATA_DIR` 指到持久化目录。
- **启动记录**：每次启动都会更新 `${TUTTI_DATA_DIR}/runtime-state.json`（`firstBootAt` / `lastBootAt` / `boots`）。**登录后**访问 `GET /api/health` 会回显 `boots` 与 `firstBootAt`：重新发布后这两个值若重置，说明平台重建了数据目录，会话其实没被保住——这是判断「目录到底持不持久」的唯一实测依据，别靠猜。未登录时该接口只回 `status` / `uptimeSec`，因为这几项合起来就是部署画像（首次上线时间、重启次数、库里开了几门课），不该白送给扫端口的人，也不该让每次探活都白读一次磁盘。
- 会话 id 会被拼进文件名，所以读取前先卡 `^[a-f0-9]{32,128}$`，挡掉 `../` 这类路径穿越写法。
- **静态路径先过一道解码闸再碰文件系统**：`GET /index.html%00` 曾是**无凭据的拒绝服务**——`decodeURIComponent("%00")` 正常返回 NUL 字符（它只对坏的 `%` 转义抛错），而 `fs.readFile` 对含 NUL 的路径是**同步抛** `ERR_INVALID_ARG_VALUE`、不走 error 回调，异常冒出 `http.createServer` 监听器直接把进程打死。`decodeRequestPath()`（Node 版）统一做「坏转义 → `null`（对外 400/404）+ 含控制字符 → `null`」，静态文件路径共用这一个闸；Go 版 `internal/httpapi` 的原样承接。单文件版走内存资产、不碰文件系统，所以同一条请求在 exe 上不崩——**不能拿 exe 的实测结果当其他部署形态也安全的依据**。
- **静态资源应答带 `Cache-Control: no-cache`**：只给 `Last-Modified` 时浏览器允许启发式缓存，升级后 GUI 会继续跑旧 `app.js`，而 GUI 用的是持久化独立浏览器配置、缓存跟着配置目录活很久。`no-cache` 仍走 304 复用，代价只是每次发版后多一次条件请求。
- **安全响应头挂在中途，不挂在路由上**：Go 版 `internal/httpapi/server.go` 处理器最前面调用 `applySecurityHeaders(w)`（`respond.go`），全站响应一律带上 CSP / `X-Frame-Options` / `X-Content-Type-Options` / `Referrer-Policy` / `Permissions-Policy`。之所以不给每个 JSON 响应逐个补：Node 版原文件有 7 处往外写头的地方（含登录、登出两处绕开通用出口的），靠自觉必然会漏；Go 版沿用了同一做法。新增路由自动继承这些头，也尊重各响应自己显式设过的同名头。CSP 是严格版、**不含 `unsafe-inline`**，前提是前端保持「样式与脚本都走同源外链」——Go 侧 `internal/httpapi/api_test.go` 把这条前提连同每条响应路径一起钉住了（原 `scripts/web-security-headers.test.ts` 已随服务层删除），想加内联脚本或 `style=` 之前先看它为什么红。
- **绑定失败不甩裸栈**：`internal/httpapi/boot.go` 把监听失败收敛成 error 返回，`cmd/tutti` 的入口打印一句可行动的中文原因后以非 0 退出码结束（容器编排与脚本层拿得到失败信号）。端口/权限/地址三类常见误配分别给处置提示，见 `httpapi.DescribeListenError()`。
- **三道传输层时限是显式设的，不用 Node 默认值**：`requestTimeout` 1800s、`headersTimeout` 75s、`keepAliveTimeout` 65s（均可用同名 `TUTTI_*` 环境变量调）。为什么不能沿用默认：Node 的 `requestTimeout` 默认 300s，而慢客户端的长请求在慢上行上光传 body 就可能超过它——`readJsonBody` 的 `TUTTI_BODY_TIMEOUT_MS` 是**空闲**超时，挡不住这种一直在慢慢吐字节的合法请求，表现就是连接被服务端从中间掐断且没有根因。另外 `headersTimeout` 必须大于 `keepAliveTimeout`，否则连接会在两次请求之间被拆、客户端随机撞 `ECONNRESET`；env 被写反时启动装配会把头部时限兜到 keep-alive 之上（Node 版在 `startServer`，Go 版在 `httpapi.LoadConfig`，同一口径），写坏（空串、负数、非数字）则退回默认——空串尤其阴险，`Number("")` 是 0，而 `keepAliveTimeout = 0` 在 Node 里含义是"永不超时"。取值原则与 env 通道都有回归（Go 侧 `internal/httpapi/boot_test.go`；原 `scripts/web-body-timeout.test.ts` 已随服务层删除）。

### 运行期环境变量

除 `PORT` / `HOST` 外，网页版与单文件版共用以下开关（单文件版默认值有差异的见 [packaging.md · 免登录](./packaging.md#免登录开放模式)）：

| 变量                           | 默认值                       | 作用                                                                                               |
| ------------------------------ | ---------------------------- | -------------------------------------------------------------------------------------------------- |
| `TUTTI_DATA_DIR`               | `web/data`                   | 运行数据目录：会话等运行数据                                                                       |
| `TUTTI_SESSION_STORE`          | `file`                       | `file` 落盘（重启不掉线）/ `memory` 纯内存                                                         |
| `TUTTI_SESSION_DIR`            | `<TUTTI_DATA_DIR>/sessions`  | 单独指定会话目录，一般不用改                                                                       |
| `TUTTI_QUIZ_DIR`               | `<TUTTI_DATA_DIR>/quiz-progress` | 单独指定「进行中的练习」目录，一般不用改（详见下面「进行中的练习」）                            |
| `TUTTI_TRUST_PROXY`            | 未设置（关）                 | 仅在可信反向代理后设为 `1`，才据 `x-forwarded-for` 取真实 IP 做限流；直连保持默认，否则该头可伪造  |
| `TUTTI_BODY_TIMEOUT_MS`        | `30000`                      | 读请求体的**空闲**超时：多久没新字节就判 408，回收被慢启动占住的连接                               |
| `TUTTI_REQUEST_TIMEOUT_SEC`    | `1800`                       | 整条请求（头 + 体）的时限；放宽是为了慢客户端的长请求不被服务端从中间掐断，设 `0` 关闭             |
| `TUTTI_HEADERS_TIMEOUT_MS`     | `75000`                      | 收请求头的时限（挡 slowloris）。写得比 keep-alive 小会被兜到其上方，否则连接会在两次请求间被拆     |
| `TUTTI_KEEP_ALIVE_TIMEOUT_MS`  | `65000`                      | 空闲 keep-alive 连接的保留时长，置于常见反向代理空闲超之上，避免代理先拆导致随机 ECONNRESET        |
| `TUTTI_COOKIE_SECURE`          | 默认开（Cookie 带 `Secure`） | 仅本地 http 调试设 `0` 或 `false`；HTTPS 部署保持默认                                              |
| `TUTTI_OPEN_LOGIN`             | 未设置（免登录）             | 免登录开关。`0` 恢复账号口令（对外监听必须显式设）；`1` 强制免登录。Go 形态没有「源码部署默认要口令」的分界，默认即免登录（配套默认只监听 `127.0.0.1`） |
| `TUTTI_ALLOW_LEAKED_PASSWORDS` | 未设置                       | 仅本地演示放行历史泄露口令，线上别设                                                               |

### 接口

| 方法 | 路径                      | 说明                                                                                                                                            |
| ---- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| GET  | `/api/health`             | 存活检查，免登录只回 `status` / `uptimeSec`；登录后追加 `dataDirBoots` / `dataDirFirstBootAt` / `courses`（任何情况下都不回显路径与运行时细节） |
| POST | `/api/login`              | 登录，下发 HttpOnly 会话 Cookie                                                                                                                 |
| POST | `/api/logout`             | 退出                                                                                                                                            |
| GET  | `/api/me`                 | 当前账号与已解锁课程                                                                                                                            |
| GET  | `/api/courses`            | 课程列表，含 `unlocked` 标记                                                                                                                    |
| GET  | `/api/courses/:id/topics` | 专题列表，未开通返回 403                                                                                                                        |
| POST | `/api/quiz`               | 组卷，未开通返回 403                                                                                                                            |
| POST | `/api/quiz/check`         | 判题，返回对错、正确答案、解析                                                                                                                  |
| GET  | `/api/exam/options`       | 导出试卷的候选：可导出的课程、`examif.json` 里的模板、年级、卷别；**只列该账号已开通的题库**                                                    |
| POST | `/api/exam/export`        | 按模板与导出格式组卷（可选 `formatId`，缺省为内置「黄河科技学院」），返回 `{ baseName, markdown, answerMarkdown, html, counts, totalScore, warnings, spec }`；未开通 403，参数非法 400，**不落盘**（仅把最近一次成功的打印 HTML 按会话暂存在内存，供下方预览路由使用） |
| GET  | `/api/exam/export/preview` | 把当前会话最近一次导出的打印 HTML 原样以 `text/html` 返回，供导出结果「预览」的 iframe 打开；未导出过回 404 提示页；响应带预览专用 CSP（见下） |
| GET  | `/api/exam/formats`       | 列出试卷导出格式（内置「黄河科技学院」在前，自定义格式在后）及可选字体、纸张；所有登录账号可读 |
| POST | `/api/exam/formats`       | 新建（无 `id`）或更新（带自定义格式 `id`）导出格式，体为 `{ id?, name, style }`；**仅管理员**，内置格式不可改，样式字段与范围硬校验 |
| POST | `/api/exam/formats/delete` | 删除一条自定义导出格式，体为 `{ id }`；**仅管理员**，内置格式不可删 |
| GET  | `/api/exam/formats/preview?style=<JSON>` | 用查询串里的样式渲染固定示例卷面的自包含 HTML（`text/html`），供格式助手 iframe 实时预览；样式不合法回 400 的中文提示页；所有登录账号可调，不落盘 |

导出试卷这条链路的实现要点（`web/exam-export.ts`）：

- **题量与分值只认模板**：请求体里的 `layout` / `singleCount` 一律忽略，否则任何人都能要一份几千题的卷子把进程拖死；要改题量请改 `templates/examif.json`。
- **模板里的 `layout` 会硬校验**：`examif.json` 是手写的，而它直接决定卷面题量与分值。修复前四种写错法实测全部 `exit 0` 出一份「抬头正确、内容错」的正式试卷——键名拼错（`singleCont`）被 `Object.assign` 原样带过、生效的仍是默认 20 道；分值写成汉字让「每题 X 分」整段从卷面消失；题量写成负数被反向截断（`-5` 抽出 3 道）、写成小数悄悄少抽一道。现在 `normalizeLayout()` 只认 `school` 与五组 `*Count` / `*Score`，题量取 0–200 的整数（0 合法，表示该题型不出）、分值取 1–200 且为 0.5 的倍数（408 四门卷面是 1.5 分/题），越界或拼错当场中文报错（`scripts/config-validation.test.ts` 同时钉住全部课程的模板不被误伤）。
- **卷面文本先清洗再入卷**：`courseName` / `paperCode` / `targetMajor` 来自输入框，会被剥掉控制字符、Markdown 结构记号与 `{{占位符}}` 并限长；下载文件名由服务端用「课程码-学年-学期-卷别」拼，用户输入进不了文件名。
- **打印 HTML 自包含**：内联样式 + 常见 LaTeX 命令降级，不请求任何外部资源，机房断网也能打印与另存 PDF。纸张按 [设计文档](./design.md#word-导出格式) 的 B5 与页边距（上下 1 inch、右 2.5 cm、左 3.5 cm）来，直接打印和 pandoc 出的 Word 版分页感受一致。
- **模板必须与课程自洽**：`templateKey` 属于哪门课由 `examif.json` 的 `courseCode` 决定，对不上直接 400（防「抬头写机器学习、文件名却是 cv」）。不传 `templateKey` 时只有「该课程恰好一份模板」才自动选定，多份模板必须显式选——按 `Object.keys` 顺序替用户挑，选错的年份和卷别很难被发现。
- **导出格式预设与助手**：打印 HTML 的版式不再是一份写死的常量，而是 `exam.PrintStyle`（纸张、四边页边距、标题/大题标题/小标题/正文字体与字号、加粗、行距、段间距）。默认取值与旧 `printCSS` 逐项一致，记为内置格式**黄河科技学院**（`huanghekeji`）；用默认格式出页时仍逐字节复用旧 CSS 常量，契约基准不变。自定义格式由 `internal/exportformats` 存在数据目录 `export-formats.json`（临时文件 + 重命名原子写；启动无需迁移，文件损坏时跳过坏条目），写接口仅管理员可用。前端只传字体 id 与数值，服务端按白名单字体栈与范围校验后生成 CSS，**不接受任意 CSS 文本**；`/api/exam/formats/preview` 用同一份渲染函数出示例预览，所见即所得。**预览页必须走同源独立响应**：主应用的 CSP 是 `style-src 'self'`（不含 `unsafe-inline`），而 `blob:` / `srcdoc` 文档会继承父页 CSP，打印样式表写在 `<style>` 里会被拦掉、iframe 只剩裸文本；因此格式预览与导出预览各由服务端以 `text/html` 返回并单独挂预览 CSP（放行内联样式、`default-src 'none'`，导出预览因带「打印 / 存为 PDF」按钮再放行内联脚本），同时用 `frame-ancestors 'self'` 与 `X-Frame-Options: SAMEORIGIN` 允许被同源页面嵌入（覆盖默认的 `frame-ancestors 'none'` / `DENY`）。

### 已知限制

- **题型为单/判/填/解答**：解答题无自动判分，先取参考答案再自评 `right` / `wrong`；新增题型要同时改 `services/quiz-engine.ts`（小程序与契约基准）、`web/banks.ts`（`internal/banks` 的 Node 基准）与 Go 侧 `internal/banks` / `internal/httpapi`（线上真正跑的那份）。
- **前端视图状态写进 URL**：`?view=course|topics|quiz|summary|export&course=<id>&topic=<key>&count=<n>&type=<t>`，由 `web/app.ts` 的 `show()` / `restoreFromUrl()` 维护（编译产物 `app.js` 由 `npm run build` 生成、不入库）；改视图切换逻辑时这两处仍是同一份真源，只改 `.ts` 即可。导出页只把「选了哪门课」写进 URL，卷面文本不进地址栏。
- **备份**：定期备份账号表 `user.json`（账号凭据与开通，默认在运行数据目录，`TUTTI_USERS_PATH` 可另指）与整个 `TUTTI_DATA_DIR`（会话、错题本、自定义导出格式 `export-formats.json` 等运行数据）。

### 账号管理

账号信息只有一份真源 `user.json`（默认在运行数据目录，`TUTTI_USERS_PATH` 可另指；开发态仓库里的 `config/user.json` 靠这条变量接入）：每条记录同时含 `pbkdf2` 盐值/哈希（登录凭据）与 `role` / `courses`（角色与已开通课程），不存明文密码。该文件含口令哈希，已 gitignore、不入库。用 CLI 维护（装好的 exe 直接 `tutti accounts`，仓库里 `go run ./cmd/tutti accounts`）：

```bash
go run ./cmd/tutti accounts init                                   # 首次初始化默认账号
go run ./cmd/tutti accounts list                                   # 查看账号与已购课程
go run ./cmd/tutti accounts add 张三 pwd1234 --courses py,ml        # 新增普通账号
go run ./cmd/tutti accounts add kefu pwd1234 --role admin          # 新增管理员
go run ./cmd/tutti accounts courses 张三 py,ml,al                  # 调整已购课程
go run ./cmd/tutti accounts passwd 张三 newpwd                     # 改密码
go run ./cmd/tutti accounts passwd admin --random                  # 随机生成强密码，只打印一次
go run ./cmd/tutti accounts remove 张三                            # 删除
```

`init` 建的两个账号是 `admin`（管理员，全部题库）与 `demo`（仅 `py`）。密码不是固定的：默认随机生成并在 `init` 时打印一次，也可以在 `init` 前用 `TUTTI_ADMIN_PASSWORD` / `TUTTI_DEMO_PASSWORD` 指定。

> 账号真源是这份 `user.json`，CLI 与服务端读的是同一份（`tutti version` 打印当前数据目录；一个账号都没有时 `serve` 启动还会直接打印账号表位置）。改课（`courses`）或改角色**不用重启、也不用重新登录**就生效：服务端每个请求都按实时账号表重算会话权限（见 [会话与运行数据](#会话与运行数据)）。`passwd` 会顺带吊销该账号已有的会话，`remove` 会直接删掉它的会话文件，所以改密/删号也是即时生效。只有代码逻辑本身的改动才需要重启服务。
>
> 手改这份 JSON 把形状写坏了（顶层写成数组、`users` 写成 `null`、某条记录漏掉 `salt` / `hash`）也不会再把服务打死：读取时先归一化，坏记录降级成「这个账号登不进来」，其余账号照常可用，启动日志用 `[配置错误]` 点出具体的用户名。修复前 `findUser` 会抛 `TypeError`、缺 `salt` 会让 `pbkdf2` 直接抛参数类型错，而开机自检正好读这张表，等于手滑一次服务再也起不来。

#### 历史口令泄露的处置（必读）

`data/accounts.json` 曾经在提交 `03c6590` 进过仓库、`2535eaf` 删除，现在已 ignore，**但 blob 还留在 git 历史里**：那两个账号的 `pbkdf2` 哈希已被实测还原成 `admin2026` / `demo2026`。也就是说这两个值是公开信息，任何沿用它们的实例都等于把口令写进了公开仓库。

代码侧的处理（已生效，不用你配置）：

- 登录时口令命中这两个值 → 即使哈希验算通过也返回 403，不发会话，并吊销该账号已有会话。
- 服务启动自检：列出命中的账号，报告已吊销的会话数。
- 上线核对：起服务时启动日志会点名命中的账号并报告已吊销的会话数（原 `web-deploy-check.ts` 独立自检脚本已随 Node 服务层删除，不再单独跑）。
- 只想在本地演示、拿历史口令登一次：`TUTTI_ALLOW_LEAKED_PASSWORDS=1`（线上不要设）。

你要做的处置：

1. 逐个轮换：`tutti accounts passwd <账号> --random`（`list` 看不出问题，轮换后起一次服务，确认启动日志不再点名命中）。
2. 检查线上是否还有别处沿用这两个值（手工建过的账号、备份里的旧 `accounts.json`）。
3. 要不要清历史由你决定：`git filter-repo --path data/accounts.json --invert-paths` 可以抹掉 blob，但会重写全部提交哈希、需要 force-push、协作方要重新克隆——**做了这一步才是真正撤销泄露**，否则只是承认它公开了。留着历史的代价是可以接受的（口令值已经算公开），前提是没有任何在用的账号还用它。

## 微信登录与开通（云函数）

登录不再自建后台：`services/purchase.ts` 用 `wx.cloud.callFunction` 调 `login` 云函数（函数名在 `services/runtime-config.ts` 的 `loginFunctionName`），实现放在 `cloudfunctions/login/index.ts`（产物 `index.js` 由 `npm run build` 生成）——它用 `cloud.getWXContext()` 直接取调用者 openid，所以**云函数本身不需要 AppSecret、不需要 HTTPS 域名与备案**（但 `web-view` 打开网页版另有业务域名要求，见「小程序入口」）。返回格式：

```json
{
  "openId": "用户微信 openid",
  "agents": {
    "py": true,
    "ai-ml": false
  }
}
```

`openId` 也可命名为 `wechatOpenId`（小程序两种都认）。`agents` 的 key 是课程 ID，value 表示是否已开通：`cloudfunctions/login` 读的就是该用户在 `user_profiles` 文档里的 `agents` 字段，所以**展示开通 = 在云开发控制台把该用户文档的 `agents.<课程>` 改成 `true`**，改完让学员点「刷新授权」（会话缓存在 storage 里，不重刷还是旧的开通情况）。集合还没建或读失败时，函数按「未开通」返回，不会把异常抛给小程序。小程序仅展示授权，答题准入由网页端 `user.json` 判定。

本地开发不走云函数：`enableLocalWechatTestLogin=true` 时用 `wx.login` 的 code 生成本地测试 openid，并读 `data/access.ts` 当开通情况（见「扫码测试登录」）。生产配置里这个开关恒为 `false`，自检会校验。云函数调用失败时退回本地缓存会话，不会把已登录的学员踢下线；首次登录就失败的话，首页会显示 `getLastLoginFailure()` 给出的原因（例如「确认云开发里已上传 cloudfunctions/login」），而不是笼统的「未读取到可用授权」。

## 小程序授权数据（只读展示）

小程序只用微信云数据库集合 `user_profiles` 存授权展示数据，`cloudfunctions/login` 按 `getWXContext()` 取到的 openid 读取其中的 `agents` 字段：

```json
{
  "wechatOpenId": "用户微信 openid",
  "agents": {
    "py": true,
    "ai-ml": false
  }
}
```

`agents` 的 key 是课程 ID，value 为 `true` 时首页展示「进入练习」。错题记录、答题统计与专题进度不再写入云数据库，全部由网页端 `${TUTTI_DATA_DIR}` 保存；管理员开通课程时须同时更新 `user_profiles.agents`（小程序展示）与网页端 `user.json` 的 `unlocked`（答题授权真源）。

## 本地开发

### 扫码测试登录

当前 `services/purchase.ts` 支持本地扫码测试模式：当 `services/runtime-config.ts` 选择开发配置时，小程序仍会调用 `wx.login()`，开发者工具扫码登录后会生成本地测试 openid。

测试授权读取 `data/access.ts`，例如：

```ts
const access: Record<string, boolean> = {
  py: true,
  ml: false
};
```

将某门课程改为 `true` 后，扫码登录即可看到该课程的「进入练习」入口（需同时配置 `webEntryUrl` 才能打开网页版）。这条路只在开发配置生效；生产环境走 `login` 云函数 + `user_profiles.agents`（见[微信登录与开通](#微信登录与开通云函数)），`enableLocalWechatTestLogin=false` 时完全不读 `data/access.ts`。

### 测试与自检

```bash
npm test                                    # Node 侧全部用例：小程序自检、组卷脚本、产物清单、契约基准
node scripts/miniprogram-release-check.ts    # 小程序发布前自检
go build ./... && go vet ./...               # Go 侧编译与静态检查（服务端 + 出题工具）
go test ./...                                # HTTP 接口、存储/会话逐字节钉定、卷面/答案卷/打印页与 Node 比对
```

Go 侧接口测试会临时起服务，并把会话数据全部指向临时目录（`TUTTI_DATA_DIR`、`TUTTI_ACCOUNTS_PATH`），不读写仓库里的真实数据，多个包并行也不会互踩。原 Node 端的 `scripts/web-*.test.ts`（含前端静态资源一致性检查）已随服务层删除，接口行为、安全响应头与传输层时限由 `internal/httpapi` 的测试承接。

出卷链路的回归在 `internal/examexport`（与 Node 基准差分）与 `internal/httpapi`，四件事各钉一条：**缺题收缩**（al/py 没有计算题时段落与题号必须连续、五段齐全时输出逐字符不变）、**输入清洗**（脚本标签 / `{{占位符}}` / 反引号进不了卷面，文件名只由服务端拼）、**权限与题量**（学员只能出已开通的题库，请求里塞 `singleCount` 不改变出卷规模）、**资产态**（`templates/` 与题库以 `go:embed` 快照形态仍能出卷）。

共享答题引擎的用例在 `scripts/miniprogram-quiz.test.ts`：组卷队列（`buildPracticeQueue` 的范围、题量、缺口、题目结构）与错题去重都直接加载 `services/quiz-engine.ts` 断言；另外两条静态检查守的是「改了 `data` 字段名忘了改 wxml」这类只在真机上暴露的错误——`pages/*/*.wxml` 里的事件绑定（含 `binderror`）都要在页面 `.ts` 里有同名方法，每个 `{{变量}}` 都要在页面 `data` 里声明。

## 部署清单

启动（网页版）或发布（小程序）前逐项过一遍。小程序有自检脚本（`node scripts/miniprogram-release-check.ts`），退出码非 0 即还有未通过项；网页版的服务端已是 Go，没有独立自检脚本，下面的自动判定项在 `tutti serve` 的启动日志与 `GET /api/health` 里给。

### 网页版

- [x] 默认密码不再硬编码：`init` 生成的密码是随机的（也可用 `TUTTI_ADMIN_PASSWORD` / `TUTTI_DEMO_PASSWORD` 指定），存量账号若还在用 `admin2026` / `demo2026`，起服务时启动日志会点名并吊销其会话
- [x] 账号表 `user.json`（账号真源，含盐值与哈希）已写入 `.gitignore` 并退出跟踪，口令哈希不进公开仓库（真源只有这一份，服务端与 CLI 直接读它；开发态仓库里的 `config/user.json` 靠 `TUTTI_USERS_PATH` 接入；曾用名 `data/accounts.json`，整合后弃用）
- [x] 会话默认落盘：一个会话一个 JSON 文件，放在 `TUTTI_DATA_DIR/sessions/`，重启不掉线；多实例把 `TUTTI_DATA_DIR` 指向同一持久化目录即共用会话（见 [会话与运行数据](#会话与运行数据)）

### 小程序

`node scripts/miniprogram-release-check.ts` 逐项自检（`[手工]` 项脚本判不了，需人工确认）：

- [x] 生产登录走 `login` 云函数：`cloudfunctions/login` 已入库（`cloud.getWXContext()` 取 openid，不需要 AppSecret 与备案域名），`project.config.json` 配了 `cloudfunctionRoot`，`services/purchase.ts` 用 `wx.cloud.callFunction` 调它——这三条自检逐项核对
- [x] 小程序无分包、主包不超 2MB（估算约 153 KB）：`app.json` 只声明首页与 `web-view` 承载页，`packOptions.ignore` 已排除 `data/images`、`dist` 与 7 个 `data/topic-*.ts`
- [ ] `cloudfunctions/login` 已上传到云开发：开发者工具里右键该目录 →「上传并部署：云端安装依赖」`[手工]`
- [ ] 云开发控制台建好 `user_profiles` 集合，权限设为「仅创建者可读写」；展示开通改该用户文档的 `agents.<课程>` 为 `true`，同时在网页端账号表开通对应课程 `[手工]`
- [ ] 小程序后台已配置业务域名与校验文件，`services/runtime-config.ts` 的 `PRODUCTION_RUNTIME_CONFIG.webEntryUrl` 填好同源 HTTPS 地址（个人主体不支持 `web-view`）`[手工]`
- [x] 生产授权展示由登录云函数按 `user_profiles.agents` 决定（本地测试开关是 `data/access.ts`，只在开发配置生效：`enableLocalWechatTestLogin=false` 时完全不读；自检会校验这个开关没被改回来）
- [ ] trial 体验版真机跑通：微信登录、授权展示、点击课程打开网页版、答题与错题本 `[手工]`

自检脚本顺带会查：`appid` 是否已填、`project.config.json` 有没有漏排除 `web/`、`scripts/`、`docs/`、`templates/`、`outputs/`、`cloudfunctions/`、`data/images`、`dist` 与题库（否则包体白涨）、`app.json` 声明的页面文件是否齐全、是否残留分包、主包体积是否超 2MB、以及 `webEntryUrl` 是否为 HTTPS。

## 试卷生成流水线

`templates/` 放模板与配置（入库），`outputs/` 只放生成物（`.md` 与 `.docx` 都在 `.gitignore` 里，**不入库**——出卷是随机的，仓库存快照会误导成「标准卷」；两者也都在小程序上传包的排除清单里）：

| 路径                           | 作用                                                               |
| ------------------------------ | ------------------------------------------------------------------ |
| `templates/exam-template.md`   | 试卷模板，课程相关取值写成 `{{占位符}}`                            |
| `templates/examif.json`        | 考试基本信息：课程代码、名称、学年、学期、卷别、试卷代码、适用对象 |
| `templates/export.json`        | Word 导出的纸张、页边距与各段样式配置                              |
| `templates/export-schema.json` | `export.json` 的必填键校验骨架（值为 `null`，只校验键是否存在）    |
| `templates/latex-replace.json` | 数学式的文本化替换规则                                             |
| `outputs/*.md`                 | 生成的试卷与答案（`-A` / `-Ak` / `-B` / `-Bk`）                    |
| `outputs/*.docx`               | 由 Markdown 导出的 Word 文档                                       |

```bash
# 按 templates/examif.json 里该课程的配置，生成 A、B 两卷（正文 + 答案），并触发 docx 导出
node scripts/generate-exam-ai-ml.ts
node scripts/generate-exam-ai-cv.ts
node scripts/generate-exam-408-al.ts
node scripts/generate-exam-py.ts

# 显式指定 examif.json 里的配置 key
node scripts/generate-exam-ai-ml.ts machine-learning

# 只把已有的 Markdown 导出成 Word（跨平台同一条命令）
node scripts/generate-exam-docx.ts outputs/ai-ml-2025-2-B.md
```

docx 导出有两个前提，少一个就只在 Word 那一步失败（Markdown 仍会生成）：

1. `pandoc` 在 PATH 里。
2. 已执行 `npm install` 装好构建期依赖 `@xmldom/xmldom` 与 `jszip`。

不带参数直接跑本脚本时，默认输入是 `outputs/ai-ml-2025-2-B.md`——新克隆里 `outputs/` 是空的，脚本会直接提示「先跑一次出卷」，不是转换坏了。

### 网页端 / 单文件版导出（不要 pandoc）

上面这条 CLI 是「装好工具链的人」用的。教师端的日常路径在网页版的**导出试卷**视图里（`web/exam-export.ts` + `POST /api/exam/export`），产物是试卷 `.md`、答案 `.md` 与自包含打印 `.html` 三份，**不产出 docx**：`makePaper()` 本身是纯内存计算，而 Markdown 美化（rumdl）与 Word（pandoc）都是外部程序，单文件 exe 里带不动。

两条链路共用 `makePaper()`，因此收缩规则只有一份实现：某类题抽空时该大题整段消失，题号与大题中文序号按**实际题数**重排，卷面分值同样按实际题数累计（回归里钉住了「五段齐全时输出逐字符不变」，见 `internal/examexport` 与 `internal/httpapi` 的测试）。

`templates/examif.json` 登记全部七门课，每条的 `layout` 都按各自题库容量配分：408 四门（al / ac / os / nw）无填空题（已并入单选）与计算题 → 30 单选×1.5 + 10 判断×1.5 + 4 解答×10 = 100 分（44 题）；py 无计算题 → 20×2 + 10×2 + 10×3 + 2×5；ml / cv 的计算题与简答题按各自 `layout` 配平。`paperCode` 先写成 `待填写`，由教师在导出页填真实代码（exe 里的 `examif.json` 是打包时的只读快照，改文件必须重新出包）。

### Go 版出题工具（`cmd/tutti-exam`）

给「拷一个 exe 就能出卷」的形态准备的：输入输出口径与 Node 版完全相同——读同一份 `data/topic-*.ts`、`templates/exam-template.md` 与 `templates/examif.json`，产物仍是 `<卷名>.md` 与 `<卷名>k.md`，另加一份 `<卷名>.print.html`。

```bash
go run ./cmd/tutti-exam -course py                 # 默认 A、B 两卷都出
go run ./cmd/tutti-exam -course 408-al -versions A -out outputs
```

**怎么保证没跑偏**：`scripts/exam-golden.ts <目录>` 把 Node 侧的组卷产物写成基准（抽题与选项打乱用的 `Math.random` 钉成常量 0，`Date.now` 钉成 0），`go test ./internal/exam/` 再逐字节比 `.paper.md` / `.answer.md` / `.print.html`。基准**不入库**，每次现跑：题库改得频繁，提交黄金卷等于每次改题都要重生成，最后就没人跑了；现跑则永远跟当前题库对齐。排版产物（`.paper.fmt.md`）要 rumdl，没装就跳过那一份，组卷逻辑的比对不被外部工具卡住。

**改题库/加课程时的同步点**：`internal/exam.CourseFillPerTopic` 是 `scripts/exam-courses.ts` 里 `COURSES[*].fillPerTopic` 的副本。漏登记不会静默出错卷——契约测试会以「Go 侧没有登记课程 X 的 fillPerTopic」直接失败。

移植里真正会咬人的是 JS 与 Go 的三处语义差，`internal/bank`、`internal/jsonorder` 与 `internal/exam/printhtml.go` 为此而存在：JS 的 `\s` 与 `.trim()` 认全角空格 U+3000 / 不换行空格 U+00A0 / 零宽不换行 U+FEFF，RE2 的 `\s` 不认（题库里确实有全角空格）；数字转字符串走 `bank.JSNumber` 而不是 `fmt.Sprint`；`JSON.parse` 保留书写键序而 Go 的 map 无序，故按 `internal/jsonorder` 解码。

**打印页没有引 Markdown 库**（goldmark 之类）。`renderPrintableHtml` 只认 `makePaper()` 自己生成的那点结构——`#`/`##`/`###`、「数字 + `.` 或 `、`」开头的题干行、`(A)` 开头的选项行。引库会把卷面里根本不存在的 `**`、列表、链接语法也渲出来，两侧产物立刻分叉，而这种分叉在真题库上看不出来、换一份写法就冒出来；纯字符串逻辑反而逐字节可核。题库里没出现的分支（`\sqrt{}`、带正负号的分式、未收录的 `\command`）由 `internal/exam/printhtml_test.go` 用合成输入钉住。

**`.docx` 不移植**：`scripts/generate-exam-docx.ts` 一千五百行几乎全是在 pandoc 产出的 OOXML 上用 jszip + `@xmldom/xmldom` 重写样式，移植它等于同时把两个外部依赖和一个 Word 格式规范拖进 Go 侧，还换不回逐字节一致。要 Word 仍跑 `node scripts/generate-exam-docx.ts <试卷.md>`；要直接打印或存 PDF 用 `.print.html`（纸张与页边距按 [design.md](./design.md) 的 B5 JIS 要求，与 Word 版分页感受一致）。

排版细节与格式要求见 [design.md](./design.md)。
