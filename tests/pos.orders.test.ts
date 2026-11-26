import { describe, expect, it } from "vitest";
import { getOrderStatus, ORDER_FILTERS, transitionSettledOrder } from "../lib/pos/orders";
import type { Order } from "../lib/pos/types";

const settledAt = "2026-11-26T00:00:00.000Z";

function makeOrder(overrides: Partial<Order> = {}): Order {
  return {
    id: "order-1",
    number: "T001",
    createdAt: settledAt,
    mode: "外帶",
    pickupNumber: "001",
    lines: [],
    subtotal: 100,
    payments: [{ method: "現金", amount: 100 }],
    received: 100,
    change: 0,
    note: "",
    ...overrides,
  };
}

describe("local sales document status", () => {
  it("exposes all six requested filters", () => {
    expect(ORDER_FILTERS).toEqual(["全部", "待接單", "已接單", "已結帳", "已反結帳", "已退貨"]);
  });

  it("treats legacy orders without a status as settled", () => {
    expect(getOrderStatus(makeOrder())).toBe("已結帳");
  });

  it("records a reverse-settlement event without altering payments or order data", () => {
    const order = makeOrder();
    const reversed = transitionSettledOrder(order, "已反結帳", "2026-11-26T00:01:00.000Z");
    expect(reversed.status).toBe("已反結帳");
    expect(reversed.statusHistory).toEqual([
      { status: "已結帳", changedAt: settledAt },
      { status: "已反結帳", changedAt: "2026-11-26T00:01:00.000Z" },
    ]);
    expect(reversed.payments).toEqual(order.payments);
    expect(reversed.lines).toEqual(order.lines);
    expect(order.status).toBeUndefined();
  });

  it("records a full return and appends to existing status history", () => {
    const order = makeOrder({ status: "已結帳", statusHistory: [{ status: "已結帳", changedAt: settledAt }] });
    const returned = transitionSettledOrder(order, "已退貨", "2026-11-26T00:02:00.000Z");
    expect(returned.status).toBe("已退貨");
    expect(returned.statusHistory).toHaveLength(2);
    expect(returned.payments).toEqual(order.payments);
  });

  it("does not allow reversing or returning a closed order twice", () => {
    expect(() => transitionSettledOrder(makeOrder({ status: "已退貨" }), "已反結帳")).toThrow("只有已結帳的單據");
    expect(() => transitionSettledOrder(makeOrder({ status: "已反結帳" }), "已退貨")).toThrow("只有已結帳的單據");
  });
});
