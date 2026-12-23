import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import { isDuplicateRemoteOrderDirectoryName, safDisplayName } from "./remote-order-directory-utils";
import { isRemoteHelperStatusFresh } from "./remote-helper-status";
import { parseHelperMenuSnapshot, type HelperMenuSnapshot } from "./remote-order-sync";

export const REMOTE_ORDER_DIRECTORY_KEY = "orangepos_remote_order_directory_uri_v1";
export const REMOTE_ORDER_ENABLED_KEY = "orangepos_remote_order_sync_enabled_v1";
const MAX_INCOMING_JSON_BYTES = 1_000_000;
const MAX_HELPER_MENU_JSON_BYTES = 1_000_000;
const MAX_PRINT_TEMPLATE_JSON_BYTES = 512_000;
const MIME_JSON = "application/json";

export type IncomingJsonFile = { uri: string; name: string; content: string };

const directoryCache = new Map<string, string>();
const directoryCreationPromises = new Map<string, Promise<string>>();
const initializedRoots = new Set<string>();
const rootInitializationPromises = new Map<string, Promise<void>>();

const directoryCacheKey = (parentUri: string, childName: string) => `${parentUri}\u0000${childName}`;

function invalidateCachedChildren(parentUri: string): void {
  const prefix = `${parentUri}\u0000`;
  for (const key of directoryCache.keys()) if (key.startsWith(prefix)) directoryCache.delete(key);
}

async function isExistingDirectory(uri: string): Promise<boolean> {
  try {
    await FileSystem.StorageAccessFramework.readDirectoryAsync(uri);
    return true;
  } catch {
    return false;
  }
}

function assertAndroidSafUri(uri: string): void {
  if (Platform.OS !== "android") throw new Error("Android 共享資料夾串接僅支援 Android 原生 POS。 ");
  if (!uri.startsWith("content://") || !/\/tree\//.test(uri) || !/(?:externalstorage|downloads)\.documents/i.test(uri)) {
    throw new Error("請選擇 Android 裝置本機下載資料夾或 USB/SD 卡資料夾，不支援雲端文件供應者。 ");
  }
}

async function directoryChild(parentUri: string, childName: string): Promise<string | null> {
  const children = await FileSystem.StorageAccessFramework.readDirectoryAsync(parentUri);
  for (const childUri of children) {
    if (safDisplayName(childUri) !== childName) continue;
    if (await isExistingDirectory(childUri)) return childUri;
    throw new Error(`共享資料夾中的「${childName}」同名項目不是資料夾，為避免建立重複目錄請先移除或更名。`);
  }
  return null;
}

async function ensureDirectory(parentUri: string, childName: string): Promise<string> {
  const key = directoryCacheKey(parentUri, childName);
  const cached = directoryCache.get(key);
  if (cached) return cached;
  const pending = directoryCreationPromises.get(key);
  if (pending) return pending;

  const createOrFind = (async () => {
    const existing = await directoryChild(parentUri, childName);
    if (existing) return existing;
    return FileSystem.StorageAccessFramework.makeDirectoryAsync(parentUri, childName);
  })();
  directoryCreationPromises.set(key, createOrFind);
  try {
    const uri = await createOrFind;
    directoryCache.set(key, uri);
    return uri;
  } finally {
    if (directoryCreationPromises.get(key) === createOrFind) directoryCreationPromises.delete(key);
  }
}

async function removeEmptyDuplicateDirectories(rootUri: string): Promise<void> {
  let children: string[];
  try { children = await FileSystem.StorageAccessFramework.readDirectoryAsync(rootUri); }
  catch (error) {
    console.warn("OrangePOS SAF 重複目錄清理略過，無法讀取根目錄：", error);
    return;
  }
  for (const childUri of children) {
    const name = safDisplayName(childUri);
    if (!isDuplicateRemoteOrderDirectoryName(name)) continue;
    try {
      if (!await isExistingDirectory(childUri)) continue;
      const contents = await FileSystem.StorageAccessFramework.readDirectoryAsync(childUri);
      if (contents.length !== 0) continue;
      await FileSystem.StorageAccessFramework.deleteAsync(childUri);
      directoryCache.delete(directoryCacheKey(rootUri, name));
      console.info(`OrangePOS SAF 已移除空的重複目錄：${name}`);
    } catch (error) {
      // Cleanup is best-effort; never block the correctly named shared folders.
      console.warn(`OrangePOS SAF 無法清除空的重複目錄「${name}」，保留原目錄：`, error);
    }
  }
}

