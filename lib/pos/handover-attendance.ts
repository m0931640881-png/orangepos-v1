import type { AttendanceRecord, Employee, HandoverAttendanceDetail, HandoverRecord } from "./types";

export type { HandoverAttendanceDetail } from "./types";

function localClock(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "未記錄";
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function localDate(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** Collect attendance records overlapping a shift/day range. Open shifts display either their handover time or 值班中. */
export function buildHandoverAttendanceDetails(
  attendanceRecords: AttendanceRecord[],
  employees: Employee[],
  startAt: string,
  endAt: string,
  options: { handoverAt?: string; openClockOutLabel?: string } = {},
): HandoverAttendanceDetail[] {
  const rangeStart = Date.parse(startAt);
  const rangeEnd = Date.parse(endAt);
  if (!Number.isFinite(rangeStart) || !Number.isFinite(rangeEnd) || rangeEnd <= rangeStart) return [];
  const handoverAtMs = options.handoverAt ? Date.parse(options.handoverAt) : Number.NaN;
  const employeeNames = new Map(employees.map((employee) => [employee.id, employee.name]));

  return attendanceRecords
    .map((record) => {
      const clockInMs = Date.parse(record.clockIn);
      const clockOutMs = record.clockOut ? Date.parse(record.clockOut) : Number.NaN;
      return { record, clockInMs, clockOutMs };
    })
    .filter(({ clockInMs, clockOutMs }) => Number.isFinite(clockInMs) && clockInMs < rangeEnd && (!Number.isFinite(clockOutMs) || clockOutMs > rangeStart))
    .sort((left, right) => left.clockInMs - right.clockInMs)
    .map(({ record, clockOutMs }) => {
      const closedAtMs = Number.isFinite(clockOutMs)
        ? Math.min(clockOutMs, rangeEnd)
        : Number.isFinite(handoverAtMs)
          ? handoverAtMs
          : Number.NaN;
      const clockOut = Number.isFinite(closedAtMs)
        ? localClock(new Date(closedAtMs).toISOString())
        : options.openClockOutLabel ?? "值班中";
      return {
        employeeId: record.employeeId,
        employeeName: employeeNames.get(record.employeeId)?.trim() || `員工 ${record.employeeId}`,
        clockIn: localClock(record.clockIn),
        clockOut,
        workDate: localDate(record.clockIn),
      };
    });
}

export function sanitizeHandoverAttendanceDetails(details: HandoverAttendanceDetail[]): HandoverAttendanceDetail[] {
  return details
    .map((detail) => ({
      ...(detail.employeeId ? { employeeId: detail.employeeId.trim().slice(0, 200) } : {}),
      employeeName: detail.employeeName.trim().slice(0, 200),
      clockIn: detail.clockIn.trim().slice(0, 16),
      clockOut: detail.clockOut.trim().slice(0, 16),
      ...(detail.workDate ? { workDate: detail.workDate.trim().slice(0, 10) } : {}),
    }))
    .filter((detail) => detail.employeeName.length > 0 && detail.clockIn.length > 0 && detail.clockOut.length > 0);
}

export function mergeHandoverAttendanceDetails(
  dailyDetails: HandoverAttendanceDetail[],
  handoverDetails: HandoverAttendanceDetail[],
): HandoverAttendanceDetail[] {
  const handoverKeys = new Set(
    handoverDetails.flatMap((detail) => detail.employeeId && detail.workDate
      ? [`${detail.employeeId}|${detail.workDate}`]
      : []),
  );
  return [
    ...dailyDetails.filter((detail) => !detail.employeeId || !detail.workDate || !handoverKeys.has(`${detail.employeeId}|${detail.workDate}`)),
    ...handoverDetails,
  ];
}

export function collectHandoverAttendanceSnapshots(
  handoverRecords: HandoverRecord[],
  startAt: string,
  endAt: string,
): HandoverAttendanceDetail[] {
  const start = Date.parse(startAt);
  const end = Date.parse(endAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return [];
  return handoverRecords.flatMap((record) => {
    const recordedAt = Date.parse(record.recordedAt);
    return Number.isFinite(recordedAt) && recordedAt >= start && recordedAt < end
      ? record.attendanceDetails ?? []
      : [];
  });
}
