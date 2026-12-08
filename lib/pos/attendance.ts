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

export function createManagerAttendanceRecord(
  employeeId: string,
  workDate: string,
  clockInTime: string,
  clockOutTime: string,
  recordId = `attendance-${Date.now().toString(36)}`,
): AttendanceRecord {
  if (!employeeId) throw new Error("請先選擇員工。");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(workDate)) throw new Error("日期格式須為 YYYY-MM-DD。");
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(clockInTime) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(clockOutTime)) {
    throw new Error("上下班時間請使用 HH:mm 格式。");
  }
  const [year, month, day] = workDate.split("-").map(Number);
  const [inHour, inMinute] = clockInTime.split(":").map(Number);
  const [outHour, outMinute] = clockOutTime.split(":").map(Number);
  const clockInDate = new Date(year, month - 1, day, inHour, inMinute, 0, 0);
  const clockOutDate = new Date(year, month - 1, day, outHour, outMinute, 0, 0);
  if (clockInDate.getFullYear() !== year || clockInDate.getMonth() !== month - 1 || clockInDate.getDate() !== day) {
    throw new Error("日期不存在，請重新輸入。");
  }
  if (clockOutDate <= clockInDate) clockOutDate.setDate(clockOutDate.getDate() + 1);
  if (clockOutDate.getTime() - clockInDate.getTime() > 24 * 60 * 60 * 1000) {
    throw new Error("單筆打卡區間不可超過 24 小時。");
  }
  if (clockInDate.getTime() > Date.now() || clockOutDate.getTime() > Date.now()) {
    throw new Error("補登時間不可晚於目前時間。");
  }
  return {
    id: recordId,
    employeeId,
    clockIn: clockInDate.toISOString(),
    clockOut: clockOutDate.toISOString(),
    managerEntered: true,
    managerNote: "店長補登／修改",
  };
}

export function validateAttendanceRecordOverlap(records: AttendanceRecord[], candidate: AttendanceRecord): string | null {
  const candidateStart = Date.parse(candidate.clockIn);
  const candidateEnd = Date.parse(candidate.clockOut ?? "");
  if (!Number.isFinite(candidateStart) || !Number.isFinite(candidateEnd) || candidateEnd <= candidateStart) {
    return "打卡時間無效，請確認上下班時間順序。";
  }
  const overlaps = records.some((record) => {
    if (record.id === candidate.id || record.employeeId !== candidate.employeeId) return false;
    const start = Date.parse(record.clockIn);
    if (!Number.isFinite(start)) return false;
    const end = record.clockOut ? Date.parse(record.clockOut) : Date.now();
    if (!Number.isFinite(end)) return false;
    return candidateStart < end && candidateEnd > start;
  });
  return overlaps ? "此時間與該員工其他打卡班次重疊，請先修正紀錄。" : null;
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
