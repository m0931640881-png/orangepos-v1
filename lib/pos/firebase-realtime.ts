import { cloudflareApi } from "@/lib/pos/cloudflare-api";
import { readCloudflareAdminToken, saveCloudflareAccessToken } from "@/lib/pos/cloudflare-session";
import { isValidSharedMenu, projectMenuOnly, type FirebaseSharedMenu, type FirebaseStoreRecord } from "@/lib/pos/firebase-realtime-model";
import type { PendingStoreRegistration } from "@/lib/pos/firebase-store-session";

/** Historical export retained for old account screens; cloud data now lives in Cloudflare D1. */
export const FIREBASE_DATABASE_URL = "https://orangepos.m0931640881.workers.dev";
export const FIREBASE_CONNECTION_ERROR_MESSAGE = "無法連線至 Cloudflare Worker／D1（請檢查網路與部署設定）";
export const STORE_ACCOUNT_NOT_FOUND_MESSAGE = "商家帳號不存在，請重新登入或聯絡總部。";

type ApiError = Error & { status?: number };
type ApiStore = {
  storeId: string; username: string; storeName: string; isActive: boolean; enableScan: boolean;
  customerOrderingEnabled?: boolean; online: boolean; isOpen: boolean; maxDevices?: number;
  updatedAt?: number; lastSeen?: number;
};
type ApiMenuResponse = { store: ApiStore; menu: FirebaseSharedMenu | null };
type ApiStoresResponse = { stores: ApiStore[] };

export function firebaseConnectionErrorMessage(cause: unknown): string {
  const status = cause !== null && typeof cause === "object" && "status" in cause ? `HTTP ${String((cause as ApiError).status)}` : "";
  const detail = cause instanceof Error ? cause.message : typeof cause === "string" ? cause : "";
  return [status, detail].filter(Boolean).join(": ") || `連線錯誤：${FIREBASE_CONNECTION_ERROR_MESSAGE}`;
}
export type { FirebaseSharedMenu, FirebaseStoreRecord } from "@/lib/pos/firebase-realtime-model";

const key = (value: string) => value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 80);
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
function toStoreRecord(value: ApiStore): FirebaseStoreRecord {
  return {
    storeId: value.storeId,
    username: value.username,
    password: "",
    storeName: value.storeName,
    isActive: value.isActive === true,
    enableScan: value.enableScan === true,
    customerOrderingEnabled: value.customerOrderingEnabled === true,
    online: value.online === true,
    isOpen: value.isOpen === true,
    boundDevices: [],
    maxDevices: Number.isSafeInteger(value.maxDevices) && Number(value.maxDevices) > 0 ? Number(value.maxDevices) : 1,
    updatedAt: value.updatedAt,
    lastSeen: value.lastSeen,
  };
}

async function adminApi<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await readCloudflareAdminToken();
  if (!token) throw new Error("管理端 API 尚未設定授權 token；請先在受信任的管理工具設定 X-Admin-Token。");
  return cloudflareApi<T>(path, { ...init, auth: false, headers: { ...Object.fromEntries(new Headers(init.headers).entries()), "X-Admin-Token": token } });
}

export function listenStores(callback: (stores: FirebaseStoreRecord[]) => void, onError: (error: Error) => void) {
  let disposed = false;
  let previous = "";
  const load = async () => {
    try {
      const result = await adminApi<ApiStoresResponse>("/admin/stores");
      if (disposed) return;
      const stores = result.stores.map(toStoreRecord).sort((a, b) => a.storeName.localeCompare(b.storeName, "zh-Hant"));
      const signature = JSON.stringify(stores);
      if (signature !== previous) { previous = signature; callback(stores); }
    } catch (cause) { if (!disposed) onError(cause instanceof Error ? cause : new Error(firebaseConnectionErrorMessage(cause))); }
  };
  void load();
  const timer = setInterval(() => { void load(); }, 5000);
  return () => { disposed = true; clearInterval(timer); };
}

export async function readStoreAccountStatus(storeId: string): Promise<FirebaseStoreRecord | null> {
  try {
    const result = await cloudflareApi<{ store: ApiStore }>("/store");
    if (key(result.store.storeId) !== key(storeId)) throw new Error("登入工作階段與商家 ID 不符。");
    return toStoreRecord(result.store);
  } catch (cause) {
    const status = (cause as ApiError)?.status;
    if (status === 403 || status === 404) return null;
    throw cause;
  }
}

