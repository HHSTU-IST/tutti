#!/usr/bin/env node
const crypto = require("crypto");
const path = require("path");

const { RUNNING_AS_EXECUTABLE } = require("../web/lib/packaged.ts");
const { ACCOUNTS_CLI } = require("../web/lib/cli-hint.ts");

// 账号表的唯一真源是仓库根目录 data/accounts.json，网页服务（web/lib/auth.ts）直接读它，
// 改完重启服务即生效。这里显式指定路径，不依赖 auth.ts 的默认解析——
// 覆盖，导致用本脚本改的账号/密码静默丢失。这里强制锁定真源。
//
// 单文件二进制（tutti accounts …）里仓库目录不存在，口令哈希也不该打进 exe：
// 这时不改写环境变量，让本脚本与服务端各自落到 web/lib/auth.ts 的同一份默认值
// （运行数据目录下的 accounts.json），保证「exe 起的服」和「exe 管的账号」看的是同一个文件。
if (!RUNNING_AS_EXECUTABLE) {
  process.env.TUTTI_ACCOUNTS_PATH = path.join(__dirname, "../data/accounts.json");
}

const auth = require("../web/lib/auth.ts");

// 初始化时的账号种子。密码从环境变量取，取不到就现场随机生成并只打印一次——
// 这里曾经写死 admin2026 / demo2026，是上线必改项，现在源码里不再有可用口令。
const DEFAULT_ACCOUNT_SEEDS = [
  { username: "admin", role: "admin", courses: [], passwordEnv: "TUTTI_ADMIN_PASSWORD" },
  { username: "demo", role: "user", courses: ["py"], passwordEnv: "TUTTI_DEMO_PASSWORD" },
];

// 去掉易混淆字符（0/O、1/l/I），方便转抄。
const PASSWORD_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";

function randomPassword(length = 16) {
  const bytes = crypto.randomBytes(length);
  let out = "";
  for (let i = 0; i < length; i += 1) out += PASSWORD_ALPHABET[bytes[i] % PASSWORD_ALPHABET.length];
  return out;
}

// 用法文案里的命令名走 ACCOUNTS_CLI：开发态是 `node scripts/manage-accounts.ts`，
// 单文件二进制里是 `tutti accounts`。写死前者会让拿到 exe 的人照抄一条跑不通的命令。
function usage() {
  console.log(`账号管理（网页端刷题助手）

用法:
  ${ACCOUNTS_CLI} init
      首次初始化：若无账号则写入管理员 admin 与普通账号 demo。
      密码取 TUTTI_ADMIN_PASSWORD / TUTTI_DEMO_PASSWORD；未设置则随机生成并打印一次。

  ${ACCOUNTS_CLI} list
      列出全部账号（不输出密码）。

  ${ACCOUNTS_CLI} add <用户名> <密码> [--role admin|user] [--courses py,ml]
      新增账号。admin 自动解锁全部题库；user 需指定已购课程。

  ${ACCOUNTS_CLI} courses <用户名> <课程列表>
      设置已购课程，逗号分隔，例如 py,ml。留空表示全部收回。

  ${ACCOUNTS_CLI} passwd <用户名> <新密码|--random>
      修改密码；传 --random 或不传密码则随机生成一个强密码并打印一次。

  ${ACCOUNTS_CLI} remove <用户名>
      删除账号。

可选课程: ${auth.VALID_COURSE_IDS.join(", ")}
`);
}

// args 是本子命令自身的参数列表（不含 node/脚本名/子命令名），由 main() 切片传入。
// 不再回头读 process.argv：单文件入口转调时真正的命令行是 `tutti accounts add …`，
// 直接 indexOf 会把子命令名也算进去，`--role`/`--courses` 的位置随之错位。
function parseArg(args, flag, fallback = "") {
  const index = args.indexOf(flag);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
}

