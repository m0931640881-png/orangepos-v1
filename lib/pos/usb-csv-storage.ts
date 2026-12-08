import { encodeCsv, type CsvCell } from "./usb-csv";
import { requestLocalStorageDirectory, writeTextFileToLocalStorageDirectory } from "./usb-storage";

export async function saveCsvToUsb(fileName: string, rows: readonly (readonly CsvCell[])[]): Promise<string | null> {
  if (!/^[A-Za-z0-9_.-]{1,176}\.csv$/i.test(fileName)) throw new Error("CSV 檔名無效。");
  const directoryUri = await requestLocalStorageDirectory();
  if (!directoryUri) return null;
  await writeTextFileToLocalStorageDirectory(directoryUri, fileName, encodeCsv(rows), "text/csv");
  return `已匯出 ${fileName}`;
}
