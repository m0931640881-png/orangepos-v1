import { describe, expect, it } from "vitest";
import { createAsyncTaskQueue } from "../lib/pos/async-task-queue";

describe("本機資料庫序列化寫入", () => {
  it("同時提交的寫入會依序執行，不會重疊交易", async () => {
    const enqueue = createAsyncTaskQueue();
    let activeWrites = 0;
    let maximumConcurrentWrites = 0;
    const completed: number[] = [];

    const write = (id: number) => enqueue(async () => {
      activeWrites += 1;
      maximumConcurrentWrites = Math.max(maximumConcurrentWrites, activeWrites);
      await Promise.resolve();
      completed.push(id);
      activeWrites -= 1;
      return id;
    });

    await expect(Promise.all([write(1), write(2), write(3)])).resolves.toEqual([1, 2, 3]);
    expect(maximumConcurrentWrites).toBe(1);
    expect(completed).toEqual([1, 2, 3]);
  });

  it("單次寫入失敗不會阻塞後續保存", async () => {
    const enqueue = createAsyncTaskQueue();
    let nextWriteRan = false;
    const failedWrite = enqueue(async () => { throw new Error("transaction failed"); });
    const nextWrite = enqueue(async () => {
      nextWriteRan = true;
      return "saved";
    });

    await expect(failedWrite).rejects.toThrow("transaction failed");
    await expect(nextWrite).resolves.toBe("saved");
    expect(nextWriteRan).toBe(true);
  });
});
