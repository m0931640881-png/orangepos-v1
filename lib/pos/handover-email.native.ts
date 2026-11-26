import * as MailComposer from "expo-mail-composer";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { buildHandoverWorkbook, getHandoverEmailBody, getHandoverEmailSubject, getHandoverFileName, XLSX_MIME_TYPE } from "./handover-workbook";
import type { HandoverReport } from "./revenue";

export async function sendHandoverEmail(report: HandoverReport, recipients: string[]): Promise<string> {
  const file = new File(Paths.cache, getHandoverFileName(report));
  file.write(buildHandoverWorkbook(report));

  if (await MailComposer.isAvailableAsync()) {
    const result = await MailComposer.composeAsync({
      recipients,
      subject: getHandoverEmailSubject(report),
      body: getHandoverEmailBody(report),
      attachments: [file.uri],
    });
    if (result.status === MailComposer.MailComposerStatus.CANCELLED) {
      return "已取消郵件草稿；Excel 檔已在裝置暫存區建立。";
    }
    return "已開啟郵件草稿並附上 Excel；請在郵件程式核對收件人後自行確認寄出。";
  }

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(file.uri, {
      mimeType: XLSX_MIME_TYPE,
      dialogTitle: "分享交接班 Excel",
      UTI: "org.openxmlformats.spreadsheetml.sheet",
    });
    return "已開啟系統分享選單並附上 Excel；請選擇郵件 App、補上收件人後自行寄出。";
  }
  throw new Error("此裝置沒有可用的郵件或檔案分享功能；Excel 尚未寄出。");
}
