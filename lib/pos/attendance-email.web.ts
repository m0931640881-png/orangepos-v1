import type { AttendanceReportEmailPayload } from "./attendance-email-content";
import { XLSX_MIME_TYPE } from "./attendance-workbook";

export async function sendEmployeeAttendanceEmail(payload: AttendanceReportEmailPayload): Promise<string> {
  if (!payload.recipients.length) throw new Error("尚未設定 Email 收件人。");
  const blobBuffer = new ArrayBuffer(payload.bytes.byteLength);
  new Uint8Array(blobBuffer).set(payload.bytes);
  const blob = new Blob([blobBuffer], { type: XLSX_MIME_TYPE });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = payload.fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);
  const query = new URLSearchParams({ subject: payload.subject, body: payload.body });
  const to = payload.recipients.map((email) => encodeURIComponent(email)).join(",");
  window.location.href = `mailto:${to}?${query.toString()}`;
  return `工時 Excel 已送交瀏覽器下載：${payload.fileName}（實際下載位置依瀏覽器設定）；請在郵件 App 手動附加該 Excel 並按寄出。`;
}
