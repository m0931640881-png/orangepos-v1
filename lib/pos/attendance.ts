import type { AttendanceRecord, Employee } from "./types";

export type AttendanceTotals = { dailyMinutes: number; monthlyMinutes: number };

export function validateAttendanceIdentity(
  employees: Employee[],
  selectedEmployeeId: string,
  employeeNumber: string,
  currentEmployeeId: string,
): string | null {
  if (!selectedEmployeeId) return "請先選擇自己的姓名。";
  const employee = employees.find((item) => item.id === selectedEmployeeId);
  if (!employee) return "找不到所選員工，請重新選擇。";
  if (employee.id !== currentEmployeeId) return "所選姓名與目前登入員工不符，請先以該員工工號登入。";
  const enteredNumber = employeeNumber.trim().toLocaleLowerCase();
  if (!enteredNumber) return "請輸入自己的工號。";
  if (employee.employeeNumber.trim().toLocaleLowerCase() !== enteredNumber) return "工號不正確，尚未完成打卡。";
  return null;
}

export function findOpenAttendanceRecord(records: AttendanceRecord[], employeeId?: string): AttendanceRecord | undefined {
  return records.find((record) => !record.clockOut && (!employeeId || record.employeeId === employeeId));
}

function periodBounds(start: Date, end: Date): [number, number] {
  return [start.getTime(), end.getTime()];
}

function minutesInPeriod(records: AttendanceRecord[], employeeId: string, start: Date, end: Date): number {
  const [periodStart, periodEnd] = periodBounds(start, end);
  let milliseconds = 0;
  for (const record of records) {
    if (record.employeeId !== employeeId || !record.clockOut) continue;
    const clockIn = Date.parse(record.clockIn);
    const clockOut = Date.parse(record.clockOut);
    if (!Number.isFinite(clockIn) || !Number.isFinite(clockOut) || clockOut <= clockIn) continue;
    milliseconds += Math.max(0, Math.min(clockOut, periodEnd) - Math.max(clockIn, periodStart));
  }
  return Math.floor(milliseconds / 60_000);
}

export function getAttendanceTotals(employeeId: string, records: AttendanceRecord[], workDate: Date): AttendanceTotals {
  const dayStart = new Date(workDate.getFullYear(), workDate.getMonth(), workDate.getDate());
  const nextDay = new Date(workDate.getFullYear(), workDate.getMonth(), workDate.getDate() + 1);
  const monthStart = new Date(workDate.getFullYear(), workDate.getMonth(), 1);
  const nextMonth = new Date(workDate.getFullYear(), workDate.getMonth() + 1, 1);
  return {
    dailyMinutes: minutesInPeriod(records, employeeId, dayStart, nextDay),
    monthlyMinutes: minutesInPeriod(records, employeeId, monthStart, nextMonth),
  };
}

export function formatWorkDuration(minutes: number): string {
  const safeMinutes = Math.max(0, Math.floor(minutes));
  const hours = Math.floor(safeMinutes / 60);
  const remainder = safeMinutes % 60;
  if (hours === 0) return `${remainder} 分`;
  if (remainder === 0) return `${hours} 小時`;
  return `${hours} 小時 ${remainder} 分`;
}

export function formatLocalDateTime(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  return `${date.toLocaleDateString("zh-TW", { year: "numeric", month: "2-digit", day: "2-digit" })} ${date.toLocaleTimeString("zh-TW", { hour: "2-digit", minute: "2-digit", hour12: false })}`;
}
