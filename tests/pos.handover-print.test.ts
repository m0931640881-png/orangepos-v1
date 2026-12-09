import { describe, expect, it, vi } from "vitest";
import { sendHandoverReportPair } from "../lib/pos/handover-print";

describe("交班雙聯列印派送", () => {
  it("先送帳務聯，再等待 350ms，最後送商品統計聯", async () => {
    const calls: string[] = [];
    const send = vi.fn(async (payload: Uint8Array) => {
      calls.push(payload[0] === 1 ? "accounts" : "products");
      return { bytesWritten: payload.length };
    });
    const wait = vi.fn(async (milliseconds: number) => { calls.push(`wait-${milliseconds}`); });
    const result = await sendHandoverReportPair(send, new Uint8Array([1]), new Uint8Array([2]), wait);
    expect(calls).toEqual(["accounts", "wait-350", "products"]);
    expect(wait).toHaveBeenCalledTimes(1);
    expect(wait).toHaveBeenCalledWith(350);
    expect(result.account.bytesWritten).toBe(1);
    expect(result.products.bytesWritten).toBe(1);
  });

  it("第二聯失敗時回報帳務聯已送出，並不重送第一聯", async () => {
    const send = vi.fn(async (payload: Uint8Array) => {
      if (payload[0] === 2) throw new Error("連線中斷");
      return { bytesWritten: payload.length };
    });
    await expect(sendHandoverReportPair(send, new Uint8Array([1]), new Uint8Array([2]), async () => undefined)).rejects.toThrow("帳務聯已送出，但商品統計聯送印失敗：連線中斷");
    expect(send).toHaveBeenCalledTimes(2);
  });
});
