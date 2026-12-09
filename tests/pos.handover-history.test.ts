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
  it("產生最近 14 天的本地日期鍵，今天在最前", () => {
    const dates = getRecentHandoverDateKeys(new Date(2026, 11, 9, 12, 0, 0));
    expect(dates).toHaveLength(14);
    expect(dates[0]).toBe("2026-12-09");
    expect(dates[13]).toBe("2026-11-26");
    expect(localDateKey("2026-12-09T02:00:00.000Z")).toBe("2026-12-09");
  });

  it("只保留最近 14 個本地日曆日內的交班紀錄並按時間排序", () => {
    const records: HandoverRecord[] = [
      { id: "old", recordedAt: "2026-11-25T12:00:00.000Z", reportPeriod: "day", reportLabel: "11/25" },
      { id: "latest", recordedAt: "2026-12-09T10:00:00.000Z", reportPeriod: "day", reportLabel: "12/09" },
      { id: "first", recordedAt: "2026-11-26T00:00:00.000Z", reportPeriod: "day", reportLabel: "11/26" },
    ];
    expect(pruneRecentHandoverRecords(records, new Date("2026-12-09T12:00:00.000Z")).map((record) => record.id)).toEqual(["first", "latest"]);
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
});
