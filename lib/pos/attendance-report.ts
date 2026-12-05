import { getAttendanceTotals } from "./attendance";
import { calculateAttendancePay } from "./attendance-pay";
import type { AttendanceRecord, Employee } from "./types";

export type AttendanceReportRow = {
  employeeNumber: string;
  employeeName: string;
  payScheme: "hourly" | "monthly";
  date: string;
  clockIn: string;
  clockOut: string;
  breakMinutes: number;
  shiftEffectiveMinutes: number;
  normalMinutes: number;
  overtimeMinutes: number;
  overtimePay: number;
  grossPay: number;
  dailyWorkMinutes: number;
  monthlyWorkMinutes: number;
  clockInAt: string;
};

function localDateValue(value: Date): string {
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
}
function localDateLabel(value: Date): string {
  return value.toLocaleDateString("zh-TW", { year: "numeric", month: "2-digit", day: "2-digit" });
}
function localTimeLabel(value: string): string {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleTimeString("zh-TW", { hour: "2-digit", minute: "2-digit", hour12: false }) : "—";
}

export function getAttendanceReportRows(employees: Employee[], records: AttendanceRecord[], startDate: Date, endDate: Date): AttendanceReportRow[] {
  const start = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate()).getTime();
  const end = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate() + 1).getTime();
  const employeeById = new Map(employees.map((employee) => [employee.id, employee]));
  return records.flatMap((record) => {
    const clockIn = new Date(record.clockIn);
    const employee = employeeById.get(record.employeeId);
    if (!employee || !Number.isFinite(clockIn.getTime()) || clockIn.getTime() < start || clockIn.getTime() >= end) return [];
    const totals = getAttendanceTotals(employee.id, records, clockIn);
    const pay = calculateAttendancePay(employee, record);
    return [{
      employeeNumber: employee.employeeNumber,
      employeeName: employee.name,
      payScheme: employee.payScheme === "monthly" ? "monthly" as const : "hourly" as const,
      date: localDateLabel(clockIn),
      clockIn: localTimeLabel(record.clockIn),
      clockOut: record.clockOut ? localTimeLabel(record.clockOut) : "尚未下班",
      breakMinutes: pay.breakMinutes,
      shiftEffectiveMinutes: pay.effectiveMinutes,
      normalMinutes: pay.normalMinutes,
      overtimeMinutes: pay.overtimeMinutes,
      overtimePay: Math.round(pay.overtimePay),
      grossPay: Math.round(pay.grossPay),
      dailyWorkMinutes: totals.dailyMinutes,
      monthlyWorkMinutes: totals.monthlyMinutes,
      clockInAt: record.clockIn,
    }];
  }).sort((a, b) => a.clockInAt.localeCompare(b.clockInAt) || a.employeeNumber.localeCompare(b.employeeNumber));
}

export function formatAttendanceDateRange(startDate: Date, endDate: Date): { startLabel: string; endLabel: string; startCode: string; endCode: string } {
  return {
    startLabel: localDateLabel(startDate),
    endLabel: localDateLabel(endDate),
    startCode: localDateValue(startDate).replace(/-/g, ""),
    endCode: localDateValue(endDate).replace(/-/g, ""),
  };
}

export type AttendanceEmailGroupChoice = "both" | "first" | "second";
export function selectAttendanceEmailGroups(groups: [string, string], choice: AttendanceEmailGroupChoice): string[] {
  if (choice === "first") return [groups[0]];
  if (choice === "second") return [groups[1]];
  return groups;
}
