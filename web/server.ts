const http = require("http");
const fs = require("fs");
const path = require("path");

const banks = require("./lib/banks.ts");
const auth = require("./lib/auth.ts");
const uploadRules = require("./lib/upload-rules.ts");
const rateLimit = require("./lib/rate-limit.ts");
const { createUploadGate } = require("./lib/upload-gate.ts");
const { ensureWritable, isInsideAppDir } = require("./lib/data-dir.ts");
const { checkNodeVersion } = require("./lib/node-version.ts");
const { ACCOUNTS_CLI } = require("./lib/cli-hint.ts");
const { deploymentWarnings } = require("./lib/deployment-warnings.ts");
const { markBoot, readState } = require("./lib/runtime-state.ts");
const { loopbackUrl, openLocalUi, resolveOpenChoice } = require("./lib/open-window.ts");
const packaged = require("./lib/packaged.ts");
const openLogin = require("./lib/open-login.ts");
const examExport = require("./lib/exam-export.ts");

// 快照里的静态文件资产前缀：URL `/style.css` → 资产 key `public/style.css`（构建期由
// scripts/build-sea.ts 从 web/public 写入，见其 ASSET_KEYS 说明）。
const PUBLIC_ASSET_PREFIX = "public/";

const PORT = Number(process.env.PORT || 3000);
// 单文件版默认只监听 127.0.0.1：它是免登录的（见 web/lib/open-login.ts），绑 0.0.0.0
// 等于把整个局域网都变成「免登录的管理员」——谁连上端口谁能读全部题库、改上传规则。
// 源码部署仍然默认 0.0.0.0，那套有账号口令兜着，且必须能被平台的外部流量打到。
const HOST = process.env.HOST || (packaged.RUNNING_AS_EXECUTABLE ? "127.0.0.1" : "0.0.0.0");
const PUBLIC_DIR = path.join(__dirname, "public");
const MAX_BODY_BYTES = 1024 * 1024;
// 上传 body 上限不再写死：按当前规则的 maxSizeMb 现算（见 upload-rules.uploadBodyLimitBytes），
// 并用并发闸门兜住同时传输带来的内存峰值，而不是用一个和规则脱节的固定值卡死合规的大文件。
const uploadGate = createUploadGate();

// 是否采信 x-forwarded-for：默认否。只有确信站在可信反向代理后面（平台会覆盖该头）才设
// TUTTI_TRUST_PROXY=1。直连时它可由客户端伪造，盲信等于把限流 key 交给攻击者挑。
const TRUST_PROXY = rateLimit.trustProxyEnabled();
// 登录失败限流：按「IP + 用户名」挡单账号爆破，另有一条更高的按 IP 兜底挡凭证喷洒。
const loginThrottle = rateLimit.createLoginThrottle();

function clientIp(req) {
  return rateLimit.resolveClientIp(req, TRUST_PROXY);
}

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

const SECURITY_HEADERS = {
  "Content-Security-Policy": [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "form-action 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
  ].join("; "),
  // X-Frame-Options 是给不实现 frame-ancestors 的老浏览器的兜底，与 CSP 并存不冲突。
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "same-origin",
  // 网页版用不到这些设备能力，直接对三方上下文关掉。
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
};

function applySecurityHeaders(res) {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    // 已显式 setHeader 过的不覆盖，留出按路由收紧/放宽的余地。
    if (!res.hasHeader(name)) res.setHeader(name, value);
  }
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
  });
  res.end(body);
}

const BODY_IDLE_TIMEOUT_MS = Number(process.env.TUTTI_BODY_TIMEOUT_MS || 30000);

// 传输层的三道时限（Node 有默认值，但默认值不是这套上传设计要的值，所以显式写死并给 env 调节）：
//   · requestTimeout 覆盖「一条请求从头读到尾」，默认 300s。maxSizeMb=200 的作业在 20Mbps
//     上行上光传 body 就要 ~80s，再叠上代理抖动与慢客户端就会撞默认上限，被服务端从中间掐断，
//     客户端只拿到一个没有根因的连接中断——readJsonBody 的 BODY_IDLE_TIMEOUT_MS 是**空闲**超时，
//     挡不住这种一直在慢慢吐字节的合法上传。这里放宽到 30 分钟。
//   · headersTimeout / keepAliveTimeout 才是 slowloris 真正要收紧的两道：头部给 75s，
//     空闲 keep-alive 给 65s。headersTimeout 必须**大于** keepAliveTimeout，否则连接会在
//     两次请求之间被拆，客户端随机撞 ECONNRESET（Node 官方对 ALB 一类前置代理就是这么要求的）。
// 非法值（NaN、负数）退回默认，避免一个写错的环境变量让 server 属性 setter 直接抛错。
// 空串要当成"没设"：`Number("")` 是 0，而 keepAliveTimeout=0 在 Node 里的含义是
// "永不超时"——空闲连接被无限占着，恰好是这道收紧要防的那类问题。
// 只有 requestTimeout 允许显式设 0（那是运维主动关掉整条请求时限的合法选择）。
function positiveNumber(value, fallback, allowZero = false) {
  if (value === undefined || value === null || String(value).trim() === "") return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return fallback;
  if (parsed === 0) return allowZero ? 0 : fallback;
  return parsed;
}

const REQUEST_TIMEOUT_MS = positiveNumber(process.env.TUTTI_REQUEST_TIMEOUT_SEC, 1800, true) * 1000;
const HEADERS_TIMEOUT_MS = positiveNumber(process.env.TUTTI_HEADERS_TIMEOUT_MS, 75000);
const KEEP_ALIVE_TIMEOUT_MS = positiveNumber(process.env.TUTTI_KEEP_ALIVE_TIMEOUT_MS, 65000);

