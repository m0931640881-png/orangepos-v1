import type { AttendanceRecord, Employee } from "./types";

export type AttendancePay = {
  breakMinutes: number;
  elapsedMinutes: number;
  effectiveMinutes: number;
  normalMinutes: number;
  overtimeMinutes: number;
  normalPay: number;
  overtimePay: number;
  grossPay: number;
  baseHourlyRate: number;
};

const finiteNonNegative = (value: unknown, fallback = 0) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;

export function calculateAttendancePay(employee: Employee, record: AttendanceRecord): AttendancePay {
  const start = Date.parse(record.clockIn);
  const end = record.clockOut ? Date.parse(record.clockOut) : NaN;
  const elapsedMinutes = Number.isFinite(start) && Number.isFinite(end) && end > start
    ? Math.floor((end - start) / 60_000) : 0;
  const breakMinutes = Math.min(elapsedMinutes, Math.floor(finiteNonNegative(employee.breakMinutesPerShift)));
  const effectiveMinutes = Math.max(0, elapsedMinutes - breakMinutes);
  const normalMinutes = Math.min(480, effectiveMinutes);
  const overtimeMinutes = Math.max(0, effectiveMinutes - 480);
  const baseHourlyRate = employee.payScheme === "monthly"
    ? finiteNonNegative(employee.monthlySalary) / 30 / 8
    : finiteNonNegative(employee.hourlyRate);
  const normalPay = normalMinutes / 60 * baseHourlyRate;
  const overtimeEnabled = employee.payScheme === "monthly" || employee.hourlyOvertimeEnabled === true;
  let overtimePay: number;
  if (!overtimeEnabled) {
    overtimePay = overtimeMinutes / 60 * baseHourlyRate;
  } else if (typeof employee.customOvertimeHourlyRate === "number" && Number.isFinite(employee.customOvertimeHourlyRate) && employee.customOvertimeHourlyRate >= 0) {
    overtimePay = overtimeMinutes / 60 * employee.customOvertimeHourlyRate;
  } else {
    const firstMultiplier = finiteNonNegative(employee.overtimeFirstTwoMultiplier, 1.34);
    const laterMultiplier = finiteNonNegative(employee.overtimeAfterTwoMultiplier, 1.67);
    const firstTierMinutes = Math.min(120, overtimeMinutes);
    const laterTierMinutes = Math.max(0, overtimeMinutes - 120);
    overtimePay = firstTierMinutes / 60 * baseHourlyRate * firstMultiplier
      + laterTierMinutes / 60 * baseHourlyRate * laterMultiplier;
  }
  return { breakMinutes, elapsedMinutes, effectiveMinutes, normalMinutes, overtimeMinutes, normalPay, overtimePay, grossPay: normalPay + overtimePay, baseHourlyRate };
}
