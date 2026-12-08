import { describe, expect, it } from "vitest";
import { createManagerAttendanceRecord, validateAttendanceRecordOverlap } from "../lib/pos/attendance";

describe("manager attendance adjustment", () => {
  it("creates a marked, valid historical attendance record", () => {
    const record = createManagerAttendanceRecord("employee-1", "2026-12-01", "09:00", "18:00", "record-1");
    expect(record.managerEntered).toBe(true);
    expect(record.managerNote).toContain("店長補登");
    expect(new Date(record.clockOut!).getTime() - new Date(record.clockIn).getTime()).toBe(9 * 60 * 60 * 1000);
  });

  it("allows an overnight shift to end on the next date", () => {
    const record = createManagerAttendanceRecord("employee-1", "2026-12-01", "22:00", "01:00", "record-2");
    expect(new Date(record.clockOut!).getDate()).toBe(new Date(record.clockIn).getDate() + 1);
  });

  it("rejects invalid calendar dates and overlapping records", () => {
    expect(() => createManagerAttendanceRecord("employee-1", "2026-02-30", "09:00", "18:00")).toThrow("日期不存在");
    const existing = createManagerAttendanceRecord("employee-1", "2026-12-01", "09:00", "18:00", "existing");
    const overlap = createManagerAttendanceRecord("employee-1", "2026-12-01", "10:00", "17:00", "candidate");
    expect(validateAttendanceRecordOverlap([existing], overlap)).toContain("重疊");
    expect(validateAttendanceRecordOverlap([existing], { ...overlap, employeeId: "employee-2" })).toBeNull();
  });
});
