import { describe, expect, it } from "vitest";
import { calculatePayroll, formatPayrollSlip } from "../lib/pos/payroll";
import type { AttendanceRecord, Employee } from "../lib/pos/types";
const employee: Employee = { id:"e1", employeeNumber:"001", name:"小明", payScheme:"hourly", hourlyRate:183 };
const records: AttendanceRecord[] = [
  { id:"1", employeeId:"e1", clockIn:"2026-12-01T09:00:00", clockOut:"2026-12-01T17:30:00" },
  { id:"2", employeeId:"e1", clockIn:"2026-12-02T09:00:00", clockOut:"2026-12-02T17:00:00" },
  { id:"3", employeeId:"e1", clockIn:"2026-12-03T09:00:00" },
  { id:"4", employeeId:"other", clockIn:"2026-12-02T09:00:00", clockOut:"2026-12-02T18:00:00" },
];
describe("payroll period calculation",()=>{
  it("pairs only completed shifts for the selected employee and inclusive date range",()=>{
    const result=calculatePayroll(employee,records,new Date(2026,11,1),new Date(2026,11,2));
    expect(result.attendanceDays).toBe(2); expect(result.totalHours).toBe(16.5); expect(result.basePay).toBe(3020);
  });
  it("rounds total hours to 0.1 and applies integer adjustments",()=>{
    const result=calculatePayroll(employee,[{id:"x",employeeId:"e1",clockIn:"2026-12-01T09:00:00",clockOut:"2026-12-01T09:26:00"}],new Date(2026,11,1),new Date(2026,11,1),{bonus:50.4,deduction:20.7,note:"核對"});
    expect(result.totalHours).toBe(0.4); expect(result.basePay).toBe(73); expect(result.netPay).toBe(102); expect(result.note).toBe("核對");
  });
  it("uses monthly salary and creates a text-only ESC/POS slip with cut",()=>{
    const result=calculatePayroll({...employee,payScheme:"monthly",monthlySalary:32000},records,new Date(2026,11,1),new Date(2026,11,31));
    expect(result.basePay).toBe(32000);
    const bytes=Array.from(formatPayrollSlip(result,"橘點小館"));
    const raw=String.fromCharCode(...bytes);
    expect(raw).toContain("\x1b@"); expect(bytes.slice(-4)).toEqual([29,86,65,3]); expect(bytes.join(",")).not.toContain("29,118,48");
  });
});
