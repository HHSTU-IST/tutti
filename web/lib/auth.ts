const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const { catalog } = require("./banks.ts");
const { DATA_DIR } = require("./data-dir.ts");

const { createMtimeJsonCache } = require("./mtime-json-cache.ts");

const { RUNNING_AS_EXECUTABLE } = require("./packaged.ts");

// 账号表只有一份真源：仓库根目录 data/accounts.json（scripts/manage-accounts.ts 也改这一处）。
// 测试用 TUTTI_ACCOUNTS_PATH 指向临时文件，不读写真实账号表。
const REPO_ACCOUNTS = path.join(__dirname, "../../data/accounts.json");
// 单文件二进制里没有仓库 data/ 目录，账号表（含盐值与哈希，属于用户私密数据）也绝不能塞进 exe：
// 跟着运行数据目录走，和 manage-accounts 子命令解析到同一个路径，不会出现「改了但服务端读不到」。
const ACCOUNTS_PATH =
  process.env.TUTTI_ACCOUNTS_PATH ||
  (RUNNING_AS_EXECUTABLE ? path.join(DATA_DIR, "accounts.json") : REPO_ACCOUNTS);
const accountsCache = createMtimeJsonCache(() => ACCOUNTS_PATH, {
  fallbackWhenMissing: { version: 1, users: [] },
});
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const PBKDF2_ITERATIONS = 120000;
const SESSION_COOKIE = "sid";
const COOKIE_SECURE = !(
  process.env.TUTTI_COOKIE_SECURE === "0" ||
  String(process.env.TUTTI_COOKIE_SECURE).toLowerCase() === "false"
);

// 这两个口令曾经随 `data/accounts.json` 提交进仓库（03c6590 引入、2535eaf 删除，但 blob 仍在历史里，
// 且已被实测还原）。所以它们不再是「默认密码」，而是「公开泄露的密码」：任何账号命中都要拒绝登录，
// 只有本地演示可以显式放行（TUTTI_ALLOW_LEAKED_PASSWORDS=1）。新部署由 manage-accounts.ts 随机生成口令。
const LEAKED_PASSWORDS = ["admin2026", "demo2026"];
const ALLOW_LEAKED_PASSWORDS =
  process.env.TUTTI_ALLOW_LEAKED_PASSWORDS === "1" ||
  String(process.env.TUTTI_ALLOW_LEAKED_PASSWORDS || "").toLowerCase() === "true";

// 会话存储（TUTTI_SESSION_STORE）：
// - file（默认）：一个会话一个 JSON 文件，落在运行数据目录的 sessions/ 下。
//   进程重启不掉线；多实例共享同一 TUTTI_DATA_DIR 时共用会话，注销/掉权限立即生效。
// - memory：退回单进程内存，重启即全员掉线（旧行为）。
const SESSION_STORE = resolveSessionStore();
const SESSION_DIR = process.env.TUTTI_SESSION_DIR || path.join(DATA_DIR, "sessions");
// 会话 id 会被拼进文件名，所以读取前必须先卡格式，挡掉 ../../ 这类路径穿越。
const TOKEN_PATTERN = /^[a-f0-9]{32,128}$/;
const PURGE_INTERVAL_MS = 10 * 60 * 1000;

const memorySessions = new Map();
// 会话文件的 (mtimeMs,size)→session 多槽缓存。文件存储模式下 getSession 每请求都要读盘，
// 稳态下这里把 readFileSync + JSON.parse 降到一次 statSync；文件被本进程或别的实例改动时
// mtime/size 变化自动失效，写/删路径再做一次显式失效兜底。
// 与 accountsCache 的单槽不同，会话是多文件，必须按 token 分槽。
const sessionFileCache = new Map();
// 进行中的练习只存内存：正确答案不下发、也不落盘（落盘会把答案写进磁盘，扩大泄露面），
// 重启后重开即可。代价是它不跨进程/实例共享——多实例部署必须让组卷与判题落到同一实例
// （会话粘滞），否则中途会报「当前没有进行中的练习」。见 server.deploymentWarnings()。
const quizByToken = new Map();
let fileStoreDisabled = false;
let lastPurgeAt = 0;
const VALID_COURSE_IDS = catalog.map((course) => course.id);