function readJsonBody(req, limitBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    // 按字节收集，不在 data 事件里解码：一个中文字符的 UTF-8 字节可能跨两个 TCP 分片，
    // 边收边拼成字符串会把半个多字节序列替换成 U+FFFD，文件名就永久坏了。
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    // 单一 settle 出口：清 idle 计时、卸 listener、把已收字节释放给 GC。
    // 修复前只监听 data/end/error，攻击者 POST /api/upload 发个头就静默挂起，
    // promise 永远 settle 不了，.finally(uploadGate.release) 不跑，闸门槽位被 8 条这种连接占死。
    const finish = (ok, value) => {
      if (settled) return;
      settled = true;
      if (typeof req.socket?.removeListener === "function") {
        req.socket.removeListener("timeout", onIdleTimeout);
        try {
          req.socket.setTimeout(0);
        } catch {}
      }
      chunks.length = 0;
      if (ok) resolve(value);
      else reject(value);
    };
    const onIdleTimeout = () => {
      const err = new Error("请求体读取超时");
      err.code = "REQ_BODY_TIMEOUT";
      err.status = 408;
      // 不 destroy：留给上层 .catch 写一个带根因的 408；若客户端已断开，res.end 自然 no-op。
      finish(false, err);
    };

    if (typeof req.socket?.setTimeout === "function") {
      req.socket.setTimeout(BODY_IDLE_TIMEOUT_MS);
      req.socket.on("timeout", onIdleTimeout);
    }

    req.on("data", (chunk) => {
      if (settled) return;
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      chunks.push(buffer);
      totalBytes += buffer.length;
      if (totalBytes > limitBytes) {
        const error = new Error("请求体过大");
        error.code = "PAYLOAD_TOO_LARGE";
        // 这里不 destroy：过早拆连接会让客户端只看到 ECONNRESET，收不到带根因的响应。
        finish(false, error);
      }
    });

    req.on("end", () => {
      if (settled) return;
      if (totalBytes === 0) return finish(true, {});
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        finish(true, parsed);
      } catch {
        finish(false, new Error("请求体不是合法 JSON"));
      }
    });

    req.on("aborted", () => finish(false, new Error("请求已被客户端中断")));
    req.on("close", () => finish(false, new Error("连接已关闭")));
    req.on("error", () => finish(false, new Error("请求读取中断")));
  });
}

// 上传超大：先把带根因的 413 写出去，但保持连接、把客户端剩余上传字节排空丢弃
// （data 事件在 settled 后直接 return，不缓冲、内存有界）。
// 不能 destroy、也不能 Connection: close——那会在客户端还在上传时把连接掐断，
// 让它只收到 ECONNRESET 而读不到这个响应。等它传完，自然读到我们先前写好的 413。
function respondUploadError(res, req, error) {
  if (error && error.code === "PAYLOAD_TOO_LARGE") {
    if (!res.headersSent) {
      const body = JSON.stringify({ error: uploadRules.describeUploadOversize() });
      res.writeHead(413, {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Length": Buffer.byteLength(body),
        "Cache-Control": "no-store",
      });
      res.end(body);
    }
    req.resume();
    return undefined;
  }
  if (error && error.code === "REQ_BODY_TIMEOUT") {
    return sendJson(res, 408, { error: error.message });
  }
  return sendJson(res, 400, { error: error.message });
}

// API 的统一异常出口。分类依据是错误上有没有 Node 的 `code`：
// 校验类错误由 handler 自己抛中文 message（必要时带 status），客户端改输入就能修；
// 带 `code` 的（ENOENT / EACCES / EPERM / EISDIR 一类）是服务端自己的故障。
// 修复前两者都走 400 + 原样回显 message：`GET /api/uploads` 撞上目录不可读会回
// "EPERM: operation not permitted, scandir 'D:\...\uploads'"——既把绝对路径与系统细节
// 泄给客户端，又把服务端问题标成「你的请求不对」（用户重试无用，日志里也什么都没有）。
const TRANSPORT_ERROR_CODES = new Set(["REQ_BODY_TIMEOUT", "PAYLOAD_TOO_LARGE"]);

// 把异常分成「用户能修的」和「服务端自己的故障」两类，接口出口与 handler 内部 catch 共用一份判定：
// 带 status 的是 handler 明确给用户的判定（400/403/404 中文），带 code 的（EEXIST / EACCES /
// EISDIR / ENOTDIR…）是磁盘与权限故障。修复前两类都走 `status || 400` + 原样回显 message，
// 于是数据目录被占成一个普通文件时，浏览器收到 400 + "EEXIST: file already exists, mkdir
// 'C:\Users\…\uploads'"——用户以为是自己操作不对、反复重试，还白拿到了绝对路径与系统错误码。
function classifyApiError(error) {
  const code = error && error.code;
  if (!error || error.status || !code || TRANSPORT_ERROR_CODES.has(code)) {
    return {
      status: (error && error.status) || 400,
      payload: { error: (error && error.message) || "请求无法处理" },
    };
  }

  console.error(`服务端读写失败（${code}）：${error.message}`);
  return { status: 500, payload: { error: "服务端处理该请求时出错，原因已写入服务日志。" } };
}

function sendApiError(res, error) {
  const { status, payload } = classifyApiError(error);
  return sendJson(res, status, payload);
}

function currentSession(req) {
  const cookies = auth.parseCookies(req.headers.cookie);
  return auth.getSession(cookies[auth.SESSION_COOKIE]);
}

// 免登录会话限量，但刻意不按来源 IP 复用。
//
// 原来「没有会话就地补一个」不带记忆：客户端只要不回传 Cookie（curl、健康检查、扫描脚本、
// 禁用 Cookie 的浏览器），每个请求都会落一个会话文件。实测 80 个不带 Cookie 的请求 = 80 个
// 文件，清理要等 12 小时 TTL，等于任何人拿根网线就能把数据目录填满。
//
// 最省事的做法是「同一 IP 复用同一个匿名会话」，把文件数直接钉死，但那会改掉一条真属性：
// 不带 Cookie 的请求本应是一个全新身份，复用之后它会继承同机上另一个程序进行中的练习，
// 按 token 隔离的语义被悄悄削弱（scripts/open-login.test.ts 里「换一个会话去判题」守的就是这条）。
// 所以这里保留「每个匿名请求发一个新会话」，只给补发出去的会话设总量上限、先进先出淘汰：
// 上限取 200，真实用户碰不到（浏览器回传 Cookie，根本不走这条分支），而脚本洪峰最多留下
// 200 个约 200 字节的文件；被淘汰的一方下次请求会自动补一个新会话，免登录下无损。
const OPEN_SESSIONS_MAX = 200;
const openSessionTokens = [];

