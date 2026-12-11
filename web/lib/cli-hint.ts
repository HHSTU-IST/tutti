const { RUNNING_AS_EXECUTABLE } = require("./packaged.ts");

// 日志与接口报错里让用户照着敲的命令，必须和用户实际拿到的形态一致：
// 单文件二进制里既没有 node，也没有 scripts/ 目录，写 `node scripts/manage-accounts.ts`
// 等于给出一条必然失败的指令。开发态保持原样，不影响现有文档与排障习惯。
const ACCOUNTS_CLI = RUNNING_AS_EXECUTABLE ? "tutti accounts" : "node scripts/manage-accounts.ts";

module.exports = { ACCOUNTS_CLI };
