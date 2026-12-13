# 开发文档

使用说明与部署入口在根目录 [README](../README.md)，试卷智能体的设计说明在 [design.md](./design.md)。

## 快速导航

| 想改什么                     | 章节                                                                             |
| ---------------------------- | -------------------------------------------------------------------------------- |
| 题库、组卷、答题引擎         | [题库与答题引擎](#题库与答题引擎)、[课程元数据的唯一真源](#课程元数据的唯一真源) |
| 新增课程 / 改课程信息        | [新增一门课程](#新增一门课程智能体)                                              |
| 网页端权限、会话、上传、接口 | [网页版实现](#网页版实现)                                                        |
| 小程序作业上传、本地调试     | [作业上传（小程序端）](#作业上传小程序端)、[本地开发](#本地开发)                 |
| 登录与授权、云数据库结构     | [微信登录与开通](#微信登录与开通云函数)、[用户数据库](#用户数据库)               |
| 账号 CLI、历史口令处置       | [账号管理](#账号管理)                                                            |
| 上线前核对                   | [部署清单](#部署清单)                                                            |
| 组卷与 Word 导出             | [试卷生成流水线](#试卷生成流水线)                                                |

## 项目架构

仓库同时维护两条发布通道，共用 `data/topic-*.ts` 题库与 `types/quiz-bank.ts` 类型，但登录、数据与作业存储各自独立。

### 两条通道

| 通道   | 入口       | 技术栈                                     | 登录 / 授权                                            | 数据落点                   |
| ------ | ---------- | ------------------------------------------ | ------------------------------------------------------ | -------------------------- |
| 网页版 | `web/`     | Node HTTP 服务 + 原生 HTML/JS              | 账号密码，服务端 `resolveEntitlements()` 判定          | 服务端 `${TUTTI_DATA_DIR}` |
| 小程序 | 仓库根目录 | 微信小程序原生（WXML + WXSS + TypeScript） | 微信登录，`login` 云函数按 `user_profiles.agents` 授权 | 微信云数据库 + 云存储      |

### 共用与关键约定

- **题库**: `data/topic-*.ts`（纯数据），全部内置于同一小程序 / 网页端；结构符合 `types/quiz-bank.ts`
- **运行开关**: 小程序 `services/runtime-config.ts` 按环境自动选开发 / 生产配置；本地测试开关 `data/access.ts` 只在开发配置生效，生产开通由后台 `agents` 决定
- **用户数据库**: 微信云数据库集合 `user_profiles`；作业上传直传云存储，记录写集合 `homework_uploads`（`services/homework.ts`，开关 `enableHomeworkUpload`）
- **Node**: 统一要求 ≥ 22.6.0（`web/package.json` 的 `engines`；常量与比较逻辑在 `web/lib/node-version.ts`，服务启动时会打印实际版本）。22.6.0 起内置 TS 类型剥离，Node 侧零构建，运行期不需要 `npm install`；`npm install` 提供 tsc 类型检查与 docx 构建依赖。浏览器 `web/public/app.ts` 与云函数 `cloudfunctions/login/index.ts` 的 `.js` 产物由 `npm run build` 生成。这两个 `.js` 不是残留，也不能改名成 `.ts`：浏览器与云函数运行时只加载 `.js`（`web/public/index.html` 引 `/app.js`，`cloudfunctions/login/package.json` 的 `main` 是 `index.js`）。但**入库策略不同**：`login/index.js` 入库，因为微信开发者工具是把整个目录打包上传、云端不会替你跑构建；`app.js` **不入库**，它是 1100 多行的机器产物，跟着 `app.ts` 提交既会在评审里盖住真实 diff，又留着「改了 `.ts` 忘了重跑 build、仓库里那份其实是旧的」这个窗口——线上表现是界面行为对不上源码，最难查。缺了它不是死路：`npm run build` 能补，源码部署起服务与 `npm run build:sea` 打包前也各会按 mtime 自动补一次（`TUTTI_AUTO_BUILD=0` 可关掉，给只读挂载之类的场合）。

`npm run typecheck` 用两份配置检查全部 `.ts` 文件：`tsconfig.json` 严格检查小程序侧，`tsconfig.node.json` 检查 Node 侧（放宽 `noImplicitAny`/`strictNullChecks`，因为源码从 JS 迁移而来；`types/node-extensions.d.ts` 集中声明 `Error.status` 等动态字段）。改完 `.ts` 源码要重跑 `npm run build`；其中**入库的那份产物**（现在只剩 `cloudfunctions/login/index.js`）CI 会用 `git diff --exit-code` 校验它与真源一致，不入库的 `web/public/app.js` 由构建现场补出。这份清单与入库的 `.js` 由 `scripts/js-artifacts.test.ts` 守着：多出手写 `.js`、产物没登记进 `TARGETS`、入库的产物忘了补进 CI 的 `git diff` 校验、或不入库的产物没写进 `.gitignore`，都会在这一步报错。CI 还会安装 pandoc，让 docx 产物测试真正执行；本地没装 pandoc 时该测试会跳过。

`scripts/`、`web/`、`cloudfunctions/` 三个目录各自还有一个只有几行的 `tsconfig.json`，内容是 `extends` 根部的 `tsconfig.node.json`。**它们不是冗余，删掉编辑器就会红**：Node 侧源码写的是 CommonJS（`require` + `module.exports`，文件里没有 `import`/`export` 语法），TypeScript 判定「是不是模块」只看有没有 ESM 语法，所以这类文件在没有 `"moduleDetection": "force"` 的工程里会被当成**全局脚本**，几十个文件的顶层 `const` / `function` 互相「重复声明」。`tsconfig.node.json` 正是为此才带 `moduleDetection: force`，但那是个非标准文件名——编辑器的 TS 服务只沿目录向上找名叫 `tsconfig.json` 的文件，且只认它 `include` 覆盖到的路径。于是命令行全绿、编辑器里 `scripts/exam-courses.ts` 等 44 个文件报 334 条错。这三个影子配置的作用就一个：让编辑器把 Node 侧文件归到与命令行同一份配置。`data/topic-*.ts` 同理但**没有**加影子配置——`data/access.ts` 是被根部严格工程刻意包含的，加 `data/tsconfig.json` 会改变它在编辑器里归属哪份配置。

仓库根有一份 `.gitattributes`（`* text=auto eol=lf`，图片与 `templates/*.docx` 标 `binary`），用来钉死入库行尾。它跟上一段一样不是装饰：`cloudfunctions/login/index.js` 是 `npm run build` 以 LF 写出的**入库产物**，而开发机上 `core.autocrlf=true` 会在 checkout 时把它改写成 CRLF——同一现象早先在 `web/public/app.js` 上实测过：移除 `.gitattributes` 后重新 checkout，该文件从 23093 字节 / 0 处 CRLF 变成 23865 字节 / 772 处 CRLF，必须再跑一次 build 才恢复（该产物现已不入库，但 `app.ts` 的行尾同样靠这份配置钉住）。有了它，Windows 与 Linux CI 拿到的产物字节一致，`git diff --exit-code` 不会因为纯行尾差异假红。

## 目录结构

```text
├── cloudfunctions/ # 云函数：login（getWXContext 取 openid + 按 user_profiles.agents 返回开通）
├── data/           # 题库 data/topic-*.ts（纯数据）、本地测试开关、网页端账号表
├── docs/           # 项目文档：development.md（本文件）、design.md（试卷智能体设计）
├── outputs/        # 试卷脚本的生成物（.md / .docx）
├── pages/          # 小程序页面
├── prompts/        # 课程知识点提示
├── scripts/        # 工具脚本：构建、账号、自检、组卷
├── services/       # 核心业务逻辑
├── templates/      # 试卷模板与配置：exam-template.md、examif.json、export.json、export-schema.json、latex-replace.json
├── types/          # TypeScript 类型定义
└── web/            # 网页版（Node 服务端 + 静态页面）
```

## 题库与答题引擎

- **题库加载**：`data/topic-*.ts` 按课程存储题库，是纯数据文件（`module.exports = { …JSON 文本… }`），结构符合 `QuizBank` 接口
- **答题引擎**：`services/quiz-engine.ts` 提供题目抽取、洗牌、选项随机化等核心功能
- **页面渲染**：`pages/quiz/` 负责小程序端的题目展示和交互
- **题型支持**：单选题、判断题、填空题

小程序端的练习都是同一条「练习队列」：先按题型与题量组出队列，再逐题作答，答完最后一题展示本次成绩。

- **试卷练习**：整门课范围抽 20 道单选、10 道判断、10 道填空（`EXAM_SECTIONS`，与 README 一致）。
- **专题 / 随机练习**：题型为单选 / 判断 / 填空三选一，范围是当前专题或整门课，题量由页面上的「题量」选择决定（1 / 10 / 20 / 30 题）。
- 队列由 `services/quiz-engine.ts` 的 `buildPracticeQueue(bank, topicKeys, sections, resolveTopicName)` 生成，一次可以传多段（试卷练习就是三段）；抽不满时把缺口写进返回值的 `shortfall`，由页面 toast 出来，**不静默截断**。
- 队列结束后 `finishPractice()` 展示本次成绩（答对题数 / 总数 / 正确率 / 本次答错数），「再练一次」按 `practiceModeKey` 重放同一入口。

导出有两条路：**导出试卷**走微信剪贴板（复制当前练习队列，可粘贴到文档或聊天中）；**导出错题本**把 Markdown 语法的内容写进 `wx.env.USER_DATA_PATH` 下的 `.txt`（`错题本-<课程名>.txt`，同一课程重复导出只覆盖同一个文件），内容含题干、可读形式的正确答案与解析，再调 `wx.shareFileMessage` 唤起「发送文件」面板，用户选「文件传输助手」即可存进自己的微信。`wx.shareFileMessage` 在低版本基础库上不存在，写文件失败时也一样——两种情况都退回剪贴板，不会点了没反应。`typings.d.ts` 按项目惯例只声明项目用得到的东西（事件、页面生命周期、云存储等），**用到新接口要同步补进去**，否则 `tsc --noEmit` 会先报错。

### 错题记录

错题本（`pages/quiz/`）按「专题 + 题干」去重：同一道题重复答错只保留最新一条并提到最前（`upsertWrongQuestion`），进课时会把云端可能残留的重复记录收敛一次（`dedupeWrongQuestions`）。记录与云端 `wrongQuestions` 共用 `types/quiz-bank.ts` 的 `WrongQuestionEntry`：

- `answer` 存**可读形式**而不是 `"A"`——判断题是「正确 / 错误」，单选题带选项文本（选项顺序每题都会重排，只存字母等于什么都没说），填空题就是答案本身；
- `explain` 存解析，填空题题库一般不写解析，此时退化成「参考答案：…」；
- `id` 直接用题目 id（自带时间戳与随机后缀），避免同一毫秒内多次答题撞 id；
- 错题本支持单条移除：改完列表后按整份列表覆盖写回（`saveQuizSnapshot` 会先剔掉该课程的旧记录），删除即生效。

答题页（`pages/quiz/`）的按钮区自上而下是「题量」选择、「出题方式」、「错题本 / 导出」、「练习进度」：试卷练习、真题练习（占位，`showPendingMode()` 只给一句 toast，接真题题库时替换它）、专题单选 / 专题判断 / 专题填空、随机单选 / 随机判断 / 随机填空；**只有「专题」开头的三种会显示「选择专题」卡片**（`data.showTopicPicker`，与 `TOPIC_SCOPED_ACTIONS` 对应），试卷练习与随机练习是整门课范围，不需要选专题。`重置` 走 `wx.showModal` 二次确认，确认后才清空该课程的统计、进度与错题并同步云端。

改这块 UI 时注意：小程序原生 `button` 是**块级按钮**——默认 100% 宽、`font-size: 18px`、`line-height: 2.5555`、`border-radius: 5px`。`app.wxss` 里的全局规则只覆盖了 `display` / `margin` / `border`，**宽度这条收不回来**：给 `button` 写 `width: auto` / `flex: 0 0 auto` 都压不住它那 100%（顶部卡片那两个按钮踩过：撑成各占半行并溢出卡片，还被 `.quiz-page` 的 `overflow-x: hidden` 裁掉两边）。

要「按内容宽」就用**外层 view 定宽**：`.summary-action` / `.error-remove-wrap` 是 `display: flex; flex: 0 0 auto`（按内容定宽），里面的 button `width: 100%` 填满它——不论原生那 100% 生效与否结果都一样。要「按比例分」则让按钮直接 `flex: 1 1 0; min-width: 0`（或放进 `display: grid` 的等宽列里，`.count-row` / `.result-actions` 就是这么做的）。两条路都比硬压 `width` 可靠。

字号 / 行高 / 圆角也必须显式写，否则会拿到原生那套 18px + 2.5555 行高的"胖"按钮。顶部卡片布局：`.summary` 是 column，课程信息（`.summary-head`）占一行，`.summary-actions` 自己占一行、`justify-content: center` 居中。

### 作业上传（小程序端）

网页版的作业上传走服务端接口（见[「上传规则」](#上传规则仅管理员可编辑)）；小程序端是**另一套**：不碰自建后台（不必备案域名），文件直传微信云存储，记录写云数据库集合 `homework_uploads`。

- **入口**：首页课程卡片里的「上传作业」（`pages/index/index.ts` 的 `openHomework`，用 `catchtap` 拦住冒泡，别顺带触发「进入练习」）→ `/pages/homework/homework?kind=<课程 ID>`；页面同样会校验 URL 参数里的课程是否已授权，不能绕过首页进未开通课程的作业区。
- **选文件**：小程序的沙箱读不到手机文件系统，只能用 `wx.chooseMessageFile` 从聊天记录里选（一次一份）。
- **校验**：`services/upload-rules.ts` 的 `checkHomeworkFile()` 在本机先判扩展名、大小、文件名正则；失败时给的是能照着改的原因（走 `wx.showModal`，不是一晃而过的 toast）。网页端那道校验在服务端，小程序是直传，客户端这道就是唯一一道。
- **落地**：文件存 `homework/<课程 ID>/<时间戳-随机串-安全文件名>`，记录含 `courseId` / `wechatOpenId` / `originalName` / `storedName` / `fileID` / `sizeBytes` / `uploadedAt`（ISO 字符串，与网页端记录同风格），结构定义在 `types/homework.ts`。
- **删除**：**先删云存储文件、再删记录**——反过来会留下没人认领的文件；按文档 `_id` 删，客户端 SDK 只能删自己的。
- **开关**：`services/runtime-config.ts` 的 `enableHomeworkUpload`，与 `enableCloudDatabase` 分开。作业还要占云存储额度，两件事该能分别开关；开发配置恒为 `false`（本地没有云环境，传上去只会失败），生产默认开。
- **规则只有一份内嵌副本**：小程序读不到服务端的 `${TUTTI_DATA_DIR}/upload-rules.json`，`services/upload-rules.ts` 里保留同值默认值；`scripts/miniprogram-homework.test.ts` 会比对两边的扩展名、大小上限、正则 `source` 以及同一批文件名下的校验结论，漂了就失败。**管理员在网页端改的规则不会影响小程序**，要改小程序侧得改这份代码再重新发布。

### 已支持课程

- [x] `py`：Python 编程
- [x] `al`：数据结构与算法
- [x] `ml`：机器学习
- [x] `cv`：图像处理
- [ ] `dl`：深度学习

全部课程题库都编译进同一个小程序，首页登录后列出所有课程。后台 `agents` 中对应值为 `true` 的课程显示「进入练习」，点击进入 `/pages/quiz/quiz?kind=<课程 ID>`；未开通课程置灰显示「未开通」，点击提示联系管理员。答题页会校验 URL 传入的课程是否已授权，防止绕过首页直接进入未付费题库。每门课程的答题统计、专题进度与错题本按课程 ID 分开保存，互不干扰。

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

- 小程序端：`services/registry.ts` 只登记 `id → bank`，标题/专题都从 `_config` 读。
- 网页端构建：`web/lib/catalog.ts` 也直接读 `_config`（不再正则解析 `registry.ts`）。
- 组卷脚本：`scripts/generate-exam.ts` 从 `bank._config` 取专题顺序与名称。
- `scripts/topic-bank.test.ts` 会校验：注册表与 `data/topic-*.ts` 一一对应、题库正文能被严格 `JSON.parse` 解析且与 `require` 结果一致、`data/` 下不再留旧的 `topic-*.js`、`title` 非空、`topicOrder` 里的专题在题库中存在且 `topicNameMap` 有条目。

### 新增一门课程（智能体）

1. 新建题库 `data/topic-<id>.ts`（纯数据，`module.exports =` 之后必须是严格合法的 JSON 文本），在 `_config` 里写好 `title`、`topicOrder`、`topicNameMap`；
2. 在 `services/registry.ts` 的 `AGENT_REGISTRY` 里登记 `{ id, bank }`（只需这两项）；
3. 在 `data/access.ts` 里加该课程的本地测试开关（生产不受它影响，开通由后台 `agents` 决定）；
4. 跑 `node --test`：注册表对齐、专题与题量校验都在 `scripts/topic-bank.test.ts` 里；
5. 要出试卷的话，三处配套：`scripts/exam-courses.ts` 的 `COURSES` 加一行（`fillPerTopic` 与默认文件名）、`templates/examif.json` 补该课程的考试信息与 `layout`、新建入口 `scripts/generate-exam-<id>.ts`（照 `generate-exam-al.ts` 三行抄即可）。`layout` 要把「题量 × 分值」配平到 100 分；题库里缺哪类题就把该类题量写成 `0`，出卷时该大题会整段收缩（详见[试卷生成流水线](#试卷生成流水线)）。网页版「导出试卷」视图自动覆盖这门课，不用再改前端。

## 网页版实现

网页版把同一套 `data/topic-*.ts` 题库发布到浏览器，**题库权限由账号决定**：已付费课程可选，未付费课程不可选，管理员账号可进入全部题库。

### 题库来源

`web/lib/banks.ts` 启动时用 `web/lib/catalog.ts` 的 `buildCatalogFromRepo()` 直接读仓库的 `data/topic-*.ts`（经 `scripts/load-topic-bank.ts`，就是普通 `require`——题库是纯数据（.ts 里只有 JSON），Node 原生类型剥离直接读取）。Node 侧没有构建步骤、也没有第二份副本：改完题库重启服务即生效。

`load-ts-module.ts` 只让 Node 干「删类型标注」这一件事（strip 模式；会顺带改写模块格式的 transform 模式在新版 Node 上已经取消，别依赖它），ESM→CommonJS 由文件里那几条显式规则完成。它现在只负责 `services/quiz-engine.ts`、`services/upload-rules.ts`、`data/access.ts` 这几个 TS 模块（题库已改为纯数据 `.js`，不走这条路）。因此**被 Node 侧加载的 TS 文件只用这几种写法**：type-only import（`import type { X } from "..."`）、`export function` / `export class` / `export const`、`export = <标识符>;`（`data/access.ts` 的写法）。用了别的 ESM 语法或不可擦除语法（`enum`、`namespace`、构造函数参数属性、`export = 表达式`）会立刻抛错并指名文件，不会静默跑成半个模块。

代价是一条部署约束：**`web/` 与 `data/` 必须一起存在**（服务读的是 `../data/topic-*.ts`），只拷贝 `web/` 目录是跑不起来的。课程标题与专题顺序同样取自题库 `_config`，与小程序端 `services/registry.ts` 同源。

### 权限模型

- **判定在服务端完成**：`web/lib/auth.ts` 的 `resolveEntitlements()` 是唯一权限来源。未开通课程的专题接口返回 403，题目根本不会下发到浏览器，前端改 JS 也拿不到。
- **管理员**：`role` 为 `admin`，自动解锁全部题库，账号上的 `courses` 被忽略。
- **普通用户**：只能用 `courses` 里登记的课程。
- **判题也在服务端**：下发的题目不含 `correctAnswer` 与 `explain`，答案留在服务端会话里，`POST /api/quiz/check` 返回对错、正确答案和解析。

### 会话与运行数据

- **会话默认落盘**：一个会话一个 JSON 文件，放在 `${TUTTI_DATA_DIR}/sessions/`，进程重启不掉线。多实例把 `TUTTI_DATA_DIR` 指向同一持久化目录即共用会话；每个请求都会核对文件，别处注销立即失效。权限也是每个请求按实时账号表重算的——`manage-accounts.ts courses` 改课、或把账号提为管理员，进行中的会话下一个请求就生效，无需重新登录（删号则靠 `remove` 直接吊销该用户的会话文件）。
- 目录本身不共享时得自己接 Redis 之类共享存储，或设 `TUTTI_SESSION_STORE=memory` 退回单进程内存（重启掉线）。
- **免登录补发的会话有总量上限（200，先进先出吊销）**：`OPEN_LOGIN` 下不带 Cookie 的请求会就地补一个会话，浏览器回传 Cookie 后不再新增，所以正常使用只有一两个文件；但 curl、探活、扫端口的流量每请求都会拿到一个新会话，不设上限就是零成本的磁盘耗尽。这里刻意不按来源 IP 复用——复用会让匿名请求继承同机上另一个程序进行中的练习，破掉「按 token 隔离」的语义（`scripts/open-login.test.ts` 与 `scripts/web-hardening.test.ts` 分别钉住这两条）。
- **进行中的练习只在内存、且不跨实例共享**：组卷结果（含答案）不落盘（落盘会把答案写进磁盘、扩大泄露面），重启后重新组卷即可，已答题目与错题记录以浏览器端为准。代价是它在多实例轮询下会出问题——「在 A 实例组卷、判题打到 B 实例」会直接报「当前没有进行中的练习」。**本网页版按单实例设计**；若确需多实例，负载均衡必须开启会话粘滞（同一浏览器固定路由到同一实例）。启动日志与 `server.deploymentWarnings()` 会把这一点显式提示出来。
- **上传文件落磁盘**：作业在 `${TUTTI_DATA_DIR}/uploads/`、管理员规则在 `${TUTTI_DATA_DIR}/upload-rules.json`，默认落在 `web/data`——该目录随发布一起被覆盖，线上必须把 `TUTTI_DATA_DIR` 指到持久化目录。
- **启动记录**：每次启动都会更新 `${TUTTI_DATA_DIR}/runtime-state.json`（`firstBootAt` / `lastBootAt` / `boots`）。**登录后**访问 `GET /api/health` 会回显 `boots` 与 `firstBootAt`：重新发布后这两个值若重置，说明平台重建了数据目录，上传规则与作业其实没被保住——这是判断「目录到底持不持久」的唯一实测依据，别靠猜。未登录时该接口只回 `status` / `uptimeSec`，因为这几项合起来就是部署画像（首次上线时间、重启次数、库里开了几门课），不该白送给扫端口的人，也不该让每次探活都白读一次磁盘。
- 会话 id 会被拼进文件名，所以读取前先卡 `^[a-f0-9]{32,128}$`，挡掉 `../` 这类路径穿越写法。
- **静态路径先过一道解码闸再碰文件系统**：`GET /index.html%00` 曾是**无凭据的拒绝服务**——`decodeURIComponent("%00")` 正常返回 NUL 字符（它只对坏的 `%` 转义抛错），而 `fs.readFile` 对含 NUL 的路径是**同步抛** `ERR_INVALID_ARG_VALUE`、不走 error 回调，异常冒出 `http.createServer` 监听器直接把进程打死。`decodeRequestPath()` 统一做「坏转义 → `null`（对外 400/404）+ 含控制字符 → `null`」，静态文件与 `DELETE /api/uploads/:id` 共用这一个闸。单文件版走内存资产、不碰文件系统，所以同一条请求在 exe 上不崩——**不能拿 exe 的实测结果当源码部署也安全的依据**。
- **静态资源应答带 `Cache-Control: no-cache`**：只给 `Last-Modified` 时浏览器允许启发式缓存，升级后 GUI 会继续跑旧 `app.js`，而 GUI 用的是持久化独立浏览器配置、缓存跟着配置目录活很久。`no-cache` 仍走 304 复用，代价只是每次发版后多一次条件请求。
- **安全响应头挂在中途，不挂在路由上**：`http.createServer` 回调的第一行调用 `applySecurityHeaders(res)`，全站响应一律带上 CSP / `X-Frame-Options` / `X-Content-Type-Options` / `Referrer-Policy` / `Permissions-Policy`。之所以不给每个 `sendJson`/`writeHead` 逐个补：本文件有 7 处往外写头的地方（含登录、登出两处绕开 `sendJson` 的），靠自觉必然会漏。新增路由自动继承这些头，`setHeader` 也尊重各响应自己显式设过的同名头。CSP 是严格版、**不含 `unsafe-inline`**，前提是前端保持「样式与脚本都走同源外链」——`scripts/web-security-headers.test.ts` 把这条前提连同每条响应路径一起钉住了，想加内联脚本或 `style=` 之前先看它为什么红。
- **绑定失败不再甩裸栈**：`startServer()` 把 listen 的 `error` 事件与非法端口的同步抛错都收敛成 rejected promise（两条退出路径都摘净 `error`/`listening` 监听器——漏摘 `listening` 会让下一次成功绑定崩在 TDZ 上），入口 `.catch` 打印一句可行动的中文原因后 `process.exit(1)`。端口/权限/地址三类常见误配分别给处置提示，见 `describeListenError()`。
- **三道传输层时限是显式设的，不用 Node 默认值**：`requestTimeout` 1800s、`headersTimeout` 75s、`keepAliveTimeout` 65s（均可用同名 `TUTTI_*` 环境变量调）。为什么不能沿用默认：Node 的 `requestTimeout` 默认 300s，而一条 200MB 的作业上传在慢上行上光传 body 就可能超过它——`readJsonBody` 的 `TUTTI_BODY_TIMEOUT_MS` 是**空闲**超时，挡不住这种一直在慢慢吐字节的合法请求，表现就是连接被服务端从中间掐断且没有根因。另外 `headersTimeout` 必须大于 `keepAliveTimeout`，否则连接会在两次请求之间被拆、客户端随机撞 `ECONNRESET`；env 被写反时 `startServer` 会把头部时限兜到 keep-alive 之上，写坏（空串、负数、非数字）则退回默认——空串尤其阴险，`Number("")` 是 0，而 `keepAliveTimeout = 0` 在 Node 里含义是"永不超时"。取值原则与 env 通道都有回归（`scripts/web-body-timeout.test.ts`）。

**上传并发与内存预算**：网页端把整份 base64 请求体留在内存里解码，一条上传在峰值约占用 `文件字节数 × 3.5`（base64 编码 4/3× + JSON 字符串化 1× + Buffer 拷贝 1×）。总内存上限按 `maxSizeMb × 3.5 × TUTTI_MAX_CONCURRENT_UPLOADS` 估算，再把结果对齐实例 RSS 的 50%——例如 `maxSizeMb=200` + `gate=8` 就是约 `5.6 GB`，1GB 实例必须把两个数都调小。改上传规则里的 `maxSizeMb` 或环境变量 `TUTTI_MAX_CONCURRENT_UPLOADS` 都立即生效；公式在 `web/server.ts` 的 `MAX_BODY_BYTES` 与 `web/lib/upload-gate.ts` 的 `DEFAULT_MAX_CONCURRENT_UPLOADS` 之间保持一致。

运行期环境变量的完整表（含 `TUTTI_TRUST_PROXY` / `TUTTI_SESSION_STORE` / `TUTTI_ALLOW_LEAKED_PASSWORDS` 等）见 [README 的网页版部署](../README.md#网页版)。

### 上传规则（仅管理员可编辑）

学员可在课程页上传作业，服务端按规则校验：

- **允许的格式**：扩展名白名单，默认 `.pdf`、`.docx`
- **文件名规则**：正则表达式，默认 `^[^_\\/]+_[^_\\/]+_[a-z]{2}\.(?:pdf|docx)$`（学号_姓名_课程代码，如 `2023010101_张三_py.pdf`）
- **命名说明**：不匹配时提示给学员的文字
- **大小上限**：单文件 MB 数，上限 200 MB

规则的读写在 `web/lib/upload-rules.ts`：`checkFile()` 是唯一的校验入口（上传、删除都从这里过），`saveUpload()` 落盘时按「时间戳-随机串-安全名」重命名，`deleteUpload()` 只允许本人或管理员删，删文件时把 `storedName` 收敛成纯文件名再拼接——索引文件被手改过也越不出 `${TUTTI_DATA_DIR}/uploads/`。这套规则**只作用于网页端**，小程序端另有内嵌副本，见[「作业上传（小程序端）」](#作业上传小程序端)。

规则的读写规则：

```text
GET  /api/settings/upload   # 登录即可读，返回 canEdit 标记
PUT  /api/settings/upload   # 非管理员返回 403
POST /api/upload            # { courseId, fileName, contentBase64 }，校验格式/大小/命名
GET  /api/uploads           # 自己的上传记录；管理员看全部
```

前端只负责展示，真正的校验始终在服务端——改前端 JS 绕不过。文件名还会挡掉 `../` 这类路径穿越写法，落盘时按时间戳加随机前缀重命名，避免覆盖。

### 接口

| 方法    | 路径                      | 说明                                                                                                      |
| ------- | ------------------------- | --------------------------------------------------------------------------------------------------------- |
| GET     | `/api/health`             | 存活检查，免登录只回 `status` / `uptimeSec`；登录后追加 `dataDirBoots` / `dataDirFirstBootAt` / `courses`（任何情况下都不回显路径与运行时细节） |
| POST    | `/api/login`              | 登录，下发 HttpOnly 会话 Cookie                                                                           |
| POST    | `/api/logout`             | 退出                                                                                                      |
| GET     | `/api/me`                 | 当前账号与已解锁课程                                                                                      |
| GET     | `/api/courses`            | 课程列表，含 `unlocked` 标记                                                                              |
| GET     | `/api/courses/:id/topics` | 专题列表，未开通返回 403                                                                                  |
| POST    | `/api/quiz`               | 组卷，未开通返回 403                                                                                      |
| POST    | `/api/quiz/check`         | 判题，返回对错、正确答案、解析                                                                            |
| GET/PUT | `/api/settings/upload`    | 上传规则；PUT 仅管理员                                                                                    |
| POST    | `/api/upload`             | 上传作业，按规则校验                                                                                      |
| GET     | `/api/uploads`            | 上传记录（普通账号只看自己的，管理员看全部）                                                              |
| DELETE  | `/api/uploads/:id`        | 删除一条上传记录：本人或管理员；越权 403、不存在 404，删除时同时清掉盘上的文件                            |
| GET     | `/api/exam/options`       | 导出试卷的候选：可导出的课程、`examif.json` 里的模板、年级、卷别；**只列该账号已开通的题库**              |
| POST    | `/api/exam/export`        | 按模板组卷，返回 `{ baseName, markdown, answerMarkdown, html, counts, totalScore, warnings, spec }`；未开通 403，参数非法 400，**不落服务端盘** |

导出试卷这条链路的实现要点（`web/lib/exam-export.ts`）：

- **题量与分值只认模板**：请求体里的 `layout` / `singleCount` 一律忽略，否则任何人都能要一份几千题的卷子把进程拖死；要改题量请改 `templates/examif.json`。
- **模板里的 `layout` 会硬校验**：`examif.json` 是手写的，而它直接决定卷面题量与分值。修复前四种写错法实测全部 `exit 0` 出一份「抬头正确、内容错」的正式试卷——键名拼错（`singleCont`）被 `Object.assign` 原样带过、生效的仍是默认 20 道；分值写成汉字让「每题 X 分」整段从卷面消失；题量写成负数被反向截断（`-5` 抽出 3 道）、写成小数悄悄少抽一道。现在 `normalizeLayout()` 只认 `school` 与五组 `*Count` / `*Score`，题量取 0–200 的整数（0 合法，表示该题型不出）、分值取 1–200 的整数，越界或拼错当场中文报错（`scripts/config-validation.test.ts` 同时钉住现有四门课的模板不被误伤）。
- **卷面文本先清洗再入卷**：`courseName` / `paperCode` / `targetMajor` 来自输入框，会被剥掉控制字符、Markdown 结构记号与 `{{占位符}}` 并限长；下载文件名由服务端用「课程码-学年-学期-卷别」拼，用户输入进不了文件名。
- **打印 HTML 自包含**：内联样式 + 常见 LaTeX 命令降级，不请求任何外部资源，机房断网也能打印与另存 PDF。纸张按 [设计文档](./design.md#word-导出格式) 的 B5 与页边距（上下 1 inch、右 2.5 cm、左 3.5 cm）来，直接打印和 pandoc 出的 Word 版分页感受一致。
- **模板必须与课程自洽**：`templateKey` 属于哪门课由 `examif.json` 的 `courseCode` 决定，对不上直接 400（防「抬头写机器学习、文件名却是 cv」）。不传 `templateKey` 时只有「该课程恰好一份模板」才自动选定，多份模板必须显式选——按 `Object.keys` 顺序替用户挑，选错的年份和卷别很难被发现。

### 已知限制

- **上传跨端不互通**：网页版的作业在 `${TUTTI_DATA_DIR}/uploads/`，小程序的在微信云存储 + `homework_uploads` 集合，两边各自查看、各自删除（网页版走 `DELETE /api/uploads/:id`，小程序在页面上删），管理员看不到另一边。
- **上传规则不跨端同步**：网页端的规则存在服务端，小程序读不到，用的是 `services/upload-rules.ts` 里的内嵌副本——改一边不影响另一边（一致性靠 `scripts/miniprogram-homework.test.ts` 兜着）。
- **题型仅单/判/填**：判题引擎只覆盖这三种，新增题型需同时改 `services/quiz-engine.ts`、`web/lib/engine.ts` 与 `web/lib/banks.ts`（可抽取的 `TYPES` 在那里）。
- **前端视图状态写进 URL**：`?view=course|topics|quiz|summary|export&course=<id>&topic=<key>&count=<n>&type=<t>`，由 `web/public/app.ts` 的 `show()` / `restoreFromUrl()` 维护（编译产物 `app.js` 由 `npm run build` 生成、不入库）；改视图切换逻辑时这两处仍是同一份真源，只改 `.ts` 即可。导出页只把「选了哪门课」写进 URL，卷面文本不进地址栏。
- **备份**：定期备份 `data/accounts.json`（账号与课程权限）与整个 `TUTTI_DATA_DIR`（会话、上传规则、作业文件）。

### 账号管理

账号表在 `data/accounts.json`，只存 `pbkdf2` 盐值与哈希，不存明文密码。用 CLI 维护：

```bash
node scripts/manage-accounts.ts init                                   # 首次初始化默认账号
node scripts/manage-accounts.ts list                                   # 查看账号与已购课程
node scripts/manage-accounts.ts add 张三 pwd1234 --courses py,ml        # 新增普通账号
node scripts/manage-accounts.ts add kefu pwd1234 --role admin          # 新增管理员
node scripts/manage-accounts.ts courses 张三 py,ml,al                  # 调整已购课程
node scripts/manage-accounts.ts passwd 张三 newpwd                     # 改密码
node scripts/manage-accounts.ts passwd admin --random                  # 随机生成强密码，只打印一次
node scripts/manage-accounts.ts remove 张三                            # 删除
```

`init` 建的两个账号是 `admin`（管理员，全部题库）与 `demo`（仅 `py`）。密码不是固定的：默认随机生成并在 `init` 时打印一次，也可以在 `init` 前用 `TUTTI_ADMIN_PASSWORD` / `TUTTI_DEMO_PASSWORD` 指定。

> 账号真源是 `data/accounts.json`，CLI 与服务端读的是同一份。改课（`courses`）或改角色**不用重启、也不用重新登录**就生效：服务端每个请求都按实时账号表重算会话权限（见 [会话与运行数据](#会话与运行数据)）。`passwd` 会顺带吊销该账号已有的会话，`remove` 会直接删掉它的会话文件，所以改密/删号也是即时生效。只有代码逻辑本身的改动才需要重启服务。
>
> 手改这份 JSON 把形状写坏了（顶层写成数组、`users` 写成 `null`、某条记录漏掉 `salt` / `hash`）也不会再把服务打死：读取时先归一化，坏记录降级成「这个账号登不进来」，其余账号照常可用，启动日志用 `[配置错误]` 点出具体的用户名。修复前 `findUser` 会抛 `TypeError`、缺 `salt` 会让 `pbkdf2` 直接抛参数类型错，而开机自检正好读这张表，等于手滑一次服务再也起不来。

#### 历史口令泄露的处置（必读）

`data/accounts.json` 曾经在提交 `03c6590` 进过仓库、`2535eaf` 删除，现在已 ignore，**但 blob 还留在 git 历史里**：那两个账号的 `pbkdf2` 哈希已被实测还原成 `admin2026` / `demo2026`。也就是说这两个值是公开信息，任何沿用它们的实例都等于把口令写进了公开仓库。

代码侧的处理（已生效，不用你配置）：

- 登录时口令命中这两个值 → 即使哈希验算通过也返回 403，不发会话，并吊销该账号已有会话。
- 服务启动自检：列出命中的账号，报告已吊销的会话数。
- `node scripts/web-deploy-check.ts`：命中即判失败（退出码 1），上线跑它就拦得住。
- 只想在本地演示、拿历史口令登一次：`TUTTI_ALLOW_LEAKED_PASSWORDS=1`（线上不要设）。

你要做的处置：

1. 逐个轮换：`node scripts/manage-accounts.ts passwd <账号> --random`（`list` 看不出问题，得跑一次 `web-deploy-check` 确认没有账号命中）。
2. 检查线上是否还有别处沿用这两个值（手工建过的账号、备份里的旧 `accounts.json`）。
3. 要不要清历史由你决定：`git filter-repo --path data/accounts.json --invert-paths` 可以抹掉 blob，但会重写全部提交哈希、需要 force-push、协作方要重新克隆——**做了这一步才是真正撤销泄露**，否则只是承认它公开了。留着历史的代价是可以接受的（口令值已经算公开），前提是没有任何在用的账号还用它。

## 微信登录与开通（云函数）

登录不再自建后台：`services/purchase.ts` 用 `wx.cloud.callFunction` 调 `login` 云函数（函数名在 `services/runtime-config.ts` 的 `loginFunctionName`），实现放在 `cloudfunctions/login/index.ts`（产物 `index.js` 由 `npm run build` 生成）——它用 `cloud.getWXContext()` 直接取调用者 openid，所以**不需要 AppSecret、不需要 HTTPS 域名与备案**。返回格式：

```json
{
  "openId": "用户微信 openid",
  "agents": {
    "py": true,
    "ml": false
  }
}
```

`openId` 也可命名为 `wechatOpenId`（小程序两种都认）。`agents` 的 key 是课程 ID，value 表示是否已开通：`cloudfunctions/login` 读的就是该用户在 `user_profiles` 文档里的 `agents` 字段，所以**开通课程 = 在云开发控制台把该用户文档的 `agents.<课程>` 改成 `true`**，改完让学员重新登录（会话缓存在 storage 里，不重登还是旧的开通情况）。集合还没建或读失败时，函数按「未开通」返回，不会把异常抛给小程序。

本地开发不走云函数：`enableLocalWechatTestLogin=true` 时用 `wx.login` 的 code 生成本地测试 openid，并读 `data/access.ts` 当开通情况（见「扫码测试登录」）。生产配置里这个开关恒为 `false`，自检会校验。云函数调用失败时退回本地缓存会话，不会把已登录的学员踢下线；首次登录就失败的话，首页会显示 `getLastLoginFailure()` 给出的原因（例如「确认云开发里已上传 cloudfunctions/login」），而不是笼统的「未读取到可用授权」。

## 用户数据库

数据库入口在 `services/user-db.ts`，使用微信云数据库集合 `user_profiles`。每个微信用户一条记录，按 `wechatOpenId` 查询和更新。

记录结构：

```json
{
  "wechatOpenId": "用户微信 openid",
  "agents": {
    "py": true,
    "ml": false
  },
  "wrongQuestions": [],
  "stats": {
    "py": {
      "rightNum": 0,
      "wrongNum": 0,
      "totalNum": 0
    }
  },
  "progress": {
    "py": {
      "topicDone": {
        "var": 0
      }
    }
  },
  "createdAt": 0,
  "updatedAt": 0
}
```

保存内容包括微信 ID、题库购买情况、错题记录、答题统计和答题进度。`wrongQuestions` 的元素结构（可读答案与解析）见上文[「错题记录」](#错题记录)。答题、移除错题与重置时会自动同步当前课程的数据；云数据库读写失败时答题页降级为本地使用并弹 toast，不会白屏。

作业上传（小程序端）用的是另一个集合 `homework_uploads`，一条一个文件，同样按「仅创建者可读写」的权限设计：

```json
{
  "courseId": "py",
  "wechatOpenId": "用户微信 openid",
  "originalName": "2023010101_张三_py.pdf",
  "storedName": "1758200000000-a1b2c3-2023010101_张三_py.pdf",
  "fileID": "cloud://.../homework/py/1758200000000-a1b2c3-2023010101_张三_py.pdf",
  "sizeBytes": 204800,
  "uploadedAt": "2026-10-01T04:20:00.000Z"
}
```

读取只列自己（查询条件里写死 `wechatOpenId`），删除按 `_id` 删自己那条；`fileID` 只在删除云存储文件时用，不展示到界面上。集合与云存储权限都要在云开发控制台建好，见[部署清单](#小程序)。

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

将某门课程改为 `true` 后，扫码登录即可进入对应题库。这条路只在开发配置生效；生产环境走 `login` 云函数 + `user_profiles.agents`（见[微信登录与开通](#微信登录与开通云函数)），`enableLocalWechatTestLogin=false` 时完全不读 `data/access.ts`。

### 测试与自检

```bash
node --test                                   # 全部用例：小程序自检、接口、安全、运行数据、前端静态一致性
node scripts/web-deploy-check.ts             # 网页版启动前自检（账号表、默认密码、会话落盘、数据目录、试卷导出可用）
node scripts/miniprogram-release-check.ts    # 小程序发布前自检
```

网页端测试会临时起服务，并把会话、上传规则、作业文件全部指向临时目录（`TUTTI_DATA_DIR`、`TUTTI_ACCOUNTS_PATH`），不读写仓库里的真实数据，多个测试文件并行也不会互踩。`scripts/web-public.test.ts` 还会检查前端静态资源的一致性（app.js 引用的 id 是否都存在、有没有 `alert()`、CSS 反模式等）。

出卷链路的回归在 `scripts/web-exam-export.test.ts`，四件事各钉一条：**缺题收缩**（al/py 没有计算题时段落与题号必须连续、五段齐全时输出逐字符不变）、**输入清洗**（脚本标签 / `{{占位符}}` / 反引号进不了卷面，文件名只由服务端拼）、**权限与题量**（学员只能出已开通的题库，请求里塞 `singleCount` 不改变出卷规模）、**资产态**（把 `templates/` 与题库快照成资产后仍能出卷——这条正是 exe 与源码态的分界）。

小程序侧的用例在 `scripts/miniprogram-quiz.test.ts`：组卷队列（`buildPracticeQueue` 的范围、题量、缺口、题目结构）与错题去重都直接加载 `services/quiz-engine.ts` 断言；另外两条静态检查守的是「改了 `data` 字段名忘了改 wxml」这类只在真机上暴露的错误——`pages/*/*.wxml` 里的每个 `bindtap` 都要在页面 `.ts` 里有同名方法，每个 `{{变量}}` 都要在页面 `data` 里声明。

作业上传的一致性在 `scripts/miniprogram-homework.test.ts`：`services/upload-rules.ts`（直接 require（Node 原生类型剥离））与 `web/lib/upload-rules.ts` 的规则取值、正则 `source`、同一批文件名下的校验结论逐项比对，另有开关在两套运行配置里都有显式取值、作业页已注册进 `app.json` 这类静态检查。

## 部署清单

启动（网页版）或发布（小程序）前逐项过一遍。两条通道各有一个自检脚本，退出码非 0 即还有未通过项。

### 网页版

`node scripts/web-deploy-check.ts` 会把下面能自动判定的项跑一遍。

- [x] 默认密码不再硬编码：`init` 生成的密码是随机的（也可用 `TUTTI_ADMIN_PASSWORD` / `TUTTI_DEMO_PASSWORD` 指定），自检脚本会复核存量账号是否还在用 `admin2026` / `demo2026`
- [x] `data/accounts.json` 已 `git rm --cached` 并写入 `.gitignore`，账号盐值与哈希不进公开仓库（真源只有这一份，服务端直接读它）
- [x] 会话默认落盘：一个会话一个 JSON 文件，放在 `TUTTI_DATA_DIR/sessions/`，重启不掉线；多实例把 `TUTTI_DATA_DIR` 指向同一持久化目录即共用会话（见 [会话与运行数据](#会话与运行数据)）

### 小程序

`node scripts/miniprogram-release-check.ts` 逐项自检（`[手工]` 项脚本判不了，需人工确认）：

- [x] 生产登录走 `login` 云函数：`cloudfunctions/login` 已入库（`cloud.getWXContext()` 取 openid，不需要 AppSecret 与备案域名），`project.config.json` 配了 `cloudfunctionRoot`，`services/purchase.ts` 用 `wx.cloud.callFunction` 调它——这三条自检逐项核对
- [ ] `cloudfunctions/login` 已上传到云开发：开发者工具里右键该目录 →「上传并部署：云端安装依赖」`[手工]`
- [ ] 云开发控制台建好 `user_profiles` 集合，权限设为「仅创建者可读写」；开通课程就是改该用户文档的 `agents.<课程>` 为 `true`，改完让学员重新登录 `[手工]`
- [ ] 开了作业上传（`enableHomeworkUpload=true`，生产默认开）就再建集合 `homework_uploads`（权限同样「仅创建者可读写」），云存储权限保持「所有用户可读、仅创建者可写」；没建时上传会失败并回显云开发的报错，不影响答题 `[手工]`
- [x] 生产开通由登录云函数按 `user_profiles.agents` 决定（本地测试开关是 `data/access.ts`，只在开发配置生效：`enableLocalWechatTestLogin=false` 时完全不读；自检会校验这个开关没被改回来）
- [x] 作业上传的集合名在 `services/homework.ts` 与 README 里一致（自检核对，改一处忘了另一处会失败）
- [ ] trial 体验版真机跑通再提审

自检脚本顺带会查：`appid` 是否已填、`project.config.json` 有没有漏排除 `web/`、`scripts/`、`docs/`、`templates/`、`outputs/`、`cloudfunctions/`（否则包体白涨）、`app.json` 声明的页面文件是否齐全、以及各题库 `_config` 与注册表是否对齐。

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
node scripts/generate-exam-ml.ts
node scripts/generate-exam-cv.ts
node scripts/generate-exam-al.ts
node scripts/generate-exam-py.ts

# 显式指定 examif.json 里的配置 key
node scripts/generate-exam-ml.ts machine-learning

# 只把已有的 Markdown 导出成 Word（跨平台同一条命令）
node scripts/generate-exam-docx.ts outputs/ml-2025-2-B.md
```

docx 导出有两个前提，少一个就只在 Word 那一步失败（Markdown 仍会生成）：

1. `pandoc` 在 PATH 里。
2. 已执行 `npm install` 装好构建期依赖 `@xmldom/xmldom` 与 `jszip`。

不带参数直接跑本脚本时，默认输入是 `outputs/ml-2025-2-B.md`——新克隆里 `outputs/` 是空的，脚本会直接提示「先跑一次出卷」，不是转换坏了。

### 网页端 / 单文件版导出（不要 pandoc）

上面这条 CLI 是「装好工具链的人」用的。教师端的日常路径在网页版的**导出试卷**视图里（`web/lib/exam-export.ts` + `POST /api/exam/export`），产物是试卷 `.md`、答案 `.md` 与自包含打印 `.html` 三份，**不产出 docx**：`makePaper()` 本身是纯内存计算，而 Markdown 美化（rumdl）与 Word（pandoc）都是外部程序，单文件 exe 里带不动。

两条链路共用 `makePaper()`，因此收缩规则只有一份实现：某类题抽空时该大题整段消失，题号与大题中文序号按**实际题数**重排，卷面分值同样按实际题数累计（回归里钉住了「五段齐全时输出逐字符不变」，见 `scripts/web-exam-export.test.ts`）。

`templates/examif.json` 现在登记四门课（`machine-learning` / `computer-vision` / `data-structures` / `python-programming`），后两条的 `layout` 是按各自题库容量配出来的 100 分卷：al 无计算题与简答题 → 20×2 + 10×2 + 10×4；py 无计算题 → 20×2 + 10×2 + 10×3 + 2×5。`paperCode` 先写成 `待填写`，由教师在导出页填真实代码（exe 里的 `examif.json` 是打包时的只读快照，改文件必须重新出包）。

排版细节与格式要求见 [design.md](./design.md)。
