import { buildHandoverWorkbook, getHandoverEmailBody, getHandoverEmailSubject, getHandoverFileName, XLSX_MIME_TYPE } from "./handover-workbook";
import type { HandoverReport } from "./revenue";

export async function sendHandoverEmail(report: HandoverReport, recipients: string[]): Promise<string> {
  const bytes = buildHandoverWorkbook(report);
  const blobBuffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(blobBuffer).set(bytes);
  const blob = new Blob([blobBuffer], { type: XLSX_MIME_TYPE });
  const fileName = getHandoverFileName(report);
  const shareFile = typeof File === "undefined" ? null : new File([blob], fileName, { type: XLSX_MIME_TYPE });

  if (shareFile && typeof navigator.share === "function" && typeof navigator.canShare === "function" && navigator.canShare({ files: [shareFile] })) {
    try {
      await navigator.share({
        files: [shareFile],
        title: getHandoverEmailSubject(report),
        text: `收件地址：${recipients.join("、")}\n\n${getHandoverEmailBody(report)}`,
      });
      return `已開啟系統分享並附上 Excel：${fileName}；請選擇郵件 App 後核對收件地址，再按寄出。`;
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return `已取消系統分享；交班已記錄，Excel ${fileName} 未寄出。`;
      // Browser restrictions such as a missing transient user activation can reject file sharing.
      // Continue to the download + mailto fallback so a saved handover is still usable.
    }
  }

  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);

  const query = new URLSearchParams({
    subject: getHandoverEmailSubject(report),
    body: getHandoverEmailBody(report),
  });
  const to = recipients.map((email) => encodeURIComponent(email)).join(",");
  window.location.href = `mailto:${to}?${query.toString()}`;
  return `Excel 已送交瀏覽器下載：${fileName}（下載位置依瀏覽器設定），並嘗試開啟郵件草稿；請確認郵件 App 已開啟，手動附加 Excel 並按寄出。`;
}
