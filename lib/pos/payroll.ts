import type { AttendanceRecord, Employee } from "./types";
import { encodeBig5 } from "./big5-codec";
import { MAX_OVERTIME_MINUTES_PER_DAY, MAX_WORK_MINUTES_PER_DAY, NORMAL_WORK_MINUTES_PER_DAY } from "./attendance-pay";

export type PayrollAdjustment = { bonus: number; deduction: number; note: string };
export type PayrollDay = {
  date: string;
  shifts: number;
  minutes: number;
  hours: number;
  normalHours: number;
  overtimeHours: number;
  normalMinutes: number;
  overtimeMinutes: number;
  overtimePay: number;
  clockIns: string[];
  clockOuts: string[];
};
export type PayrollSummary = {
  employee: Employee;
  startDate: Date;
  endDate: Date;
  attendanceDays: number;
  totalHours: number;
  normalHours: number;
  overtimeHours: number;
  basePay: number;
  overtimePay: number;
  bonus: number;
  deduction: number;
  netPay: number;
  note: string;
  days: PayrollDay[];
};

const dayKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const roundMoney = (amount: number) => Math.round(Number.isFinite(amount) ? amount : 0);
const roundHours = (minutes: number) => Math.round(minutes / 6) / 10;
const nonNegative = (value: unknown, fallback: number) => typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;

function overtimePay(employee: Employee, overtimeMinutes: number): number {
  if (overtimeMinutes <= 0) return 0;
  const baseHourlyRate = employee.payScheme === "monthly"
    ? nonNegative(employee.monthlySalary, 0) / 30 / 8
    : nonNegative(employee.hourlyRate, 0);
  if (employee.payScheme !== "monthly" && employee.hourlyOvertimeEnabled === false) {
    return overtimeMinutes / 60 * baseHourlyRate;
  }
  if (typeof employee.customOvertimeHourlyRate === "number" && Number.isFinite(employee.customOvertimeHourlyRate) && employee.customOvertimeHourlyRate >= 0) {
    return overtimeMinutes / 60 * employee.customOvertimeHourlyRate;
  }
  const firstMultiplier = nonNegative(employee.overtimeFirstTwoMultiplier, 1.34);
  const laterMultiplier = nonNegative(employee.overtimeAfterTwoMultiplier, 1.67);
  const firstTierMinutes = Math.min(120, overtimeMinutes);
  const laterTierMinutes = Math.max(0, overtimeMinutes - firstTierMinutes);
  return firstTierMinutes / 60 * baseHourlyRate * firstMultiplier
    + laterTierMinutes / 60 * baseHourlyRate * laterMultiplier;
}

/** Creates an in-memory-only attendance pair for payroll previews; callers must not persist it. */
export function createManualPayrollTestRecord(employee: Employee, workDate: Date, workHours: number): AttendanceRecord {
  const hours = Math.max(0, Math.min(48, Number.isFinite(workHours) ? workHours : 0));
  const clockIn = new Date(workDate.getFullYear(), workDate.getMonth(), workDate.getDate(), 9, 0, 0, 0);
  const breakMinutes = Math.floor(nonNegative(employee.breakMinutesPerShift, 0));
  const clockOut = new Date(clockIn.getTime() + (hours * 60 + breakMinutes) * 60_000);
  return {
    id: "manual-payroll-test",
    employeeId: employee.id,
    clockIn: clockIn.toISOString(),
    clockOut: clockOut.toISOString(),
  };
}

