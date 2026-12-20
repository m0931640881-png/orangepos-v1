import { describe, expect, it } from "vitest";
import { summarizeHandoverPayments } from "../lib/pos/handover-payment-totals";
import type { Order } from "../lib/pos/types";

function order(overrides: Partial<Order>): Pick<Order, "id" | "payments" | "received" | "change"> {
  return {
    id: "order-default",
    payments: [],
    received: 0,
    change: 0,
    ...overrides,
  };
}

describe("交接班付款方式淨額彙總", () => {
  it("現金付款扣除找零後以折後應收淨額入帳", () => {
    const result = summarizeHandoverPayments([
      order({ payments: [{ method: "現金", amount: 1_000 }], received: 1_000, change: 995 }),
      order({ payments: [{ method: "現金", amount: 500 }], received: 500, change: 0 }),
    ]);

    expect(result).toEqual([{ name: "現金", count: 2, amount: 505 }]);
  });

  it("混合付款只從現金扣找零，付款方式加總等於訂單淨額", () => {
    const result = summarizeHandoverPayments([
      order({
        payments: [
          { method: "現金", amount: 550 },
          { method: "LINE Pay", amount: 500 },
          { method: "街口支付", amount: 100 },
        ],
        received: 1_150,
        change: 50,
      }),
    ]);

    expect(result).toEqual([
      { name: "現金", count: 1, amount: 500 },
      { name: "LINE Pay", count: 1, amount: 500 },
      { name: "街口支付", count: 1, amount: 100 },
    ]);
    expect(result.reduce((sum, payment) => sum + payment.amount, 0)).toBe(1_100);
  });

  it("舊資料付款拆分與 received 不一致時仍以 received 減 change 對齊", () => {
    const result = summarizeHandoverPayments([
      order({ payments: [{ method: "全支付", amount: 1_000 }], received: 980, change: 0 }),
    ]);

    expect(result).toEqual([{ name: "全支付", count: 1, amount: 980 }]);
  });

  it("依淨額映射排除完全反結帳訂單並從現金先扣除部分退貨", () => {
    const result = summarizeHandoverPayments([
      order({ id: "active", payments: [{ method: "現金", amount: 600 }], received: 600, change: 0 }),
      order({ id: "reversed", payments: [{ method: "LINE Pay", amount: 500 }], received: 500, change: 0 }),
    ], new Map([["active", 420], ["reversed", 0]]));

    expect(result).toEqual([{ name: "現金", count: 1, amount: 420 }]);
  });
});