function openSessionCookie(token) {
  return auth.sessionCookie(token, Math.floor(auth.SESSION_TTL_MS / 1000));
}

// 免登录模式：请求没有会话时就地补一个本机会话，走的是和登录完全相同的那条路
// （随机 token、12 小时 TTL、文件/内存存储、过期清理），所以下游按 token 存答题进度、
// 按 username 记作业归属这些逻辑一行都不用改。账号表里没有「本机」这个用户，
// applyLiveEntitlements 取不到账号时会原样返回快照，不会被当成已删号而打掉。
function issueOpenSession(res) {
  try {
    const token = auth.createSession({ username: openLogin.OPEN_USERNAME, role: "admin" });
    openSessionTokens.push(token);
    while (openSessionTokens.length > OPEN_SESSIONS_MAX) {
      auth.destroySession(openSessionTokens.shift());
    }
    res.setHeader("Set-Cookie", openSessionCookie(token));
    return auth.getSession(token);
  } catch {
    // 会话目录不可写一类的磁盘异常不该把接口打成裸栈；退回 401，日志里另有告警。
    return null;
  }
}

function requireSession(req, res) {
  const session = currentSession(req) || (openLogin.OPEN_LOGIN ? issueOpenSession(res) : null);
  if (!session) {
    sendJson(res, 401, { error: "未登录或登录已过期" });
    return null;
  }
  return session;
}

// 付费判定始终在服务端完成：未开通课程直接 403，题目根本不会下发到浏览器。
function canAccess(session, courseId) {
  return session.isAdmin || session.unlocked.includes(courseId);
}

// 账号不存在时也照跑一次 pbkdf2 的量级，让「用户名不存在」与「密码错误」耗时接近，
// 堵住用响应时间枚举有效用户名这条路。盐固定即可，结果本来就要丢弃。
const TIMING_GUARD_SALT = "00000000000000000000000000000000";

async function handleLogin(req, res, body) {
  const ip = clientIp(req);
  const username = String(body.username || "").trim();
  const password = String(body.password || "");

  const gate = loginThrottle.check(ip, username);
  if (gate.blocked) {
    return sendJson(res, 429, {
      error:
        gate.scope === "ip" ? "该来源短时间登录失败过多，请稍后再试" : "尝试次数过多，请稍后再试",
    });
  }
  // 先记账再 await：PBKDF2 是异步的，若等验完再记失败，并发请求会一起通过上面的检查。
  loginThrottle.recordAttempt(ip, username);

  const user = auth.findUser(username);
  let passwordOk = false;
  try {
    // 命中泄露口令的账号即使验对也在下面 403 拒绝，这里只管「密码对不对」。
    passwordOk = user ? await auth.verifyPasswordAsync(user, password) : false;
    // 无论账号是否存在都消耗一次同量级的 pbkdf2，抹平时间差。
    if (!user) await auth.hashPasswordAsync(password, TIMING_GUARD_SALT);
  } catch {
    // pbkdf2 理论上不会在这条路径抛错；真抛了就按验密失败处理（fail closed），不外泄细节。
    passwordOk = false;
  }

  if (!user || !passwordOk) {
    // attempt 在上面对 check() 之后已经记过，失败就让它留在计数里。
    return sendJson(res, 401, { error: "用户名或密码错误" });
  }

  // 口令曾随 data/accounts.json 提交进 git 历史（已被还原成明文），验对也不能发会话：先轮换再用。
  if (!auth.ALLOW_LEAKED_PASSWORDS && (await auth.isLeakedPasswordAsync(user))) {
    loginThrottle.recordSuccess(ip, username); // 密码是对的，只是被策略拦下，不该算失败
    auth.revokeSessionsForUsernames([user.username]);
    return sendJson(res, 403, {
      error:
        `该账号仍在使用已公开的默认密码，已停用。请管理员执行：${ACCOUNTS_CLI} passwd ` +
        `${user.username} --random`,
    });
  }

  loginThrottle.recordSuccess(ip, username);
  const token = auth.createSession(user);
  res.writeHead(200, {
    "Content-Type": "application/json; charset=utf-8",
    "Set-Cookie": auth.sessionCookie(token, Math.floor(auth.SESSION_TTL_MS / 1000)),
    "Cache-Control": "no-store",
  });
  return res.end(JSON.stringify({ ok: true, user: auth.publicUser(user) }));
}

function handleLogout(req, res) {
  const cookies = auth.parseCookies(req.headers.cookie);
  auth.destroySession(cookies[auth.SESSION_COOKIE]);
  res.writeHead(200, {
    "Content-Type": "application/json; charset=utf-8",
    "Set-Cookie": auth.expiredCookie(),
  });
  // 免登录模式下这句要如实带上：会话确实被清掉了，但下一个请求会自动补一个新的，
  // 所以前端不显示退出按钮，别让人误以为「退出了却还登着」是 bug。
  return res.end(JSON.stringify({ ok: true, openMode: openLogin.OPEN_LOGIN }));
}

// 存活信号免登录（平台健康检查、body-timeout 自检都靠它）；部署画像字段要登录才给。
// 之前未登录就能拿到 dataDirBoots / firstBootAt / courses：等于把「什么时候首次部署、
// 重启过几次、库里开了几门课」白送给任何扫端口的人，也白送给每请求一次的磁盘读取。
function handleHealth(session) {
  const base = { status: "ok", uptimeSec: Math.round(process.uptime()) };
  if (!session) return base;

  const state = readState() || {};

  return {
    ...base,
    // 重新发布后 boots 若从 1 重新计数、firstBootAt 变了，说明数据目录被平台重建过。
    dataDirBoots: Number(state.boots) || 0,
    dataDirFirstBootAt: state.firstBootAt || "",
    courses: banks.catalog.length,
  };
}

