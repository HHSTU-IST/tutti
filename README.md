# 刷题助手 · tutti

可自建、可扩展的刷题工具，**以网页版为主**，另提供**微信小程序**作为微信内入口。全部答题、错题本、统计与试卷导出都在网页端完成；小程序只负责微信身份识别、课程授权展示与 `web-view` 跳转，不再内置第二套答题引擎。两端题库与课程划分共用一份，账号和答题记录以网页端为准。

## 先选一条路

| 你的目标                                              | 直达                            |
| ----------------------------------------------------- | ------------------------------- |
| 拿到账号，马上刷题                                    | [学员使用](#学员使用)           |
| 开通课程                                              | [管理员速查](#管理员速查)       |
| 部署网页版 / WorkBuddy 发布 / 打单文件包 / 发布小程序 | [部署与运行](#部署与运行)       |
| 改代码、查接口与数据结构                              | [开发文档](docs/development.md) |

> 网页服务端是 Go（构建需 Go ≥ 1.27）；Node ≥ 22.6.0 只在构建前端产物、出卷脚本与跑测试时才需要。小程序端用微信开发者工具，不受 Node 版本限制。

## 快速开始（网页版）

```bash
go run ./cmd/tutti accounts init                       # 首次：建 admin / demo，随机密码只打印一次
TUTTI_OPEN_LOGIN=0 PORT=3000 go run ./cmd/tutti serve  # 打开 http://localhost:3000
```

Go 形态没有「源码部署默认要口令」这条分界：`TUTTI_OPEN_LOGIN` 未设置就是免登录（只监听本机时可以接受，对外部署必须先设 `0`）。关掉后用 `admin` 和刚打印的密码登录，全部题库自动解锁。服务端本身零第三方依赖（只吃标准库）；构建、出卷与测试才需要 `npm install`。想在没装 Go 和 Node 的电脑上用，见[单文件二进制](#单文件二进制)。

## 能做什么

- **练习**：试卷练习（20 单选 + 10 判断，再按题库补 10 填空或最多 2 道解答）、专题练习、随机练习；题量可选 1 / 10 / 20 / 30。随机抽题、打乱选项，客观题提交即判对错，解答题先看参考答案再自评。408 四门已收录 2009–2027 年真题（含题图）。
- **错题与统计**：错题自动收录（同题只记一条、带解析、可单条移除），按课程保存统计与专题进度。
- **导出**：网页版可导出/导入错题本 JSON，并按模板导出整卷（试卷 + 答案 + 可打印 HTML）。
- **课程授权**：未开通的课程置灰，`admin` 自动解锁全部。

### 已支持课程

| 代码     | 课程           |
| -------- | -------------- |
| `py`     | Python 课程    |
| `408-al` | 数据结构       |
| `ai-ml`  | 机器学习课程   |
| `ai-cv`  | 图像处理课程   |
| `408-nw` | 计算机网络     |
| `408-ac` | 计算机组成原理 |
| `408-os` | 操作系统课程   |

代码即题库文件名去掉 `topic-` 前缀（如 `data/topic-ai-ml.ts`），两端共用；网页版「导出试卷」覆盖上述全部课程。加新课见[开发文档 · 新增一门课程](docs/development.md#新增一门课程智能体)。

## 学员使用

**网页版**：打开网址 → 登录 → 选已开通课程 → 选专题与题量 → 按题型平铺作答（每页 20 题，页内按单选 → 判断 → 填空 → 解答分组）→ 查看正确率。当前视图与筛选写在地址栏里，刷新不丢进度、链接可分享。

**小程序**：微信打开自动登录，首页查看已开通课程，点「进入练习」由 `web-view` 打开网页版继续作答；管理员开通后点「刷新授权」即可，不必卸载重进（「退出登录」会清掉本机缓存的登录状态）。

| 练习方式        | 范围              | 说明                                    |
| --------------- | ----------------- | --------------------------------------- |
| 试卷练习        | 整门课            | 20 单选 + 10 判断 + 10 填空（无填空的课程改抽解答） |
| 专题 / 随机练习 | 所选专题 / 整门课 | 单选、判断、填空、解答；题量 1 / 10 / 20 / 30 |

错题本、统计与专题进度按课程分开保存；「重置」需二次确认，并清空该课程记录。

![小程序界面](assets/miniprog.png)

## 管理员速查

1. **账号与开通**：`tutti accounts <init|list|add|courses|passwd|remove>`（仓库里跑用 `go run ./cmd/tutti accounts …`），其中 `courses <账号> py,ai-ml` 开通课程；凭据与开通都写在运行数据目录的 `user.json`（含口令哈希，不入库；`TUTTI_USERS_PATH` 可另指）；完整用法见[账号管理](docs/development.md#账号管理)。
2. **小程序授权与网页开通**：云开发控制台把 `user_profiles` 中该用户文档的 `agents.<课程>` 改为 `true`（学员点「刷新授权」查看），同时用 `tutti accounts courses <账号> <课程>` 在网页端开通——网页端才是答题授权真源。
3. **安全**：`admin2026` / `demo2026` 已公开并被阻断；更新或回滚前先备份账号表 `user.json` 与运行数据目录。

## 部署与运行

两条通道可只上一边，题库真源都是 `data/topic-*.ts`。

### 网页版

服务端是 Go（`cmd/tutti`），题库、前端三件套与出卷模板编在二进制内（`go:embed`）；账号表与会话是运行期数据。构建前需先 `npm run build` 产出 `web/app.js`（embed 依赖它，缺了会报 `pattern web/app.js: no matching files found`）。

```bash
go build -trimpath -o tutti ./cmd/tutti
TUTTI_OPEN_LOGIN=0 TUTTI_DATA_DIR=/var/lib/tutti PORT=3000 HOST=0.0.0.0 ./tutti serve
```

- **免登录开关**：Go 形态未设 `TUTTI_OPEN_LOGIN` 即免登录（谁连上端口谁是管理员）；对公网/校园网部署必须显式设 `0` 恢复口令校验。

- **数据持久化**：数据目录按 `TUTTI_DATA_DIR` → exe 旁 `data/` → 平台用户数据目录次序定位，部署时指到应用目录之外存放会话等运行数据；登录后访问 `GET /api/health` 可复核。
- **改题库要重新出包**：题库是编译期快照，`go run` / `go build` 会带上当前 `data/`，但已分发的二进制不会随磁盘上的 `data/topic-*.ts` 变。
- **多实例部署**：进行中的练习按会话 id 存在 `${TUTTI_DATA_DIR}/quiz-progress/`，里面只有题号与选项顺序（正确答案不落盘，判题时回题库现算），所以多实例只要把 `TUTTI_DATA_DIR` 指到同一持久化目录就能共享进度、重启也不掉。若各实例用各自的目录、或设了 `TUTTI_SESSION_STORE=memory`，则须在反向代理开启**会话粘滞**（同一浏览器固定打到同一实例），否则答题中途会报「没有进行中的练习」。
- **环境变量**：常用 `TUTTI_DATA_DIR` / `TUTTI_SESSION_STORE` / `TUTTI_COOKIE_SECURE` / `TUTTI_TRUST_PROXY`，完整表见[运行期环境变量](docs/development.md#运行期环境变量)。
- **部署前自检**：`tutti serve` 启动日志即输出部署告警（会话存储模式、练习目录、泄露口令命中的账号）；逐项清单见[部署清单](docs/development.md#部署清单)。

#### 通过 WorkBuddy 发布

服务端已是一个 Go 二进制，发布快照只需要带这一个文件（资产全部内嵌）：

```bash
S=/path/to/tutti            # 仓库根，Windows 下写 D:/GitHub/tutti
R=/path/to/tutti-web-release
mkdir -p "$R"
cd "$S" && npm ci && npm run build
GOOS=linux GOARCH=amd64 go build -trimpath -ldflags "-s -w" -o "$R"/tutti ./cmd/tutti
cp "$S"/config/user.json "$R"/   # 可选：账号表；不带的就得在平台上 accounts init
```

在 WorkBuddy「发布应用」中指向 `$R`，`startCmd` 填 `TUTTI_OPEN_LOGIN=0 ./tutti serve --host=0.0.0.0`，跳过依赖安装：平台注入 `PORT`（Go 二进制默认只绑 `127.0.0.1`，必须显式放开；免登录开关也必须显式关掉，否则谁摸到端口谁是管理员）；账号表用 `TUTTI_USERS_PATH` 指到快照内的路径（不设则落在数据目录）。

- **链接稳定**：更新线上内容时先同步快照，再用同一个 `directory` 发布，才会复用原分享链接。
- **数据持久性**：沙箱内 `TUTTI_DATA_DIR` 默认仍在应用目录内，重新发布会覆盖会话等运行数据；不要假设它跨发布保留。
- **限流**：未设 `TUTTI_TRUST_PROXY` 时按连接来源 IP 限流，不采信可伪造的 `x-forwarded-for`。
- 当前线上实例：<https://tutti-quiz-web.app.workbuddy.host/?sharecode=Y3X2POIIT7> （`sharecode` 属于访问凭据，公开仓库请删去此行）

#### 导出试卷

网页版顶部「导出试卷」给教师用：选课程 → 选模板 → 填卷面信息 → 生成并下载三份产物：

| 产物                             | 内容                                                         |
| -------------------------------- | ------------------------------------------------------------ |
| `<课程>-<学年>-<学期>-<卷别>.md` | 试卷正文（Markdown）                                         |
| 同名 `-答案.md`                  | 参考答案与解析                                               |
| 同名 `.html`                     | 自包含打印页（B5、宋体、答案另起一页），双击即可打印或存 PDF |

题量与分值来自 `templates/examif.json`；题库不足时自动收缩大题并列出告警。单文件版不产出 `.docx`，Word 版请用仓库脚本，见[试卷生成流水线](docs/development.md#试卷生成流水线)。

### 单文件二进制

给没装 Go 和 Node 的机器：打成一个双击即用的可执行文件（默认免登录、只监听 `127.0.0.1`）。

```bash
npm ci && npm run build && \
go build -trimpath -ldflags "-s -w" -o dist/tutti-<版本>-<平台>-<架构>[.exe] ./cmd/tutti
```

带版本注入与指纹的完整命令见[单文件分发](docs/packaging.md)。题库与模板是打包时的只读快照，改完要重新出包；产物未签名，Windows 首次运行会触发 SmartScreen。

### 小程序（微信入口）

小程序已瘦身为「微信登录 + 授权展示 + `web-view` 入口」，无分页分包、无内置题库，主包约 153 KB：

1. 微信开发者工具（稳定版）导入仓库根目录；`project.config.json` 的 `appid` 按需换成自己的。
2. 云开发新建 / 选择环境，建集合 `user_profiles`（权限设「仅创建者可读写」）。
3. 右键 `cloudfunctions/login` →「上传并部署：云端安装依赖」（用 `getWXContext()` 取 openid，无需 AppSecret 或备案域名）。
4. 在小程序管理后台配置**业务域名**：填自有已备案的 HTTPS 网页域名（与网页版部署域名一致），并把微信校验文件放到该域名根目录。个人主体小程序不支持 `web-view`，需企业/组织主体。
5. 把该域名填进 `services/runtime-config.ts` 的 `PRODUCTION_RUNTIME_CONFIG.webEntryUrl`（可带 `?sharecode=…`，代码会追加 `view=topics&course=<课程>`）；留空时首页点击课程会提示未配置。
6. 开发者工具「上传」→ 公众平台提交审核 → 发布。发前跑 `node scripts/miniprogram-release-check.ts`（或 `npm run check:miniprogram`），它会核对配置、页面、排除项与主包体积（上限 2MB）。

本地调试可在 `data/access.ts` 把待测课程置 `true`；详见[扫码测试登录](docs/development.md#扫码测试登录)。

## 文档与目录

| 文档                            | 内容                                                             |
| ------------------------------- | ---------------------------------------------------------------- |
| [开发文档](docs/development.md) | 架构、题库与引擎、网页版实现、账号管理、环境变量、部署清单、测试 |
| [设计说明](docs/design.md)      | 试卷智能体设计与 Word 导出格式要求                               |
| [单文件分发](docs/packaging.md) | Go 单文件构建、桌面窗口、免登录、落盘与已知限制                   |

```text
├── cloudfunctions/  # 登录云函数
├── cmd/             # Go 可执行入口
├── config/          # 开发态账号表（不入库）
├── data/            # 题库、插图、课程目录
├── docs/            # 项目文档
├── internal/        # Go 内部包
├── pages/           # 小程序页面
├── scripts/         # 构建、自检、组卷脚本（Node）
├── services/        # 小程序登录/授权/运行时配置 + 网页端共用的答题引擎
├── templates/       # 试卷模板与配置
├── web/             # 网页版前端 + Go 契约基线模块
└── outputs/         # 试卷脚本生成物
```