function resolveSessionStore() {
  const raw = String(process.env.TUTTI_SESSION_STORE || "")
    .trim()
    .toLowerCase();
  if (!raw) return "file";
  if (raw === "file" || raw === "memory") return raw;
  console.warn(`未知的 TUTTI_SESSION_STORE=${raw}，已按 file 处理（可选：file / memory）。`);
  return "file";
}

function useFileStore() {
  return SESSION_STORE === "file" && !fileStoreDisabled;
}

function generateSalt() {
  return crypto.randomBytes(16).toString("hex");
}

function hashPassword(password, salt) {
  return crypto.pbkdf2Sync(String(password), salt, PBKDF2_ITERATIONS, 32, "sha256").toString("hex");
}

// 登录热路径专用的异步版：pbkdf2 迭代 12 万次是 CPU 密集操作，同步版会把整个事件循环
// 卡住几百毫秒——单条慢查询就能拖垮所有并发请求。异步版把它丢进 libuv 线程池。
// 同步版仍保留给启动自检（findUsersWithDefaultPassword 只在开机时跑一次，阻塞无所谓）。
function hashPasswordAsync(password, salt) {
  return new Promise((resolve, reject) => {
    crypto.pbkdf2(String(password), salt, PBKDF2_ITERATIONS, 32, "sha256", (error, derived) => {
      if (error) return reject(error);
      resolve(derived.toString("hex"));
    });
  });
}

// 账号表是给人手改的（单文件版没有管理界面，README 也让管理员直接编辑 accounts.json），
// 而一处 JSON 写歪的代价原本是「整个服务起不来」：users 缺失或不是数组时，开机自检
// findUsersWithDefaultPassword() 抛 TypeError；记录缺 salt/hash 时 pbkdf2 抛
// "The \"salt\" argument must be of type string…"。两者都在 boot 路径上，现场只看到
// 双击 exe 没反应。这里把形状收口：坏数据降级成「这个账号登不进来」，服务照常起。
function normalizeAccounts(record) {
  const users = Array.isArray(record && record.users) ? record.users : [];
  return {
    version: 1,
    users: users.filter(
      (user) =>
        user && typeof user === "object" && typeof user.username === "string" && user.username,
    ),
  };
}

function readAccounts() {
  return normalizeAccounts(accountsCache.read());
}

// 没有盐值与哈希的记录永远验不出正确口令；启动自检要跳过它，而不是跟着一起崩。
function hasCredentials(user) {
  return Boolean(user && user.salt && user.hash);
}