function handleCourses(session) {
  return banks.catalog.map((course) => ({
    id: course.id,
    title: course.title,
    topicCount: course.topicCount,
    questionTotal: course.questionTotal,
    unlocked: canAccess(session, course.id),
  }));
}

function handleTopics(session, courseId) {
  if (!canAccess(session, courseId)) return { status: 403, payload: { error: "该课程尚未开通" } };

  const course = banks.getCourse(courseId);
  if (!course) return { status: 404, payload: { error: "课程不存在" } };

  return {
    status: 200,
    payload: {
      id: course.id,
      title: course.title,
      topics: [
        { key: banks.ALL_TOPICS, name: "全部专题（混合）", ...sumCounts(course.topics) },
      ].concat(course.topics),
    },
  };
}

function sumCounts(topics) {
  return topics.reduce(
    (acc, topic) => ({
      single: acc.single + topic.single,
      judge: acc.judge + topic.judge,
      fill: acc.fill + topic.fill,
    }),
    { single: 0, judge: 0, fill: 0 },
  );
}

function handleQuiz(session, body) {
  const courseId = String(body.courseId || "");
  if (!canAccess(session, courseId)) return { status: 403, payload: { error: "该课程尚未开通" } };

  const course = banks.getCourse(courseId);
  if (!course) return { status: 404, payload: { error: "课程不存在" } };

  const topicKey = String(body.topicKey || banks.ALL_TOPICS);
  const count = Math.max(1, Math.min(100, Number(body.count) || 10));
  const types = Array.isArray(body.types) && body.types.length ? body.types : banks.TYPES;

  const quiz = banks.createQuiz(courseId, topicKey, count, types);
  if (!quiz || !quiz.items.length) return { status: 400, payload: { error: "该专题暂无可用题目" } };

  // 正确答案与解析只留在服务端会话里，浏览器拿到的是不含答案的题目。
  auth.setSessionQuiz(session.token, quiz);

  return {
    status: 200,
    payload: {
      courseId,
      courseTitle: course.title,
      topicKey,
      total: quiz.items.length,
      questions: quiz.items.map(banks.toClientQuestion),
    },
  };
}

function handleCheck(session, body) {
  const quiz = auth.getSessionQuiz(session.token);
  if (!quiz) return { status: 400, payload: { error: "当前没有进行中的练习" } };

  // 建练习时验过权限不够：账号可能在练习途中被收课。这里按实时权限再验一次，
  // 顺手丢掉旧练习，避免继续吐出正确答案与解析。
  if (!canAccess(session, quiz.courseId)) {
    auth.setSessionQuiz(session.token, null);
    return { status: 403, payload: { error: "该课程尚未开通" } };
  }

  // 序号必须是落在题目范围内的整数：Number() 会把 "1e0"/"1.5"/"" 解析成可用的数，
  // 空串甚至会命中 items[0]。显式校验避免语义歧义与越界探测。
  const index = Number(body.index);
  if (!Number.isInteger(index) || index < 0 || index >= quiz.items.length) {
    return { status: 400, payload: { error: "题目序号无效" } };
  }
  const item = quiz.items[index];

  const result = banks.gradeAnswer(item, body.value);

  return {
    status: 200,
    payload: {
      index,
      correct: result.correct,
      correctText: result.correctText,
      correctValue: result.correctValue,
      explain: item.explain || "暂无解析",
    },
  };
}

// 上传规则所有人可读，但只有管理员能改。
function handleReadUploadRules(session) {
  return {
    rules: uploadRules.describeRules(uploadRules.readRules()),
    canEdit: Boolean(session.isAdmin),
  };
}

function handleUpdateUploadRules(session, body) {
  if (!session.isAdmin) return { status: 403, payload: { error: "仅管理员可修改上传规则" } };

  try {
    return {
      status: 200,
      payload: { rules: uploadRules.describeRules(uploadRules.writeRules(body)) },
    };
  } catch (error) {
    return { status: 400, payload: { error: error.message } };
  }
}

async function handleUpload(session, body) {
  const courseId = String(body.courseId || "");
  if (!canAccess(session, courseId)) return { status: 403, payload: { error: "该课程尚未开通" } };

  if (typeof body.contentBase64 !== "string" || !body.contentBase64.trim()) {
    return { status: 400, payload: { error: "缺少文件内容" } };
  }

  const contentBase64 = body.contentBase64.trim();
  if (contentBase64.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(contentBase64)) {
    return { status: 400, payload: { error: "文件内容不是合法的 base64 编码" } };
  }

  const content = Buffer.from(contentBase64, "base64");
  if (!content.length) {
    return { status: 400, payload: { error: "文件内容为空" } };
  }

  try {
    const record = await uploadRules.saveUpload({
      courseId,
      username: session.username,
      fileName: String(body.fileName || ""),
      sizeBytes: content.length,
      content,
    });
    return { status: 200, payload: { ok: true, upload: record } };
  } catch (error) {
    return classifyApiError(error);
  }
}

// 删上传记录：允许删自己的，管理员可删任何一条。越权与不存在的 id 分别返回 403 / 404。
async function handleDeleteUpload(session, id) {
  try {
    const upload = await uploadRules.deleteUpload({
      id,
      username: session.username,
      isAdmin: session.isAdmin,
    });
    return { status: 200, payload: { ok: true, upload } };
  } catch (error) {
    return classifyApiError(error);
  }
}

