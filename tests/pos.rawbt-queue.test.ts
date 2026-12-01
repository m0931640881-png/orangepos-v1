import { beforeEach, describe, expect, it, vi } from "vitest";

const memory = vi.hoisted(() => new Map<string, string>());
vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: async (key: string) => memory.get(key) ?? null,
    setItem: async (key: string, value: string) => { memory.set(key, value); },
  },
}));
import { enqueueReceipt, getPendingReceipts, retryReceipt } from "../lib/pos/rawbt-queue";

const noWait = async () => undefined;
beforeEach(() => memory.clear());

describe("persistent RawBT receipt queue", () => {
  it("deduplicates an order so repeated taps do not create duplicate queue rows", async () => {
    await enqueueReceipt("order-1", "receipt text");
    const queue = await enqueueReceipt("order-1", "receipt text");
    expect(queue).toHaveLength(1);
    expect(queue[0].orderId).toBe("order-1");
  });

  it("retries three times then preserves the receipt and last actionable error", async () => {
    const sender = vi.fn(async () => { throw new Error("RawBT unavailable"); });
    await enqueueReceipt("order-2", "receipt text");
    const result = await retryReceipt("order-2", sender, noWait);
    expect(sender).toHaveBeenCalledTimes(3);
    expect(result.delivered).toBe(false);
    expect(result.queue).toHaveLength(1);
    expect(result.queue[0].attempts).toBe(3);
    expect(result.queue[0].lastError).toBe("RawBT unavailable");
    expect(await getPendingReceipts()).toHaveLength(1);
  });

  it("removes the queue item only when RawBT accepts the URI call", async () => {
    const sender = vi.fn(async () => ({ message: "Handed to RawBT" }));
    await enqueueReceipt("order-3", "receipt text");
    const result = await retryReceipt("order-3", sender, noWait);
    expect(result.delivered).toBe(true);
    expect(result.queue).toHaveLength(0);
    expect(await getPendingReceipts()).toHaveLength(0);
  });
});
