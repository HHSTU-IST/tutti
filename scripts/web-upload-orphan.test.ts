const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

// 索引锁超时时，文件绝不能先落盘变成无主文件。env 必须在 require 之前落位：
// upload-rules.ts 在加载时就固化了 UPLOADS_DIR 与 LOCK_ACQUIRE_TIMEOUT_MS。
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "tutti-orphan-"));
const uploadsDir = path.join(tempDir, "uploads");
fs.mkdirSync(uploadsDir, { recursive: true });

process.env.TUTTI_DATA_DIR = tempDir;
process.env.TUTTI_UPLOADS_DIR = uploadsDir;
process.env.TUTTI_RULES_PATH = path.join(tempDir, "upload-rules.json");
process.env.TUTTI_INDEX_LOCK_TIMEOUT_MS = "50";

const uploadRules = require("../web/lib/upload-rules.ts");

test.after(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

test("索引锁超时不留下孤儿文件或 .tmp 临时文件", async () => {
  const lockPath = path.join(uploadsDir, "index.json.lock");
  fs.writeFileSync(lockPath, String(process.pid)); // 新鲜锁：不会被当成陈旧锁接管
  const before = fs.readdirSync(uploadsDir).sort();

  await assert.rejects(
    uploadRules.saveUpload({
      courseId: "py",
      username: "stu-local",
      fileName: "2023010101_A_py.pdf",
      sizeBytes: 3,
      content: Buffer.from("xyz"),
    }),
    (error: any) => error.status === 503 && /占用/.test(error.message),
  );

  assert.deepEqual(fs.readdirSync(uploadsDir).sort(), before, "目录里应只剩预置的锁文件");
  assert.equal(fs.existsSync(path.join(uploadsDir, "index.json")), false, "索引不应被写入");
});