// 导出试卷的候选清单。未开通的题库在这里就被滤掉：GUI 的选课单选框只列能真出卷的课程，
// 而不是列出来再让人点了拿到 403。
function handleExamOptions(session) {
  const candidates = examExport.examCandidates();
  const courses = candidates.courses.filter((course) => canAccess(session, course.id));
  const allowed = new Set(courses.map((course) => course.id));
  return {
    courses,
    templates: candidates.templates.filter((template) => allowed.has(template.courseCode)),
    grades: candidates.grades,
    versions: candidates.versions,
  };
}

// 出卷是纯内存计算（题库 + 模板 → 文本），不落盘、不返回可执行内容，
// 因此没有上传接口那套体积/路径约束；但题量不接受请求覆盖，见 web/lib/exam-export.ts。
function handleExamExport(session, body) {
  const courseId = String((body && body.courseCode) || "")
    .trim()
    .toLowerCase();
  if (!canAccess(session, courseId)) {
    return { status: 403, payload: { error: "该课程尚未开通" } };
  }

  try {
    const paper = examExport.buildExamPaper({ ...body, courseCode: courseId });
    return { status: 200, payload: { ok: true, ...paper } };
  } catch (error) {
    return examApiError(error);
  }
}

// 用户输入有问题（ExamExportError 带 status）就把中文原因回给浏览器；其余是服务端自己的
// 配置/资产故障，只写日志、不把原始 message 回出去——它常带部署机绝对路径。
function examApiError(error) {
  if (Number.isInteger(error && error.status)) {
    return { status: error.status, payload: { error: error.message } };
  }
  console.error(`出卷失败：${error && error.message ? error.message : error}`);
  return { status: 500, payload: { error: "服务端出卷失败，原因已写入服务日志。" } };
}

async function handleApi(req, res, pathname, body) {
  if (pathname === "/api/login" && req.method === "POST") {
    return await handleLogin(req, res, body);
  }

  if (pathname === "/api/logout" && req.method === "POST") {
    return handleLogout(req, res);
  }

  // 给平台做健康检查用；不暴露路径与版本。未登录只回存活信号，登录后才回「数据目录保住了吗」。
  if (pathname === "/api/health") {
    if (req.method !== "GET" && req.method !== "HEAD") {
      return sendJson(res, 405, { error: "健康检查只支持 GET" });
    }
    return sendJson(res, 200, handleHealth(currentSession(req)));
  }

  const session = requireSession(req, res);
  if (!session) return undefined;

  if (pathname === "/api/me") {
    return sendJson(res, 200, {
      username: session.username,
      role: session.role,
      isAdmin: session.isAdmin,
      unlocked: session.unlocked,
      // 前端靠这个字段收起「退出登录」按钮：免登录时退出没有意义（下一个请求就自动补回会话），
      // 留着只会让人以为自己的账号被别人登录了。
      openMode: openLogin.OPEN_LOGIN,
    });
  }

  if (pathname === "/api/courses") {
    return sendJson(res, 200, { courses: handleCourses(session) });
  }

  if (pathname === "/api/exam/options" && req.method === "GET") {
    return sendJson(res, 200, handleExamOptions(session));
  }

  if (pathname === "/api/exam/export" && req.method === "POST") {
    const result = handleExamExport(session, body);
    return sendJson(res, result.status, result.payload);
  }

  const topicsMatch = /^\/api\/courses\/([\w-]+)\/topics$/.exec(pathname);
  if (topicsMatch) {
    const result = handleTopics(session, topicsMatch[1]);
    return sendJson(res, result.status, result.payload);
  }

  if (pathname === "/api/settings/upload") {
    if (req.method === "PUT") {
      const result = handleUpdateUploadRules(session, body);
      return sendJson(res, result.status, result.payload);
    }
    return sendJson(res, 200, handleReadUploadRules(session));
  }

  if (pathname === "/api/upload" && req.method === "POST") {
    const result = await handleUpload(session, body);
    return sendJson(res, result.status, result.payload);
  }

  if (pathname === "/api/uploads") {
    return sendJson(res, 200, {
      uploads: uploadRules.listUploads({ username: session.username, isAdmin: session.isAdmin }),
    });
  }

  // 删一条上传记录：DELETE /api/uploads/<记录 id>。id 就是落盘文件名（时间戳-随机串-安全名），
  // 所以不做字符白名单，只要求它不是带斜杠的多段路径。
  const uploadMatch = /^\/api\/uploads\/([^/]+)$/.exec(pathname);
  if (uploadMatch && req.method === "DELETE") {
    // id 要拿去和落盘文件名比对，和静态路径一样过这道解码闸（%00 之类直接 400）。
    const uploadId = decodeRequestPath(uploadMatch[1]);
    if (uploadId === null) {
      return sendJson(res, 400, { error: "上传记录 id 编码不合法" });
    }
    const result = await handleDeleteUpload(session, uploadId);
    return sendJson(res, result.status, result.payload);
  }

  if (pathname === "/api/quiz" && req.method === "POST") {
    const result = handleQuiz(session, body);
    return sendJson(res, result.status, result.payload);
  }

  if (pathname === "/api/quiz/check" && req.method === "POST") {
    const result = handleCheck(session, body);
    return sendJson(res, result.status, result.payload);
  }

  return sendJson(res, 404, { error: "接口不存在" });
}

// 路径解码只留这一处入口，两件事一起办：挡非法转义，也挡合法编码出来的控制字符。
//
// decodeURIComponent 只对 `%zz` 这类坏转义抛错；`%00` 是**合法**转义，会老老实实解出 NUL。
// 含 NUL 的路径交给 fs.readFile 时它同步抛 ERR_INVALID_ARG_VALUE——不走 error 回调，
// 而调用点在 http.createServer 的监听器里，于是异常一路冒出监听器、整个进程退出。
// 实测：`node web/server.ts` 收到一个 `GET /index.html%00` 就崩，无需任何凭据。
// （单文件版没崩是因为它读内存资产、根本不碰文件系统，别把这条当兜底。）
// eslint-disable-next-line no-control-regex
const PATH_CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

function decodeRequestPath(pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  // 制表/换行一类的控制字符进不了任何合法文件名，也可能被拼进日志与前端文案，一并拒掉。
  return PATH_CONTROL_CHARS.test(decoded) ? null : decoded;
}

