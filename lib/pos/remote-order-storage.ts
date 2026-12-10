import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import * as FileSystem from "expo-file-system/legacy";

export const REMOTE_ORDER_DIRECTORY_KEY = "orangepos_remote_order_directory_uri_v1";
export const REMOTE_ORDER_ENABLED_KEY = "orangepos_remote_order_sync_enabled_v1";
const MAX_INCOMING_JSON_BYTES = 1_000_000;
const MIME_JSON = "application/json";

export type IncomingJsonFile = { uri: string; name: string; content: string };

function assertAndroidSafUri(uri: string): void {
  if (Platform.OS !== "android") throw new Error("Android 共享資料夾串接僅支援 Android 原生 POS。 ");
  if (!uri.startsWith("content://") || !/\/tree\//.test(uri) || !/(?:externalstorage|downloads)\.documents/i.test(uri)) {
    throw new Error("請選擇 Android 裝置本機下載資料夾或 USB/SD 卡資料夾，不支援雲端文件供應者。 ");
  }
}

export function safDisplayName(uri: string): string {
  const last = uri.split("?")[0]?.split("/").pop() ?? "";
  let decoded = last;
  try { decoded = decodeURIComponent(last); } catch { /* Use the raw provider segment. */ }
  const documentPath = decoded.includes(":") ? decoded.slice(decoded.indexOf(":") + 1) : decoded;
  return documentPath.split(/[\\/]/).filter(Boolean).pop() ?? "";
}

async function directoryChild(parentUri: string, childName: string): Promise<string | null> {
  const children = await FileSystem.StorageAccessFramework.readDirectoryAsync(parentUri);
  for (const childUri of children) {
    if (safDisplayName(childUri).toLocaleLowerCase() !== childName.toLocaleLowerCase()) continue;
    const info = await FileSystem.getInfoAsync(childUri);
    if (info.exists && info.isDirectory) return childUri;
  }
  return null;
}

async function ensureDirectory(parentUri: string, childName: string): Promise<string> {
  const existing = await directoryChild(parentUri, childName);
  if (existing) return existing;
  return FileSystem.StorageAccessFramework.makeDirectoryAsync(parentUri, childName);
}

export async function getRemoteOrderDirectoryUri(): Promise<string | null> {
  return AsyncStorage.getItem(REMOTE_ORDER_DIRECTORY_KEY);
}

export async function isRemoteOrderSyncEnabled(): Promise<boolean> {
  return (await AsyncStorage.getItem(REMOTE_ORDER_ENABLED_KEY)) === "true";
}

export async function setRemoteOrderSyncEnabled(enabled: boolean): Promise<void> {
  await AsyncStorage.setItem(REMOTE_ORDER_ENABLED_KEY, String(enabled));
}

export async function bindRemoteOrderDirectory(): Promise<string | null> {
  if (Platform.OS !== "android") throw new Error("共享資料夾只支援 Android 原生 POS。 ");
  const result = await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
  if (!result.granted || !result.directoryUri) return null;
  assertAndroidSafUri(result.directoryUri);
  const selectedName = safDisplayName(result.directoryUri);
  const orangePosUri = selectedName.toLocaleLowerCase() === "orangepos"
    ? result.directoryUri
    : await ensureDirectory(result.directoryUri, "OrangePOS");
  await ensureDirectory(orangePosUri, "incoming_orders");
  await ensureDirectory(orangePosUri, "ready_orders");
  await AsyncStorage.setItem(REMOTE_ORDER_DIRECTORY_KEY, orangePosUri);
  return orangePosUri;
}

async function boundRoot(): Promise<string> {
  const uri = await getRemoteOrderDirectoryUri();
  if (!uri) throw new Error("尚未設定 OrangePOS 共享資料夾。請至帳號管理完成一次性資料夾授權。 ");
  assertAndroidSafUri(uri);
  return uri;
}

export async function ensureRemoteOrderChildDirectory(name: "incoming_orders" | "ready_orders"): Promise<string> {
  const root = await boundRoot();
  return ensureDirectory(root, name);
}

async function findFile(directoryUri: string, fileName: string): Promise<string | null> {
  const children = await FileSystem.StorageAccessFramework.readDirectoryAsync(directoryUri);
  return children.find((childUri) => safDisplayName(childUri).toLocaleLowerCase() === fileName.toLocaleLowerCase()) ?? null;
}

/** Replaces a named shared JSON document; SAF grants are reused without reopening the picker. */
export async function writeRemoteSharedJson(directoryUri: string, fileName: string, value: unknown): Promise<void> {
  assertAndroidSafUri(directoryUri);
  if (!/^[A-Za-z0-9._-]+\.json$/i.test(fileName)) throw new Error("共享資料檔名無效。 ");
  const oldFile = await findFile(directoryUri, fileName);
  if (oldFile) await FileSystem.StorageAccessFramework.deleteAsync(oldFile);
  const baseName = fileName.replace(/\.json$/i, "");
  const fileUri = await FileSystem.StorageAccessFramework.createFileAsync(directoryUri, baseName, MIME_JSON);
  await FileSystem.StorageAccessFramework.writeAsStringAsync(fileUri, JSON.stringify(value, null, 2), { encoding: FileSystem.EncodingType.UTF8 });
}

export async function exportRemoteMenuSnapshot(value: unknown): Promise<void> {
  const root = await boundRoot();
  await writeRemoteSharedJson(root, "menu_sync.json", value);
}

export async function listIncomingRemoteOrderFiles(): Promise<IncomingJsonFile[]> {
  const directoryUri = await ensureRemoteOrderChildDirectory("incoming_orders");
  const children = await FileSystem.StorageAccessFramework.readDirectoryAsync(directoryUri);
  const files: IncomingJsonFile[] = [];
  for (const uri of children) {
    const name = safDisplayName(uri);
    if (!name.toLocaleLowerCase().endsWith(".json")) continue;
    const info = await FileSystem.getInfoAsync(uri);
    if (!info.exists || info.isDirectory) continue;
    if (typeof info.size === "number" && info.size > MAX_INCOMING_JSON_BYTES) throw new Error(`外部訂單 ${name} 超過 1 MB 安全上限，未讀取。`);
    const content = await FileSystem.StorageAccessFramework.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.UTF8 });
    if (new TextEncoder().encode(content).length > MAX_INCOMING_JSON_BYTES) throw new Error(`外部訂單 ${name} 超過 1 MB 安全上限，未讀取。`);
    files.push({ uri, name, content });
  }
  return files.sort((a, b) => a.name.localeCompare(b.name));
}

export async function deleteIncomingRemoteOrderFile(uri: string): Promise<void> {
  assertAndroidSafUri(uri);
  await FileSystem.StorageAccessFramework.deleteAsync(uri);
}

export async function writeRemoteReadyOrder(orderId: string, readyAt: string): Promise<string> {
  if (!orderId || orderId.length > 120) throw new Error("遠端訂單編號無效，未寫入取餐通知。 ");
  const safeOrderId = orderId.replace(/[^A-Za-z0-9._-]/g, "_");
  const directoryUri = await ensureRemoteOrderChildDirectory("ready_orders");
  const fileName = `ready_${safeOrderId}.json`;
  await writeRemoteSharedJson(directoryUri, fileName, { orderId, readyAt });
  return fileName;
}
