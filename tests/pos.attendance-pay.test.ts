import { describe, expect, it } from "vitest";
import { calculateAttendancePay } from "../lib/pos/attendance-pay";
import type { AttendanceRecord, Employee } from "../lib/pos/types";

const employee = (patch: Partial<Employee> = {}): Employee => ({ id: "e1", employeeNumber: "E01", name: "測試員工", payScheme: "hourly", hourlyRate: 100, ...patch });
const shift = (hours: number, breakMinutesPerShift = 0): AttendanceRecord => ({ id: "s1", employeeId: "e1", clockIn: new Date(2026, 0, 1, 9).toISOString(), clockOut: new Date(2026, 0, 1, 9 + hours).toISOString() });

describe("branch-local attendance payroll calculation", () => {
  it("deducts the configured rest minutes then splits ordinary and overtime hours", () => {
    const pay = calculateAttendancePay(employee({ breakMinutesPerShift: 60, hourlyOvertimeEnabled: true }), shift(10));
    expect(pay.effectiveMinutes).toBe(540);
    expect(pay.normalMinutes).toBe(480);
    expect(pay.overtimeMinutes).toBe(60);
    expect(pay.normalPay).toBe(800);
    expect(pay.overtimePay).toBeCloseTo(134);
    expect(pay.grossPay).toBeCloseTo(934);
  });
  it("converts monthly salary to hourly wage and applies overtime multipliers", () => {
    const pay = calculateAttendancePay(employee({ payScheme: "monthly", monthlySalary: 24_000, breakMinutesPerShift: 60 }), shift(11));
    expect(pay.baseHourlyRate).toBe(100);
    expect(pay.normalMinutes).toBe(480);
    expect(pay.overtimeMinutes).toBe(120);
    expect(pay.overtimePay).toBeCloseTo(268);
  });
  it("uses base rate for hourly overtime when disabled and honors a custom overtime rate", () => {
    const shiftPay = shift(11);
    expect(calculateAttendancePay(employee({ hourlyOvertimeEnabled: false }), shiftPay).overtimePay).toBe(300);
    expect(calculateAttendancePay(employee({ hourlyOvertimeEnabled: true, customOvertimeHourlyRate: 200 }), shiftPay).overtimePay).toBe(600);
  });
  it("caps each workday at 16 overtime hours and rolls later hours into next-day normal time", () => {
    const pay = calculateAttendancePay(employee({ hourlyOvertimeEnabled: true }), shift(30));
    expect(pay.effectiveMinutes).toBe(30 * 60);
    expect(pay.normalMinutes).toBe(14 * 60);
    expect(pay.overtimeMinutes).toBe(16 * 60);
    expect(pay.normalPay).toBe(1400);
    expect(pay.overtimePay).toBeCloseTo(2606);
    expect(pay.grossPay).toBeCloseTo(4006);
  });
});
