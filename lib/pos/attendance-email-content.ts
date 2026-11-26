import { formatWorkDuration } from "./attendance";

export type AttendanceEmailDetails = {
  employeeNumber: string;
  employeeName: string;
  date: string;
  clockIn: string;
  clockOut: string;
  dailyWorkMinutes: number;
  monthlyWorkMinutes: number;
};

export function getAttendanceEmailSubject(details: AttendanceEmailDetails): string {
  return `員工工時紀錄｜${details.date}｜${details.employeeName}（${details.employeeNumber}）`;
}

export function getAttendanceEmailBody(details: AttendanceEmailDetails): string {
  return [
    "橘點 POS 員工工時紀錄",
    `工號：${details.employeeNumber}`,
    `姓名：${details.employeeName}`,
    `日期：${details.date}`,
    `上班打卡時間：${details.clockIn}`,
    `下班時間：${details.clockOut}`,
    `日工作總時：${formatWorkDuration(details.dailyWorkMinutes)}`,
    `月工作總時：${formatWorkDuration(details.monthlyWorkMinutes)}`,
  ].join("\n");
}
