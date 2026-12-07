import { Buffer } from "buffer";
import * as DocumentPicker from "expo-document-picker";
import { File, Paths } from "expo-file-system";
import * as LegacyFileSystem from "expo-file-system/legacy";
import * as SecureStore from "expo-secure-store";
import * as Sharing from "expo-sharing";
import { Platform } from "react-native";
import { getBrowserRuntime } from "./browser-runtime";
import { normalizePosState, type PosState } from "./types";
import { isDeviceLocalBackupTreeUri, parsePosBackup, serializePosBackup, type PosBackup } from "./backup";
import { buildPosBackupWorkbook, bytesAsArrayBuffer, isPosBackupWorkbook, parsePosBackupWorkbook, POS_BACKUP_XLSX_MIME } from "./backup-workbook";

const fileName = () => `orangepos-backup-${new Date().toISOString().replace(/[:.]/g, "-")}.xlsx`;
const jsonFileName = () => fileName().replace(/\.xlsx$/i, ".json");
const BACKUP_DIRECTORY_NAME = "橘點POS";
const BACKUP_DIRECTORY_URI_KEY = "orangepos-backup-saf-directory-uri";
const MAX_BACKUP_BYTES = 64 * 1024 * 1024;

async function getAndroidBackupDirectoryUri(): Promise<string> {
  const saf = LegacyFileSystem.StorageAccessFramework;
  const savedUri = await SecureStore.getItemAsync(BACKUP_DIRECTORY_URI_KEY);
  if (savedUri) {
    if (isDeviceLocalBackupTreeUri(savedUri)) {
      try {
        await saf.readDirectoryAsync(savedUri);
        return savedUri;
      } catch {
        await SecureStore.deleteItemAsync(BACKUP_DIRECTORY_URI_KEY);
      }
    } else await SecureStore.deleteItemAsync(BACKUP_DIRECTORY_URI_KEY);
  }

  const permission = await saf.requestDirectoryPermissionsAsync();
  if (!permission.granted) throw new Error("未取得資料夾存取授權；Excel 備份未寫入。請再按一次並選擇裝置共用儲存空間中的資料夾。");
  const parentUri = permission.directoryUri;
  if (!isDeviceLocalBackupTreeUri(parentUri)) throw new Error("為確保備份只保存在本機，請返回並選擇 Android「內部儲存空間」或本機 SD 卡；雲端磁碟與網路位置不支援，Excel 備份尚未寫入。");
  let backupDirectoryUri: string;
  try {
    backupDirectoryUri = await saf.makeDirectoryAsync(parentUri, BACKUP_DIRECTORY_NAME);
  } catch {
    const children = await saf.readDirectoryAsync(parentUri);
    const existing = children.find((uri) => {
      try { return decodeURIComponent(uri).endsWith(BACKUP_DIRECTORY_NAME); } catch { return uri.endsWith(BACKUP_DIRECTORY_NAME); }
    });
    if (!existing) throw new Error("無法在選取位置建立「橘點POS」資料夾；請選擇可寫入的裝置資料夾。");
    backupDirectoryUri = existing;
  }
  await SecureStore.setItemAsync(BACKUP_DIRECTORY_URI_KEY, backupDirectoryUri);
  return backupDirectoryUri;
}

export async function savePosBackupToLocalFolder(state: PosState): Promise<string> {
  const backup = await createPosBackupFile(state);
  if (Platform.OS === "android") {
    const directoryUri = await getAndroidBackupDirectoryUri();
    const nameWithoutExtension = backup.fileName.replace(/\.xlsx$/i, "");
    const fileUri = await LegacyFileSystem.StorageAccessFramework.createFileAsync(directoryUri, nameWithoutExtension, POS_BACKUP_XLSX_MIME);
    await LegacyFileSystem.StorageAccessFramework.writeAsStringAsync(fileUri, Buffer.from(backup.bytes).toString("base64"), { encoding: LegacyFileSystem.EncodingType.Base64 });
    return `裝置共用儲存空間／${BACKUP_DIRECTORY_NAME}/${backup.fileName}`;
  }
  if (Platform.OS === "web") {
    const browser = getBrowserRuntime();
    if (!browser) throw new Error("目前環境無法使用瀏覽器下載功能。");
    const url = browser.URL.createObjectURL(new Blob([bytesAsArrayBuffer(backup.bytes)], { type: POS_BACKUP_XLSX_MIME }));
    const anchor = browser.document.createElement("a");
    anchor.href = url;
    anchor.download = backup.fileName;
    browser.document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => browser.URL.revokeObjectURL(url), 1000);
    return `已下載 ${backup.fileName}`;
  }
  const file = new File(Paths.document, backup.fileName);
  file.write(backup.bytes);
  return `App 文件區/${backup.fileName}`;
}

function mimeForUri(uri: string): string {
  const path = uri.split(/[?#]/, 1)[0].toLowerCase();
  if (path.endsWith(".png")) return "image/png";
  if (path.endsWith(".webp")) return "image/webp";
  if (path.endsWith(".gif")) return "image/gif";
  return "image/jpeg";
}

async function imageAsDataUri(uri: string): Promise<string> {
  if (uri.startsWith("data:image/")) return uri;
  if (Platform.OS === "web") {
    const response = await fetch(uri);
    if (!response.ok) throw new Error("無法讀取商品圖片；備份未建立。");
    const blob = await response.blob();
    const dataUri = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("圖片讀取失敗"));
      reader.onerror = () => reject(new Error("圖片讀取失敗"));
      reader.readAsDataURL(blob);
    });
    if (!dataUri.startsWith("data:image/")) throw new Error("商品圖片格式不支援；備份未建立。");
    return dataUri;
  }
  try {
    const source = new File(uri);
    if (!source.exists) throw new Error();
    return `data:${mimeForUri(uri)};base64,${await source.base64()}`;
  } catch {
    throw new Error("無法讀取某項本機商品圖片；備份未建立。");
  }
}

