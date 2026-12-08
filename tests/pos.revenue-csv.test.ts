import { describe, expect, it } from "vitest";
import { buildDailyRevenueCsvRows } from "../lib/pos/revenue-csv";
import { encodeCsv } from "../lib/pos/usb-csv";
import type { HandoverReport } from "../lib/pos/revenue";

const report: HandoverReport = {
  period: "month",
  periodLabel: "2026 年 12 月",
  startAt: "2026-12-01T00:00:00.000Z",
  endAt: "2026-12-04T00:00:00.000Z",
  qrSalesAmount: 50,
  posSalesAmount: 100,
  salesAmount: 150,
  discountTotal: 0,
  settledOrderCount: 2,
  productQuantity: 3,
  reversalAmount: 20,
  reversalCount: 1,
  itemReturnAmount: 10,
  netRevenue: 120,
  handoverCount: 1,
  handoverRecords: [{ id: "h1", recordedAt: "2026-12-01T12:00:00.000Z", reportPeriod: "day", reportLabel: "12/01" }],
  events: [
    { occurredAt: "2026-12-01T08:00:00.000Z", kind: "銷售", orderId: "o1", orderNumber: "001", source: "pos", description: "品項", quantity: 2, amount: 100 },
    { occurredAt: "2026-12-01T09:00:00.000Z", kind: "品項退貨", orderId: "o1", orderNumber: "001", source: "pos", description: "退貨", quantity: 1, amount: -10 },
    { occurredAt: "2026-12-02T08:00:00.000Z", kind: "銷售", orderId: "o2", orderNumber: "002", source: "qr", description: "品項", quantity: 1, amount: 50 },
    { occurredAt: "2026-12-02T10:00:00.000Z", kind: "反結帳", orderId: "o2", orderNumber: "002", source: "qr", description: "作廢", quantity: 0, amount: -20 },
  ],
  productSales: [],
};

describe("daily revenue CSV rows", () => {
  it("aggregates source sales, reversal, return, quantity and handovers by local date", () => {
    const rows = buildDailyRevenueCsvRows(report);
    expect(rows).toHaveLength(4);
    expect(rows[1]).toEqual(["2026-12-01", 1, 100, 0, 100, 0, 0, 10, 2, 1, 90]);
    expect(rows[2]).toEqual(["2026-12-02", 1, 0, 50, 50, 0, 20, 0, 1, 0, 30]);
  });

  it("includes each date in range even when it has no events", () => {
    const rows = buildDailyRevenueCsvRows(report);
    expect(rows[3]).toEqual(["2026-12-03", 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  });

  it("includes handover attendance details alongside same-day transactions", () => {
    const rows = buildDailyRevenueCsvRows(report, {
      attendanceDetails: [{ employeeId: "e1", employeeName: "王小明", clockIn: "09:00", clockOut: "18:00", workDate: "2026-12-01" }],
      includeTransactionDetails: true,
    });
    expect(rows).toContainEqual(["2026-12-01", "王小明", "09:00", "18:00"]);
    expect(rows).toContainEqual(["2026-12-01", "08:00", "銷售", "001", "現場點餐", "品項", 2, 0, 100]);
  });

  it("encodes exported CSV with a UTF-8 BOM", () => {
    expect(encodeCsv([["日期", "員工姓名"], ["2026-12-01", "王小明"]])).toMatch(/^\uFEFF日期,員工姓名/);
  });

  it("rejects an invalid period range", () => {
    expect(() => buildDailyRevenueCsvRows({ ...report, startAt: "invalid" })).toThrow("報表日期區間無效");
  });
});
