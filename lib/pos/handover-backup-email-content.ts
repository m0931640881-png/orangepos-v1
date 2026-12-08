import type { HandoverAttendanceDetail } from "./handover-attendance";
import type { HandoverReport } from "./revenue";
import type { ShiftSettlementReport } from "./shift-report-formatter";

export type HandoverBackupEmailAttachment = { fileName: string; content: string; mimeType: string };
export type HandoverEmailDeliveryPlan = "composer" | "share" | "unavailable";

export function planHandoverEmailDelivery(mailComposerAvailable: boolean, systemShareAvailable: boolean): HandoverEmailDeliveryPlan {
  if (mailComposerAvailable) return "composer";
  return systemShareAvailable ? "share" : "unavailable";
}

export function formatHandoverBackupSubject(storeName: string, recordedAt: string, shiftNumber: string): string {
  const date = new Date(recordedAt);
  const dateLabel = Number.isFinite(date.getTime())
    ? `${date.getFullYear()}/${String(date.getMonth() + 1).padStart(2, "0")}/${String(date.getDate()).padStart(2, "0")}`
    : recordedAt.slice(0, 10).replace(/-/g, "/");
  return `【${storeName.trim() || "橘點 POS"}】${dateLabel} 交接班結算報表 - ${shiftNumber}`;
}

export function buildHandoverBackupEmailBody(
  report: HandoverReport,
  shift: ShiftSettlementReport,
  attendanceDetails: HandoverAttendanceDetail[],
): string {
  const money = (value: number | null | undefined) => value == null ? "未記錄" : `NT$ ${Math.round(value).toLocaleString("zh-TW")}`;
  const localTime = (value: string) => {
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? date.toLocaleString("zh-TW", { hour12: false }) : value;
  };
  return [
    `${shift.storeName} 交接班結算報表`,
    `班別單號：${shift.shiftNumber ?? "未記錄"}`,
    `交班人員：${shift.handoverStaff ?? "未記錄"}`,
    `開班時間：${shift.shiftStart ?? "未記錄"}`,
    `交班時間：${shift.shiftEnd ?? "未記錄"}`,
    `本班交易筆數：${shift.transactionCount ?? 0}`,
    `本班銷售總額：${money(shift.salesTotal)}`,
    `本班淨營收：${money(shift.netRevenue)}`,
    `現金銷售收入：${money(shift.cashSales)}`,
    `開班備用金：${money(shift.openingCash)}`,
    `現金退款／支出：${money(shift.cashRefunds)}`,
    `錢箱應有現金：${money(shift.expectedCash)}`,
    `實際點鈔金額：${money(shift.cashCounted)}`,
    `現金短溢差額：${shift.cashDifference == null ? "未記錄" : `${shift.cashDifference >= 0 ? "+" : "-"}${money(Math.abs(shift.cashDifference))}`}`,
    "",
    "[ 當班人員出勤紀錄 ]",
    ...(attendanceDetails.length
      ? attendanceDetails.map((item) => `${item.employeeName}　${item.clockIn} ~ ${item.clockOut}`)
      : ["本班無打卡紀錄"]),
    "",
    `${report.periodLabel} 營收摘要：掃碼 ${money(report.qrSalesAmount)}；前台 ${money(report.posSalesAmount)}；總銷售 ${money(report.salesAmount)}；反結帳 ${money(report.reversalAmount)}；退貨 ${money(report.itemReturnAmount)}；淨營收 ${money(report.netRevenue)}。`,
    "",
    "[ 當日逐筆交易明細 ]",
    ...(report.events.length
      ? report.events.map((event) => `${localTime(event.occurredAt)}　${event.kind}　${event.orderNumber}　${event.description}　${money(event.amount)}`)
      : ["本日無交易事件"]),
    "",
    "附件：整機備份 JSON 與 UTF-8 BOM 日報 CSV。",
  ].join("\n");
}
