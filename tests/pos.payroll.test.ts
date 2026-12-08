import { describe, expect, it } from "vitest";
import { calculatePayroll, createManualPayrollTestRecord, formatPayrollEmail, formatPayrollSlip } from "../lib/pos/payroll";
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
    expect(result.attendanceDays).toBe(2); expect(result.totalHours).toBe(16.5); expect(result.normalHours).toBe(16); expect(result.overtimeHours).toBe(0.5); expect(result.basePay).toBe(2928); expect(result.overtimePay).toBe(123);
  });
  it("rounds total hours to 0.1 and applies integer adjustments",()=>{
    const result=calculatePayroll(employee,[{id:"x",employeeId:"e1",clockIn:"2026-12-01T09:00:00",clockOut:"2026-12-01T09:26:00"}],new Date(2026,11,1),new Date(2026,11,1),{bonus:50.4,deduction:20.7,note:"核對"});
    expect(result.totalHours).toBe(0.4); expect(result.basePay).toBe(73); expect(result.netPay).toBe(102); expect(result.note).toBe("核對");
  });
  it("uses monthly salary and creates a text-only ESC/POS slip with cut",()=>{
    const result=calculatePayroll({...employee,payScheme:"monthly",monthlySalary:32000},records,new Date(2026,11,1),new Date(2026,11,31));
    expect(result.basePay).toBe(32000);
    const bytes=Array.from(formatPayrollSlip(result,"橘點小館"));
    expect(bytes.slice(0,5)).toEqual([27,64,29,33,0]);
    expect(bytes.slice(-4)).toEqual([29,86,66,0]);
    expect(bytes.slice(-8,-4)).toEqual([10,10,10,10]);
    expect(bytes.some((byte,index)=>byte===27&&bytes[index+1]===77)).toBe(false);
    expect(bytes.join(",")).not.toContain("29,118,48");
  });
  it("deducts each shift break and applies daily overtime multipliers after 8 regular hours",()=>{
    const result=calculatePayroll({...employee,breakMinutesPerShift:60},[
      {id:"long",employeeId:"e1",clockIn:"2026-12-04T09:00:00",clockOut:"2026-12-04T21:00:00"},
    ],new Date(2026,11,4),new Date(2026,11,4));
    expect(result.totalHours).toBe(11);
    expect(result.normalHours).toBe(8);
    expect(result.overtimeHours).toBe(3);
    expect(result.basePay).toBe(1464);
    expect(result.overtimePay).toBe(796);
    expect(result.netPay).toBe(2260);
    expect(result.days[0]).toMatchObject({normalMinutes:480,overtimeMinutes:180});
  });
  it("rolls work after 16 daily overtime hours into the next day's regular hours",()=>{
    const testEmployee={...employee,hourlyRate:100};
    const longTestRecord=createManualPayrollTestRecord(testEmployee,new Date(2026,11,4),30);
    const result=calculatePayroll(testEmployee,[longTestRecord],new Date(2026,11,4),new Date(2026,11,4));
    expect(result.attendanceDays).toBe(2);
    expect(result.totalHours).toBe(30);
    expect(result.normalHours).toBe(14);
    expect(result.overtimeHours).toBe(16);
    expect(result.basePay).toBe(1400);
    expect(result.overtimePay).toBe(2606);
    expect(result.netPay).toBe(4006);
    expect(result.days[0]).toMatchObject({date:"2026-12-04",minutes:1440,normalMinutes:480,overtimeMinutes:960});
    expect(result.days[1]).toMatchObject({date:"2026-12-05",minutes:360,normalMinutes:360,overtimeMinutes:0});
    expect(result.days[1].clockIns).toContain("跨日續班");
  });
  it("enforces the daily overtime cap across multiple shifts starting on the same date",()=>{
    const result=calculatePayroll({...employee,hourlyRate:100},[
      {id:"first",employeeId:"e1",clockIn:"2026-12-04T00:00:00",clockOut:"2026-12-04T14:00:00"},
      {id:"second",employeeId:"e1",clockIn:"2026-12-04T14:00:00",clockOut:"2026-12-05T04:00:00"},
    ],new Date(2026,11,4),new Date(2026,11,4));
    expect(result.totalHours).toBe(28);
    expect(result.normalHours).toBe(12);
    expect(result.overtimeHours).toBe(16);
    expect(result.days[0]).toMatchObject({date:"2026-12-04",minutes:1440,normalMinutes:480,overtimeMinutes:960});
    expect(result.days[1]).toMatchObject({date:"2026-12-05",minutes:240,normalMinutes:240,overtimeMinutes:0});
  });
  it("試算手動測試工時時只建立記憶體紀錄並計入休息扣除與實發金額",()=>{
    const testEmployee={...employee,breakMinutesPerShift:30};
    const testRecord=createManualPayrollTestRecord(testEmployee,new Date(2026,11,5),9);
    const result=calculatePayroll(testEmployee,[testRecord],new Date(2026,11,5),new Date(2026,11,5),{bonus:50,deduction:25,note:"手動測試工時 9.0 小時"});
    expect(testRecord.id).toBe("manual-payroll-test");
    expect(result.attendanceDays).toBe(1);
    expect(result.totalHours).toBe(9);
    expect(result.normalHours).toBe(8);
    expect(result.overtimeHours).toBe(1);
    expect(result.basePay).toBe(1464);
    expect(result.overtimePay).toBe(245);
    expect(result.netPay).toBe(1734);
    expect(result.note).toContain("手動測試工時");
  });
  it("includes computed overtime and each day's hours in the email statement",()=>{
    const summary=calculatePayroll(employee,records,new Date(2026,11,1),new Date(2026,11,2));
    const email=formatPayrollEmail(summary,"橘點小館");
    expect(email.subject).toContain("薪資明細單");
    expect(email.body).toContain("加班時數：0.5 小時");
    expect(email.body).toContain("加班費：$123");
    expect(email.body).toContain("每日打卡明細");
  });
});
