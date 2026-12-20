import { Platform } from "react-native";
import { getBrowserRuntime } from "./browser-runtime";
import { encodeCsv, type CsvCell } from "./usb-csv";
import { writeFilesToBoundDirectoryOrLocal } from "./usb-storage";

export async function saveCsvToUsb(fileName: string, rows: readonly (readonly CsvCell[])[]): Promise<string | null> {
  if (!/^[A-Za-z0-9_.-]{1,176}\.csv$/i.test(fileName)) throw new Error("CSV 檔名無效。");
  const content = encodeCsv(rows);
  if (Platform.OS === "web") {
    const browser = getBrowserRuntime();
    if (!browser) throw new Error("目前環境無法使用瀏覽器下載功能；CSV 未保存。");
    const url = browser.URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
    const anchor = browser.document.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    browser.document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    browser.window.setTimeout(() => browser.URL.revokeObjectURL(url), 30_000);
    return `已送交瀏覽器下載：${fileName}（瀏覽器會依其下載設定選擇位置）`;
  }
  const result = await writeFilesToBoundDirectoryOrLocal([{ fileName, content, mimeType: "text/csv" }]);
  return result.notice;
}
