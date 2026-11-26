export type AttendanceReportEmailSummary = {
  startDate: string;
  endDate: string;
  recordCount: number;
  employeeCount: number;
};

export type AttendanceReportEmailPayload = {
  fileName: string;
  bytes: Uint8Array;
  recipients: string[];
  subject: string;
  body: string;
};

export function getAttendanceEmailSubject(report: AttendanceReportEmailSummary): string {
  return `橘點 POS 員工工時報表｜${report.startDate} 至 ${report.endDate}`;
}

export function getAttendanceEmailBody(report: AttendanceReportEmailSummary): string {
  return [
    "橘點 POS 員工工時報表",
    `統計期間：${report.startDate} 至 ${report.endDate}`,
    `員工人數：${report.employeeCount}`,
    `打卡班次：${report.recordCount} 筆`,
    "Excel 附件欄位：工號、姓名、日期、上班打卡時間、下班時間、日工作總時、月工作總時。",
  ].join("\n");
}
