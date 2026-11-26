import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { buildEmployeeAttendanceWorkbook } from "../lib/pos/attendance-workbook";

describe("employee attendance Excel workbook", () => {
  it("creates a readable XLSX with all requested fields", () => {
    const bytes = buildEmployeeAttendanceWorkbook({
      employeeNumber: "A001",
      employeeName: "王小明",
      date: "2026/11/26",
      clockIn: "2026/11/26 09:00",
      clockOut: "2026/11/26 18:00",
      dailyWorkMinutes: 480,
      monthlyWorkMinutes: 7200,
    });
    const workbook = XLSX.read(bytes, { type: "array" });
    expect(workbook.SheetNames).toContain("員工工時");
    const rows = XLSX.utils.sheet_to_json(workbook.Sheets["員工工時"], { header: 1 }) as unknown[][];
    const labels = rows.map((row) => row[0]);
    for (const label of ["工號", "姓名", "日期", "上班打卡時間", "下班時間", "日工作總時", "月工作總時"]) expect(labels).toContain(label);
    expect(rows).toContainEqual(["工號", "A001"]);
    expect(rows).toContainEqual(["姓名", "王小明"]);
    expect(rows).toContainEqual(["日工作總時", "8 小時"]);
    expect(rows).toContainEqual(["月工作總時", "120 小時"]);
  });
});
