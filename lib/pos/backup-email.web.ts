import type { PosState } from "./types";
import { createPosBackupFile } from "./backup-files";

const BACKUP_MIME = "application/json";

export async function emailPosBackup(state: PosState, recipients: string[]): Promise<string> {
  const { fileName, json } = await createPosBackupFile(state);
  const blob = new Blob([json], { type: `${BACKUP_MIME};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);

  const shareFile = typeof File === "undefined" ? null : new File([blob], fileName, { type: BACKUP_MIME });
  if (shareFile && typeof navigator.share === "function" && typeof navigator.canShare === "function" && navigator.canShare({ files: [shareFile] })) {
    try {
      await navigator.share({
        files: [shareFile],
        title: "橘點 POS 本機還原備份",
        text: `請將此檔寄至：${recipients.join("、")}。附件是可供橘點 POS 匯入的一鍵還原備份檔。`,
      });
      return `還原檔已下載並附在系統分享中；選擇郵件 App、核對收件人後按寄出（${fileName}）。`;
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return `已取消系統分享；還原檔仍已下載至本機（${fileName}），尚未寄出。`;
    }
  }

  const subject = `橘點 POS 本機還原備份｜${new Date().toLocaleDateString("zh-TW")}`;
  const body = `請將本機下載的還原檔「${fileName}」附加至此郵件後寄出。\n\n此 JSON 檔可由橘點 POS「帳號管理」中的「選取還原檔」匯入；匯入會取代目標裝置目前的本機 POS 資料。`;
  const query = new URLSearchParams({ subject, body });
  const to = recipients.map((email) => encodeURIComponent(email)).join(",");
  window.location.href = `mailto:${to}?${query.toString()}`;
  return `還原檔已下載至本機並嘗試開啟郵件草稿（${fileName}）；請確認郵件 App 開啟、手動附加檔案並按寄出。`;
}
