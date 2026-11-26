import * as MailComposer from "expo-mail-composer";
import { File, Paths } from "expo-file-system";
import { getAttendanceEmailBody, getAttendanceEmailSubject, type AttendanceEmailDetails } from "./attendance-email-content";
import { buildEmployeeAttendanceWorkbook, getAttendanceFileName } from "./attendance-workbook";

export async function sendEmployeeAttendanceEmail(details: AttendanceEmailDetails, recipients: string[]): Promise<string> {
  if (!recipients.length) throw new Error("尚未設定 Email 收件人。");
  if (!(await MailComposer.isAvailableAsync())) throw new Error("此裝置沒有可用的郵件撰寫器。");
  const file = new File(Paths.cache, getAttendanceFileName(details));
  file.write(buildEmployeeAttendanceWorkbook(details));
  const result = await MailComposer.composeAsync({
    recipients,
    subject: getAttendanceEmailSubject(details),
    body: getAttendanceEmailBody(details),
    attachments: [file.uri],
  });
  if (result.status === MailComposer.MailComposerStatus.CANCELLED) return "已產生工時 Excel，但郵件草稿已取消；工時紀錄仍保存在本機。";
  if (result.status === MailComposer.MailComposerStatus.SENT) return "已附上工時 Excel；郵件 App 回報已送出，實際投遞仍由郵件服務處理。";
  if (result.status === MailComposer.MailComposerStatus.SAVED) return "已附上工時 Excel，郵件草稿已保存但尚未寄出；請至郵件 App 開啟草稿並按寄出。";
  return "已產生並附上工時 Excel，請核對收件人後自行確認寄出。";
}