export function calculatePayroll(
  employee: Employee,
  records: AttendanceRecord[],
  startDate: Date,
  endDate: Date,
  adjustment: PayrollAdjustment = { bonus: 0, deduction: 0, note: "" },
): PayrollSummary {
  const start = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
  const end = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate(), 23, 59, 59, 999);
  const byDay = new Map<string, PayrollDay>();
  const breakPerShift = Math.floor(nonNegative(employee.breakMinutesPerShift, 0));

  for (const record of [...records].sort((a, b) => Date.parse(a.clockIn) - Date.parse(b.clockIn))) {
    if (record.employeeId !== employee.id) continue;
    const inAt = new Date(record.clockIn);
    const outAt = record.clockOut ? new Date(record.clockOut) : null;
    if (!Number.isFinite(inAt.getTime()) || inAt < start || inAt > end || !outAt || !Number.isFinite(outAt.getTime()) || outAt <= inAt) continue;

    const elapsedMinutes = Math.floor((outAt.getTime() - inAt.getTime()) / 60_000);
    let remainingMinutes = Math.max(0, elapsedMinutes - Math.min(elapsedMinutes, breakPerShift));
    let workDate = new Date(inAt.getFullYear(), inAt.getMonth(), inAt.getDate());
    let firstSegment = true;
    while (remainingMinutes > 0) {
      const key = dayKey(workDate);
      const item: PayrollDay = byDay.get(key) ?? {
        date: key, shifts: 0, minutes: 0, hours: 0, normalHours: 0, overtimeHours: 0, normalMinutes: 0, overtimeMinutes: 0, overtimePay: 0, clockIns: [], clockOuts: [],
      };
      const usedMinutes = item.normalMinutes + item.overtimeMinutes;
      const dailyCapacity = Math.max(0, MAX_WORK_MINUTES_PER_DAY - usedMinutes);
      if (dailyCapacity === 0) {
        workDate = new Date(workDate.getFullYear(), workDate.getMonth(), workDate.getDate() + 1);
        continue;
      }
      const segmentMinutes = Math.min(remainingMinutes, dailyCapacity);
      const normalCapacity = Math.max(0, NORMAL_WORK_MINUTES_PER_DAY - item.normalMinutes);
      const segmentNormalMinutes = Math.min(segmentMinutes, normalCapacity);
      const segmentOvertimeMinutes = Math.min(MAX_OVERTIME_MINUTES_PER_DAY - item.overtimeMinutes, segmentMinutes - segmentNormalMinutes);
      item.minutes += segmentNormalMinutes + segmentOvertimeMinutes;
      item.normalMinutes += segmentNormalMinutes;
      item.overtimeMinutes += segmentOvertimeMinutes;
      item.shifts += 1;
      item.clockIns.push(firstSegment ? inAt.toLocaleTimeString("zh-TW", { hour: "2-digit", minute: "2-digit", hour12: false }) : "跨日續班");
      item.clockOuts.push(remainingMinutes === segmentMinutes ? outAt.toLocaleTimeString("zh-TW", { hour: "2-digit", minute: "2-digit", hour12: false }) : "跨日續班");
      byDay.set(key, item);
      remainingMinutes -= segmentMinutes;
      firstSegment = false;
      if (remainingMinutes > 0) workDate = new Date(workDate.getFullYear(), workDate.getMonth(), workDate.getDate() + 1);
    }
  }

  const days = [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date)).map((day) => {
    return {
      ...day,
      hours: roundHours(day.minutes),
      normalHours: roundHours(day.normalMinutes),
      overtimeHours: roundHours(day.overtimeMinutes),
      overtimePay: overtimePay(employee, day.overtimeMinutes),
    };
  });
  const allMinutes = days.reduce((sum, day) => sum + day.minutes, 0);
  const normalMinutes = days.reduce((sum, day) => sum + day.normalMinutes, 0);
  const overtimeMinutes = days.reduce((sum, day) => sum + day.overtimeMinutes, 0);
  const computedOvertimePay = days.reduce((sum, day) => sum + day.overtimePay, 0);
  const hourlyRate = nonNegative(employee.hourlyRate, 0);
  const normalHours = roundHours(normalMinutes);
  const basePay = employee.payScheme === "monthly"
    ? roundMoney(nonNegative(employee.monthlySalary, 0))
    : roundMoney(normalHours * hourlyRate);
  const overtimePayAmount = roundMoney(computedOvertimePay);
  const bonus = roundMoney(nonNegative(adjustment.bonus, 0));
  const deduction = roundMoney(nonNegative(adjustment.deduction, 0));
  const netPay = Math.max(0, basePay + overtimePayAmount + bonus - deduction);

  return {
    employee,
    startDate: start,
    endDate: end,
    attendanceDays: days.length,
    totalHours: roundHours(allMinutes),
    normalHours,
    overtimeHours: roundHours(overtimeMinutes),
    basePay,
    overtimePay: overtimePayAmount,
    bonus,
    deduction,
    netPay,
    note: String(adjustment.note ?? "").trim(),
    days,
  };
}

const ESC = "\x1b";
const GS = "\x1d";
const width = (value: string) => Array.from(value).reduce((sum, ch) => sum + (ch.codePointAt(0)! > 0xff ? 2 : 1), 0);
const clean = (value: unknown) => String(value ?? "").replace(/[\r\n\t\x00-\x1f]/g, " ").trim();
const fit = (value: string, maxCells: number) => {
  let output = "";
  let used = 0;
  for (const character of Array.from(value)) {
    const cells = character.codePointAt(0)! > 0xff ? 2 : 1;
    if (used + cells > maxCells) break;
    output += character;
    used += cells;
  }
  return output;
};
const wrapCells = (value: string, maxCells: number) => {
  const lines: string[] = [];
  let output = "";
  let used = 0;
  for (const character of Array.from(clean(value))) {
    const cells = character.codePointAt(0)! > 0xff ? 2 : 1;
    if (used + cells > maxCells && output) {
      lines.push(output);
      output = "";
      used = 0;
    }
    if (cells <= maxCells) {
      output += character;
      used += cells;
    }
  }
  if (output || lines.length === 0) lines.push(output);
  return lines;
};
const row = (left: string, right: string) => {
  const leftText = fit(clean(left), 28);
  const rightText = fit(clean(right), 12);
  return leftText + " ".repeat(Math.max(2, 42 - width(leftText) - width(rightText))) + rightText;
};
const money = (value: number) => `$${Math.round(value).toLocaleString("zh-TW")}`;
const dateLabel = (date: Date) => `${date.getFullYear()}/${String(date.getMonth() + 1).padStart(2, "0")}/${String(date.getDate()).padStart(2, "0")}`;

