import type { CsvCell } from "./usb-csv";
import type { HandoverAttendanceDetail } from "./handover-attendance";
import type { HandoverReport } from "./revenue";

function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

type DailyTotals = {
  salesCount: number;
  discountTotal: number;
  posSales: number;
  qrSales: number;
  reversalAmount: number;
  returnAmount: number;
  soldQuantity: number;
  netRevenue: number;
  handoverCount: number;
};

export type DailyRevenueCsvOptions = {
  attendanceDetails?: HandoverAttendanceDetail[];
  includeTransactionDetails?: boolean;
};

export function buildDailyRevenueCsvRows(report: HandoverReport, options?: DailyRevenueCsvOptions): CsvCell[][] {
  const byDate = new Map<string, DailyTotals>();
  const ensureDate = (date: string) => {
    const existing = byDate.get(date);
    if (existing) return existing;
    const created: DailyTotals = { salesCount: 0, discountTotal: 0, posSales: 0, qrSales: 0, reversalAmount: 0, returnAmount: 0, soldQuantity: 0, netRevenue: 0, handoverCount: 0 };
    byDate.set(date, created);
    return created;
  };

  for (const event of report.events) {
    const timestamp = new Date(event.occurredAt);
    if (!Number.isFinite(timestamp.getTime())) continue;
    const totals = ensureDate(localDateKey(timestamp));
    totals.netRevenue += event.amount;
    if (event.kind === "銷售") {
      totals.salesCount += 1;
      totals.discountTotal += event.discountAmount ?? 0;
      totals.soldQuantity += event.quantity;
      if (event.source === "qr") totals.qrSales += event.amount;
      else totals.posSales += event.amount;
    } else if (event.kind === "反結帳") {
      totals.reversalAmount += Math.abs(event.amount);
    } else {
      totals.returnAmount += Math.abs(event.amount);
    }
  }
  for (const record of report.handoverRecords) {
    const timestamp = new Date(record.recordedAt);
    if (Number.isFinite(timestamp.getTime())) ensureDate(localDateKey(timestamp)).handoverCount += 1;
  }

  const start = new Date(report.startAt);
  const end = new Date(report.endAt);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) {
    throw new Error("報表日期區間無效，無法匯出每日營收 CSV。");
  }
  const rows: CsvCell[][] = [["日期", "已結帳交易筆數", "前台銷售金額", "掃碼銷售金額", "銷售總額", "折扣與折讓", "反結帳金額", "退貨金額", "商品銷售數", "交班次數", "淨營收"]];
  const cursor = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  while (cursor < end) {
    const key = localDateKey(cursor);
    const totals = byDate.get(key) ?? { salesCount: 0, discountTotal: 0, posSales: 0, qrSales: 0, reversalAmount: 0, returnAmount: 0, soldQuantity: 0, netRevenue: 0, handoverCount: 0 };
    const posSales = Math.round(totals.posSales * 100) / 100;
    const qrSales = Math.round(totals.qrSales * 100) / 100;
    rows.push([
      key,
      totals.salesCount,
      posSales,
      qrSales,
      Math.round((posSales + qrSales) * 100) / 100,
      Math.round(totals.discountTotal * 100) / 100,
      Math.round(totals.reversalAmount * 100) / 100,
      Math.round(totals.returnAmount * 100) / 100,
      totals.soldQuantity,
      totals.handoverCount,
      Math.round(totals.netRevenue * 100) / 100,
    ]);
    cursor.setDate(cursor.getDate() + 1);
  }
  if (options) {
    rows.push([], ["當班人員出勤紀錄"], ["日期", "員工姓名", "上班時間", "下班時間"]);
    for (const attendance of options.attendanceDetails ?? []) {
      rows.push([attendance.workDate ?? localDateKey(start), attendance.employeeName, attendance.clockIn, attendance.clockOut]);
    }
    if (!options.attendanceDetails?.length) rows.push([localDateKey(start), "本期無打卡紀錄", "", ""]);
  }

  if (options?.includeTransactionDetails) {
    rows.push([], ["逐筆交易明細"], ["日期", "時間", "交易類型", "訂單編號", "來源", "品項／事件內容", "數量", "整單折扣", "折後金額"]);
    const orderedEvents = [...report.events].sort((left, right) => Date.parse(left.occurredAt) - Date.parse(right.occurredAt));
    for (const event of orderedEvents) {
      const timestamp = new Date(event.occurredAt);
      if (!Number.isFinite(timestamp.getTime())) continue;
      rows.push([
        localDateKey(timestamp),
        `${String(timestamp.getHours()).padStart(2, "0")}:${String(timestamp.getMinutes()).padStart(2, "0")}`,
        event.kind,
        event.orderNumber,
        event.source === "qr" ? "桌邊掃碼" : "現場點餐",
        event.description,
        event.quantity,
        Math.round((event.discountAmount ?? 0) * 100) / 100,
        Math.round(event.amount * 100) / 100,
      ]);
    }
    if (!orderedEvents.length) rows.push([localDateKey(start), "", "本期無交易事件", "", "", "", 0, 0, 0]);
  }
  return rows;
}