async function initializeRemoteOrderRoot(rootUri: string): Promise<void> {
  if (initializedRoots.has(rootUri)) return;
  const pending = rootInitializationPromises.get(rootUri);
  if (pending) return pending;
  const initialize = (async () => {
    await removeEmptyDuplicateDirectories(rootUri);
    await ensureDirectory(rootUri, "incoming_orders");
    await ensureDirectory(rootUri, "incoming_menus");
    await ensureDirectory(rootUri, "ready_orders");
    initializedRoots.add(rootUri);
  })();
  rootInitializationPromises.set(rootUri, initialize);
  try { await initialize; }
  finally {
    if (rootInitializationPromises.get(rootUri) === initialize) rootInitializationPromises.delete(rootUri);
  }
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
  await FileSystem.StorageAccessFramework.readDirectoryAsync(orangePosUri);
  invalidateCachedChildren(orangePosUri);
  initializedRoots.delete(orangePosUri);
  await initializeRemoteOrderRoot(orangePosUri);
  await AsyncStorage.setItem(REMOTE_ORDER_DIRECTORY_KEY, orangePosUri);
  return orangePosUri;
}

async function boundRoot(): Promise<string> {
  const uri = await getRemoteOrderDirectoryUri();
  if (!uri) throw new Error("尚未設定 OrangePOS 共享資料夾。請至帳號管理完成一次性資料夾授權。 ");
  assertAndroidSafUri(uri);
  return uri;
}

export async function ensureRemoteOrderChildDirectory(name: "incoming_orders" | "incoming_menus" | "ready_orders"): Promise<string> {
  const root = await boundRoot();
  await initializeRemoteOrderRoot(root);
  return ensureDirectory(root, name);
}

async function findFile(directoryUri: string, fileName: string): Promise<string | null> {
  const children = await FileSystem.StorageAccessFramework.readDirectoryAsync(directoryUri);
  return children.find((childUri) => safDisplayName(childUri) === fileName) ?? null;
}

export async function isRemoteHelperOnline(nowMs = Date.now()): Promise<boolean> {
  try {
    const root = await getRemoteOrderDirectoryUri();
    if (!root) return false;
    assertAndroidSafUri(root);
    const statusUri = await findFile(root, "helper_status.json");
    if (!statusUri) return false;
    const content = await FileSystem.StorageAccessFramework.readAsStringAsync(statusUri, { encoding: FileSystem.EncodingType.UTF8 });
    return isRemoteHelperStatusFresh(content, nowMs);
  } catch {
    return false;
  }
}

export type SharedBackupFile = { fileName: string; content: string; mimeType: string };

const isManagedBackupFile = (name: string) =>
  /^OrangePOS_全機備份_.*\.json$/u.test(name) || /^OrangePOS_營業報表明細_.*\.csv$/u.test(name);

