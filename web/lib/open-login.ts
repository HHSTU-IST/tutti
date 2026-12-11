// 免登录（开放模式）的判定。叶子模块，除一条告警外没有任何副作用。
//
// 为什么单文件版默认免登录：exe 是发给老师/学员在自己机器上双击用的，让对方先跑
// `accounts init`、再从一个只打印一次的终端里抄口令，操作成本远高于它换来的收益——
// 这台机器本来就只有他一个人能碰，而题库在他手里已经是明文（数据目录就在 exe 旁边）。
//
// 为什么源码部署不能跟着默认打开：那套通常挂在服务器上，端口被扫到就等于把全部付费
// 题目、以及「管理员改上传规则」的写权限白送给任何人。所以这条判定严格绑在运行形态上，
// 并且写错值一律收口到「保持登录」——宁可让人多敲一次 accounts init，也不能把线上敞开。
//
// 判定写成纯函数（env / 运行形态都可注入）：真实 exe 只在三平台 CI 里才有，
// 靠人工双击验证「什么情况下开放」是覆盖不住的，见 scripts/open-login.test.ts。
const { RUNNING_AS_EXECUTABLE } = require("./packaged.ts");

// 开放模式下给浏览器的本机会话用的用户名。它**不进账号表**（表里没有这个用户），
// 所以 applyLiveEntitlements 会原样返回会话快照，不会被「账号已删除」那条逻辑打掉。
const OPEN_USERNAME = "本机";

// 取值口径与仓库里其他开关（TUTTI_OPEN / TUTTI_COOKIE_SECURE）保持一致。
const TRUTHY = new Set(["1", "true", "yes", "on"]);
const FALSY = new Set(["0", "false", "no", "off", ""]);

function resolveOpenLogin(env: any = process.env, isExecutable: boolean = RUNNING_AS_EXECUTABLE) {
  const raw = env ? env.TUTTI_OPEN_LOGIN : undefined;
  if (raw === undefined || raw === null) return Boolean(isExecutable);

  const value = String(raw).trim().toLowerCase();
  if (TRUTHY.has(value)) return true;
  if (FALSY.has(value)) return false;

  // 未识别的值（`ture` 这类手误）按关闭处理：这一项打开的后果是「谁连上端口谁就是管理员」，
  // 猜错方向的代价不对等，所以不静默沿用默认判定，也不静默打开。
  console.warn(`未知的 TUTTI_OPEN_LOGIN=${raw}，已按「保持登录」处理（可选：1 / 0）。`);
  return false;
}

const OPEN_LOGIN = resolveOpenLogin();

module.exports = { OPEN_LOGIN, OPEN_USERNAME, resolveOpenLogin };
