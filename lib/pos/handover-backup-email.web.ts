import type { HandoverBackupEmailAttachment } from "./handover-backup-email";

export async function sendHandoverBackupEmail(
  subject: string,
  body: string,
  recipients: string[],
  attachments: HandoverBackupEmailAttachment[],
): Promise<string> {
  try {
    const files = attachments.map((attachment) => new File([attachment.content], attachment.fileName, { type: attachment.mimeType }));
    if (typeof navigator.share === "function" && typeof navigator.canShare === "function" && navigator.canShare({ files })) {
      await navigator.share({ files, title: subject, text: `收件地址：${recipients.join("、")}\n\n${body}` });
      return "已開啟系統分享並附上 JSON、CSV 兩個檔案；請選擇郵件 App 後核對收件地址並寄出。";
    }
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") return "已取消系統分享；交班備份檔已建立，郵件未寄出。";
  }

  for (const attachment of attachments) {
    try {
      const blob = new Blob([attachment.content], { type: attachment.mimeType });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = attachment.fileName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch {
      // Keep attempting the remaining attachment and mailto fallback.
    }
  }
  try {
    const query = new URLSearchParams({ subject, body: `${body}\n\nJSON 與 CSV 檔案已下載，請在郵件草稿中附加。` });
    const to = recipients.map((email) => encodeURIComponent(email)).join(",");
    window.location.href = `mailto:${to}?${query.toString()}`;
    return "雙檔已下載並嘗試開啟預填郵件草稿；請手動附加檔案後寄出。";
  } catch {
    return "郵件或分享功能不可用；雙檔仍由 USB 備份流程保存。";
  }
}
