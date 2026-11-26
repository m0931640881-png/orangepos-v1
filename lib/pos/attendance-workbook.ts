import * as XLSX from "xlsx";
import { formatWorkDuration } from "./attendance";
import { formatAttendanceDateRange, getAttendanceReportRows } from "./attendance-report";
import type { AttendanceRecord, Employee } from "./types";
import { XLSX_MIME_TYPE } from "./handover-workbook";

export { XLSX_MIME_TYPE };

export function getAttendanceFileName(startDate: Date, endDate: Date): string {
  const range = formatAttendanceDateRange(startDate, endDate);
  return `orangepos-attendance-${range.startCode}-${range.endCode}.xlsx`;
}

export function buildEmployeeAttendanceWorkbook(employees: Employee[], records: AttendanceRecord[], startDate: Date, endDate: Date): Uint8Array {
  const rows = getAttendanceReportRows(employees, records, startDate, endDate);
  const range = formatAttendanceDateRange(startDate, endDate);
  const workbook = XLSX.utils.book_new();
  workbook.Props = { Title: `員工工時報表 ${range.startLabel} 至 ${range.endLabel}`, Subject: "橘點 POS 員工工時明細", Author: "橘點 POS", CreatedDate: new Date() };
  const summaryRows: (string | number)[][] = [
    ["橘點 POS 員工工時報表"],
    ["開始日期", range.startLabel],
    ["結束日期", range.endLabel],
    ["員工人數", new Set(rows.map((row) => row.employeeNumber)).size],
    ["打卡班次", rows.length],
    ["產生時間", new Date().toLocaleString("zh-TW", { hour12: false })],
  ];
  const summarySheet = XLSX.utils.aoa_to_sheet(summaryRows);
  summarySheet["!cols"] = [{ wch: 22 }, { wch: 32 }];
  XLSX.utils.book_append_sheet(workbook, summarySheet, "報表摘要");

  const detailRows: (string | number)[][] = [
    ["工號", "姓名", "日期", "上班打卡時間", "下班時間", "日工作總時", "月工作總時"],
    ...rows.map((row) => [row.employeeNumber, row.employeeName, row.date, row.clockIn, row.clockOut, formatWorkDuration(row.dailyWorkMinutes), formatWorkDuration(row.monthlyWorkMinutes)]),
  ];
  if (!rows.length) detailRows.push(["", "所選日期期間無打卡資料", "", "", "", "", ""]);
  const detailSheet = XLSX.utils.aoa_to_sheet(detailRows);
  detailSheet["!cols"] = [{ wch: 16 }, { wch: 18 }, { wch: 16 }, { wch: 20 }, { wch: 20 }, { wch: 18 }, { wch: 18 }];
  detailSheet["!autofilter"] = { ref: `A1:G${detailRows.length}` };
  XLSX.utils.book_append_sheet(workbook, detailSheet, "員工工時明細");
  const output = XLSX.write(workbook, { bookType: "xlsx", type: "array", compression: true });
  return output instanceof ArrayBuffer ? new Uint8Array(output) : new Uint8Array(output as Uint8Array);
}
