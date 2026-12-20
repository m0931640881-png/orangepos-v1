import * as MailComposer from "expo-mail-composer";
import * as Sharing from "expo-sharing";
import { writeBinaryFileToAppDocuments } from "./usb-storage";
import { SALES_DOCUMENT_XLSX_MIME } from "./sales-documents-workbook";
import type { SalesDocumentsEmailRequest } from "./sales-documents-email";

export async function emailSalesDocumentsNative(request: SalesDocumentsEmailRequest): Promise<string> {
  const file = await writeBinaryFileToAppDocuments(request.fileName, request.bytes, SALES_DOCUMENT_XLSX_MIME);
  const savedAt = `檔名：${file.fileName}；位置：${file.uri}`;
  if (!request.recipients.length) return `Excel 已保存至 App Documents（${savedAt}）；沒有有效收件人，未開啟郵件流程。`;

  if (await MailComposer.isAvailableAsync()) {
    try {
      const result = await MailComposer.composeAsync({
        recipients: request.recipients,
        subject: request.subject,
        body: request.body,
        attachments: [file.uri],
      });
      if (result.status === MailComposer.MailComposerStatus.CANCELLED) return `Excel 已保存至 App Documents（${savedAt}）；郵件草稿已取消，尚未寄出。`;
      if (result.status === MailComposer.MailComposerStatus.SENT) return `Excel 已保存至 App Documents（${savedAt}）；郵件 App 回報已送出，實際投遞仍由郵件服務處理。`;
      if (result.status === MailComposer.MailComposerStatus.SAVED) return `Excel 已保存至 App Documents（${savedAt}）；郵件草稿已儲存，請到郵件 App 開啟草稿並確認寄出。`;
      return `Excel 已保存至 App Documents（${savedAt}）並附於郵件草稿；請核對收件人後自行確認寄出。`;
    } catch (error) {
      const detail = error instanceof Error ? error.message : "未知錯誤";
      return `Excel 已保存至 App Documents（${savedAt}），但郵件流程無法開啟：${detail}`;
    }
  }

  if (await Sharing.isAvailableAsync()) {
    try {
      await Sharing.shareAsync(file.uri, { mimeType: SALES_DOCUMENT_XLSX_MIME, dialogTitle: "分享銷售單據 Excel", UTI: "org.openxmlformats.spreadsheetml.sheet" });
      return `Excel 已保存至 App Documents（${savedAt}）並開啟系統分享；系統分享不會自動填入收件人，請在郵件 App 手動輸入：${request.recipients.join("、")}，再確認寄出。`;
    } catch (error) {
      const detail = error instanceof Error ? error.message : "未知錯誤";
      return `Excel 已保存至 App Documents（${savedAt}），但系統分享未完成：${detail}`;
    }
  }
  return `Excel 已保存至 App Documents（${savedAt}），但此裝置沒有可用的郵件或檔案分享功能。`;
}