function sendStaticContent(res, name, content) {
  res.writeHead(200, {
    "Content-Type": MIME_TYPES[path.extname(name).toLowerCase()] || "application/octet-stream",
    "Content-Length": content.length,
    // 必须 revalidate：单文件版的 GUI 用独立浏览器配置，升级 exe 后配置目录仍在，
    // 若允许启发式缓存，旧 app.js/style.css 会在新版本界面上继续跑，症状是「改了没生效」。
    "Cache-Control": "no-cache",
  });
  res.end(content);
}

function serveStatic(req, res, pathname) {
  const decoded = pathname === "/" ? "index.html" : decodeRequestPath(pathname);
  if (decoded === null) {
    return sendJson(res, 400, { error: "请求路径编码不合法" });
  }
  const relative = decoded.replace(/^\/+/, "");

  // 单文件二进制里 web/public 不在磁盘上，而是构建期打进快照的资产：走文件系统必然全 404
  // （首页打不开、样式和脚本全丢），所以这里先按资产 key 取。越界判定比文件系统分支更严：
  // 出现 `..` 或绝对路径直接 403，快照里的资产集合是固定的，没有「绕一层再回来」的合法用法。
  if (packaged.PACKAGED) {
    const key = packaged.normalizeKey(relative);
    if (!key) {
      res.writeHead(403);
      return res.end("Forbidden");
    }

    const asset = packaged.readAssetBuffer(PUBLIC_ASSET_PREFIX + key);
    if (!asset) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end("Not Found");
    }

    return sendStaticContent(res, key, asset);
  }

  const filePath = path.join(PUBLIC_DIR, relative);
  const rel = path.relative(PUBLIC_DIR, filePath);

  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    res.writeHead(403);
    return res.end("Forbidden");
  }

  fs.readFile(filePath, (error, content) => {
    if (error) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end("Not Found");
    }

    sendStaticContent(res, filePath, content);
  });
}

const server = http.createServer((req, res) => {
  // 放在最顶端：本文件有 7 处 writeHead（含 403/404/413 与登录/登出直接写头），
  // 逐个补既容易漏也挡不住以后新增的路由。setHeader 的值会并进后续 writeHead，
  // 同名头以 writeHead 里显式写的为准，因此需要按路由覆写的地方仍可覆写。
  applySecurityHeaders(res);

  // Host 头是攻击者可控字符串，绝不能再当 URL base：`Host: a b` 这类值能让 new URL 抛
  // ERR_INVALID_URL，之前挂在 http.createServer 回调最顶端无 try/catch，一个裸 socket 就能打死进程。
  // 路由只关心 pathname，base 用一个固定哑值即可；再兜一层 try/catch 挡 req.url 本身的病态输入。
  let pathname;
  try {
    pathname = new URL(req.url, "http://tuttii.invalid").pathname;
  } catch {
    return sendJson(res, 400, { error: "非法请求路径" });
  }

  if (!pathname.startsWith("/api/")) {
    return serveStatic(req, res, pathname);
  }

  // 上传单独一条路：先过并发闸门兜内存，body 上限按当前规则现算；
  // 传输层挡下的超大请求回一句和 maxSizeMb 一致的根因，而不是干巴巴的「请求体过大」。
  if (pathname === "/api/upload" && req.method === "POST") {
    if (!uploadGate.tryAcquire()) {
      return sendJson(res, 503, { error: "上传通道繁忙，请稍后重试" });
    }

    readJsonBody(req, uploadRules.uploadBodyLimitBytes())
      .then((body) => handleApi(req, res, pathname, body))
      .catch((error) => respondUploadError(res, req, error))
      .finally(() => uploadGate.release());
    return;
  }

  readJsonBody(req, MAX_BODY_BYTES)
    .then((body) => handleApi(req, res, pathname, body))
    .catch((error) => sendApiError(res, error));
  return;
});

// 把「这套部署该注意什么」整理成结构化、可断言的清单——具体文案见 web/lib/deployment-warnings.ts，
// 与 scripts/web-deploy-check.ts 共用同一份，避免审计 N12 里两处措辞漂移的问题重演。

// 单文件二进制里的构建元信息（构建期由 scripts/build-sea.ts 写进资产 packaged-info.json）。
// 开发态没有这份资产，返回 null——现场排障时「跑的是哪个版本、什么时候打的包」只能靠它。
function readPackagedInfo() {
  if (!packaged.PACKAGED) return null;
  const raw = packaged.readAssetString("packaged-info.json");
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return { version: "unknown", builtAt: "", nodeVersion: "" };
  }
}

// 把「监听地址是不是只对本机可见」单独抽出来：免登录模式的安全边界完全取决于这一条，
// 0.0.0.0 / :: / * 都必须报警，光看 HOST 有没有写是不够的。
function isLoopbackHost(host) {
  const value = String(host || "")
    .trim()
    .toLowerCase();
  return (
    value === "localhost" ||
    value === "::1" ||
    value === "0:0:0:0:0:0:0:1" ||
    /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(value)
  );
}

