export function getDateAuthorizationCode(date: Date): string {
  const monthDay = Number(`${String(date.getMonth() + 1).padStart(2, "0")}${String(date.getDate()).padStart(2, "0")}`);
  const weekdayNumber = date.getDay() === 0 ? 7 : date.getDay();
  return String(monthDay * weekdayNumber);
}

export function isDateAuthorizationCodeValid(value: string, date: Date): boolean {
  return value.trim() === getDateAuthorizationCode(date);
}

export function getMachineBoundAuthorizationCode(baseCode: string | number, machineCode: string | number): string {
  const base = Number(baseCode);
  const machine = Number(machineCode);
  if (!Number.isSafeInteger(base) || !Number.isSafeInteger(machine)) return "";
  return String(base + machine);
}

export function getAuthorizationDateLabel(date: Date): string {
  const weekday = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"][date.getDay()];
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日（${weekday}）`;
}