export async function createPosBackupFile(state: PosState): Promise<{ fileName: string; bytes: Uint8Array }> {
  const images: Record<string, string> = {};
  for (const product of state.products) {
    if (product.imageUri && !images[product.imageUri]) {
      images[product.imageUri] = await imageAsDataUri(product.imageUri);
    }
  }
  const validated = parsePosBackup(serializePosBackup(state, images));
  return { fileName: fileName(), bytes: buildPosBackupWorkbook(validated) };
}

export async function createPosBackupJsonFile(state: PosState): Promise<{ fileName: string; json: string }> {
  const images: Record<string, string> = {};
  for (const product of state.products) {
    if (product.imageUri && !images[product.imageUri]) images[product.imageUri] = await imageAsDataUri(product.imageUri);
  }
  const json = serializePosBackup(state, images);
  parsePosBackup(json);
  return { fileName: jsonFileName(), json };
}

/** Full-system JSON backup for web/Android Chrome and native file sharing; image bytes stay inside the validated file. */
export async function exportPosBackupJson(state: PosState): Promise<string> {
  const backup = await createPosBackupJsonFile(state);
  if (Platform.OS === "web") {
    const browser = getBrowserRuntime();
    if (!browser) throw new Error("目前環境無法使用瀏覽器下載功能。");
    const url = browser.URL.createObjectURL(new Blob([backup.json], { type: "application/json;charset=utf-8" }));
    const anchor = browser.document.createElement("a");
    anchor.href = url;
    anchor.download = backup.fileName;
    browser.document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => browser.URL.revokeObjectURL(url), 1000);
    return `已下載 ${backup.fileName}`;
  }
  const file = new File(Paths.cache, backup.fileName);
  file.write(backup.json);
  if (!(await Sharing.isAvailableAsync())) throw new Error("此裝置目前無法開啟分享選單。");
  await Sharing.shareAsync(file.uri, { mimeType: "application/json", dialogTitle: "匯出橘點 POS JSON 備份", UTI: "public.json" });
  return `已分享 ${backup.fileName}`;
}

export async function exportPosBackup(state: PosState): Promise<void> {
  const { fileName: name, bytes } = await createPosBackupFile(state);
  if (Platform.OS === "web") {
    const browser = getBrowserRuntime();
    if (!browser) throw new Error("目前環境無法使用瀏覽器下載功能。");
    const url = browser.URL.createObjectURL(new Blob([bytesAsArrayBuffer(bytes)], { type: POS_BACKUP_XLSX_MIME }));
    const anchor = browser.document.createElement("a");
    anchor.href = url;
    anchor.download = name;
    browser.document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => browser.URL.revokeObjectURL(url), 1000);
    return;
  }
  const file = new File(Paths.cache, name);
  file.write(bytes);
  if (!(await Sharing.isAvailableAsync())) throw new Error("此裝置目前無法開啟分享選單。");
  await Sharing.shareAsync(file.uri, { mimeType: POS_BACKUP_XLSX_MIME, dialogTitle: "匯出橘點 POS Excel 備份", UTI: "org.openxmlformats.spreadsheetml.sheet" });
}

export async function selectPosBackup(): Promise<PosBackup | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: [POS_BACKUP_XLSX_MIME, "application/vnd.ms-excel", "application/octet-stream", "application/json", "text/json", "text/plain"],
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (result.canceled || !result.assets[0]) return null;
  const asset = result.assets[0];
  if (asset.size !== undefined && asset.size > MAX_BACKUP_BYTES) throw new Error("備份檔超過 64 MB，無法匯入。");
  const bytes = asset.file
    ? new Uint8Array(await asset.file.arrayBuffer())
    : await new File(asset.uri).bytes();
  if (isPosBackupWorkbook(bytes)) return parsePosBackupWorkbook(bytes);
  const json = asset.file ? await asset.file.text() : await new File(asset.uri).text();
  return parsePosBackup(json);
}

function decodeDataUri(dataUri: string): { mime: string; base64: string } {
  const match = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/]*={0,2})$/.exec(dataUri);
  if (!match) throw new Error("備份內含無效的商品圖片；尚未變更本機資料。");
  return { mime: match[1], base64: match[2] };
}

export function restorePosBackup(backup: PosBackup): PosState {
  if (Platform.OS === "web") {
    return normalizePosState({
      ...backup.state,
      products: backup.state.products.map((product) => product.imageUri
        ? { ...product, imageUri: backup.images[product.imageUri] }
        : product),
    } as PosState);
  }
  const products = backup.state.products.map((product, index) => {
    if (!product.imageUri) return product;
    const { mime, base64 } = decodeDataUri(backup.images[product.imageUri]);
    const extension = mime.split("/")[1] === "jpeg" ? "jpg" : mime.split("/")[1];
    const target = new File(Paths.document, `orangepos-restored-${Date.now()}-${index}.${extension}`);
    target.write(base64, { encoding: "base64" });
    return { ...product, imageUri: target.uri };
  });
  return normalizePosState({ ...backup.state, products } as PosState);
}
