import { describe, expect, it } from "vitest";
import { buildDailyReportSyncPayload, getTaipeiDateKey, getTaipeiDayBounds } from "../lib/pos/daily-report-sync-schema";
import type { Order } from "../lib/pos/types";

function makeOrder(overrides: Partial<Order> & Pick<Order, "id" | "number" | "createdAt">): Order {
  const { id, number, createdAt, ...rest } = overrides;
  return {
    id,
    number,
    createdAt,
    mode: "外帶",
    lines: [{ id: "line-1", productId: "bowl", name: "牛肉丼飯", unitPrice: 180, quantity: 1, choices: [] }],
    subtotal: 180,
    payments: [{ method: "現金", amount: 180 }],
    received: 180,
    change: 0,
    note: "",
    ...rest,
  };
}

const reportDate = new Date("2026-12-21T04:00:00.000Z");

describe("共享資料夾日結日報匯出資料", () => {
  it("以台北日曆日產生 YYYY-MM-DD 與 UTC+8 半開查詢區間", () => {
    expect(getTaipeiDateKey(reportDate)).toBe("2026-12-21");
    const bounds = getTaipeiDayBounds(reportDate);
    expect(bounds.start.toISOString()).toBe("2026-12-20T16:00:00.000Z");
    expect(bounds.end.toISOString()).toBe("2026-12-21T16:00:00.000Z");
  });

  it("彙總有效訂單、來源與商品，忽略未結帳／已反結帳訂單", () => {
    const dineIn = makeOrder({
      id: "dine-in", number: "D001", createdAt: "2026-12-20T16:10:00.000Z",
      mode: "內用", subtotal: 200,
      lines: [{ id: "line-1", productId: "bowl", name: "牛肉丼飯", unitPrice: 180, quantity: 1, choices: [] }],
    });
    const takeout = makeOrder({
      id: "takeout", number: "T001", createdAt: "2026-12-21T02:00:00.000Z",
      mode: "外帶", sourceType: "takeout", subtotal: 100,
      lines: [{ id: "line-2", productId: "tea", name: "冬瓜茶", unitPrice: 50, quantity: 2, choices: [] }],
    });
    const remote = makeOrder({
      id: "remote", number: "R001", createdAt: "2026-12-21T03:00:00.000Z",
      mode: "外帶", sourceType: "remote", remoteOrderId: "helper-1", source: "qr", subtotal: 80,
      lines: [{ id: "line-3", productId: "tea", name: "冬瓜茶", unitPrice: 40, quantity: 2, choices: [] }],
    });
    const reversed = makeOrder({
      id: "reversed", number: "X001", createdAt: "2026-12-21T03:10:00.000Z",
      subtotal: 60, status: "已反結帳",
      statusHistory: [
        { status: "已結帳", changedAt: "2026-12-21T03:10:00.000Z" },
        { status: "已反結帳", changedAt: "2026-12-21T03:20:00.000Z" },
      ],
    });
    const pending = makeOrder({ id: "pending", number: "P001", createdAt: "2026-12-21T03:30:00.000Z", status: "待接單", subtotal: 999 });
    const yesterday = makeOrder({ id: "yesterday", number: "Y001", createdAt: "2026-12-20T15:59:59.000Z", subtotal: 500 });

    const result = buildDailyReportSyncPayload([dineIn, takeout, remote, reversed, pending, yesterday], reportDate, 1234);
    expect(result).toMatchObject({ sourceMode: "dual_pos", date: "2026-12-21", totalAmount: 380, orderCount: 3, updatedAt: 1234 });
    expect(result.bySource).toEqual({
      "內用": { orderCount: 1, amount: 200 },
      "外帶": { orderCount: 1, amount: 100 },
      "遠端預約": { orderCount: 1, amount: 80 },
    });
    expect(result.items).toEqual({ "冬瓜茶": { qty: 4, amount: 180 }, "牛肉丼飯": { qty: 1, amount: 180 } });
    expect(result.invoiceSummary).toEqual({ issuedCount: 0, issuedAmount: 0, voidCount: 0, voidAmount: 0, numberRange: "" });
  });

  it("按台北日期記錄開立與作廢發票事件，且只輸出五個白名單欄位", () => {
    const issuedAndVoided = makeOrder({
      id: "invoice-order", number: "I001", createdAt: "2026-12-20T16:20:00.000Z",
      subtotal: 250,
      einvoice: {
        provider: "ecpay", environment: "production", issueStatus: "issued",
        invoiceNumber: "AB12345601", issuedAt: "2026-12-21 01:50:00",
        voidStatus: "voided", voidedAt: "2026-12-21T02:03:04.000Z",
      },
    });
    const priorSaleVoidedToday = makeOrder({
      id: "prior-void", number: "I002", createdAt: "2026-12-19T05:00:00.000Z", subtotal: 90,
      einvoice: {
        provider: "amego", environment: "production", issueStatus: "issued",
        invoiceNumber: "AB12345600", issuedAt: "2026-12-20T03:00:00.000Z",
        voidStatus: "voided", voidedAt: "2026-12-21T03:04:05.000Z",
      },
    });
    const result = buildDailyReportSyncPayload([issuedAndVoided, priorSaleVoidedToday], reportDate, 4321);

    expect(result.invoiceSummary).toEqual({
      issuedCount: 1,
      issuedAmount: 250,
      voidCount: 2,
      voidAmount: 340,
      numberRange: "AB-12345601 ~ AB-12345601",
    });
    expect(result.invoiceRecords).toEqual([
      { time: "01:50:00", orderNo: "I001", invoiceNo: "AB-12345601", amount: 250, status: "issued" },
      { time: "10:03:04", orderNo: "I001", invoiceNo: "AB-12345601", amount: 250, status: "void" },
      { time: "11:04:05", orderNo: "I002", invoiceNo: "AB-12345600", amount: 90, status: "void" },
    ]);
    expect(result.invoiceRecords.every((record) => Object.keys(record).sort().join(",") === "amount,invoiceNo,orderNo,status,time")).toBe(true);
    expect(JSON.stringify(result)).not.toContain("apiKey");
    expect(JSON.stringify(result)).not.toContain("secret");
  });
});
