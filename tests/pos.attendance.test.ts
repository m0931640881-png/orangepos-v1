import { describe, expect, it } from "vitest";
import { findOpenAttendanceRecord, formatWorkDuration, getAttendanceTotals } from "../lib/pos/attendance";
import type { AttendanceRecord } from "../lib/pos/types";

const localTime = (month: number, day: number, hour: number, minute = 0) => new Date(2026, month - 1, day, hour, minute).toISOString();
const shift = (id: string, employeeId: string, clockIn: string, clockOut?: string): AttendanceRecord => ({ id, employeeId, clockIn, clockOut });

describe("local employee attendance totals", () => {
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

  it("finds only open shifts and formats totals readably", () => {
    const records = [shift("done", "e1", localTime(11, 26, 9), localTime(11, 26, 10)), shift("open", "e1", localTime(11, 26, 11))];
    expect(findOpenAttendanceRecord(records, "e1")?.id).toBe("open");
    expect(findOpenAttendanceRecord(records, "e2")).toBeUndefined();
    expect(formatWorkDuration(0)).toBe("0 分");
    expect(formatWorkDuration(485)).toBe("8 小時 5 分");
  });
});
