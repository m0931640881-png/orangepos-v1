import { isValidSharedMenu, type FirebaseSharedMenu, type FirebaseStoreRecord } from "@/lib/pos/firebase-realtime-model";
const SESSION_KEY = "orangepos.firebase-store-info.v2";
const PENDING_KEY = "orangepos.firebase-pending-registrations.v1";
const PENDING_LOGIN_KEY = "orangepos.firebase-pending-login.v1";
const MENU_PREFIX = "orangepos.firebase-store-menu.v1:";
const PENDING_MENU_PREFIX = "orangepos.firebase-pending-menu-sync.v1:";
export type LocalFirebaseStoreInfo = Omit<FirebaseStoreRecord, "password" | "connections">;
export type PendingStoreRegistration = { id: string; storeId: string; username: string; account: string; storeName: string; password: string; deviceId: string; isActive: true; isOpen: false; online: true; enableScan: false; max_devices: 1; createdAt: number };
export type PendingStoreMenuSync = { pendingMenuSync: true; revision: string; menu: FirebaseSharedMenu };
export type PendingStoreLogin = { username: string; password: string; deviceId: string; provisionalStoreId: string };
const store = () => { if (typeof localStorage === "undefined") throw new Error("本機瀏覽器儲存不可用。"); return localStorage; };
export async function saveLocalFirebaseStoreInfo(info: FirebaseStoreRecord): Promise<void> { const { password: _password, connections: _connections, ...safe } = info; store().setItem(SESSION_KEY, JSON.stringify(safe)); }
export async function readLocalFirebaseStoreInfo(): Promise<LocalFirebaseStoreInfo | null> {
  const raw = store().getItem(SESSION_KEY); if (!raw) return null;
  try { const value = JSON.parse(raw) as Record<string, unknown>; if (typeof value.storeId !== "string" || typeof value.storeName !== "string") return null;
    return { storeId: value.storeId, username: typeof value.username === "string" ? value.username : value.storeId, storeName: value.storeName,
      isActive: value.isActive === true, enableScan: value.enableScan === true, online: value.online === true, isOpen: value.isOpen === true,
      boundDeviceId: typeof value.boundDeviceId === "string" ? value.boundDeviceId : undefined, boundDeviceAt: typeof value.boundDeviceAt === "number" ? value.boundDeviceAt : undefined,
      boundDevices: Array.isArray(value.boundDevices) ? value.boundDevices as LocalFirebaseStoreInfo["boundDevices"] : [], maxDevices: typeof value.maxDevices === "number" ? value.maxDevices : 1,
      updatedAt: typeof value.updatedAt === "number" ? value.updatedAt : undefined, lastSeen: typeof value.lastSeen === "number" ? value.lastSeen : undefined };
  } catch { return null; }
}
export async function clearLocalFirebaseStoreInfo(): Promise<void> { try { store().removeItem(SESSION_KEY); } catch { /* stale summary grants no authorization */ } }
export async function savePendingStoreLogin(login: PendingStoreLogin): Promise<void> { store().setItem(PENDING_LOGIN_KEY, JSON.stringify(login)); }
export async function readPendingStoreLogin(): Promise<PendingStoreLogin | null> {
  try { const value = store().getItem(PENDING_LOGIN_KEY); if (!value) return null; const parsed = JSON.parse(value) as Partial<PendingStoreLogin>;
    return typeof parsed.username === "string" && typeof parsed.password === "string" && typeof parsed.deviceId === "string" && typeof parsed.provisionalStoreId === "string" ? parsed as PendingStoreLogin : null;
  } catch { return null; }
}
export async function clearPendingStoreLogin(): Promise<void> { try { store().removeItem(PENDING_LOGIN_KEY); } catch { /* best-effort cleanup */ } }
export async function saveStoreMenuCache(storeId: string, menu: FirebaseSharedMenu): Promise<void> { if (!isValidSharedMenu(menu)) throw new Error("無效的商家菜單。"); store().setItem(`${MENU_PREFIX}${storeId.trim().toLowerCase()}`, JSON.stringify(menu)); }
export async function readStoreMenuCache(storeId: string): Promise<FirebaseSharedMenu | null> { try { const value = store().getItem(`${MENU_PREFIX}${storeId.trim().toLowerCase()}`); if (!value) return null; const menu: unknown = JSON.parse(value); return isValidSharedMenu(menu) ? menu : null; } catch { return null; } }
export async function removeStoreMenuCache(storeId: string): Promise<void> { store().removeItem(`${MENU_PREFIX}${storeId.trim().toLowerCase()}`); }
export async function savePendingMenuSync(storeId: string, menu: FirebaseSharedMenu): Promise<PendingStoreMenuSync> {
  if (!isValidSharedMenu(menu)) throw new Error("無效的待同步商家菜單。");
  const normalized = { ...menu, updatedAt: Date.now() };
  const pending: PendingStoreMenuSync = { pendingMenuSync: true, revision: `${Date.now()}-${Math.random().toString(36).slice(2)}`, menu: normalized };
  store().setItem(`${PENDING_MENU_PREFIX}${storeId.trim().toLowerCase()}`, JSON.stringify(pending));
  return pending;
}
export async function readPendingMenuSync(storeId: string): Promise<PendingStoreMenuSync | null> {
  try {
    const raw = store().getItem(`${PENDING_MENU_PREFIX}${storeId.trim().toLowerCase()}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingStoreMenuSync>;
    return parsed.pendingMenuSync === true && typeof parsed.revision === "string" && isValidSharedMenu(parsed.menu) ? parsed as PendingStoreMenuSync : null;
  } catch { return null; }
}
export async function clearPendingMenuSync(storeId: string, revision: string): Promise<void> {
  const key = `${PENDING_MENU_PREFIX}${storeId.trim().toLowerCase()}`;
  try {
    const raw = store().getItem(key);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Partial<PendingStoreMenuSync>;
    if (parsed.pendingMenuSync === true && parsed.revision === revision) store().removeItem(key);
  } catch { /* malformed cache must not delete a newer revision */ }
}
export async function readPendingStoreRegistrations(): Promise<PendingStoreRegistration[]> { try { const parsed: unknown = JSON.parse(store().getItem(PENDING_KEY) ?? "[]"); return Array.isArray(parsed) ? parsed.filter((x): x is PendingStoreRegistration => Boolean(x) && typeof x === "object" && typeof (x as PendingStoreRegistration).storeId === "string" && typeof (x as PendingStoreRegistration).password === "string") : []; } catch { return []; } }
export async function queueStoreRegistration(registration: PendingStoreRegistration): Promise<void> { const queue = await readPendingStoreRegistrations(); store().setItem(PENDING_KEY, JSON.stringify([...queue.filter((x) => x.storeId !== registration.storeId), registration].slice(-10))); }
export async function removePendingStoreRegistration(storeId: string): Promise<void> { const queue = await readPendingStoreRegistrations(); store().setItem(PENDING_KEY, JSON.stringify(queue.filter((x) => x.storeId !== storeId))); }
