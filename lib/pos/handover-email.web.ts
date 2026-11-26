import { buildHandoverWorkbook, getHandoverEmailBody, getHandoverEmailSubject, getHandoverFileName, XLSX_MIME_TYPE } from "./handover-workbook";
import type { HandoverReport } from "./revenue";

export async function sendHandoverEmail(report: HandoverReport, recipients: string[]): Promise<string> {
  const bytes = buildHandoverWorkbook(report);
  const blobBuffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(blobBuffer).set(bytes);
  const objectUrl = URL.createObjectURL(new Blob([blobBuffer], { type: XLSX_MIME_TYPE }));
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = getHandoverFileName(report);
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);

  const query = new URLSearchParams({
    subject: getHandoverEmailSubject(report),
    body: getHandoverEmailBody(report),
  });
  const to = recipients.map((email) => encodeURIComponent(email)).join(",");
  return `mailto:${to}?${query.toString()}`;
}
