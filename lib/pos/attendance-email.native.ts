import * as MailComposer from "expo-mail-composer";
import { writeBinaryFileToAppDocuments } from "./usb-storage";
import type { AttendanceReportEmailPayload } from "./attendance-email-content";
import { XLSX_MIME_TYPE } from "./attendance-workbook";

export async function sendEmployeeAttendanceEmail(payload: AttendanceReportEmailPayload): Promise<string> {
  const file = await writeBinaryFileToAppDocuments(payload.fileName, payload.bytes, XLSX_MIME_TYPE);
  const savedAt = `檔名：${file.fileName}；位置：${file.uri}`;
  if (!payload.recipients.length) return `工時 Excel 已保存至 App Documents（${savedAt}）；尚未設定 Email 收件人，未開啟郵件流程。`;
  if (!(await MailComposer.isAvailableAsync())) return `工時 Excel 已保存至 App Documents（${savedAt}）；此裝置沒有可用的郵件撰寫器。`;
  const result = await MailComposer.composeAsync({
    recipients: payload.recipients,
    subject: payload.subject,
    body: payload.body,
    attachments: [file.uri],
  });
  if (result.status === MailComposer.MailComposerStatus.CANCELLED) return `Excel 已保存至 App Documents（${savedAt}）；郵件草稿已取消，工時紀錄仍保存在本機。`;
  if (result.status === MailComposer.MailComposerStatus.SENT) return `Excel 已保存至 App Documents（${savedAt}）；郵件 App 回報已送出，實際投遞仍由郵件服務處理。`;
  if (result.status === MailComposer.MailComposerStatus.SAVED) return `Excel 已保存至 App Documents（${savedAt}）；郵件草稿已保存但尚未寄出，請至郵件 App 開啟草稿並按寄出。`;
  return `工時 Excel 已保存至 App Documents（${savedAt}）並附在郵件草稿；請核對收件人後自行確認寄出。`;
}
