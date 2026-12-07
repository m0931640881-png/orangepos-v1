import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { Platform } from "react-native";
import { buildQrLabelsHtml, type QrPrintLabel } from "./qr-label-html";

export type QrLabelOutputMethod = "shared-pdf" | "print-dialog";

function printHtmlInBrowser(html: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined" || typeof window.open !== "function") {
      reject(new Error("目前環境無法開啟瀏覽器列印視窗。"));
      return;
    }
    const printWindow = window.open("", "_blank");
    if (!printWindow) {
      reject(new Error("瀏覽器封鎖了列印視窗。請允許此頁開啟彈出視窗後，再重新操作。"));
      return;
    }
    if (!printWindow.document || typeof printWindow.document.open !== "function" || typeof printWindow.document.write !== "function" || typeof printWindow.document.close !== "function") {
      printWindow.close();
      reject(new Error("瀏覽器列印視窗不支援文件寫入。"));
      return;
    }

    printWindow.document.open();
    printWindow.document.write(html);
    printWindow.document.close();

    window.setTimeout(() => {
      try {
        if (typeof printWindow.focus === "function") printWindow.focus();
        if (typeof printWindow.print !== "function") throw new Error("此瀏覽器不支援列印。");
        printWindow.print();
        resolve();
      } catch (error) {
        printWindow.close();
        reject(error instanceof Error ? error : new Error("無法開啟瀏覽器列印視窗"));
      }
    }, 250);
  });
}

export async function exportQrLabels(labels: readonly QrPrintLabel[]): Promise<QrLabelOutputMethod> {
  const html = buildQrLabelsHtml(labels);

  if (Platform.OS === "web") {
    await printHtmlInBrowser(html);
    return "print-dialog";
  }

  const pdf = await Print.printToFileAsync({ html, base64: false });
  if (await Sharing.isAvailableAsync()) {
    try {
      await Sharing.shareAsync(pdf.uri, {
        mimeType: "application/pdf",
        dialogTitle: "分享／列印掃碼點餐 QR 標籤",
        UTI: "com.adobe.pdf",
      });
      return "shared-pdf";
    } catch {
      // If the share sheet is unavailable for this device, fall through to its print sheet.
    }
  }

  await Print.printAsync({ uri: pdf.uri });
  return "print-dialog";
}
