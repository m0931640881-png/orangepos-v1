import type { AttendanceRecord, Employee } from "./types";
import { encodeBig5 } from "./big5-codec";

export type PayrollAdjustment = { bonus: number; deduction: number; note: string };
export type PayrollDay = { date: string; shifts: number; minutes: number; hours: number; clockIns: string[]; clockOuts: string[] };
export type PayrollSummary = { employee: Employee; startDate: Date; endDate: Date; attendanceDays: number; totalHours: number; basePay: number; bonus: number; deduction: number; netPay: number; note: string; days: PayrollDay[] };
const dayKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`;
const roundMoney = (amount: number) => Math.round(Number.isFinite(amount) ? amount : 0);

export function calculatePayroll(employee: Employee, records: AttendanceRecord[], startDate: Date, endDate: Date, adjustment: PayrollAdjustment = { bonus: 0, deduction: 0, note: "" }): PayrollSummary {
  const start = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
  const end = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate(), 23, 59, 59, 999);
  const byDay = new Map<string, PayrollDay>();
  for (const record of records) {
    if (record.employeeId !== employee.id) continue;
    const inAt = new Date(record.clockIn);
    const outAt = record.clockOut ? new Date(record.clockOut) : null;
    if (!Number.isFinite(inAt.getTime()) || inAt < start || inAt > end || !outAt || !Number.isFinite(outAt.getTime()) || outAt <= inAt) continue;
    const key = dayKey(inAt);
    const item = byDay.get(key) ?? { date: key, shifts: 0, minutes: 0, hours: 0, clockIns: [], clockOuts: [] };
    const minutes = Math.round((outAt.getTime()-inAt.getTime())/60000);
    item.shifts += 1; item.minutes += minutes; item.clockIns.push(inAt.toLocaleTimeString("zh-TW", { hour:"2-digit", minute:"2-digit", hour12:false })); item.clockOuts.push(outAt.toLocaleTimeString("zh-TW", { hour:"2-digit", minute:"2-digit", hour12:false }));
    byDay.set(key,item);
  }
  const days = [...byDay.values()].sort((a,b)=>a.date.localeCompare(b.date)).map(item=>({...item,hours:Math.round(item.minutes/60*10)/10}));
  const totalHours = Math.round(days.reduce((sum,item)=>sum+item.minutes,0)/60*10)/10;
  const basePay = employee.payScheme === "monthly" ? roundMoney(employee.monthlySalary ?? 0) : roundMoney(totalHours * (employee.hourlyRate ?? 0));
  const bonus = roundMoney(adjustment.bonus), deduction = roundMoney(adjustment.deduction);
  return { employee, startDate:start, endDate:end, attendanceDays:days.length, totalHours, basePay, bonus, deduction, netPay:Math.max(0,basePay+bonus-deduction), note:adjustment.note.trim(), days };
}

const ESC = "\x1b", GS = "\x1d";
const width = (value: string) => Array.from(value).reduce((sum,ch)=>sum+(ch.codePointAt(0)! > 0xff ? 2 : 1),0);
const clean = (value: unknown) => String(value ?? "").replace(/[\r\n\t\x00-\x1f]/g," ").trim();
const fit = (value: string, max: number) => { let out="", used=0; for(const ch of Array.from(value)){const cells=ch.codePointAt(0)!>0xff?2:1;if(used+cells>max)break;out+=ch;used+=cells;} return out; };
const row = (left: string, right: string) => { const l=fit(clean(left),30), r=fit(clean(right),12); return l+" ".repeat(Math.max(1,42-width(l)-width(r)))+r; };
const money = (value: number) => `$${Math.round(value).toLocaleString("zh-TW")}`;
export function formatPayrollSlip(summary: PayrollSummary, merchantName: string): Uint8Array {
  const date = (d: Date) => `${d.getFullYear()}/${String(d.getMonth()+1).padStart(2,"0")}/${String(d.getDate()).padStart(2,"0")}`;
  const lines = [
    fit(clean(merchantName)||"橘點 POS",42), "【員工薪資明細單】", `期間：${date(summary.startDate)} 至 ${date(summary.endDate)}`,
    `姓名：${clean(summary.employee.name)}`, `工號：${clean(summary.employee.employeeNumber)}`,
    row("計薪方式", summary.employee.payScheme === "monthly" ? `月薪 ${money(summary.employee.monthlySalary??0)}` : `時薪 ${money(summary.employee.hourlyRate??0)}`),
    row("出勤天數", `${summary.attendanceDays} 天`), row("總工時", `${summary.totalHours.toFixed(1)} 小時`), "-".repeat(42),
    row("基本薪資",money(summary.basePay)), ...(summary.bonus ? [row("加班費／獎金",money(summary.bonus))] : []), ...(summary.deduction ? [row("請假／其他扣款",`-${money(summary.deduction)}`)] : []),
    ...(summary.note ? [`備註：${fit(clean(summary.note),36)}`] : []), "-".repeat(42), row("實發薪資",money(summary.netPay)), "", "員工簽收：＿＿＿＿＿＿＿＿＿＿", "", "",
  ];
  const payload = `${ESC}@${ESC}a\x01${GS}!\x00${ESC}E\x01${lines.join("\n")}\n${ESC}E\x00${ESC}a\x00\n\n\n${GS}V\x41\x03`;
  return Uint8Array.from(encodeBig5(payload));
}

export function formatPayrollEmail(summary: PayrollSummary, merchantName: string) {
  const month = `${summary.startDate.getFullYear()}年${String(summary.startDate.getMonth()+1).padStart(2,"0")}月`;
  const subject = `【${clean(merchantName)||"橘點小館"}】${month} 薪資明細單 - ${clean(summary.employee.name)}`;
  const body = [subject,"",`結算期間：${summary.startDate.toLocaleDateString("zh-TW")} 至 ${summary.endDate.toLocaleDateString("zh-TW")}`,`員工：${summary.employee.name}（工號 ${summary.employee.employeeNumber}）`,`計薪方式：${summary.employee.payScheme === "monthly" ? `月薪 ${money(summary.employee.monthlySalary??0)}` : `時薪 ${money(summary.employee.hourlyRate??0)}`}`,`出勤天數：${summary.attendanceDays} 天`,`總工時：${summary.totalHours.toFixed(1)} 小時`,`基本薪資：${money(summary.basePay)}`,`加班費／獎金：${money(summary.bonus)}`,`扣款：${money(summary.deduction)}`,`實發薪資：${money(summary.netPay)}`,summary.note?`備註：${summary.note}`:"", "每日明細：",...summary.days.map(day=>`${day.date}　${day.clockIns.join("、")}–${day.clockOuts.join("、")}　${day.hours.toFixed(1)} 小時`),"","員工簽收：＿＿＿＿＿＿＿＿＿＿"].filter(Boolean).join("\n");
  return { subject, body };
}
