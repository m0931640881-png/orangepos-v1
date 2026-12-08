import { describe, expect, it } from "vitest";
import { buildHandoverAttendanceDetails, collectHandoverAttendanceSnapshots, mergeHandoverAttendanceDetails, sanitizeHandoverAttendanceDetails } from "../lib/pos/handover-attendance";
import type { AttendanceRecord, Employee } from "../lib/pos/types";

const localStamp = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).toISOString();
const employees: Employee[] = [
  { id: "e1", employeeNumber: "A001", name: "王小明" },
  { id: "e2", employeeNumber: "B002", name: "林小華" },
];
const records: AttendanceRecord[] = [
  { id: "closed", employeeId: "e1", clockIn: localStamp(8, 9), clockOut: localStamp(8, 17, 30) },
  { id: "open", employeeId: "e2", clockIn: localStamp(8, 10) },
  { id: "outside", employeeId: "e1", clockIn: localStamp(7, 9), clockOut: localStamp(7, 17) },
];

describe("handover attendance snapshots", () => {
  it("collects only shifts overlapping the range and freezes an open shift at handover time", () => {
    const start = localStamp(8, 8);
    const end = localStamp(8, 20);
    const details = buildHandoverAttendanceDetails(records, employees, start, end, { handoverAt: localStamp(8, 18, 5) });
    expect(details).toEqual([
      { employeeId: "e1", employeeName: "王小明", clockIn: "09:00", clockOut: "17:30", workDate: "2026-12-08" },
      { employeeId: "e2", employeeName: "林小華", clockIn: "10:00", clockOut: "18:05", workDate: "2026-12-08" },
    ]);
  });

  it("labels an open shift as 值班中 when no handover time is supplied", () => {
    const details = buildHandoverAttendanceDetails(records, employees, localStamp(8, 8), localStamp(8, 20));
    expect(details.find((item) => item.employeeId === "e2")?.clockOut).toBe("值班中");
  });

  it("trims and bounds manually edited snapshots while retaining their work date", () => {
    expect(sanitizeHandoverAttendanceDetails([{
      employeeId: ` ${"e".repeat(205)} `,
      employeeName: " 王小明 ",
      clockIn: " 09:00 ",
      clockOut: " 18:00 ",
      workDate: "2026-12-08T23:00:00Z",
    }])).toEqual([{
      employeeId: "e".repeat(200),
      employeeName: "王小明",
      clockIn: "09:00",
      clockOut: "18:00",
      workDate: "2026-12-08",
    }]);
  });

  it("replaces only the same employee and work date when merging handover edits", () => {
    const daily = [
      { employeeId: "e1", employeeName: "王小明", clockIn: "09:00", clockOut: "17:00", workDate: "2026-12-08" },
      { employeeId: "e1", employeeName: "王小明", clockIn: "09:30", clockOut: "17:30", workDate: "2026-12-07" },
      { employeeId: "e2", employeeName: "林小華", clockIn: "10:00", clockOut: "18:00", workDate: "2026-12-08" },
    ];
    const edited = [
      { employeeId: "e1", employeeName: "王小明", clockIn: "09:05", clockOut: "17:05", workDate: "2026-12-08" },
    ];
    expect(mergeHandoverAttendanceDetails(daily, edited)).toEqual([daily[1], daily[2], edited[0]]);
  });

  it("collects saved handover snapshots only when their handover time is in the report period", () => {
    const snapshots = [
      { id: "in", recordedAt: localStamp(8, 18), reportPeriod: "day" as const, reportLabel: "12/08", attendanceDetails: [{ employeeName: "王小明", clockIn: "09:00", clockOut: "18:00", workDate: "2026-12-08" }] },
      { id: "out", recordedAt: localStamp(7, 18), reportPeriod: "day" as const, reportLabel: "12/07", attendanceDetails: [{ employeeName: "林小華", clockIn: "09:00", clockOut: "18:00", workDate: "2026-12-07" }] },
    ];
    expect(collectHandoverAttendanceSnapshots(snapshots, localStamp(8, 0), localStamp(9, 0))).toEqual(snapshots[0].attendanceDetails);
  });
});
