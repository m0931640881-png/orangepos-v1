import { describe, expect, it } from "vitest";
import { findOpenAttendanceRecord, formatWorkDuration, generateEmployeeCardNumber, getAttendanceTotals, validateAttendanceIdentity } from "../lib/pos/attendance";
import { getAttendanceReportRows, selectAttendanceEmailGroups } from "../lib/pos/attendance-report";
import type { AttendanceRecord, Employee } from "../lib/pos/types";

const localTime = (month: number, day: number, hour: number, minute = 0) => new Date(2026, month - 1, day, hour, minute).toISOString();
const shift = (id: string, employeeId: string, clockIn: string, clockOut?: string): AttendanceRecord => ({ id, employeeId, clockIn, clockOut });

const employees: Employee[] = [
  { id: "e1", employeeNumber: "A001", name: "王小明" },
  { id: "e2", employeeNumber: "B002", name: "林小華" },
];

describe("local employee attendance totals", () => {
  it("requires only selecting an active employee name to punch", () => {
    expect(validateAttendanceIdentity(employees, "")).toBe("請先選擇員工姓名。");
    expect(validateAttendanceIdentity(employees, "e1")).toBeNull();
    expect(validateAttendanceIdentity(employees, "e2")).toBeNull();
    expect(validateAttendanceIdentity([{ ...employees[0], active: false }], "e1")).toBe("此員工已刪除，無法進行打卡。");
  });

  it("automatically assigns an unused card number and reuses archived card numbers", () => {
    expect(generateEmployeeCardNumber([])).toBe("0001");
    expect(generateEmployeeCardNumber([{ ...employees[0], employeeNumber: "0001" }])).toBe("0002");
    expect(generateEmployeeCardNumber([{ ...employees[0], employeeNumber: "0001", active: false }])).toBe("0001");
  });

  it("sums daily and monthly completed work periods", () => {
    const records = [
      shift("a", "e1", localTime(11, 26, 9), localTime(11, 26, 13, 30)),
      shift("b", "e1", localTime(11, 26, 14), localTime(11, 26, 17)),
      shift("c", "e1", localTime(11, 25, 22), localTime(11, 25, 23)),
      shift("d", "e2", localTime(11, 26, 9), localTime(11, 26, 17)),
      shift("open", "e1", localTime(11, 26, 18)),
    ];
    const reference = new Date(2026, 10, 26, 12);
    const totals = getAttendanceTotals("e1", records, reference);
    expect(totals.dailyMinutes).toBe(450);
    expect(totals.monthlyMinutes).toBe(510);
  });

  it("splits an overnight shift at local day and month boundaries", () => {
    const records = [shift("overnight", "e1", localTime(11, 30, 23, 30), localTime(12, 1, 1))];
    const november = getAttendanceTotals("e1", records, new Date(2026, 10, 30, 12));
    const december = getAttendanceTotals("e1", records, new Date(2026, 11, 1, 12));
    expect(november.dailyMinutes).toBe(30);
    expect(november.monthlyMinutes).toBe(30);
    expect(december.dailyMinutes).toBe(60);
    expect(december.monthlyMinutes).toBe(60);
  });

  it("filters report rows by inclusive local clock-in date range and keeps all matching employees", () => {
    const records = [
      shift("before", "e1", localTime(11, 25, 23), localTime(11, 26, 1)),
      shift("first-day", "e1", localTime(11, 26, 9), localTime(11, 26, 17)),
      shift("last-day", "e2", localTime(11, 27, 10), localTime(11, 27, 15)),
      shift("after", "e1", localTime(11, 28, 9), localTime(11, 28, 12)),
    ];
    const rows = getAttendanceReportRows(employees, records, new Date(2026, 10, 26), new Date(2026, 10, 27));
    expect(rows.map((row) => row.employeeNumber)).toEqual(["A001", "B002"]);
    expect(rows.map((row) => row.clockIn)).toEqual(["09:00", "10:00"]);
    expect(rows.map((row) => row.dailyWorkMinutes)).toEqual([540, 300]);
    expect(rows.map((row) => row.shiftEffectiveMinutes)).toEqual([480, 300]);
    expect(rows.map((row) => row.overtimeMinutes)).toEqual([0, 0]);
    expect(rows.map((row) => row.monthlyWorkMinutes)).toEqual([780, 300]);
  });

  it("selects either saved recipient group or both", () => {
    const groups: [string, string] = ["owner@example.com", "accountant@example.com"];
    expect(selectAttendanceEmailGroups(groups, "first")).toEqual([groups[0]]);
    expect(selectAttendanceEmailGroups(groups, "second")).toEqual([groups[1]]);
    expect(selectAttendanceEmailGroups(groups, "both")).toEqual(groups);
  });

  it("finds only open shifts and formats totals readably", () => {
    const records = [shift("done", "e1", localTime(11, 26, 9), localTime(11, 26, 10)), shift("open", "e1", localTime(11, 26, 11))];
    expect(findOpenAttendanceRecord(records, "e1")?.id).toBe("open");
    expect(findOpenAttendanceRecord(records, "e2")).toBeUndefined();
    const simultaneous = [...records, shift("e2-open", "e2", localTime(11, 26, 12))];
    expect(findOpenAttendanceRecord(simultaneous, "e1")?.id).toBe("open");
    expect(findOpenAttendanceRecord(simultaneous, "e2")?.id).toBe("e2-open");
    expect(formatWorkDuration(0)).toBe("0 分");
    expect(formatWorkDuration(485)).toBe("8 小時 5 分");
  });
});