function parseCourses(raw) {
  return String(raw || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
    .filter((id) => {
      if (auth.VALID_COURSE_IDS.includes(id)) return true;
      console.warn(`忽略未知课程: ${id}`);
      return false;
    });
}

function createUser(username, password, role, courses) {
  const salt = auth.generateSalt();
  return {
    username,
    role,
    courses: role === "admin" ? [] : courses,
    salt,
    hash: auth.hashPassword(password, salt),
    createdAt: new Date().toISOString(),
  };
}

function save(users) {
  auth.writeAccounts({ version: 1, users });
}

// argv：整条命令行（含 node 与脚本名），位次与 process.argv 一致。
// 单文件二进制入口传的是自己重组过的数组，因为 exe 的 argv[1] 是 exe 自身路径而不是脚本名。
function main(argv = process.argv) {
  const [, , command, ...rest] = argv;
  const accounts = auth.readAccounts();

  if (!command || command === "help") {
    usage();
    return;
  }

  if (command === "init") {
    if (accounts.users.length) {
      console.log(`已有 ${accounts.users.length} 个账号，跳过初始化。`);
      return;
    }

    const seeds = DEFAULT_ACCOUNT_SEEDS.map((seed) => {
      const fromEnv = String(process.env[seed.passwordEnv] || "").trim();
      return Object.assign({}, seed, {
        password: fromEnv || randomPassword(),
        generated: !fromEnv,
      });
    });

    save(seeds.map((item) => createUser(item.username, item.password, item.role, item.courses)));
    console.log("已写入账号（密码只在本次输出，请立即记录）：");
    seeds.forEach((item) => {
      const scope = item.role === "admin" ? "全部题库（管理员）" : item.courses.join(", ") || "无";
      console.log(
        `  ${item.username} / ${item.password}  [${item.role}]  ${scope}${item.generated ? "" : "  （来自环境变量）"}`,
      );
    });
    console.log(
      "\n想自己指定密码，先设置 TUTTI_ADMIN_PASSWORD / TUTTI_DEMO_PASSWORD 再执行 init。",
    );
    return;
  }

  if (command === "list") {
    if (!accounts.users.length) {
      console.log("暂无账号，先执行 init 或 add。");
      return;
    }
    accounts.users.forEach((user) => {
      const scope = user.role === "admin" ? "全部题库" : (user.courses || []).join(", ") || "无";
      console.log(`  ${user.username.padEnd(12)} [${user.role.padEnd(5)}] ${scope}`);
    });
    return;
  }

  if (command === "add") {
    const [username, password] = rest;
    if (!username || !password) {
      usage();
      process.exitCode = 1;
      return;
    }
    if (auth.findUser(username)) {
      console.error(`账号已存在: ${username}`);
      process.exitCode = 1;
      return;
    }
    const role = parseArg(rest, "--role", "user") === "admin" ? "admin" : "user";
    const user = createUser(username, password, role, parseCourses(parseArg(rest, "--courses")));
    save(accounts.users.concat(user));
    console.log(
      `已添加 ${username} [${role}] ${role === "admin" ? "全部题库" : user.courses.join(", ") || "无"}`,
    );
    return;
  }

  if (command === "courses") {
    const [username, raw] = rest;
    // 必须在 main() 已读入的 accounts.users 里定位，才能保证修改被 save 落盘；
    // auth.findUser 会重新读文件返回游离对象，改它不会写回。
    const user =
      accounts.users.find((item) => item.username === String(username || "").trim()) || null;
    if (!user) {
      console.error(`账号不存在: ${username}`);
      process.exitCode = 1;
      return;
    }
    if (user.role === "admin") {
      console.log("管理员默认解锁全部题库，无需设置课程。");
      return;
    }
    user.courses = parseCourses(raw);
    user.updatedAt = new Date().toISOString();
    save(accounts.users);
    console.log(`${username} 已购课程: ${user.courses.join(", ") || "无"}`);
    return;
  }

  if (command === "passwd") {
    const [username, requested] = rest;
    // 必须在 main() 已读入的 accounts.users 里定位，才能保证修改被 save 落盘；
    // auth.findUser 会重新读文件返回游离对象，改它不会写回。
    const user =
      accounts.users.find((item) => item.username === String(username || "").trim()) || null;
    if (!user) {
      usage();
      process.exitCode = 1;
      return;
    }

    const generated = !requested || requested === "--random";
    const password = generated ? randomPassword() : requested;

    user.salt = auth.generateSalt();
    user.hash = auth.hashPassword(password, user.salt);
    user.updatedAt = new Date().toISOString();
    save(accounts.users);
    // 改密码必须让旧会话立刻失效：applyLiveEntitlements 只重算课程/角色，不校验凭据版本，
    // 不在这里吊销的话，泄露的 token 在 TTL（12h）内改完密码仍能用。
    const revoked = auth.revokeSessionsForUsernames([user.username]);
    console.log(
      generated
        ? `已更新 ${username} 的密码：${password}（只显示这一次，请立即记录）`
        : `已更新 ${username} 的密码。`,
    );
    if (revoked) console.log(`  已吊销该账号的 ${revoked} 个旧会话。`);
    return;
  }

  if (command === "remove") {
    const [username] = rest;
    if (!auth.findUser(username)) {
      console.error(`账号不存在: ${username}`);
      process.exitCode = 1;
      return;
    }
    save(accounts.users.filter((user) => user.username !== username));
    // 删号后 applyLiveEntitlements 取不到用户会原样返回旧会话快照，必须在这里主动吊销。
    const revoked = auth.revokeSessionsForUsernames([username]);
    console.log(`已删除 ${username}。`);
    if (revoked) console.log(`  已吊销该账号的 ${revoked} 个旧会话。`);
    return;
  }

  usage();
  process.exitCode = 1;
}

// 直接 `node scripts/manage-accounts.ts …` 时立即执行；被单文件入口
// （web/sea-entry.ts 的 `tutti accounts …`）require 时不自动跑，由入口分发完再调 main()。
// 少了这层守卫，打包后仅仅是 require 本模块就会顺带把子命令跑一遍、甚至改写账号表。
if (require.main === module) main();

module.exports = {
  DEFAULT_ACCOUNT_SEEDS,
  main,
  randomPassword,
};
