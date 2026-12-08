import { describe, expect, it } from "vitest";
import {
  buildHandoverBackupEmailBody,
  formatHandoverBackupSubject,
  planHandoverEmailDelivery,
} from "../lib/pos/handover-backup-email-content";
import type { HandoverReport } from "../lib/pos/revenue";
import type { ShiftSettlementReport } from "../lib/pos/shift-report-formatter";

describe("handover backup email delivery", () => {
  it("prefers the mail composer and safely falls back to system share", () => {
    expect(planHandoverEmailDelivery(true, true)).toBe("composer");
    expect(planHandoverEmailDelivery(false, true)).toBe("share");
    expect(planHandoverEmailDelivery(false, false)).toBe("unavailable");
  });

  it("formats the subject with store, handover date and shift number", () => {
    const recordedAt = new Date(2026, 11, 8, 18, 5).toISOString();
    expect(formatHandoverBackupSubject("橘點小館", recordedAt, "SH-20261208-01"))
      .toBe("【橘點小館】2026/12/08 交接班結算報表 - SH-20261208-01");
  });

  it("includes attendance details in the message body", () => {
    const report = {
      periodLabel: "2026 年 12 月 08 日",
      qrSalesAmount: 100,
      posSalesAmount: 200,
      salesAmount: 300,
      reversalAmount: 0,
      itemReturnAmount: 0,
      netRevenue: 300,
      events: [],
    } as unknown as HandoverReport;
    const shift: ShiftSettlementReport = {
      storeName: "橘點小館",
      shiftNumber: "SH-20261208-01",
      handoverStaff: "王店長",
      shiftStart: "12/08 09:00",
      shiftEnd: "12/08 18:00",
      transactionCount: 2,
      salesTotal: 300,
      netRevenue: 300,
      paymentMethods: [],
      orderSources: [],
    };
    const body = buildHandoverBackupEmailBody(report, shift, [
      { employeeId: "e1", employeeName: "王小明", clockIn: "09:00", clockOut: "18:00", workDate: "2026-12-08" },
    ]);
    expect(body).toContain("[ 當班人員出勤紀錄 ]");
    expect(body).toContain("王小明　09:00 ~ 18:00");
  });
});
