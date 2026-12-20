import { SALES_DOCUMENT_XLSX_MIME } from "./sales-documents-workbook";
import type { SalesDocumentsEmailRequest } from "./sales-documents-email";

export async function emailSalesDocumentsWeb(request: SalesDocumentsEmailRequest): Promise<string> {
  const blobBuffer = new ArrayBuffer(request.bytes.byteLength);
  new Uint8Array(blobBuffer).set(request.bytes);
  const blob = new Blob([blobBuffer], { type: SALES_DOCUMENT_XLSX_MIME });
  const shareFile = typeof File === "undefined" ? null : new File([blob], request.fileName, { type: SALES_DOCUMENT_XLSX_MIME });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = request.fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);
  const downloadedAs = `檔名：${request.fileName}；下載位置依瀏覽器設定`;
  if (!request.recipients.length) return `Excel 已送交瀏覽器下載（${downloadedAs}）；沒有有效收件人，未開啟郵件流程。`;

  if (shareFile && typeof navigator.share === "function" && typeof navigator.canShare === "function" && navigator.canShare({ files: [shareFile] })) {
    try {
      await navigator.share({ files: [shareFile], title: request.subject, text: `請將以下地址手動填入郵件的收件人欄：${request.recipients.join("、")}\n\n${request.body}` });
      return `Excel 已送交瀏覽器下載（${downloadedAs}）並開啟附檔分享；系統分享不會自動填入收件人，請手動輸入：${request.recipients.join("、")}，再確認寄出。`;
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return `Excel 已送交瀏覽器下載（${downloadedAs}）；已取消分享，郵件尚未寄出。`;
    }
  }

  const query = new URLSearchParams({ subject: request.subject, body: `${request.body}\n\n請手動附加已下載的 Excel 檔。` });
  const to = request.recipients.map((email) => encodeURIComponent(email)).join(",");
  window.location.href = `mailto:${to}?${query.toString()}`;
  return `Excel 已送交瀏覽器下載（${downloadedAs}）並開啟郵件草稿；請手動附加 Excel、核對收件人後按寄出。`;
}
