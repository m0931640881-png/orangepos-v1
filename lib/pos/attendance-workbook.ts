import * as XLSX from "xlsx";
import { formatWorkDuration } from "./attendance";
import type { AttendanceEmailDetails } from "./attendance-email-content";
import { XLSX_MIME_TYPE } from "./handover-workbook";

export { XLSX_MIME_TYPE };

export function getAttendanceFileName(details: AttendanceEmailDetails): string {
  const date = details.date.replace(/[^0-9]/g, "") || new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const employeeNumber = details.employeeNumber.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 40) || "staff";
  return `orangepos-attendance-${date}-${employeeNumber}.xlsx`;
}

export function buildEmployeeAttendanceWorkbook(details: AttendanceEmailDetails): Uint8Array {
  const workbook = XLSX.utils.book_new();
  workbook.Props = { Title: `員工工時紀錄 ${details.date}`, Subject: "橘點 POS 員工工時紀錄", Author: "橘點 POS", CreatedDate: new Date() };
  const rows: (string | number)[][] = [
    ["橘點 POS 員工工時紀錄"],
    ["工號", details.employeeNumber],
    ["姓名", details.employeeName],
    ["日期", details.date],
    ["上班打卡時間", details.clockIn],
    ["下班時間", details.clockOut],
    ["日工作總時", formatWorkDuration(details.dailyWorkMinutes)],
    ["月工作總時", formatWorkDuration(details.monthlyWorkMinutes)],
  ];
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  sheet["!cols"] = [{ wch: 24 }, { wch: 40 }];
  XLSX.utils.book_append_sheet(workbook, sheet, "員工工時");
  const output = XLSX.write(workbook, { bookType: "xlsx", type: "array", compression: true });
  return output instanceof ArrayBuffer ? new Uint8Array(output) : new Uint8Array(output as Uint8Array);
}
