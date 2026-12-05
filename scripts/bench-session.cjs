// 可复现基准：测量 getSession 在文件存储模式下的吞吐。
// 用法：node /tmp/bench-session.cjs
const fs = require("fs");
const os = require("os");
const path = require("path");

const root = "D:/GitHub/tutti";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tutti-bench-"));
const accountsPath = path.join(tmp, "accounts.json");
const sessionDir = path.join(tmp, "sessions");
const user = { username: "bench", role: "user", courses: ["py", "al", "ml", "cv"], salt: "x", hash: "y" };
fs.writeFileSync(accountsPath, JSON.stringify({ version: 1, users: [user] }));

process.env.TUTTI_ACCOUNTS_PATH = accountsPath;
process.env.TUTTI_SESSION_DIR = sessionDir;
process.env.TUTTI_SESSION_STORE = "file";
process.env.TUTTI_COOKIE_SECURE = "0";

const auth = require(path.join(root, "web/lib/auth.cjs"));

const N = 240;   // 并发会话数
const ITER = 20; // 每个会话读取轮数
const tokens = [];
for (let i = 0; i < N; i++) {
  tokens.push(auth.createSession({ username: user.username, role: user.role, courses: user.courses }));
}

// 预热
for (let i = 0; i < N; i++) auth.getSession(tokens[i]);

const samples = [];
for (let round = 0; round < 3; round++) {
  const start = process.hrtime.bigint();
  for (let r = 0; r < ITER; r++) {
    for (let i = 0; i < N; i++) auth.getSession(tokens[i]);
  }
  const ns = Number(process.hrtime.bigint() - start);
  samples.push(ns);
  console.log(`round${round + 1}: ${(ns / 1e6).toFixed(1)}ms for ${N * ITER} calls = ${(N * ITER / (ns / 1e9)).toFixed(0)} ops/s`);
}
samples.sort((a, b) => a - b);
console.log(`median: ${(samples[1] / 1e6).toFixed(1)}ms = ${(N * ITER / (samples[1] / 1e9)).toFixed(0)} ops/s`);

fs.rmSync(tmp, { recursive: true, force: true });