// 启动即把「数据放哪、会话怎么存、有没有默认密码」打到日志里，
// 这三项是网页版部署最容易漏且出事后最难查的地方。
function logDeploymentDiagnostics(options: any = {}) {
  const store = auth.sessionStoreInfo();
  const node = checkNodeVersion();

  console.log(`Node 版本: ${node.current}（要求 ${node.required}）`);
  if (!node.ok) {
    // 服务本身只用内置模块，低版本还能跑；但同项目的构建与自检脚本会失败，先说清楚。
    console.warn(`  [告警] ${node.message}`);
  }

  const build = readPackagedInfo();
  if (build) {
    console.log(
      `运行形态: 单文件二进制（版本 ${build.version}，构建于 ${build.builtAt || "未知"}，打包用 Node ${build.nodeVersion || "未知"}）`,
    );
  }

  const boot = markBoot();
  console.log(
    `运行数据目录: ${store.dataDir}（第 ${boot.boots} 次启动，首次 ${boot.firstBootAt}）`,
  );
  if (!ensureWritable(store.dataDir)) {
    console.warn(
      "  [告警] 目录不可写：上传规则、学员作业与登录会话都会存不住。请用 TUTTI_DATA_DIR 指向可写目录。",
    );
  } else if (isInsideAppDir(store.dataDir)) {
    console.warn(
      "  [告警] 目录在应用目录内：重新发布时数据会被一并覆盖。请用 TUTTI_DATA_DIR 指向持久化目录。",
    );
  }

  console.log(
    store.store === "file"
      ? `会话存储: 文件（${store.dir}），重启不掉线`
      : "会话存储: 进程内存，重启即全员掉线（TUTTI_SESSION_STORE=file 可改为落盘）",
  );

  const limits = rateLimit.DEFAULTS;
  const bindHost = options.host ?? HOST;

  // 免登录与否直接决定「谁能用到这套题库」，所以放在限流之前先说清楚，并给出恢复办法：
  // 现场遇到「怎么还要口令」时，第一个要看的就是这个开关（TUTTI_OPEN_LOGIN=0 会被固化在
  // 进程环境里，改完必须重启才生效）。
  if (openLogin.OPEN_LOGIN) {
    console.log(
      "登录校验: 已关闭（本机浏览器打开即用，账号表可以整份不存在；恢复口令校验设 TUTTI_OPEN_LOGIN=0 并重启）",
    );
    if (!isLoopbackHost(bindHost)) {
      console.warn(
        `  [安全告警] 当前监听 ${bindHost}：免登录 + 非本机地址，同一网络里任何能连上端口的人都是管理员（可读全部题库、改上传规则、删作业记录）。`,
      );
      console.warn(
        "  只想自己用就设 HOST=127.0.0.1；要给局域网同学用请保持现状，但把题库当作公开内容看待。",
      );
    }
  } else {
    console.log(`登录校验: 已启用（需要 ${ACCOUNTS_CLI} 生成的账号口令）`);
  }

  if (TRUST_PROXY) {
    console.warn(
      "登录限流: 采信 x-forwarded-for（TUTTI_TRUST_PROXY 已开）——仅当确信站在会覆盖该头的可信反代后面才可这样，否则客户端能伪造它绕过限流。",
    );
  } else {
    console.log(
      `登录限流: 只认连接来源 IP（忽略 x-forwarded-for）；单账号连续失败 ${limits.userLimit} 次锁 ${Math.round(limits.userWindowMs / 1000)} 秒，单来源累计失败 ${limits.ipLimit} 次触发兜底。`,
    );
  }

  deploymentWarnings(store).forEach((item) =>
    console.warn(`  [部署提示:${item.code}] ${item.message}`),
  );

  // 免登录时账号表可以一份都没有，这条检查既无从下手也不挡任何人进门；
  // 照常打印反而会让人误以为「必须先建账号才能用」，那是 v1.0 之前的路径。
  if (openLogin.OPEN_LOGIN) return;

  // 手改 accounts.json 时漏掉 salt/hash 是最容易犯的一种写歪：这条记录永远登不进来，
  // 而界面上只表现为「密码明明是对的却提示用户名或密码错误」。开机就点名，别让人去猜服务端坏了。
  const brokenAccounts = auth.findBrokenAccounts();
  if (brokenAccounts.length) {
    console.warn(
      `[配置错误] 账号表里这些记录缺少 salt/hash，无法登录：${brokenAccounts.join("、")}`,
    );
    console.warn(`  处理：${ACCOUNTS_CLI} passwd <账号> --random 重新生成，或删掉这条记录。`);
  }

  const defaultPasswordUsers = auth.findUsersWithDefaultPassword();
  if (defaultPasswordUsers.length) {
    if (auth.ALLOW_LEAKED_PASSWORDS) {
      console.warn(
        `[安全告警] 以下账号仍在使用已公开的默认密码：${defaultPasswordUsers.join("、")}`,
      );
      console.warn(
        "  已用 TUTTI_ALLOW_LEAKED_PASSWORDS=1 放行登录（只适合本地演示，线上去掉这个变量）。",
      );
      return;
    }

    const revoked = auth.revokeSessionsForUsernames(defaultPasswordUsers);
    console.warn(
      `[安全阻断] 以下账号的口令在 git 历史里公开过，已停用：${defaultPasswordUsers.join("、")}`,
    );
    console.warn(`  已吊销它们已有的会话：${revoked} 个。`);
    console.warn(`  处理：${ACCOUNTS_CLI} passwd <账号> --random，然后重启服务。`);
  }
}

// listen 失败不 throw，而是往 server 上发 'error' 事件（EADDRINUSE / EACCES / EADDRNOTAVAIL）。
// 修复前这里既没注册 'error' 监听、调用点也没有 .catch()：端口被占用时 Node 把这个事件当
// 未捕获异常抛出，进程裸栈退出——运维只看到一屏栈帧，不知道是端口问题、也不知道该退让还是重试。
// （PORT=99999 这类非法值走的是另一条路：listen() 同步抛 RangeError，在 executor 里变成
// rejected promise，同样因为没人 catch 而以 unhandled rejection 退出。）
function describeListenError(error, port, host) {
  const hints = {
    EADDRINUSE: `端口 ${port} 已被占用：换一个 PORT，或先停掉占用它的进程`,
    EACCES: `没有权限监听 ${host}:${port}：1024 以下端口需要管理员/root 权限`,
    EADDRNOTAVAIL: `本机没有地址 ${host}：HOST 要用已存在的网卡地址，或直接用 0.0.0.0`,
    ERR_SOCKET_BAD_PORT: `端口 ${port} 不是 0–65535 的整数（0 表示让系统随机分配）`,
  };
  const hint = hints[error.code];
  return hint ? `${error.message}（${hint}）` : error.message;
}

