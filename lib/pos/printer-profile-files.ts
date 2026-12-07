import { Buffer } from "buffer";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import { File, Paths } from "expo-file-system";
import * as SecureStore from "expo-secure-store";
import * as Sharing from "expo-sharing";
import { Platform } from "react-native";
import { getBrowserRuntime } from "./browser-runtime";
import type { Category, PrinterProfile } from "./types";
import { buildPrinterProfilesWorkbook, parsePrinterProfilesWorkbook } from "./printer-profile-xlsx";

export const PRINTER_PROFILE_XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const createFileName = () => `orangepos-printer-settings-${new Date().toISOString().replace(/[:.]/g, "-")}.xlsx`;
const DIRECTORY_KEY = "orangepos-printer-profiles-downloads-uri";
const isLocalDownloadsUri = (uri: string) => {
  if (!/^content:\/\/com\.android\.externalstorage\.documents\/tree\//i.test(uri)) return false;
  let decoded = uri.toLowerCase();
  try { decoded = decodeURIComponent(decoded); } catch { /* retain the raw provider URI */ }
  return /(?:^|[:/])downloads?\/?$/.test(decoded);
};
const toArrayBuffer = (bytes: Uint8Array): ArrayBuffer => {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
};

async function saveToAndroidDownloads(fileName: string, bytes: Uint8Array): Promise<void> {
  const savedUri = await SecureStore.getItemAsync(DIRECTORY_KEY);
  let directoryUri: string = savedUri ?? "";
  const saf = FileSystem.StorageAccessFramework;
  if (directoryUri && !isLocalDownloadsUri(directoryUri)) { directoryUri = ""; await SecureStore.deleteItemAsync(DIRECTORY_KEY); }
  if (directoryUri) {
    try { await saf.readDirectoryAsync(directoryUri); }
    catch { directoryUri = ""; await SecureStore.deleteItemAsync(DIRECTORY_KEY); }
  }
  if (!directoryUri) {
    const permission = await saf.requestDirectoryPermissionsAsync();
    if (!permission.granted) throw new Error("未選擇下載資料夾；設定檔未寫入。請選擇平板本機的 Download／下載資料夾。");
    directoryUri = permission.directoryUri;
    if (!isLocalDownloadsUri(directoryUri)) throw new Error("請選擇平板本機儲存空間中的 Download／下載資料夾，不支援雲端資料夾。");
    await SecureStore.setItemAsync(DIRECTORY_KEY, directoryUri);
  }
  const uri = await saf.createFileAsync(directoryUri, fileName.replace(/\.xlsx$/i, ""), PRINTER_PROFILE_XLSX_MIME);
  await saf.writeAsStringAsync(uri, Buffer.from(bytes).toString("base64"), { encoding: FileSystem.EncodingType.Base64 });
}

export async function exportPrinterProfiles(profiles: readonly PrinterProfile[], categories: readonly Category[] = []): Promise<string> {
  const name = createFileName();
  const bytes = buildPrinterProfilesWorkbook(profiles, categories);
  if (Platform.OS === "android") { await saveToAndroidDownloads(name, bytes); return `已匯出至平板下載資料夾：${name}`; }
  if (Platform.OS === "web") {
    const browser = getBrowserRuntime();
    if (!browser) throw new Error("目前環境無法使用瀏覽器下載功能。");
    const blob = new Blob([toArrayBuffer(bytes)], { type: PRINTER_PROFILE_XLSX_MIME });
    const url = browser.URL.createObjectURL(blob);
    const anchor = browser.document.createElement("a"); anchor.href = url; anchor.download = name; anchor.click();
    setTimeout(() => browser.URL.revokeObjectURL(url), 1000);
    return `已下載 ${name}`;
  }
  const file = new File(Paths.cache, name); file.write(bytes);
  if (!(await Sharing.isAvailableAsync())) throw new Error("此裝置目前無法分享 Excel 設定檔。");
  await Sharing.shareAsync(file.uri, { mimeType: PRINTER_PROFILE_XLSX_MIME, dialogTitle: "匯出出單機設定檔" });
  return `已準備匯出 ${name}`;
}

export async function importPrinterProfiles(categories: readonly Category[] = []): Promise<PrinterProfile[] | null> {
  const result = await DocumentPicker.getDocumentAsync({ type: [PRINTER_PROFILE_XLSX_MIME, "application/vnd.ms-excel", "application/octet-stream"], copyToCacheDirectory: true, multiple: false });
  if (result.canceled || !result.assets[0]) return null;
  const asset = result.assets[0];
  if (asset.size !== undefined && asset.size > 4 * 1024 * 1024) throw new Error("出單機設定檔不可超過 4 MB。");
  const bytes = asset.file ? new Uint8Array(await asset.file.arrayBuffer()) : await new File(asset.uri).bytes();
  return parsePrinterProfilesWorkbook(bytes, categories);
}