export function createLocalStoreRegistration(input: { storeName: string; account: string; password: string; deviceId: string }): PendingStoreRegistration {
  const storeName = input.storeName.trim();
  const account = input.account.trim().toLowerCase();
  if (!storeName) throw new Error("請輸入商家名稱。");
  if (!/^[a-z0-9]+$/.test(account)) throw new Error("商家帳號僅可使用英文字母與數字。");
  if (input.password.length < 4) throw new Error("商家密碼至少需要 4 碼。");
  if (!input.deviceId.trim()) throw new Error("本機裝置識別碼尚未準備完成。");
  return { id: account, storeId: account, username: account, account, loginAccount: account, storeName, password: input.password,
    deviceId: input.deviceId, isActive: true, isOpen: false, online: true, enableScan: false, max_devices: 1, createdAt: Date.now() };
}

/** Signup is the only operation that creates a D1 merchant row; retries are collision-safe. */
export async function syncStoreRegistration(registration: PendingStoreRegistration): Promise<void> {
  const result = await cloudflareApi<{ token: string }>("/auth/register", {
    method: "POST", auth: false,
    body: JSON.stringify({ storeId: registration.storeId, username: registration.username, storeName: registration.storeName, password: registration.password, deviceId: registration.deviceId }),
  });
  await saveCloudflareAccessToken(result.token);
}

export class StoreDeviceAlreadyBoundError extends Error { constructor(readonly storeId: string) { super("此帳號已綁定其他裝置，請聯絡總管解除裝置綁定。"); this.name = "StoreDeviceAlreadyBoundError"; } }
export class StoreDeviceLimitError extends Error { constructor(readonly storeId: string, readonly current: number, readonly max: number) { super(`此商家已達授權台數上限（目前 ${current} / ${max} 台），請聯絡總管解除裝置綁定。`); this.name = "StoreDeviceLimitError"; } }

export async function updateStoreAuthorization(storeId: string, maxDevices: number): Promise<void> {
  if (!Number.isSafeInteger(maxDevices) || maxDevices < 1 || maxDevices > 100) throw new Error("允許台數上限須為 1 到 100 的整數。");
  await adminApi(`/admin/stores/${encodeURIComponent(key(storeId))}`, { method: "PATCH", body: JSON.stringify({ maxDevices }) });
}
export async function updateStoreFlags(storeId: string, changes: Partial<Pick<FirebaseStoreRecord, "isActive" | "enableScan">>): Promise<void> {
  await adminApi(`/admin/stores/${encodeURIComponent(key(storeId))}`, { method: "PATCH", body: JSON.stringify(changes) });
}
export async function bindVerifiedStoreDevice(storeId: string, _username: string, _password: string, deviceId: string): Promise<FirebaseStoreRecord> {
  try {
    await cloudflareApi("/store/device", { method: "POST", body: JSON.stringify({ deviceId }) });
    const result = await cloudflareApi<{ store: ApiStore }>("/store");
    if (key(result.store.storeId) !== key(storeId)) throw new Error("商家 session ID 不一致。");
    return toStoreRecord(result.store);
  } catch (cause) {
    if ((cause as ApiError)?.status === 409) throw new StoreDeviceLimitError(storeId, 1, 1);
    throw cause;
  }
}
export async function verifyStoreAccount(username: string, password: string, deviceId: string): Promise<FirebaseStoreRecord> {
  if (!username.trim() || !password) throw new Error("請輸入商家帳號與密碼。");
  const result = await cloudflareApi<{ token: string; store: ApiStore }>("/auth/login", {
    method: "POST", auth: false, body: JSON.stringify({ username: username.trim(), password, deviceId }),
  });
  await saveCloudflareAccessToken(result.token);
  return toStoreRecord(result.store);
}

export function listenFirebaseConnectivity(callback: (connected: boolean) => void, onError: (error: Error) => void) {
  let disposed = false;
  let previous: boolean | null = null;
  const probe = async () => {
    try {
      await cloudflareApi("/health", { auth: false });
      if (!disposed && previous !== true) { previous = true; callback(true); }
    } catch (cause) {
      if (!disposed && previous !== false) { previous = false; callback(false); }
      if (!disposed && !(cause instanceof Error && cause.message.includes("連線錯誤"))) onError(cause instanceof Error ? cause : new Error(firebaseConnectionErrorMessage(cause)));
    }
  };
  const onOnline = () => { void probe(); };
  const onOffline = () => { if (!disposed) { previous = false; callback(false); } };
  const canListenForBrowserNetworkChanges = typeof window !== "undefined"
    && typeof window.addEventListener === "function";
  if (canListenForBrowserNetworkChanges) {
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
  }
  void probe();
  const timer = setInterval(() => { void probe(); }, 10_000);
  return () => {
    disposed = true; clearInterval(timer);
    if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    }
  };
}

