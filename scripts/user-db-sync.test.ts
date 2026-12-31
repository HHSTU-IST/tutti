const test = require("node:test");
const assert = require("node:assert/strict");

const { createWriteQueue } = require("../services/write-queue.ts");

test("覆盖写排队：后一次等前一次落地，慢任务不会倒退数据", async () => {
  const enqueue = createWriteQueue();
  const stored = { total: 0 };
  const order: number[] = [];

  const first = enqueue(async () => {
    await new Promise((resolve) => setTimeout(resolve, 25));
    stored.total = 1;
    order.push(1);
  });
  const second = enqueue(async () => {
    stored.total = 2;
    order.push(2);
  });

  await Promise.all([first, second]);

  assert.deepEqual(order, [1, 2], "落盘顺序应与提交顺序一致");
  assert.equal(stored.total, 2, "最终结果应是最后一次写入的值");
});

test("覆盖写排队：一次失败不会掐断后续写入", async () => {
  const enqueue = createWriteQueue();
  const failed = enqueue(async () => {
    throw new Error("云开发超时");
  });
  const later = enqueue(async () => "ok");

  await assert.rejects(failed, /云开发超时/);
  assert.equal(await later, "ok");
});
