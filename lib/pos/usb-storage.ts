import AsyncStorage from "@react-native-async-storage/async-storage";
import * as LegacyFileSystem from "expo-file-system/legacy";
import { Platform } from "react-native";
import { encodeBase64Bytes } from "./base64";
import { isDeviceLocalBackupTreeUri } from "./backup";
import { safDisplayName } from "./remote-order-directory-utils";

const UTF8 = LegacyFileSystem.EncodingType.UTF8;
const BASE64 = LegacyFileSystem.EncodingType.Base64;
export const USB_BACKUP_DIRECTORY_URI_KEY = "usb_backup_directory_uri";

function isSafeFileName(fileName: string): boolean {
  return fileName.length > 0 && fileName.length <= 180 && !/[\\/\u0000-\u001f]/.test(fileName);
}

function fileNameWithoutExtension(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  return dot > 0 ? fileName.slice(0, dot) : fileName;
}

function localPath(directoryUri: string, fileName: string): string {
  return `${directoryUri.replace(/\/+$/, "")}/${fileName}`;
}

async function uniqueLocalFileName(directoryUri: string, fileName: string): Promise<string> {
  const original = await LegacyFileSystem.getInfoAsync(localPath(directoryUri, fileName));
  if (!original.exists) return fileName;
  const dot = fileName.lastIndexOf(".");
  const stem = dot > 0 ? fileName.slice(0, dot) : fileName;
  const extension = dot > 0 ? fileName.slice(dot) : "";
  for (let suffix = 2; suffix <= 1000; suffix += 1) {
    const candidate = `${stem} (${suffix})${extension}`;
    if (!(await LegacyFileSystem.getInfoAsync(localPath(directoryUri, candidate))).exists) return candidate;
  }
  throw new Error(`App 文件區已有多個同名檔案，無法安全覆寫：${fileName}`);
}

export type BackupTextFile = {
  fileName: string;
  content: string;
  mimeType: string;
};

export type BackupWriteResult = {
  destination: "usb" | "local";
  fileNames: string[];
  filePaths: string[];
  files: { fileName: string; uri: string }[];
  notice: string;
};

export type BackupBinaryFile = { fileName: string; content: Uint8Array; mimeType: string };
type ExportFile = BackupTextFile | BackupBinaryFile;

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
): Promise<{ fileName: string; uri: string }> {
  if (!isDeviceLocalBackupTreeUri(directoryUri)) throw new Error("只允許寫入 Android 本機儲存、SD 卡或 USB 資料夾；雲端與網路位置不支援。");
  if (!isSafeFileName(fileName)) throw new Error("檔名包含不支援的字元，檔案未寫入。");
  const saf = LegacyFileSystem.StorageAccessFramework;
  if (typeof saf.createFileAsync !== "function" || typeof LegacyFileSystem.writeAsStringAsync !== "function") {
    throw new Error("Android SAF 文件寫入不可用；檔案未寫入。");
  }
  // SAF createFileAsync expects a base name; the MIME provider appends the matching extension.
  const uri = await saf.createFileAsync(directoryUri, fileNameWithoutExtension(fileName), mimeType);
  await LegacyFileSystem.writeAsStringAsync(uri, content, { encoding: UTF8 });
  return { fileName: safDisplayName(uri) || fileName, uri };
}

export async function writeBinaryFileToLocalStorageDirectory(
  directoryUri: string,
  fileName: string,
  bytes: Uint8Array,
  mimeType: string,
): Promise<{ fileName: string; uri: string }> {
  if (!isDeviceLocalBackupTreeUri(directoryUri)) throw new Error("只允許寫入 Android 本機儲存、SD 卡或 USB 資料夾；雲端與網路位置不支援。");
  if (!isSafeFileName(fileName)) throw new Error("檔名包含不支援的字元，檔案未寫入。");
  const saf = LegacyFileSystem.StorageAccessFramework;
  if (typeof saf.createFileAsync !== "function" || typeof saf.writeAsStringAsync !== "function") {
    throw new Error("Android SAF 文件寫入不可用；檔案未寫入。請確認 SAF 權限。");
  }
  // SAF createFileAsync expects a base name; the MIME provider appends the matching extension.
  const uri = await saf.createFileAsync(directoryUri, fileNameWithoutExtension(fileName), mimeType);
  await saf.writeAsStringAsync(uri, encodeBase64Bytes(bytes), { encoding: LegacyFileSystem.EncodingType.Base64 });
  return { fileName: safDisplayName(uri) || fileName, uri };
}

