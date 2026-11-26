import type { AttendanceRecord, Employee } from "./types";

export type AttendanceTotals = { dailyMinutes: number; monthlyMinutes: number };

export function validateAttendanceIdentity(
  employees: Employee[],
  selectedEmployeeId: string,
): string | null {
  if (!selectedEmployeeId) return "請先選擇員工姓名。";
  const employee = employees.find((item) => item.id === selectedEmployeeId);
  if (!employee) return "找不到所選員工，請重新選擇。";
  if (employee.active === false) return "此員工已刪除，無法進行打卡。";
  return null;
}

export function generateEmployeeCardNumber(employees: Employee[]): string {
  const activeNumbers = new Set(employees
    .filter((employee) => employee.active !== false)
    .map((employee) => employee.employeeNumber.trim().toLocaleLowerCase()));
  for (let number = 1; ; number += 1) {
    const candidate = String(number).padStart(4, "0");
    if (!activeNumbers.has(candidate.toLocaleLowerCase())) return candidate;
  }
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
