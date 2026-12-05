import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { buildEmployeeAttendanceWorkbook } from "../lib/pos/attendance-workbook";
import type { AttendanceRecord, Employee } from "../lib/pos/types";

const localTime = (day: number, hour: number, minute = 0) => new Date(2026, 10, day, hour, minute).toISOString();
const employee = (id: string, employeeNumber: string, name: string): Employee => ({ id, employeeNumber, name });
const shift = (id: string, employeeId: string, day: number, inHour: number, outHour: number, inMinute = 0, outMinute = 0): AttendanceRecord => ({
  id, employeeId, clockIn: localTime(day, inHour, inMinute), clockOut: localTime(day, outHour, outMinute),
});

describe("employee attendance Excel workbook", () => {
  it("creates a readable period workbook with multiple employees and all requested fields", () => {
    const employees = [employee("e1", "A001", "王小明"), employee("e2", "B002", "林小華")];
    const records = [
      shift("a", "e1", 26, 9, 12),
      shift("b", "e1", 26, 13, 17),
      shift("c", "e2", 27, 10, 15),
      shift("out-of-range", "e1", 25, 8, 10),
    ];
    const bytes = buildEmployeeAttendanceWorkbook(employees, records, new Date(2026, 10, 26), new Date(2026, 10, 27));
    const workbook = XLSX.read(bytes, { type: "array" });
    expect(workbook.SheetNames).toEqual(["報表摘要", "員工工時明細"]);
    const summary = XLSX.utils.sheet_to_json(workbook.Sheets["報表摘要"], { header: 1 }) as unknown[][];
    expect(summary).toContainEqual(["員工人數", 2]);
    expect(summary).toContainEqual(["打卡班次", 3]);
    const rows = XLSX.utils.sheet_to_json(workbook.Sheets["員工工時明細"], { header: 1 }) as unknown[][];
    expect(rows[0]).toEqual(["工號", "姓名", "日期", "上班打卡時間", "下班時間", "薪資制度", "扣除休息（分鐘）", "正常工時", "加班時數", "加班費", "應發薪資總計", "本班有效工時", "日工作總時", "月工作總時"]);
    expect(rows).toHaveLength(4);
    expect(rows[1]?.[0]).toBe("A001");
    expect(rows[1]?.[1]).toBe("王小明");
    expect(rows[1]?.[3]).toBe("09:00");
    expect(rows[1]?.[11]).toBe("3 小時");
    expect(rows[1]?.[12]).toBe("7 小時");
    expect(rows[1]?.[13]).toBe("9 小時");
    expect(rows[2]?.[3]).toBe("13:00");
    expect(rows[2]?.[11]).toBe("4 小時");
    expect(rows[2]?.[12]).toBe("7 小時");
    expect(rows[2]?.[13]).toBe("9 小時");
    expect(rows[3]?.[0]).toBe("B002");
    expect(rows[3]?.[11]).toBe("5 小時");
    expect(rows[3]?.[12]).toBe("5 小時");
    expect(rows[3]?.[13]).toBe("5 小時");
  });

  it("creates a valid empty-period workbook", () => {
    const bytes = buildEmployeeAttendanceWorkbook([employee("e1", "A001", "王小明")], [], new Date(2026, 10, 26), new Date(2026, 10, 26));
    const workbook = XLSX.read(bytes, { type: "array" });
    const rows = XLSX.utils.sheet_to_json(workbook.Sheets["員工工時明細"], { header: 1 }) as unknown[][];
    expect(rows[1]).toContain("所選日期期間無打卡資料");
  });
});
