import AsyncStorage from "@react-native-async-storage/async-storage";
import * as LegacyFileSystem from "expo-file-system/legacy";
import { Platform } from "react-native";
import { encodeBase64Bytes } from "./base64";
import { isDeviceLocalBackupTreeUri } from "./backup";
import { safDisplayName } from "./remote-order-directory-utils";

const UTF8 = LegacyFileSystem.EncodingType.UTF8;
export const USB_BACKUP_DIRECTORY_URI_KEY = "usb_backup_directory_uri";
const isManagedBackupFileName = (name: string) =>
  /^OrangePOS_全機備份_.*\.json$/u.test(name) || /^OrangePOS_營業報表明細_.*\.csv$/u.test(name);

function isSafeFileName(fileName: string): boolean {
  return fileName.length > 0 && fileName.length <= 180 && !/[\\/\u0000-\u001f]/.test(fileName);
}

async function removeOldBackupFilesFromSafDirectory(directoryUri: string): Promise<void> {
  const saf = LegacyFileSystem.StorageAccessFramework;
  const children = await saf.readDirectoryAsync(directoryUri);
  for (const uri of children) {
    const name = safDisplayName(uri);
    if (!isManagedBackupFileName(name)) continue;
    const info = await LegacyFileSystem.getInfoAsync(uri);
    if (info.exists && !info.isDirectory) await saf.deleteAsync(uri);
  }
}

async function removeOldBackupFilesFromLocalDirectory(directoryUri: string): Promise<void> {
  try {
    const children = await LegacyFileSystem.readDirectoryAsync(directoryUri);
    for (const name of children) {
      if (!isManagedBackupFileName(name)) continue;
      await LegacyFileSystem.deleteAsync(`${directoryUri.replace(/\/$/, "")}/${name}`, { idempotent: true });
    }
  } catch (error) {
    console.warn("OrangePOS 本機備份舊檔清理略過：", error);
  }
}

export type BackupTextFile = {
  fileName: string;
  content: string;
  mimeType: string;
};

export type BackupWriteResult = {
  destination: "usb" | "local";
  fileNames: string[];
  notice: string;
};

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

export async function getUsbBackupDirectoryUri(): Promise<string | null> {
  const uri = await AsyncStorage.getItem(USB_BACKUP_DIRECTORY_URI_KEY);
  return uri?.trim() || null;
}

export async function bindUsbBackupDirectory(): Promise<string | null> {
  const directoryUri = await requestLocalStorageDirectory();
  if (!directoryUri) return null;
  await AsyncStorage.setItem(USB_BACKUP_DIRECTORY_URI_KEY, directoryUri);
  return directoryUri;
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
  if (!isSafeFileName(fileName)) throw new Error("檔名包含不支援的字元，檔案未寫入。");
  const saf = LegacyFileSystem.StorageAccessFramework;
  if (typeof saf.createFileAsync !== "function" || typeof LegacyFileSystem.writeAsStringAsync !== "function") {
    throw new Error("Android SAF 文件寫入不可用；檔案未寫入。");
  }
  const uri = await saf.createFileAsync(directoryUri, fileName, mimeType);
  await LegacyFileSystem.writeAsStringAsync(uri, content, { encoding: UTF8 });
}

/** Use the saved SAF grant; ask for a folder only on first use, then fall back to app documents on any USB failure. */
export async function writeBackupFilesToBoundDirectoryOrLocal(
  files: BackupTextFile[],
): Promise<BackupWriteResult> {
  if (!files.length) throw new Error("沒有可寫入的備份檔案。");
  for (const file of files) {
    if (!isSafeFileName(file.fileName)) throw new Error("檔名包含不支援的字元，檔案未寫入。");
  }

  const fileNames = files.map((file) => file.fileName);
  try {
    let directoryUri = await getUsbBackupDirectoryUri();
    if (!directoryUri) {
      directoryUri = await bindUsbBackupDirectory();
      if (!directoryUri) throw new Error("未選擇 USB 備份資料夾。");
    }
    await removeOldBackupFilesFromSafDirectory(directoryUri);
    for (const file of files) {
      await writeTextFileToLocalStorageDirectory(directoryUri, file.fileName, file.content, file.mimeType);
    }
    return {
      destination: "usb",
      fileNames,
      notice: `備份已寫入 USB：${fileNames.join("、")}`,
    };
  } catch {
    const documentDirectory = LegacyFileSystem.documentDirectory;
    if (!documentDirectory) throw new Error("USB 寫入失敗，且本機文件目錄不可用；備份未保存。");
    await removeOldBackupFilesFromLocalDirectory(documentDirectory);
    for (const file of files) {
      const localUri = `${documentDirectory.replace(/\/$/, "")}/${file.fileName}`;
      await LegacyFileSystem.writeAsStringAsync(localUri, file.content, { encoding: UTF8 });
    }
    return {
      destination: "local",
      fileNames,
      notice: `USB 寫入失敗（請確認隨身碟已插入或重新綁定資料夾），已先備份至本機：${fileNames.join("、")}`,
    };
  }
}

export async function writeBinaryFileToLocalStorageDirectory(
  directoryUri: string,
  fileName: string,
  bytes: Uint8Array,
  mimeType: string,
): Promise<void> {
  if (!isDeviceLocalBackupTreeUri(directoryUri)) throw new Error("只允許寫入 Android 本機儲存、SD 卡或 USB 資料夾；雲端與網路位置不支援。");
  if (!isSafeFileName(fileName)) throw new Error("檔名包含不支援的字元，檔案未寫入。");
  const saf = LegacyFileSystem.StorageAccessFramework;
  if (typeof saf.createFileAsync !== "function" || typeof saf.writeAsStringAsync !== "function") {
    throw new Error("Android SAF 文件寫入不可用；檔案未寫入。請確認 SAF 權限。");
  }
  const uri = await saf.createFileAsync(directoryUri, fileName, mimeType);
  await saf.writeAsStringAsync(uri, encodeBase64Bytes(bytes), { encoding: LegacyFileSystem.EncodingType.Base64 });
}