function startServer(options: any = {}) {
  const port = options.port ?? PORT;
  const host = options.host ?? HOST;

  // 源码部署下前端产物 `web/public/app.js` 不入库（理由见 scripts/build-runtime-assets.ts 顶部），
  // 缺了或比 `app.ts` 旧就在这里补一次：clone 完直接起服务也是完整界面，不会白屏。
  // 单文件版走内存资产、exe 所在目录常常只读，因此不碰文件系统；
  // 只读挂载的部署或不允许服务进程写源码目录的场合，设 `TUTTI_AUTO_BUILD=0` 关掉。
  if (!packaged.PACKAGED) {
    try {
      const rebuilt = require("../scripts/build-runtime-assets.ts").ensureRuntimeAssets();
      if (rebuilt.length) {
        console.log(`[前端产物] 已按源码重新生成：${rebuilt.join("、")}`);
      }
    } catch (error) {
      console.warn(
        `[前端产物] 自动生成失败，界面脚本可能 404（跑一次 npm run build 即可）：${error.message}`,
      );
    }
    // 关着自动构建（或构建失败）时也要说清楚，否则现场只看到「首页能开、样式脚本 404」，
    // 症状和旧包一模一样，容易往打包环节去查。
    if (!fs.existsSync(path.join(__dirname, "public", "app.js"))) {
      console.warn(
        "[前端产物] web/public/app.js 不存在，界面会缺脚本与样式：跑 npm run build 补齐。",
      );
    }
  }

  // 三道时限设在实例上而不是只写默认值：取值理由见文件上方注释。
  // headersTimeout 兜一层「必须大于 keepAliveTimeout」——两个 env 被写反时，
  // Node 会在两次请求之间拆连接，客户端只看到随机的 ECONNRESET，这种问题在线上极难归因。
  server.requestTimeout = REQUEST_TIMEOUT_MS;
  server.keepAliveTimeout = KEEP_ALIVE_TIMEOUT_MS;
  server.headersTimeout = Math.max(HEADERS_TIMEOUT_MS, KEEP_ALIVE_TIMEOUT_MS + 10_000);

  return new Promise<any>((resolve, reject) => {
    // 两个一次性监听器都要在每条退出路径上成对摘掉：
    //   · 'error'：listen 异步失败（端口被占/无权限/地址不存在）时 Node 只发事件，
    //     没有监听器就会当成未捕获异常把进程崩掉（修复前的裸栈）；
    //   · 'listening'：非法端口时 listen() 是**先挂好 'listening' 再校验参数**、
    //     然后同步抛错的。这一支不摘掉它，下一次成功绑定会把这个残留回调触发一次
    //     （实测：ReferenceError: Cannot access 'listener' before initialization，进程直接崩）。
    // server 是模块级单例，测试会在同一进程里 start/stop 多次，常驻监听器还会越积越多。
    const onError = (error) => {
      server.removeListener("listening", onListening);
      reject(error);
    };
    const onListening = () => {
      server.removeListener("error", onError);
      // resolve server 本身：net.Server.listen() 返回的就是 this，不再借用局部变量，
      // 免得回调早于赋值完成时踩到 TDZ。
      resolve(server);
    };

    server.once("error", onError);
    server.once("listening", onListening);
    try {
      // 用 ?? 而非 ||：显式传 0 要表示"让系统分配临时端口"，不能被当成 falsy 落回默认 3000，
      // 否则并发测试只能"先探一个空闲端口、关掉、再抢占"，端口会在关与抢之间被别人占用（EADDRINUSE）。
      server.listen(port, host);
    } catch (error) {
      server.removeListener("error", onError);
      server.removeListener("listening", onListening);
      reject(error);
    }
  });
}

// 启动 + 打日志这一整段抽成函数：直接 `node web/server.ts` 和单文件入口（web/sea-entry.ts
// 的 `tutti serve`）都要跑它。留在 require.main 分支里写死的话，exe 只能自己抄一遍，
// 以后加一条启动自检就会两处不同步。
function boot(options: any = {}) {
  return startServer(options).then((listener) => {
    console.log(`刷题助手网页版已启动: http://localhost:${listener.address().port}`);

    // 桌面窗口：默认只在「单文件二进制 + 终端里运行」时自动开（判定见 resolveOpenChoice；
    // CI / nohup / 容器里 stdout 是管道，不满足条件，所以不会在 runner 上弹出浏览器）。
    // 开不起来只多打一行提示，服务照常可用——这一层永远不许成为启动失败的原因。
    if (resolveOpenChoice(options)) {
      const opened = openLocalUi(loopbackUrl(options.host ?? HOST, listener.address().port));
      console.log(
        opened.ok
          ? `已打开应用窗口: ${opened.detail}（${
              opened.mode === "app"
                ? opened.isolated
                  ? "独立窗口，无地址栏，浏览器配置隔离"
                  : "独立窗口，无地址栏"
                : "系统默认浏览器"
            }）`
          : `没打开窗口：${opened.detail}。请用浏览器访问 http://localhost:${listener.address().port}`,
      );
    }

    console.log(
      `课程: ${banks.catalog.map((course) => `${course.id}(${course.questionTotal})`).join("  ")}`,
    );
    console.log("");
    logDeploymentDiagnostics(options);
    return listener;
  });
}

function reportBootFailure(error: any, options: any = {}) {
  const port = options.port ?? PORT;
  const host = options.host ?? HOST;
  console.error(`启动失败: ${describeListenError(error, port, host)}`);
  // 不用 exitCode 靠自然退出：监听失败时事件循环里可能还挂着别的东西（如未关闭的旧 socket），
  // 显式退出才能保证脚本/容器编排层一定拿到非 0。
  return process.exit(1);
}

if (require.main === module) {
  boot().catch(reportBootFailure);
}

module.exports = {
  boot,
  reportBootFailure,
  startServer,
  readJsonBody,
  deploymentWarnings,
  describeListenError,
  examApiError,
  readPackagedInfo,
};
