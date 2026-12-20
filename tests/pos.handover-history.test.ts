import { describe, expect, it } from "vitest";
import { buildHandoverProductSales, getRecentHandoverDateKeys, localDateKey, pruneRecentHandoverRecords } from "../lib/pos/handover-history";
import type { Category, HandoverRecord, Order, Product } from "../lib/pos/types";

const order: Order = {
  id: "order-1",
  number: "001",
  createdAt: "2026-12-09T02:00:00.000Z",
  mode: "外帶",
  lines: [
    { id: "line-1", productId: "drink", name: "紅茶", unitPrice: 30, quantity: 2, choices: [] },
    { id: "line-2", productId: "gift", name: "豆花", unitPrice: 0, quantity: 1, choices: [], gifted: true },
    { id: "line-3", productId: "unassigned", name: "茶葉蛋", unitPrice: 15, quantity: 1, choices: [] },
  ],
  subtotal: 75,
  payments: [{ method: "現金", amount: 75 }],
  received: 75,
  change: 0,
  note: "",
};

const categories: Category[] = [
  { id: "cat-late", name: "飲品", color: "#000", sort: 20 },
  { id: "cat-early", name: "豆品", color: "#000", sort: 10 },
];
const products: Product[] = [
  { id: "drink", name: "紅茶", subtitle: "", price: 30, categoryId: "cat-late", groupIds: [], active: true },
  { id: "gift", name: "豆花", subtitle: "", price: 20, categoryId: "cat-early", groupIds: [], active: true },
];

describe("交班歷史與商品快照", () => {
  it("產生最近 30 天的本地日期鍵，今天在最前且涵蓋 30 個日曆日", () => {
    const dates = getRecentHandoverDateKeys(new Date(2026, 11, 9, 12, 0, 0));
    expect(dates).toHaveLength(30);
    expect(dates[0]).toBe("2026-12-09");
    expect(dates[29]).toBe("2026-11-10");
    expect(localDateKey("2026-12-09T02:00:00.000Z")).toBe("2026-12-09");
  });

  it("保留最近 30 個本地日曆日的含首日紀錄，排除更早與未來資料", () => {
    const now = new Date(2026, 11, 9, 12, 0, 0);
    const records: HandoverRecord[] = [
      { id: "old", recordedAt: new Date(2026, 10, 9, 23, 59, 59).toISOString(), reportPeriod: "day", reportLabel: "11/09" },
      { id: "latest", recordedAt: new Date(2026, 11, 9, 10, 0, 0).toISOString(), reportPeriod: "day", reportLabel: "12/09" },
      { id: "first", recordedAt: new Date(2026, 10, 10, 0, 0, 0).toISOString(), reportPeriod: "day", reportLabel: "11/10" },
      { id: "future", recordedAt: new Date(2026, 11, 9, 12, 0, 1).toISOString(), reportPeriod: "day", reportLabel: "12/09" },
    ];
    expect(pruneRecentHandoverRecords(records, now).map((record) => record.id)).toEqual(["first", "latest"]);
  });

  it("依分類 sort 遞增分組，未分類置末並保存贈送標記及數量", () => {
    const sales = buildHandoverProductSales([order], new Set(["order-1"]), categories, products);
    expect(sales.map((sale) => sale.categoryName ?? "其他")).toEqual(["豆品", "飲品", "其他"]);
    expect(sales[0]).toMatchObject({ productId: "gift", productName: "豆花", quantity: 1, gifted: true });
    expect(sales[1]).toMatchObject({ productId: "drink", productName: "紅茶", quantity: 2, categorySort: 20 });
    expect(sales[2]).toMatchObject({ productName: "茶葉蛋", quantity: 1 });
    expect(sales[2].categoryId).toBeUndefined();
    expect(sales.reduce((sum, sale) => sum + sale.quantity, 0)).toBe(4);
  });

  it("分類商品統計扣除退貨並不保留零數量列或反結帳訂單", () => {
    const sales = buildHandoverProductSales([order], new Set([order.id]), categories, products, {
      returnedQuantitiesByLine: new Map([
        [JSON.stringify([order.id, "line-1"]), 1],
        [JSON.stringify([order.id, "line-2"]), 1],
        [JSON.stringify([order.id, "line-3"]), 1],
      ]),
    });
    expect(sales).toEqual([
      expect.objectContaining({ productId: "drink", productName: "紅茶", quantity: 1 }),
    ]);
    expect(buildHandoverProductSales([order], new Set([order.id]), categories, products, {
      excludedOrderIds: new Set([order.id]),
    })).toEqual([]);
  });
});
