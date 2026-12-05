import { describe, expect, it } from "vitest";
import {
  buildPeerDailyCsv,
  buildPeerDailyReport,
  formatPeerPaymentMethod,
  formatPeerPaymentStatus,
  type PeerOrder,
} from "../lib/pos/peer-ordering-report";

const makeOrder = (overrides: Partial<PeerOrder> = {}): PeerOrder => ({
  id: "order-1",
  number: "P001",
  createdAt: "2026-07-14T10:00:00.000Z",
  mode: "外帶",
  status: "已結帳",
  p2pPayment: { method: "cash", status: "paid" },
  lines: [],
  subtotal: 100,
  note: "",
  ...overrides,
});

const line = (
  productId: string,
  name: string,
  quantity: number,
  unitPrice: number,
  choices: PeerOrder["lines"][number]["choices"] = [],
): PeerOrder["lines"][number] => ({
  id: `${productId}-${quantity}-${unitPrice}`,
  productId,
  name,
  unitPrice,
  quantity,
  choices,
});

function localDateString(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

describe("peer-ordering daily report", () => {
  it("uses local calendar dates at the midnight boundary", () => {
    const midnight = new Date(2026, 6, 14, 0, 0, 0, 0);
    const beforeMidnight = new Date(midnight.getTime() - 1);
    const date = localDateString(midnight);
    const orders = [
      makeOrder({ id: "before", number: "BEFORE", createdAt: beforeMidnight.toISOString() }),
      makeOrder({ id: "at-midnight", number: "AT", createdAt: midnight.toISOString() }),
    ];

    expect(buildPeerDailyReport(orders, date).paidOrderCount).toBe(1);
    expect(buildPeerDailyCsv(orders, date)).toContain("AT");
    expect(buildPeerDailyCsv(orders, date)).not.toContain("BEFORE");
  });

  it("counts paid totals by method, pending totals by status, and excludes void or non-P2P orders", () => {
    const orders = [
      makeOrder({ id: "cash", subtotal: 100, p2pPayment: { method: "cash", status: "paid" } }),
      makeOrder({ id: "bank", subtotal: 200, p2pPayment: { method: "bank-transfer", status: "paid" } }),
      makeOrder({ id: "line", subtotal: 300, p2pPayment: { method: "line-pay", status: "paid" } }),
      makeOrder({ id: "collect", subtotal: 40, p2pPayment: { method: "cash", status: "awaiting-collection" } }),
      makeOrder({ id: "verify", subtotal: 50, p2pPayment: { method: "bank-transfer", status: "awaiting-verification" } }),
      makeOrder({ id: "reversed", subtotal: 900, status: "已反結帳", p2pPayment: { method: "cash", status: "paid" } }),
      makeOrder({ id: "returned", subtotal: 800, status: "已退貨", p2pPayment: { method: "line-pay", status: "awaiting-verification" } }),
      makeOrder({ id: "not-p2p", subtotal: 700, p2pPayment: undefined }),
      makeOrder({ id: "other-day", createdAt: "2026-07-15T00:00:00.000Z", subtotal: 600 }),
    ];
    const report = buildPeerDailyReport(orders, "2026-07-14");

    expect(report.paidOrderCount).toBe(3);
    expect(report.paidTotalAmount).toBe(600);
    expect(report.paidAmountByMethod).toEqual({ cash: 100, bankTransfer: 200, linePay: 300 });
    expect(report.pending).toEqual({
      awaitingCollection: { orderCount: 1, totalAmount: 40 },
      awaitingVerification: { orderCount: 1, totalAmount: 50 },
    });
  });

  it("ranks paid products by quantity, then amount, then product name", () => {
    const orders = [
      makeOrder({ lines: [line("b", "Beta", 3, 10), line("a", "Alpha", 3, 10), line("c", "Charlie", 2, 20)] }),
      makeOrder({ id: "second", lines: [line("c", "Charlie", 1, 20)] }),
      makeOrder({ id: "pending", p2pPayment: { method: "cash", status: "awaiting-collection" }, lines: [line("x", "不列入", 20, 99)] }),
    ];

    expect(buildPeerDailyReport(orders, "2026-07-14").topProducts).toEqual([
      { productId: "c", productName: "Charlie", quantity: 3, totalAmount: 60 },
      { productId: "a", productName: "Alpha", quantity: 3, totalAmount: 30 },
      { productId: "b", productName: "Beta", quantity: 3, totalAmount: 30 },
    ]);
  });
});

describe("peer-ordering daily CSV", () => {
  it("starts with a UTF-8 BOM and exports P2P paid and pending rows in ascending time order", () => {
    const orders = [
      makeOrder({ id: "later", number: "P002", createdAt: "2026-07-14T11:00:00.000Z", p2pPayment: { method: "line-pay", status: "awaiting-verification", linePayNote: "請確認" } }),
      makeOrder({ id: "earlier", number: "P001", createdAt: "2026-07-14T09:00:00.000Z", p2pPayment: { method: "bank-transfer", status: "paid", transferLastFive: "12345" } }),
      makeOrder({ id: "void", number: "PVOID", status: "已退貨" }),
    ];
    const csv = buildPeerDailyCsv(orders, "2026-07-14");

    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv.indexOf("P001")).toBeLessThan(csv.indexOf("P002"));
    expect(csv).toContain("銀行轉帳,已付款,12345,");
    expect(csv).toContain("LINE Pay,待核帳,,請確認");
    expect(csv).not.toContain("PVOID");
  });

  it("quotes and escapes commas, quotes, and line breaks and includes item specs and quantities", () => {
    const order = makeOrder({
      number: 'P,"007',
      customerName: '王, "小明"\n先生',
      phoneNumber: "09,12",
      pickupTime: "12:30\n後",
      p2pPayment: { method: "cash", status: "paid", linePayNote: '備註,"需核對"\n下一行' },
      lines: [line("tea", "奶茶,大杯", 2, 55, [
        { groupId: "sweet", groupName: "甜度,選擇", optionId: "half", optionName: '半糖 "少冰"', unitPrice: 0, quantity: 1 },
      ])],
    });
    const csv = buildPeerDailyCsv([order], "2026-07-14");
    const row = csv.slice(csv.indexOf("\r\n") + 2);

    expect(row).toContain('"P,""007"');
    expect(row).toContain('"王, ""小明""\n先生"');
    expect(row).toContain('"奶茶,大杯 x2（甜度,選擇：半糖 ""少冰""）"');
    expect(row).toContain('"備註,""需核對""\n下一行"');
    expect(row.endsWith(",100")).toBe(true);
  });

  it("provides Chinese payment method and reconciliation-status labels", () => {
    expect(formatPeerPaymentMethod("cash")).toBe("現金");
    expect(formatPeerPaymentMethod("bank-transfer")).toBe("銀行轉帳");
    expect(formatPeerPaymentMethod("line-pay")).toBe("LINE Pay");
    expect(formatPeerPaymentStatus("awaiting-collection")).toBe("待收款");
    expect(formatPeerPaymentStatus("awaiting-verification")).toBe("待核帳");
    expect(formatPeerPaymentStatus("paid")).toBe("已付款");
  });
});
