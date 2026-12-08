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

export const NORMAL_WORK_MINUTES_PER_DAY = 8 * 60;
export const MAX_OVERTIME_MINUTES_PER_DAY = 16 * 60;
export const MAX_WORK_MINUTES_PER_DAY = NORMAL_WORK_MINUTES_PER_DAY + MAX_OVERTIME_MINUTES_PER_DAY;

export function calculateAttendancePay(employee: Employee, record: AttendanceRecord): AttendancePay {
  const start = Date.parse(record.clockIn);
  const end = record.clockOut ? Date.parse(record.clockOut) : NaN;
  const elapsedMinutes = Number.isFinite(start) && Number.isFinite(end) && end > start
    ? Math.floor((end - start) / 60_000) : 0;
  const breakMinutes = Math.min(elapsedMinutes, Math.floor(finiteNonNegative(employee.breakMinutesPerShift)));
  const effectiveMinutes = Math.max(0, elapsedMinutes - breakMinutes);
  let remainingMinutes = effectiveMinutes;
  let normalMinutes = 0;
  let overtimeMinutes = 0;
  const overtimeSegments: number[] = [];
  while (remainingMinutes > 0) {
    const workdayMinutes = Math.min(MAX_WORK_MINUTES_PER_DAY, remainingMinutes);
    const normalSegment = Math.min(NORMAL_WORK_MINUTES_PER_DAY, workdayMinutes);
    const overtimeSegment = Math.min(MAX_OVERTIME_MINUTES_PER_DAY, Math.max(0, workdayMinutes - normalSegment));
    normalMinutes += normalSegment;
    overtimeMinutes += overtimeSegment;
    overtimeSegments.push(overtimeSegment);
    remainingMinutes -= workdayMinutes;
  }
  const baseHourlyRate = employee.payScheme === "monthly"
    ? finiteNonNegative(employee.monthlySalary) / 30 / 8
    : finiteNonNegative(employee.hourlyRate);
  const normalPay = normalMinutes / 60 * baseHourlyRate;
  const overtimeEnabled = employee.payScheme === "monthly" || employee.hourlyOvertimeEnabled === true;
  const overtimePay = overtimeSegments.reduce((total, segmentMinutes) => {
    if (segmentMinutes <= 0) return total;
    if (!overtimeEnabled) return total + segmentMinutes / 60 * baseHourlyRate;
    if (typeof employee.customOvertimeHourlyRate === "number" && Number.isFinite(employee.customOvertimeHourlyRate) && employee.customOvertimeHourlyRate >= 0) {
      return total + segmentMinutes / 60 * employee.customOvertimeHourlyRate;
    }
    const firstMultiplier = finiteNonNegative(employee.overtimeFirstTwoMultiplier, 1.34);
    const laterMultiplier = finiteNonNegative(employee.overtimeAfterTwoMultiplier, 1.67);
    const firstTierMinutes = Math.min(120, segmentMinutes);
    const laterTierMinutes = Math.max(0, segmentMinutes - firstTierMinutes);
    return total + firstTierMinutes / 60 * baseHourlyRate * firstMultiplier
      + laterTierMinutes / 60 * baseHourlyRate * laterMultiplier;
  }, 0);
  return { breakMinutes, elapsedMinutes, effectiveMinutes, normalMinutes, overtimeMinutes, normalPay, overtimePay, grossPay: normalPay + overtimePay, baseHourlyRate };
}