async function writeFileToLocalDocuments(file: BackupTextFile | BackupBinaryFile): Promise<{ fileName: string; uri: string }> {
  const directoryUri = LegacyFileSystem.documentDirectory;
  if (!directoryUri) throw new Error("App 文件區不可用；檔案未保存。");
  const fileName = await uniqueLocalFileName(directoryUri, file.fileName);
  const uri = localPath(directoryUri, fileName);
  if (typeof file.content === "string") {
    await LegacyFileSystem.writeAsStringAsync(uri, file.content, { encoding: UTF8 });
  } else {
    await LegacyFileSystem.writeAsStringAsync(uri, encodeBase64Bytes(file.content), { encoding: BASE64 });
  }
  return { fileName, uri };
}

export async function writeBinaryFileToAppDocuments(fileName: string, bytes: Uint8Array, mimeType: string): Promise<{ fileName: string; uri: string }> {
  if (!isSafeFileName(fileName)) throw new Error("檔名包含不支援的字元，檔案未寫入。");
  return writeFileToLocalDocuments({ fileName, content: bytes, mimeType });
}

/** Reuse an already-bound SAF folder; on first Android use bind one, then safely fall back to App Documents. */
export async function writeFilesToBoundDirectoryOrLocal(files: readonly ExportFile[]): Promise<BackupWriteResult> {
  if (!files.length) throw new Error("沒有可寫入的匯出檔案。");
  for (const file of files) if (!isSafeFileName(file.fileName)) throw new Error("檔名包含不支援的字元，檔案未寫入。");

  let safFailure: unknown;
  if (Platform.OS === "android") {
    try {
      let directoryUri = await getUsbBackupDirectoryUri();
      if (!directoryUri) directoryUri = await bindUsbBackupDirectory();
      if (directoryUri) {
        const stored: { fileName: string; uri: string }[] = [];
        for (const file of files) {
          stored.push(typeof file.content === "string"
            ? await writeTextFileToLocalStorageDirectory(directoryUri, file.fileName, file.content, file.mimeType)
            : await writeBinaryFileToLocalStorageDirectory(directoryUri, file.fileName, file.content, file.mimeType));
        }
        return {
          destination: "usb",
          fileNames: stored.map((file) => file.fileName),
          filePaths: stored.map((file) => file.uri),
          files: stored,
          notice: `已保存至 SAF 資料夾：${stored.map((file) => `${file.fileName}（${file.uri}）`).join("、")}`,
        };
      }
    } catch (error) {
      safFailure = error;
    }
  }

  try {
    const stored: { fileName: string; uri: string }[] = [];
    for (const file of files) stored.push(await writeFileToLocalDocuments(file));
    const detail = safFailure instanceof Error ? `；SAF 寫入未完成：${safFailure.message}` : "";
    return {
      destination: "local",
      fileNames: stored.map((file) => file.fileName),
      filePaths: stored.map((file) => file.uri),
      files: stored,
      notice: `已保存至 App Documents：${stored.map((file) => `${file.fileName}（${file.uri}）`).join("、")}${detail}`,
    };
  } catch (localError) {
    if (safFailure instanceof Error) throw new Error(`SAF 與 App Documents 均無法保存檔案（${safFailure.message}；${localError instanceof Error ? localError.message : String(localError)}）。`);
    throw localError;
  }
}

export async function writeBackupFilesToBoundDirectoryOrLocal(files: BackupTextFile[]): Promise<BackupWriteResult> {
  return writeFilesToBoundDirectoryOrLocal(files);
}
