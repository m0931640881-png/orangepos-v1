import * as MailComposer from "expo-mail-composer";
import { File, Paths } from "expo-file-system";
import { Share } from "react-native";
import { planHandoverEmailDelivery, type HandoverBackupEmailAttachment } from "./handover-backup-email";

export async function sendHandoverBackupEmail(
  subject: string,
  body: string,
  recipients: string[],
  attachments: HandoverBackupEmailAttachment[],
): Promise<string> {
  const cachedFiles: string[] = [];
  try {
    for (const attachment of attachments) {
      const file = new File(Paths.cache, attachment.fileName);
      file.write(attachment.content);
      cachedFiles.push(file.uri);
    }
  } catch {
    // SAF copies have already been written; native temporary copies are only for mail attachments.
  }

  let composerAvailable = false;
  try { composerAvailable = await MailComposer.isAvailableAsync(); } catch { composerAvailable = false; }
  const allAttachmentsCached = cachedFiles.length === attachments.length;
  const plan = planHandoverEmailDelivery(composerAvailable && allAttachmentsCached, true);
  if (plan === "composer") {
    try {
      const result = await MailComposer.composeAsync({ recipients, subject, body, attachments: cachedFiles });
      if (result.status === MailComposer.MailComposerStatus.CANCELLED) return "郵件草稿已取消；雙檔仍已保存至 USB，交班將繼續登出。";
      if (result.status === MailComposer.MailComposerStatus.SENT) return "郵件 App 回報已送出（實際投遞由郵件服務處理）；JSON 與 CSV 已保存至 USB。";
      if (result.status === MailComposer.MailComposerStatus.SAVED) return "郵件草稿已儲存但尚未寄出；JSON 與 CSV 已保存至 USB。";
      return "已開啟郵件草稿並附上 JSON、CSV 兩個檔案；請核對收件人後自行寄出。";
    } catch {
      // Missing, disabled, or incompatible mail apps safely fall through to the Android share sheet.
    }
  }

  try {
    const shareResult = await Share.share({
      title: subject,
      message: `${body}\n\n（整機 JSON 與 UTF-8 BOM 日報 CSV 已保存至所選 USB 資料夾：${attachments.map((file) => file.fileName).join("、")}。系統分享會分享報表文字；若要附檔寄送，請使用已安裝的郵件 App。）`,
    });
    if (shareResult.action === Share.dismissedAction) return "已關閉系統分享；雙檔仍已保存至 USB，交班將繼續登出。";
    return "郵件 App 不可用，已改開系統分享並分享完整報表文字；兩個檔案仍保存在 USB。";
  } catch {
    return "郵件 App 與系統分享均無法開啟；雙檔已保存至 USB，未因缺少 Google 框架而中斷。";
  }
}