function writeAccounts(data) {
  // 单文件版的首次 init 会把账号表写进一个还不存在的目录（%LOCALAPPDATA%\tutti 或 exe 旁 data/），
  // 光 writeFileSync 会 ENOENT；先建目录再写，让「装好就能初始化账号」这条路径成立。
  fs.mkdirSync(path.dirname(ACCOUNTS_PATH), { recursive: true });
  fs.writeFileSync(ACCOUNTS_PATH, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  // 显式失效：mtimeMs 精度不够（某些容器 FS 上同秒覆写 + 相同字节数会漏检），
  // 靠 statSync 判定不保险；写完立刻丢缓存，下一次 read 必然走 parse 拿新内容。
  accountsCache.invalidate();
}

function findUser(username) {
  return (
    readAccounts().users.find((user) => user.username === String(username || "").trim()) || null
  );
}

function verifyPassword(user, password) {
  if (!hasCredentials(user)) return false;
  return matchesHash(hashPassword(password, user.salt), user.hash);
}

// verifyPassword 的异步对应物，登录热路径走它，避免 12 万次 pbkdf2 阻塞事件循环。
async function verifyPasswordAsync(user, password) {
  if (!hasCredentials(user)) return false;
  return matchesHash(await hashPasswordAsync(password, user.salt), user.hash);
}

function matchesHash(actualHex, expectedHex) {
  const actual = Buffer.from(String(actualHex), "hex");
  const expected = Buffer.from(String(expectedHex), "hex");
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

// 管理员解锁全部题库；普通用户只能用账号上登记的课程。
// 服务端始终以这道判定为准，前端即使改 JS 也拿不到未授权课程的题目。
function resolveEntitlements(user) {
  if (user.role === "admin") return VALID_COURSE_IDS.slice();
  return (user.courses || []).filter((id) => VALID_COURSE_IDS.includes(id));
}

function publicUser(user) {
  const unlocked = resolveEntitlements(user);
  return {
    username: user.username,
    role: user.role,
    unlocked,
    isAdmin: user.role === "admin",
  };
}

// 某个账号的口令是否命中公开泄露的那几个值。
function isLeakedPassword(user) {
  return LEAKED_PASSWORDS.some((candidate) => verifyPassword(user, candidate));
}

// 登录热路径的异步版：逐个候选口令串行做异步 pbkdf2，不在事件循环里同步算。
async function isLeakedPasswordAsync(user) {
  for (const candidate of LEAKED_PASSWORDS) {
    if (await verifyPasswordAsync(user, candidate)) return true;
  }
  return false;
}

// 上线自检：检出仍在用泄露口令的账号（不限用户名，只要口令命中就算）。
function findUsersWithDefaultPassword() {
  return readAccounts()
    .users.filter((user) => isLeakedPassword(user))
    .map((user) => user.username);
}

// 结构写坏的记录：缺 salt/hash 就永远验不出正确口令。开机时点名报出来，
// 免得管理员以为「密码没错却登不上」是服务端故障。
function findBrokenAccounts() {
  return readAccounts()
    .users.filter((user) => !hasCredentials(user))
    .map((user) => user.username);
}

// 吊销这些账号已有的会话：文件存储逐个删文件，内存存储逐个 delete。
function revokeSessionsForUsernames(usernames) {
  const targets = new Set(usernames.map((name) => String(name || "").trim()));
  if (!targets.size) return 0;

  let revoked = 0;

  memorySessions.forEach((session, token) => {
    if (!targets.has(session.username)) return;
    memorySessions.delete(token);
    quizByToken.delete(token);
    revoked += 1;
  });

  if (!useFileStore()) return revoked;

  let names;
  try {
    names = fs.readdirSync(SESSION_DIR);
  } catch (error) {
    // 这里必须出声：调用方是「改密/删号顺手吊销会话」，读不到目录就意味着旧会话可能仍然有效。
    // 静默返回会让管理员以为轮换已经生效，而跨实例的会话要靠过期清理才会失效。
    console.warn(
      `[会话] 吊销会话时读不到会话目录 ${SESSION_DIR}，可能仍有旧会话有效：${error.message}`,
    );
    return revoked;
  }

  names
    .filter((name) => name.endsWith(".json"))
    .forEach((name) => {
      const file = path.join(SESSION_DIR, name);
      try {
        const record = JSON.parse(fs.readFileSync(file, "utf8"));
        if (!record || !targets.has(String(record.username || ""))) return;
        fs.rmSync(file, { force: true });
        quizByToken.delete(path.basename(name, ".json"));
        revoked += 1;
      } catch {
        // 读不出来的会话文件交给过期清理，不在这里猜。
      }
    });

  return revoked;
}

function isValidToken(token) {
  return TOKEN_PATTERN.test(String(token || ""));
}

function sessionFilePath(token) {
  return path.join(SESSION_DIR, `${token}.json`);
}

function toSession(token, record) {
  return {
    token,
    username: String(record.username || ""),
    role: String(record.role || "user"),
    unlocked: Array.isArray(record.unlocked) ? record.unlocked.slice() : [],
    isAdmin: Boolean(record.isAdmin),
    expiresAt: Number(record.expiresAt),
  };
}

// 落盘时只留权限与有效期；进行中的练习留在内存里。
function toRecord(session) {
  return {
    username: session.username,
    role: session.role,
    unlocked: session.unlocked,
    isAdmin: session.isAdmin,
    expiresAt: session.expiresAt,
  };
}

function readSessionFile(token) {
  const file = sessionFilePath(token);

  let stat;
  try {
    stat = fs.statSync(file);
  } catch (error) {
    sessionFileCache.delete(token);
    if (error.code !== "ENOENT") console.warn(`会话文件读取失败，按未登录处理：${error.message}`);
    return null;
  }

  const key = `${stat.mtimeMs}|${stat.size}`;
  const cached = sessionFileCache.get(token);
  if (cached && cached.key === key) return cached.session;

  try {
    const record = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!record || Number(record.expiresAt) <= Date.now()) {
      fs.rmSync(file, { force: true });
      sessionFileCache.delete(token);
      return null;
    }
    const session = toSession(token, record);
    sessionFileCache.set(token, { key, session });
    return session;
  } catch (error) {
    sessionFileCache.delete(token);
    if (error.code !== "ENOENT") console.warn(`会话文件读取失败，按未登录处理：${error.message}`);
    return null;
  }
}

// 每个会话一个文件、写完改名落盘：不会和其他实例（或本实例的并发请求）抢同一个文件。
function writeSessionFile(session) {
  if (!useFileStore()) return;

  try {
    fs.mkdirSync(SESSION_DIR, { recursive: true });
    const file = sessionFilePath(session.token);
    const tmpPath = `${file}.${process.pid}.tmp`;
    try {
      fs.writeFileSync(tmpPath, `${JSON.stringify(toRecord(session))}\n`, "utf8");
      fs.renameSync(tmpPath, file);
    } finally {
      // 改名失败（磁盘满、目标被占）时 .tmp 会留在目录里，而过期清理只扫 *.json，
      // 不顺手删掉就成了永远没人管的孤儿文件。改名成功后这里自然是空操作。
      fs.rmSync(tmpPath, { force: true });
    }
    sessionFileCache.delete(session.token);
  } catch (error) {
    if (!fileStoreDisabled) {
      fileStoreDisabled = true;
      console.warn(`会话文件写入失败，本次运行降级为进程内存会话（重启会掉线）：${error.message}`);
    }
  }
}

function removeSessionFile(token) {
  if (!useFileStore() || !isValidToken(token)) return;

  sessionFileCache.delete(token);
  try {
    fs.rmSync(sessionFilePath(token), { force: true });
  } catch {
    // 文件删不掉不影响本进程把会话视为失效。
  }
}

// 过期会话文件由任意实例顺手清理，节流到每 10 分钟扫一次目录。
function purgeExpiredSessionFiles(now) {
  if (!useFileStore() || now - lastPurgeAt < PURGE_INTERVAL_MS) return;
  lastPurgeAt = now;

  let names;
  try {
    names = fs.readdirSync(SESSION_DIR);
  } catch {
    return;
  }

  names
    .filter((name) => name.endsWith(".json"))
    .forEach((name) => {
      const file = path.join(SESSION_DIR, name);
      try {
        const record = JSON.parse(fs.readFileSync(file, "utf8"));
        if (!record || Number(record.expiresAt) > now) return;
      } catch {
        // 坏文件一并清掉。
      }
      sessionFileCache.delete(name.slice(0, -5));
      fs.rmSync(file, { force: true });
    });
}

function createSession(user) {
  clearExpiredSessions();
  pruneQuizzes();

  const token = crypto.randomBytes(24).toString("hex");
  const session = {
    token,
    username: user.username,
    role: user.role,
    unlocked: resolveEntitlements(user),
    isAdmin: user.role === "admin",
    expiresAt: Date.now() + SESSION_TTL_MS,
  };

  if (useFileStore()) writeSessionFile(session);
  else memorySessions.set(token, session);

  return token;
}

function getSession(token) {
  if (!isValidToken(token)) return null;

  // 文件存储每个请求都核对文件；无论哪种存储，都再按实时账号表重算一次权限（见下）。
  if (useFileStore()) return applyLiveEntitlements(readSessionFile(token));

  const session = memorySessions.get(token);
  if (!session) return null;

  if (Number(session.expiresAt) <= Date.now()) {
    destroySession(token);
    return null;
  }

  return applyLiveEntitlements(session);
}

// 会话里的权限是登录那一刻的快照。账号被改课/改角色后，只要账号还在表里，就按实时表重算，
// 收课、升降权当场生效，不用等用户重新登录。账号已被删除时这里取不到（findUser 返回 null），
// 就原样返回快照——删号的即时失效不靠这里，而是 manage-accounts 直接吊销该用户的会话文件；
// 这一分支同时兼容测试里用合成账号（表里没有）建出来的会话。
function applyLiveEntitlements(session) {
  if (!session) return null;

  const user = findUser(session.username);
  if (!user) return session;

  const unlocked = resolveEntitlements(user);
  const isAdmin = user.role === "admin";
  if (
    user.role === session.role &&
    isAdmin === session.isAdmin &&
    sameCourseIds(unlocked, session.unlocked)
  ) {
    return session;
  }

  return Object.assign({}, session, { role: user.role, isAdmin, unlocked });
}

function sameCourseIds(a, b) {
  return Array.isArray(b) && a.length === b.length && a.every((id, index) => id === b[index]);
}

function destroySession(token) {
  if (!isValidToken(token)) return false;

  quizByToken.delete(token);
  if (!useFileStore()) return memorySessions.delete(token);

  const existed = fs.existsSync(sessionFilePath(token));
  removeSessionFile(token);
  return existed;
}

function clearExpiredSessions() {
  const now = Date.now();

  memorySessions.forEach((session, token) => {
    if (Number(session.expiresAt) <= now) {
      memorySessions.delete(token);
      quizByToken.delete(token);
    }
  });

  purgeExpiredSessionFiles(now);
}

// 进行中的练习按会话 id 存内存：重启后重新组卷即可，不落盘。
function setSessionQuiz(token, quiz) {
  if (!isValidToken(token)) return;

  if (quiz) quizByToken.set(token, quiz);
  else quizByToken.delete(token);
}

function getSessionQuiz(token) {
  return (token && quizByToken.get(token)) || null;
}

// 会话已在别处注销时，内存里那份练习留着只会占内存。
function pruneQuizzes() {
  quizByToken.forEach((quiz, token) => {
    if (!getSession(token)) quizByToken.delete(token);
  });
}

function sessionStoreInfo() {
  return {
    configured: SESSION_STORE,
    store: useFileStore() ? "file" : "memory",
    degraded: fileStoreDisabled,
    dir: SESSION_DIR,
    dataDir: DATA_DIR,
    ttlMs: SESSION_TTL_MS,
  };
}

function parseCookies(header) {
  const cookies = {};
  String(header || "")
    .split(";")
    .forEach((part) => {
      const index = part.indexOf("=");
      if (index === -1) return;
      // 畸形百分号编码（如 Cookie: sid=%ZZ）会让 decodeURIComponent 抛 URIError，
      // 经 currentSession 冒泡到 handleApi 后整站接口 400，用户不清 Cookie 就进不去。
      // 解码失败就原样保留，交给后续 token 格式校验当作未登录处理。
      const raw = part.slice(index + 1).trim();
      try {
        cookies[part.slice(0, index).trim()] = decodeURIComponent(raw);
      } catch {
        cookies[part.slice(0, index).trim()] = raw;
      }
    });
  return cookies;
}

function sessionCookie(token, maxAgeSeconds) {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${COOKIE_SECURE ? "; Secure" : ""}`;
}

function expiredCookie() {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${COOKIE_SECURE ? "; Secure" : ""}`;
}

module.exports = {
  ACCOUNTS_PATH,
  ALLOW_LEAKED_PASSWORDS,
  LEAKED_PASSWORDS,
  SESSION_COOKIE,
  SESSION_DIR,
  SESSION_STORE,
  SESSION_TTL_MS,
  VALID_COURSE_IDS,
  createSession,
  destroySession,
  expiredCookie,
  findUser,
  findUsersWithDefaultPassword,
  findBrokenAccounts,
  generateSalt,
  getSession,
  getSessionQuiz,
  hashPassword,
  hashPasswordAsync,
  isLeakedPassword,
  isLeakedPasswordAsync,
  parseCookies,
  publicUser,
  readAccounts,
  revokeSessionsForUsernames,
  sessionCookie,
  sessionStoreInfo,
  setSessionQuiz,
  verifyPassword,
  verifyPasswordAsync,
  writeAccounts,
};