export async function deleteStoreAccount(storeId: string): Promise<void> {
  await adminApi(`/admin/stores/${encodeURIComponent(key(storeId))}`, { method: "DELETE" });
}
export async function resetStoreDeviceBinding(storeId: string): Promise<void> {
  await adminApi(`/admin/stores/${encodeURIComponent(key(storeId))}/devices`, { method: "DELETE" });
}
export async function updateStoreDeviceName(storeId: string, deviceId: string, deviceName: string): Promise<void> {
  await adminApi(`/admin/stores/${encodeURIComponent(key(storeId))}/devices/${encodeURIComponent(deviceId)}`, { method: "PATCH", body: JSON.stringify({ deviceName }) });
}
export async function removeStoreDevice(storeId: string, deviceId: string): Promise<void> {
  await adminApi(`/admin/stores/${encodeURIComponent(key(storeId))}/devices/${encodeURIComponent(deviceId)}`, { method: "DELETE" });
}

export function connectStorePresence(storeId: string, onStoreChanged: (store: FirebaseStoreRecord | null) => void, onError: (error: Error) => void) {
  let disposed = false;
  let lastSignature = "";
  const check = async () => {
    try {
      await cloudflareApi("/store/presence", { method: "POST", body: JSON.stringify({}) });
      const result = await cloudflareApi<{ store: ApiStore }>("/store");
      if (disposed || key(result.store.storeId) !== key(storeId)) return;
      const current = toStoreRecord(result.store);
      const signature = JSON.stringify(current);
      if (signature !== lastSignature) { lastSignature = signature; onStoreChanged(current); }
    } catch (cause) {
      if (disposed) return;
      const status = (cause as ApiError)?.status;
      if (status === 403 || status === 404) { onStoreChanged(null); return; }
      onError(cause instanceof Error ? cause : new Error(firebaseConnectionErrorMessage(cause)));
    }
  };
  void check();
  const timer = setInterval(() => { void check(); }, 15_000);
  return () => { disposed = true; clearInterval(timer); };
}

export async function setStoreOpen(storeId: string, isOpen: boolean): Promise<void> {
  const current = await cloudflareApi<{ store: ApiStore }>("/store");
  if (key(current.store.storeId) !== key(storeId)) throw new Error("無權修改其他商家的營業狀態。");
  await cloudflareApi("/store", { method: "PATCH", body: JSON.stringify({ isOpen }) });
}

export function listenStoreMenu(storeId: string, callback: (menu: FirebaseSharedMenu | null) => void, onError: (error: Error) => void) {
  let disposed = false;
  let previous: string | null = null;
  let errorReported = false;
  const load = async () => {
    try {
      const result = await cloudflareApi<ApiMenuResponse>(`/menu?storeId=${encodeURIComponent(key(storeId))}`);
      if (disposed) return;
      const menu = isValidSharedMenu(result.menu) ? projectMenuOnly(result.menu) : null;
      const signature = menu ? JSON.stringify(menu) : "<empty>";
      if (signature !== previous) { previous = signature; callback(menu); }
      errorReported = false;
    } catch (cause) {
      if (disposed) return;
      if (!errorReported) { errorReported = true; onError(cause instanceof Error ? cause : new Error(firebaseConnectionErrorMessage(cause))); }
    }
  };
  void load();
  const timer = setInterval(() => { void load(); }, 1500);
  return () => { disposed = true; clearInterval(timer); };
}

export async function readStoreMenuForExport(storeId: string): Promise<FirebaseSharedMenu | null> {
  const result = await adminApi<ApiMenuResponse>(`/admin/menu/${encodeURIComponent(key(storeId))}`);
  return isValidSharedMenu(result.menu) ? projectMenuOnly(result.menu) : null;
}
export async function removeStoreMenu(storeId: string): Promise<void> {
  await adminApi(`/admin/menu/${encodeURIComponent(key(storeId))}`, { method: "DELETE" });
}
export async function writeStoreMenu(storeId: string, menu: FirebaseSharedMenu): Promise<FirebaseSharedMenu> {
  const projected = projectMenuOnly(menu);
  if (!isValidSharedMenu(projected)) throw new Error("商家菜單資料結構無效，未寫入 D1。");
  const result = await cloudflareApi<{ menu: FirebaseSharedMenu }>("/menu", { method: "PUT", body: JSON.stringify({ storeId: key(storeId), menu: projected }) });
  if (!isValidSharedMenu(result.menu)) throw new Error("Worker 回傳的 D1 菜單結構無效。");
  return projectMenuOnly(result.menu);
}

export async function setFirebaseCustomerOrdering(storeId: string, enabled: boolean): Promise<void> {
  const current = await cloudflareApi<{ store: ApiStore }>("/store");
  if (key(current.store.storeId) !== key(storeId)) throw new Error("無權修改其他商家的線上點餐設定。");
  await cloudflareApi("/store", { method: "PATCH", body: JSON.stringify({ customerOrderingEnabled: enabled }) });
}
