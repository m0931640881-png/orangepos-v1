import * as MailComposer from "expo-mail-composer";
import * as Sharing from "expo-sharing";
import { buildHandoverWorkbook, getHandoverEmailBody, getHandoverEmailSubject, getHandoverFileName, XLSX_MIME_TYPE } from "./handover-workbook";
import { writeBinaryFileToAppDocuments } from "./usb-storage";
import type { HandoverReport } from "./revenue";

export async function sendHandoverEmail(report: HandoverReport, recipients: string[]): Promise<string> {
  const fileName = getHandoverFileName(report);
  const file = await writeBinaryFileToAppDocuments(fileName, buildHandoverWorkbook(report), XLSX_MIME_TYPE);
  const savedAt = `檔名：${file.fileName}；位置：${file.uri}`;

  if (await MailComposer.isAvailableAsync()) {
    const result = await MailComposer.composeAsync({
      recipients,
      subject: getHandoverEmailSubject(report),
      body: getHandoverEmailBody(report),
      attachments: [file.uri],
    });
    if (result.status === MailComposer.MailComposerStatus.CANCELLED) {
      return `已取消郵件草稿；交班已記錄，Excel 已保存至 App Documents（${savedAt}），郵件未寄出。`;
    }
    if (result.status === MailComposer.MailComposerStatus.SENT) {
      return `Excel 已保存至 App Documents（${savedAt}）；郵件 App 回報已送出，實際投遞仍由郵件服務處理。`;
    }
    if (result.status === MailComposer.MailComposerStatus.SAVED) {
      return `Excel 已保存至 App Documents（${savedAt}）；郵件草稿已儲存但尚未寄出，請到郵件 App 開啟草稿並按寄出。`;
    }
    return `Excel 已保存至 App Documents（${savedAt}）並附在郵件草稿；請核對收件人後自行確認寄出。`;
  }

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(file.uri, {
      mimeType: XLSX_MIME_TYPE,
      dialogTitle: "分享交接班 Excel",
      UTI: "org.openxmlformats.spreadsheetml.sheet",
    });
    return `Excel 已保存至 App Documents（${savedAt}）並開啟系統分享；請選擇郵件 App、補上收件人後自行寄出。`;
  }
  throw new Error(`Excel 已保存至 App Documents（${savedAt}），但此裝置沒有可用的郵件或檔案分享功能；Excel 尚未寄出。`);
}
