import * as LegacyFileSystem from "expo-file-system/legacy";
import { Platform } from "react-native";
import { encodeBase64Bytes } from "./base64";
import { isDeviceLocalBackupTreeUri } from "./backup";

const UTF8 = LegacyFileSystem.EncodingType.UTF8;

export async function requestLocalStorageDirectory(): Promise<string | null> {
  if (Platform.OS !== "android") throw new Error("純 USB／本機文件存取僅支援 Android SAF。未使用雲端或系統分享 fallback。");
  const saf = LegacyFileSystem.StorageAccessFramework;
  if (typeof saf.requestDirectoryPermissionsAsync !== "function") throw new Error("Android SAF 文件選擇器不可用；檔案未寫入。");
  const permission = await saf.requestDirectoryPermissionsAsync();
  if (!permission.granted) return null;
  if (!isDeviceLocalBackupTreeUri(permission.directoryUri)) {
    throw new Error("請選擇 Android 裝置共用儲存空間、SD 卡或 USB 隨身碟資料夾；雲端磁碟與網路位置不支援。");
  }
  return permission.directoryUri;
}

export function isLocalStorageDocumentUri(uri: string): boolean {
  return /^content:\/\/(?:com\.android\.externalstorage\.documents|com\.android\.providers\.downloads\.documents)\/(?:document|tree)\//i.test(uri);
}

export async function readLocalStorageTextFile(uri: string, maxBytes?: number): Promise<string> {
  if (!isLocalStorageDocumentUri(uri)) throw new Error("只允許從 Android 本機儲存或 USB 文件選擇器讀取檔案；雲端與網路位置不支援。");
  if (maxBytes !== undefined) {
    const info = await LegacyFileSystem.getInfoAsync(uri);
    if (info.exists && typeof info.size === "number" && info.size > maxBytes) throw new Error("備份檔超過 64 MB，無法匯入。");
  }
  return LegacyFileSystem.readAsStringAsync(uri, { encoding: UTF8 });
}

export async function listLocalStorageDirectory(directoryUri: string): Promise<string[]> {
  if (!isDeviceLocalBackupTreeUri(directoryUri)) throw new Error("只允許掃描 Android 本機儲存、SD 卡或 USB 資料夾；雲端與網路位置不支援。");
  const saf = LegacyFileSystem.StorageAccessFramework;
  if (typeof saf.readDirectoryAsync !== "function") throw new Error("Android SAF 目錄掃描不可用。");
  return saf.readDirectoryAsync(directoryUri);
}

export async function writeTextFileToLocalStorageDirectory(
  directoryUri: string,
  fileName: string,
  content: string,
  mimeType: string,
): Promise<void> {
  if (!isDeviceLocalBackupTreeUri(directoryUri)) throw new Error("只允許寫入 Android 本機儲存、SD 卡或 USB 資料夾；雲端與網路位置不支援。");
  if (!/^[A-Za-z0-9_.-]{1,180}$/.test(fileName)) throw new Error("檔名包含不支援的字元，檔案未寫入。");
  const saf = LegacyFileSystem.StorageAccessFramework;
  if (typeof saf.createFileAsync !== "function" || typeof saf.writeAsStringAsync !== "function") {
    throw new Error("Android SAF 文件寫入不可用；檔案未寫入。");
  }
  const uri = await saf.createFileAsync(directoryUri, fileName, mimeType);
  await saf.writeAsStringAsync(uri, content, { encoding: UTF8 });
}

export async function writeBinaryFileToLocalStorageDirectory(
  directoryUri: string,
  fileName: string,
  bytes: Uint8Array,
  mimeType: string,
): Promise<void> {
  if (!isDeviceLocalBackupTreeUri(directoryUri)) throw new Error("只允許寫入 Android 本機儲存、SD 卡或 USB 資料夾；雲端與網路位置不支援。");
  if (!/^[A-Za-z0-9_.-]{1,180}$/.test(fileName)) throw new Error("檔名包含不支援的字元，檔案未寫入。");
  const saf = LegacyFileSystem.StorageAccessFramework;
  if (typeof saf.createFileAsync !== "function" || typeof saf.writeAsStringAsync !== "function") {
    throw new Error("Android SAF 文件寫入不可用；檔案未寫入。請確認 SAF 權限。");
  }
  const uri = await saf.createFileAsync(directoryUri, fileName, mimeType);
  await saf.writeAsStringAsync(uri, encodeBase64Bytes(bytes), { encoding: LegacyFileSystem.EncodingType.Base64 });
}