export function formatPayrollSlip(summary: PayrollSummary, merchantName: string, title = "【員工薪資明細單】"): Uint8Array {
  const center = (text: string) => `${ESC}a\x01${fit(clean(text), 42)}\n${ESC}a\x00`;
  const lines = [
    `${ESC}@${GS}!\x00${ESC}E\x01`,
    center(clean(merchantName) || "橘點 POS"),
    center(title),
    `${ESC}a\x00期間：${dateLabel(summary.startDate)} 至 ${dateLabel(summary.endDate)}\n`,
    `姓名：${fit(clean(summary.employee.name), 34)}\n`,
    `工號：${fit(clean(summary.employee.employeeNumber), 34)}\n`,
    `${row("計薪方式", summary.employee.payScheme === "monthly" ? `月薪 ${money(summary.employee.monthlySalary ?? 0)}/月` : `時薪 ${money(summary.employee.hourlyRate ?? 0)}/時`)}\n`,
    `${row("出勤天數", `${summary.attendanceDays} 天`)}\n`,
    `${row("正常工時", `${summary.normalHours.toFixed(1)} 小時`)}\n`,
    `${row("加班時數", `${summary.overtimeHours.toFixed(1)} 小時`)}\n`,
    `${GS}!\x00${"-".repeat(42)}\n`,
    `${row("基本薪資", money(summary.basePay))}\n`,
    `${row("加班費", money(summary.overtimePay))}\n`,
    `${row("其他獎金／津貼", money(summary.bonus))}\n`,
    `${row("請假／其他扣款", `-${money(summary.deduction)}`)}\n`,
    ...(summary.note ? [`備註：${fit(clean(summary.note), 36)}\n`] : []),
    `${GS}!\x00${"-".repeat(42)}\n`,
    `${row("實發薪資總額", money(summary.netPay))}\n`,
    `${GS}!\x00${"-".repeat(42)}\n`,
    "逐日出勤明細\n",
    ...summary.days.flatMap((day) => [
      ...wrapCells(`日期 ${day.date}　班次 ${day.shifts}`, 42),
      ...wrapCells(`上班 ${day.clockIns.join("、") || "—"}`, 42),
      ...wrapCells(`下班 ${day.clockOuts.join("、") || "—"}`, 42),
      ...wrapCells(`有效 ${day.hours.toFixed(1)} 小時／正常 ${day.normalHours.toFixed(1)} 小時`, 42),
      ...wrapCells(`加班 ${day.overtimeHours.toFixed(1)} 小時　加班費 ${money(day.overtimePay)}`, 42),
      "",
    ].map((line) => `${fit(line, 42)}\n`)),
    ...(summary.days.length ? [`${GS}!\x00${"-".repeat(42)}\n`] : []),
    "\n員工簽收：＿＿＿＿＿＿\n",
    `${ESC}E\x00${ESC}a\x00\n\n\n\n${GS}V\x42\x00`,
  ];
  return Uint8Array.from(encodeBig5(lines.join("")));
}

export function formatPayrollEmail(summary: PayrollSummary, merchantName: string, termination = false) {
  const month = `${summary.startDate.getFullYear()}年${String(summary.startDate.getMonth() + 1).padStart(2, "0")}月`;
  const subject = `【${clean(merchantName) || "橘點小館"}】${month} ${termination ? "離職薪資明細單" : "薪資明細單"} - ${clean(summary.employee.name)}`;
  const body = [
    subject,
    "",
    `結算期間：${dateLabel(summary.startDate)} 至 ${dateLabel(summary.endDate)}`,
    `員工：${clean(summary.employee.name)}（工號 ${clean(summary.employee.employeeNumber)}）`,
    `計薪方式：${summary.employee.payScheme === "monthly" ? `月薪 ${money(summary.employee.monthlySalary ?? 0)}/月` : `時薪 ${money(summary.employee.hourlyRate ?? 0)}/時`}`,
    `出勤天數：${summary.attendanceDays} 天`,
    `正常工時：${summary.normalHours.toFixed(1)} 小時`,
    `加班時數：${summary.overtimeHours.toFixed(1)} 小時`,
    `基本薪資：${money(summary.basePay)}`,
    `加班費：${money(summary.overtimePay)}`,
    `其他獎金／津貼：${money(summary.bonus)}`,
    `請假／其他扣款：${money(summary.deduction)}`,
    `實發薪資總額：${money(summary.netPay)}`,
    ...(summary.note ? [`薪資備註：${clean(summary.note)}`] : []),
    "",
    "每日打卡明細：",
    ...summary.days.map((day) => `${day.date}　上班 ${day.clockIns.join("、")}／下班 ${day.clockOuts.join("、")}　正常 ${roundHours(day.normalMinutes).toFixed(1)} 小時／加班 ${roundHours(day.overtimeMinutes).toFixed(1)} 小時　加班費 ${money(day.overtimePay)}`),
    "",
    "員工簽收：＿＿＿＿＿＿",
  ].join("\n");
  return { subject, body };
}
