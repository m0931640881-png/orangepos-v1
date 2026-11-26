import * as MailComposer from "expo-mail-composer";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import type { PosState } from "./types";
import { createPosBackupFile } from "./backup-files";
import { POS_BACKUP_XLSX_MIME } from "./backup-workbook";

export async function emailPosBackup(state: PosState, recipients: string[]): Promise<string> {
  const { fileName, bytes } = await createPosBackupFile(state);
  const file = new File(Paths.document, fileName);
  file.write(bytes);

  if (await MailComposer.isAvailableAsync()) {
    const result = await MailComposer.composeAsync({
      recipients,
      subject: `橘點 POS 本機還原備份｜${new Date().toLocaleDateString("zh-TW")}`,
      body: `附件是橘點 POS 的一鍵 Excel 還原備份檔（${fileName}）。\n\n請妥善保存；匯入時會取代目標裝置目前的本機 POS 資料。\n\n備份檔已另外保存於此 App 的本機文件區。`,
      attachments: [file.uri],
    });
    if (result.status === MailComposer.MailComposerStatus.SENT) return `郵件 App 回報已送出；Excel 還原檔已保存於本機文件區（${fileName}），實際投遞仍由郵件服務處理。`;
    if (result.status === MailComposer.MailComposerStatus.SAVED) return `郵件草稿已儲存但尚未寄出；Excel 還原檔已保存於本機文件區（${fileName}），請至郵件 App 按寄出。`;
    if (result.status === MailComposer.MailComposerStatus.CANCELLED) return `已取消郵件；Excel 還原檔仍保存於本機文件區（${fileName}），尚未寄出。`;
    return `已開啟附有 Excel 還原檔的郵件草稿；檔案也已保存於本機文件區（${fileName}），請確認收件人後寄出。`;
  }

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(file.uri, { mimeType: POS_BACKUP_XLSX_MIME, dialogTitle: "分享橘點 POS Excel 還原備份", UTI: "org.openxmlformats.spreadsheetml.sheet" });
    return `已開啟系統分享；Excel 還原檔已保存於本機文件區（${fileName}）。請選擇 Email App 並確認寄出。`;
  }
  throw new Error(`Excel 還原檔已保存於本機文件區（${fileName}），但此裝置沒有可用的郵件或分享功能。`);
}
