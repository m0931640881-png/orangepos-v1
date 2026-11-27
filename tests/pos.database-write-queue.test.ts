import { describe, expect, it } from "vitest";
import { createAsyncTaskQueue, createKeyedAsyncTaskQueue, createKeyedSingleFlight, createSingleFlight } from "../lib/pos/async-task-queue";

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

  it("相同藍牙掃描操作重複觸發時共用同一個 Promise，失敗後可重試", async () => {
    const run = createSingleFlight<string[]>();
    let starts = 0;
    const search = () => run(async () => {
      starts += 1;
      throw new Error("scan failed");
    });
    const first = search();
    const duplicate = search();

    expect(duplicate).toBe(first);
    await expect(first).rejects.toThrow("scan failed");
    await expect(search()).rejects.toThrow("scan failed");
    expect(starts).toBe(2);
  });

  it("single-flight 藍牙流程不依賴舊 Android runtime 可能缺少的 Promise.finally", async () => {
    const single = createSingleFlight<string>();
    const keyed = createKeyedSingleFlight<string, string>();
    const originalFinally = Object.getOwnPropertyDescriptor(Promise.prototype, "finally");
    let singleResult!: Promise<string>;
    let keyedResult!: Promise<string>;
    try {
      Object.defineProperty(Promise.prototype, "finally", { configurable: true, writable: true, value: undefined });
      singleResult = single(async () => "scan-ok");
      keyedResult = keyed("printer-A", async () => "connect-ok");
    } finally {
      if (originalFinally) Object.defineProperty(Promise.prototype, "finally", originalFinally);
      else Reflect.deleteProperty(Promise.prototype, "finally");
    }

    await expect(singleResult).resolves.toBe("scan-ok");
    await expect(keyedResult).resolves.toBe("connect-ok");
  });

  it("同一台網路印表機的併發探測合併，不同設備可獨立進行", async () => {
    const run = createKeyedSingleFlight<string, string>();
    let starts = 0;
    let resolveFirst!: (value: string) => void;
    const first = run("192.168.1.50:9100", () => {
      starts += 1;
      return new Promise<string>((resolve) => { resolveFirst = resolve; });
    });
    const duplicate = run("192.168.1.50:9100", async () => {
      starts += 1;
      return "duplicate";
    });
    const otherDevice = run("192.168.1.51:9100", async () => {
      starts += 1;
      return "other";
    });

    expect(duplicate).toBe(first);
    await expect(otherDevice).resolves.toBe("other");
    expect(starts).toBe(2);
    resolveFirst("reachable");
    await expect(first).resolves.toBe("reachable");
  });

  it("同一實體印表機的列印工作依序傳送，失敗不會堵塞佇列", async () => {
    const enqueue = createKeyedAsyncTaskQueue<string>();
    const order: string[] = [];
    let releaseFirst!: () => void;
    const first = enqueue("bluetooth:AA:BB", async () => {
      order.push("first-start");
      await new Promise<void>((resolve) => { releaseFirst = resolve; });
      order.push("first-end");
      throw new Error("write failed");
    });
    const second = enqueue("bluetooth:AA:BB", async () => {
      order.push("second");
      return "done";
    });

    await Promise.resolve();
    expect(order).toEqual(["first-start"]);
    releaseFirst();
    await expect(first).rejects.toThrow("write failed");
    await expect(second).resolves.toBe("done");
    expect(order).toEqual(["first-start", "first-end", "second"]);
  });
});
