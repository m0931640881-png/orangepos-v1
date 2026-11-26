import { describe, expect, it } from "vitest";
import { getOrderStatus, ORDER_FILTERS, remainingReturnQuantity, returnedQuantity, returnOrderLine, transitionSettledOrder } from "../lib/pos/orders";
import type { CartLine, Order } from "../lib/pos/types";

const settledAt = "2026-11-26T00:00:00.000Z";

function makeLine(id: string, quantity: number): CartLine {
  return { id, productId: `product-${id}`, name: `商品 ${id}`, unitPrice: 100, quantity, choices: [] };
}

function makeOrder(overrides: Partial<Order> = {}): Order {
  return {
    id: "order-1",
    number: "T001",
    createdAt: settledAt,
    mode: "外帶",
    pickupNumber: "001",
    lines: [makeLine("line-1", 1), makeLine("line-2", 2)],
    subtotal: 300,
    payments: [{ method: "現金", amount: 300 }],
    received: 300,
    change: 0,
    note: "",
    ...overrides,
  };
}

describe("local sales document status and item returns", () => {
  it("exposes all six requested filters", () => {
    expect(ORDER_FILTERS).toEqual(["全部", "待接單", "已接單", "已結帳", "已反結帳", "已退貨"]);
  });

  it("treats legacy orders without a status as settled", () => {
    expect(getOrderStatus(makeOrder())).toBe("已結帳");
  });

  it("records reverse settlement without altering payments or order data", () => {
    const order = makeOrder();
    const reversed = transitionSettledOrder(order, "2026-11-26T00:01:00.000Z");
    expect(reversed.status).toBe("已反結帳");
    expect(reversed.statusHistory).toEqual([
      { status: "已結帳", changedAt: settledAt },
      { status: "已反結帳", changedAt: "2026-11-26T00:01:00.000Z" },
    ]);
    expect(reversed.payments).toEqual(order.payments);
    expect(reversed.lines).toEqual(order.lines);
  });

  it("returns only the selected line and keeps the order settled while other items remain", () => {
    const order = makeOrder();
    const updated = returnOrderLine(order, "line-1", "2026-11-26T00:02:00.000Z");
    expect(updated.status).toBeUndefined();
    expect(updated.itemReturns).toEqual([{ lineId: "line-1", quantity: 1, returnedAt: "2026-11-26T00:02:00.000Z" }]);
    expect(remainingReturnQuantity(updated, "line-1")).toBe(0);
    expect(remainingReturnQuantity(updated, "line-2")).toBe(2);
    expect(updated.lines).toEqual(order.lines);
    expect(updated.payments).toEqual(order.payments);
  });

  it("marks the order returned only after all line quantities have been returned", () => {
    const firstReturn = returnOrderLine(makeOrder(), "line-1", "2026-11-26T00:02:00.000Z");
    const fullyReturned = returnOrderLine(firstReturn, "line-2", "2026-11-26T00:03:00.000Z");
    expect(returnedQuantity(fullyReturned, "line-2")).toBe(2);
    expect(getOrderStatus(fullyReturned)).toBe("已退貨");
    expect(fullyReturned.statusHistory?.at(-1)).toEqual({ status: "已退貨", changedAt: "2026-11-26T00:03:00.000Z" });
    expect(fullyReturned.payments).toEqual(firstReturn.payments);
  });

  it("does not allow returning a line twice or returning a reversed order", () => {
    const updated = returnOrderLine(makeOrder(), "line-1", "2026-11-26T00:02:00.000Z");
    expect(() => returnOrderLine(updated, "line-1")).toThrow("此品項已全數退回");
    expect(() => returnOrderLine(makeOrder({ status: "已反結帳" }), "line-2")).toThrow("只有已結帳的單據");
  });
});
