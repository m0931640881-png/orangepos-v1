import { getAttendanceEmailBody, getAttendanceEmailSubject, type AttendanceEmailDetails } from "./attendance-email-content";
import { buildEmployeeAttendanceWorkbook, getAttendanceFileName, XLSX_MIME_TYPE } from "./attendance-workbook";

export async function sendEmployeeAttendanceEmail(details: AttendanceEmailDetails, recipients: string[]): Promise<string> {
  if (!recipients.length) throw new Error("尚未設定 Email 收件人。");
  const bytes = buildEmployeeAttendanceWorkbook(details);
  const blobBuffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(blobBuffer).set(bytes);
  const blob = new Blob([blobBuffer], { type: XLSX_MIME_TYPE });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = getAttendanceFileName(details);
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);
  const query = new URLSearchParams({ subject: getAttendanceEmailSubject(details), body: getAttendanceEmailBody(details) });
  const to = recipients.map((email) => encodeURIComponent(email)).join(",");
  window.location.href = `mailto:${to}?${query.toString()}`;
  return "員工工時 Excel 已下載並嘗試開啟預填郵件草稿；請在郵件 App 手動附加該 Excel 並按寄出。";
}
