import { isValidSharedMenu, type FirebaseSharedMenu, type FirebaseStoreRecord } from "@/lib/pos/firebase-realtime-model";
const SESSION_KEY = "orangepos.firebase-store-info.v2";
const PENDING_KEY = "orangepos.firebase-pending-registrations.v1";
const MENU_PREFIX = "orangepos.firebase-store-menu.v1:";
export type LocalFirebaseStoreInfo = Omit<FirebaseStoreRecord, "password" | "connections">;
export type PendingStoreRegistration = { id: string; storeId: string; username: string; account: string; storeName: string; password: string; deviceId: string; isActive: true; isOpen: false; online: true; enableScan: false; max_devices: 1; createdAt: number };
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
export async function saveStoreMenuCache(storeId: string, menu: FirebaseSharedMenu): Promise<void> { if (!isValidSharedMenu(menu)) throw new Error("無效的商家菜單。"); store().setItem(`${MENU_PREFIX}${storeId.trim().toLowerCase()}`, JSON.stringify(menu)); }
export async function readStoreMenuCache(storeId: string): Promise<FirebaseSharedMenu | null> { try { const value = store().getItem(`${MENU_PREFIX}${storeId.trim().toLowerCase()}`); if (!value) return null; const menu: unknown = JSON.parse(value); return isValidSharedMenu(menu) ? menu : null; } catch { return null; } }
export async function removeStoreMenuCache(storeId: string): Promise<void> { store().removeItem(`${MENU_PREFIX}${storeId.trim().toLowerCase()}`); }
export async function readPendingStoreRegistrations(): Promise<PendingStoreRegistration[]> { try { const parsed: unknown = JSON.parse(store().getItem(PENDING_KEY) ?? "[]"); return Array.isArray(parsed) ? parsed.filter((x): x is PendingStoreRegistration => Boolean(x) && typeof x === "object" && typeof (x as PendingStoreRegistration).storeId === "string" && typeof (x as PendingStoreRegistration).password === "string") : []; } catch { return []; } }
export async function queueStoreRegistration(registration: PendingStoreRegistration): Promise<void> { const queue = await readPendingStoreRegistrations(); store().setItem(PENDING_KEY, JSON.stringify([...queue.filter((x) => x.storeId !== registration.storeId), registration].slice(-10))); }
export async function removePendingStoreRegistration(storeId: string): Promise<void> { const queue = await readPendingStoreRegistrations(); store().setItem(PENDING_KEY, JSON.stringify(queue.filter((x) => x.storeId !== storeId))); }
