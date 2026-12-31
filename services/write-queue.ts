/**
 * 把「读整份记录 → 覆盖写回」串行化。
 *
 * 云数据库没有事务：连续两次作答会同时读到旧 profile，再各自覆盖写回；慢的那次后落地
 * 就会把快的那次的统计抹掉。所有覆盖写排成一条链，后一次等前一次结束再读，数据不倒退。
 */
export function createWriteQueue() {
  let pending: Promise<unknown> = Promise.resolve();

  return function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = pending.then(task, task);
    // 上一次失败不能掐断队列；失败仍由调用方自己收到。
    pending = result.catch(() => {});
    return result;
  };
}

export const enqueueCloudWrite = createWriteQueue();