/** Writes today's full-system JSON/CSV pair into the already-authorized OrangePOS shared root. */
export async function writeRemoteSharedBackupFiles(files: readonly SharedBackupFile[]): Promise<boolean> {
  const root = await getRemoteOrderDirectoryUri();
  if (!root) return false;
  assertAndroidSafUri(root);
  if (files.length === 0) throw new Error("沒有可寫入共享目錄的備份檔案。");
  for (const file of files) {
    if (!file.fileName || file.fileName.length > 180 || /[\\/\u0000-\u001f]/.test(file.fileName)) {
      throw new Error("共享目錄備份檔名無效。");
    }
  }

  const children = await FileSystem.StorageAccessFramework.readDirectoryAsync(root);
  for (const uri of children) {
    const name = safDisplayName(uri);
    if (!isManagedBackupFile(name)) continue;
    const info = await FileSystem.getInfoAsync(uri);
    if (info.exists && !info.isDirectory) await FileSystem.StorageAccessFramework.deleteAsync(uri);
  }

  for (const file of files) {
    const extension = /\.[^.]+$/.exec(file.fileName)?.[0] ?? "";
    const baseName = extension ? file.fileName.slice(0, -extension.length) : file.fileName;
    const uri = await FileSystem.StorageAccessFramework.createFileAsync(root, baseName, file.mimeType);
    await FileSystem.StorageAccessFramework.writeAsStringAsync(uri, file.content, { encoding: FileSystem.EncodingType.UTF8 });
  }
  return true;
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

/** Reads the optional shared print-template document using SAF only; no content:// getInfoAsync calls. */
export async function readRemotePrintTemplatesFile(): Promise<string | null> {
  const root = await getRemoteOrderDirectoryUri();
  if (!root) return null;
  assertAndroidSafUri(root);
  const fileUri = await findFile(root, "print_templates.json");
  if (!fileUri) return null;
  const readBounded = async (uri: string): Promise<string> => {
    const content = await FileSystem.StorageAccessFramework.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.UTF8 });
    if (content.length > MAX_PRINT_TEMPLATE_JSON_BYTES || new TextEncoder().encode(content).length > MAX_PRINT_TEMPLATE_JSON_BYTES) {
      throw new Error("列印模板超過 512 KB 安全上限，未讀取。");
    }
    return content;
  };
  const first = await readBounded(fileUri);
  const currentUri = await findFile(root, "print_templates.json");
  if (currentUri !== fileUri) throw new Error("列印模板正在更新，將於下一輪重新讀取。");
  const second = await readBounded(currentUri);
  if (first !== second) throw new Error("列印模板讀取期間內容有變動，將於下一輪重新讀取。");
  return second;
}

/** Reads a bounded SAF document twice and accepts only the same URI/content on both reads. */
export async function readRemoteMenuSyncFile(): Promise<string | null> {
  const root = await getRemoteOrderDirectoryUri();
  if (!root) return null;
  assertAndroidSafUri(root);
  const fileUri = await findFile(root, "menu_sync.json");
  if (!fileUri) return null;
  const readBounded = async (uri: string): Promise<string | null> => {
    const info = await FileSystem.getInfoAsync(uri);
    if (!info.exists || info.isDirectory) return null;
    if (typeof info.size === "number" && info.size > MAX_HELPER_MENU_JSON_BYTES) {
      throw new Error("helper 菜單快照超過 1 MB 安全上限，未讀取。");
    }
    const content = await FileSystem.StorageAccessFramework.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.UTF8 });
    if (content.length > MAX_HELPER_MENU_JSON_BYTES || new TextEncoder().encode(content).length > MAX_HELPER_MENU_JSON_BYTES) {
      throw new Error("helper 菜單快照超過 1 MB 安全上限，未讀取。");
    }
    return content;
  };
  const first = await readBounded(fileUri);
  if (first === null) return null;
  const currentUri = await findFile(root, "menu_sync.json");
  if (currentUri !== fileUri) throw new Error("helper 菜單快照正在更新，將於下一輪重新讀取。");
  const second = await readBounded(currentUri);
  if (second === null || first !== second) throw new Error("helper 菜單快照讀取期間內容有變動，將於下一輪重新讀取。");
  return second;
}

/** Convenience reader that rejects malformed or non-helper documents rather than signaling deletion. */
export async function readHelperMenuSnapshot(): Promise<HelperMenuSnapshot | null> {
  const content = await readRemoteMenuSyncFile();
  if (content === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return null;
  }
  return parseHelperMenuSnapshot(parsed);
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

export async function listIncomingMenuFiles(): Promise<IncomingJsonFile[]> {
  const directoryUri = await ensureRemoteOrderChildDirectory("incoming_menus");
  const children = await FileSystem.StorageAccessFramework.readDirectoryAsync(directoryUri);
  const files: IncomingJsonFile[] = [];
  for (const uri of children) {
    const name = safDisplayName(uri);
    if (!/^menu_.*\.json$/i.test(name)) continue;
    const info = await FileSystem.getInfoAsync(uri);
    if (!info.exists || info.isDirectory) continue;
    if (typeof info.size === "number" && info.size > MAX_HELPER_MENU_JSON_BYTES) throw new Error(`總部菜單 ${name} 超過 1 MB 安全上限，未讀取。`);
    const content = await FileSystem.StorageAccessFramework.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.UTF8 });
    if (new TextEncoder().encode(content).length > MAX_HELPER_MENU_JSON_BYTES) throw new Error(`總部菜單 ${name} 超過 1 MB 安全上限，未讀取。`);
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
