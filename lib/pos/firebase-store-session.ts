import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import * as SQLite from "expo-sqlite";
import { isValidSharedMenu, type FirebaseSharedMenu, type FirebaseStoreRecord } from "@/lib/pos/firebase-realtime-model";

const LOCAL_STORE_INFO_KEY = "orangepos.firebase-store-info.v2";
const PENDING_REGISTRATIONS_KEY = "orangepos.firebase-pending-registrations.v1";
const PENDING_LOGIN_KEY = "orangepos.firebase-pending-login.v1";
const WEB_MENU_PREFIX = "orangepos.firebase-store-menu.v1:";
const PENDING_MENU_PREFIX = "orangepos.firebase-pending-menu-sync.v1:";

export type LocalFirebaseStoreInfo = Omit<FirebaseStoreRecord, "password" | "connections">;
export type PendingStoreRegistration = {
  id: string;
  storeId: string;
  username: string;
  account: string;
  loginAccount: string;
  storeName: string;
  password: string;
  deviceId: string;
  isActive: true;
  isOpen: false;
  online: true;
  enableScan: false;
  max_devices: 1;
  createdAt: number;
};
export type PendingStoreMenuSync = { pendingMenuSync: true; revision: string; menu: FirebaseSharedMenu };
export type PendingStoreLogin = { username: string; password: string; deviceId: string; provisionalStoreId: string };

let cacheDbPromise: Promise<SQLite.SQLiteDatabase> | null = null;
function browserStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try { return window.localStorage ?? null; } catch { return null; }
}

async function getNativeCacheDb() {
  if (!cacheDbPromise) {
    cacheDbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync("orangepos-firebase-cache.db");
      await db.execAsync("CREATE TABLE IF NOT EXISTS firebase_cache (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL)");
      return db;
    })().catch((error) => {
      cacheDbPromise = null;
      throw error;
    });
  }
  return cacheDbPromise;
}

function readWebValue(key: string): string | null {
  try { return browserStorage()?.getItem(key) ?? null; } catch { return null; }
}

async function getLocalValue(key: string): Promise<string | null> {
  if (Platform.OS === "web") return readWebValue(key);
  const db = await getNativeCacheDb();
  const row = await db.getFirstAsync<{ value: string }>("SELECT value FROM firebase_cache WHERE key = ?", key);
  return row?.value ?? null;
}

async function setLocalValue(key: string, value: string): Promise<void> {
  if (Platform.OS === "web") {
    const storage = browserStorage();
    if (!storage) throw new Error("本機瀏覽器儲存不可用。");
    storage.setItem(key, value);
    return;
  }
  const db = await getNativeCacheDb();
  await db.runAsync("INSERT INTO firebase_cache(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", key, value);
}

async function removeLocalValue(key: string): Promise<void> {
  if (Platform.OS === "web") {
    browserStorage()?.removeItem(key);
    return;
  }
  const db = await getNativeCacheDb();
  await db.runAsync("DELETE FROM firebase_cache WHERE key = ?", key);
}

function menuKey(storeId: string) {
  return `menu:${storeId.trim().toLowerCase()}`;
}
function pendingMenuKey(storeId: string) { return `${PENDING_MENU_PREFIX}${storeId.trim().toLowerCase()}`; }

export async function saveLocalFirebaseStoreInfo(info: FirebaseStoreRecord): Promise<void> {
  const { password: _password, connections: _connections, ...safeInfo } = info;
  const serialized = JSON.stringify(safeInfo satisfies LocalFirebaseStoreInfo);
  if (Platform.OS === "web") {
    const storage = browserStorage();
    if (!storage) throw new Error("本機瀏覽器儲存不可用，商家登入狀態未能保存。");
    storage.setItem(LOCAL_STORE_INFO_KEY, serialized);
    return;
  }
  await SecureStore.setItemAsync(LOCAL_STORE_INFO_KEY, serialized);
}

export async function readLocalFirebaseStoreInfo(): Promise<LocalFirebaseStoreInfo | null> {
  const serialized = Platform.OS === "web"
    ? readWebValue(LOCAL_STORE_INFO_KEY)
    : await SecureStore.getItemAsync(LOCAL_STORE_INFO_KEY);
  if (!serialized) return null;
  let value: unknown;
  try { value = JSON.parse(serialized); } catch { return null; }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.storeId !== "string" || !raw.storeId.trim() || typeof raw.storeName !== "string") return null;
  const boundDevices = Array.isArray(raw.boundDevices) ? raw.boundDevices.flatMap((device) => {
    if (!device || typeof device !== "object" || Array.isArray(device)) return [];
    const entry = device as Record<string, unknown>;
    if (typeof entry.deviceId !== "string") return [];
    return [{
      deviceId: entry.deviceId,
      deviceName: typeof entry.deviceName === "string" ? entry.deviceName : "未命名裝置",
      boundAt: typeof entry.boundAt === "number" ? entry.boundAt : 0,
    }];
  }) : [];
  return {
    storeId: raw.storeId,
    username: typeof raw.username === "string" ? raw.username : raw.storeId,
    storeName: raw.storeName,
    isActive: raw.isActive === true,
    enableScan: raw.enableScan === true,
    online: raw.online === true,
    isOpen: raw.isOpen === true,
    boundDeviceId: typeof raw.boundDeviceId === "string" ? raw.boundDeviceId : undefined,
    boundDeviceAt: typeof raw.boundDeviceAt === "number" ? raw.boundDeviceAt : undefined,
    boundDevices,
    maxDevices: Number.isSafeInteger(raw.maxDevices) && Number(raw.maxDevices) > 0 ? Number(raw.maxDevices) : 1,
    updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : undefined,
    lastSeen: typeof raw.lastSeen === "number" ? raw.lastSeen : undefined,
  };
}

