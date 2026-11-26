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
      return "已取消郵件草稿；交班已記錄，Excel 檔已在裝置暫存區建立，但郵件未寄出。";
    }
    if (result.status === MailComposer.MailComposerStatus.SENT) {
      return "郵件 App 回報已送出；實際投遞仍由郵件服務處理。";
    }
    if (result.status === MailComposer.MailComposerStatus.SAVED) {
      return "郵件草稿已儲存但尚未寄出；請到郵件 App 開啟草稿並按寄出。";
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