export async function clearLocalFirebaseStoreInfo(): Promise<void> {
  try {
    if (Platform.OS === "web") {
      browserStorage()?.removeItem(LOCAL_STORE_INFO_KEY);
      return;
    }
    await SecureStore.deleteItemAsync(LOCAL_STORE_INFO_KEY);
  } catch {
    // A stale non-sensitive display snapshot never grants cloud authorization.
  }
}

/** Keep only an unverified login candidate locally while background authentication is pending. */
export async function savePendingStoreLogin(login: PendingStoreLogin): Promise<void> {
  await SecureStore.setItemAsync(PENDING_LOGIN_KEY, JSON.stringify(login));
}

export async function readPendingStoreLogin(): Promise<PendingStoreLogin | null> {
  const value = await SecureStore.getItemAsync(PENDING_LOGIN_KEY);
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as Partial<PendingStoreLogin>;
    return typeof parsed.username === "string" && typeof parsed.password === "string"
      && typeof parsed.deviceId === "string" && typeof parsed.provisionalStoreId === "string"
      ? parsed as PendingStoreLogin : null;
  } catch { return null; }
}

export async function clearPendingStoreLogin(): Promise<void> {
  try { await SecureStore.deleteItemAsync(PENDING_LOGIN_KEY); } catch { /* best-effort cleanup */ }
}

export async function saveStoreMenuCache(storeId: string, menu: FirebaseSharedMenu): Promise<void> {
  if (!isValidSharedMenu(menu)) throw new Error("無效的商家菜單，未寫入本機快取。");
  await setLocalValue(menuKey(storeId), JSON.stringify(menu));
}

export async function readStoreMenuCache(storeId: string): Promise<FirebaseSharedMenu | null> {
  const value = await getLocalValue(menuKey(storeId));
  if (!value) return null;
  try {
    const menu: unknown = JSON.parse(value);
    return isValidSharedMenu(menu) ? menu : null;
  } catch {
    return null;
  }
}

export async function removeStoreMenuCache(storeId: string): Promise<void> {
  await removeLocalValue(menuKey(storeId));
}

/** Persist the newest local menu before attempting cloud upload, so reconnect never replaces it with an older snapshot. */
export async function savePendingMenuSync(storeId: string, menu: FirebaseSharedMenu): Promise<PendingStoreMenuSync> {
  if (!isValidSharedMenu(menu)) throw new Error("無效的待同步商家菜單。");
  const normalized = { ...menu, updatedAt: Date.now() };
  const pending: PendingStoreMenuSync = { pendingMenuSync: true, revision: `${Date.now()}-${Math.random().toString(36).slice(2)}`, menu: normalized };
  await setLocalValue(pendingMenuKey(storeId), JSON.stringify(pending));
  return pending;
}

export async function readPendingMenuSync(storeId: string): Promise<PendingStoreMenuSync | null> {
  const raw = await getLocalValue(pendingMenuKey(storeId));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<PendingStoreMenuSync>;
    return parsed.pendingMenuSync === true && typeof parsed.revision === "string" && isValidSharedMenu(parsed.menu) ? parsed as PendingStoreMenuSync : null;
  } catch { return null; }
}

export async function clearPendingMenuSync(storeId: string, revision: string): Promise<void> {
  const current = await readPendingMenuSync(storeId);
  if (current?.revision === revision) await removeLocalValue(pendingMenuKey(storeId));
}

export async function readPendingStoreRegistrations(): Promise<PendingStoreRegistration[]> {
  const serialized = Platform.OS === "web"
    ? readWebValue(PENDING_REGISTRATIONS_KEY)
    : await SecureStore.getItemAsync(PENDING_REGISTRATIONS_KEY);
  if (!serialized) return [];
  try {
    const value: unknown = JSON.parse(serialized);
    if (!Array.isArray(value)) return [];
    return value.filter((item): item is PendingStoreRegistration => Boolean(item)
      && typeof item === "object"
      && typeof (item as PendingStoreRegistration).storeId === "string"
      && typeof (item as PendingStoreRegistration).password === "string"
      && typeof (item as PendingStoreRegistration).storeName === "string");
  } catch {
    return [];
  }
}

async function writePendingStoreRegistrations(registrations: PendingStoreRegistration[]): Promise<void> {
  const value = JSON.stringify(registrations);
  if (Platform.OS === "web") {
    const storage = browserStorage();
    if (!storage) throw new Error("本機儲存不可用，離線註冊佇列未能保存。");
    storage.setItem(PENDING_REGISTRATIONS_KEY, value);
    return;
  }
  await SecureStore.setItemAsync(PENDING_REGISTRATIONS_KEY, value);
}

export async function queueStoreRegistration(registration: PendingStoreRegistration): Promise<void> {
  const registrations = await readPendingStoreRegistrations();
  const withoutSameId = registrations.filter((item) => item.storeId !== registration.storeId);
  await writePendingStoreRegistrations([...withoutSameId, registration].slice(-10));
}

export async function removePendingStoreRegistration(storeId: string): Promise<void> {
  const registrations = await readPendingStoreRegistrations();
  const next = registrations.filter((item) => item.storeId !== storeId);
  if (next.length !== registrations.length) await writePendingStoreRegistrations(next);
}
