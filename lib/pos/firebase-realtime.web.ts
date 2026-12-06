import { getApp, getApps, initializeApp } from "firebase/app";
import { getDatabase, get, onValue, onDisconnect, push, ref, remove, runTransaction, serverTimestamp, set, update } from "firebase/database";
import { findStoreByLoginIdentifier, hasActiveConnections, isStoreAccountActive, isValidSharedMenu, normalizeBoundDevices, projectMenuOnly, storeMatchesLoginIdentifier, type FirebaseSharedMenu, type FirebaseStoreRecord } from "@/lib/pos/firebase-realtime-model";
import type { PendingStoreRegistration } from "@/lib/pos/firebase-store-session";

export const FIREBASE_DATABASE_URL = "https://orange-pos-1b2e5-default-rtdb.firebaseio.com";
const config = {
  apiKey: "AIzaSyCV3clajbXFqEWNRvug12qyHpyN_qrBiy0",
  authDomain: "orange-pos-1b2e5.firebaseapp.com",
  databaseURL: FIREBASE_DATABASE_URL,
  projectId: "orange-pos-1b2e5",
  storageBucket: "orange-pos-1b2e5.firebasestorage.app",
  messagingSenderId: "449824313663",
  appId: "1:449824313663:web:ef7b1b319a7672b57a038a",
  measurementId: "G-F149WYWDV4",
};
const app = getApps().length ? getApp() : initializeApp(config);
export const firebaseDatabase = getDatabase(app, FIREBASE_DATABASE_URL);
export const FIREBASE_CONNECTION_ERROR_MESSAGE = "無法連線至 Firebase 資料庫（請檢查網路或資料庫設定）";
export const STORE_ACCOUNT_NOT_FOUND_MESSAGE = "商家帳號不存在，請重新登入或聯絡總部。";
export function firebaseConnectionErrorMessage(cause: unknown): string {
  const code = cause !== null && typeof cause === "object" && "code" in cause && typeof cause.code === "string" ? cause.code : "";
  const detail = cause instanceof Error ? cause.message : typeof cause === "string" ? cause : "";
  const diagnostics = [code, detail].filter(Boolean).join(": ");
  return diagnostics ? `連線錯誤：${diagnostics}` : `連線錯誤：${FIREBASE_CONNECTION_ERROR_MESSAGE}`;
}

export type { FirebaseSharedMenu, FirebaseStoreRecord } from "@/lib/pos/firebase-realtime-model";

const key = (value: string) => value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 80);
function toStoreRecord(storeId: string, raw: Record<string, unknown>): FirebaseStoreRecord {
  const connections = raw.connections && typeof raw.connections === "object" && !Array.isArray(raw.connections)
    ? raw.connections as Record<string, unknown> : {};
  return {
    storeId,
    username: typeof raw.username === "string" ? raw.username
      : typeof raw.storeId === "string" ? raw.storeId
        : typeof raw.account === "string" ? raw.account
          : typeof raw.loginAccount === "string" ? raw.loginAccount : storeId,
    password: typeof raw.password === "string" ? raw.password : "",
    storeName: typeof raw.storeName === "string" ? raw.storeName : storeId,
    isActive: isStoreAccountActive(raw),
    enableScan: raw.enableScan === true,
    online: raw.online === true,
    isOpen: raw.isOpen === true,
    boundDeviceId: typeof raw.bound_device_id === "string" && raw.bound_device_id ? raw.bound_device_id : undefined,
    boundDeviceAt: typeof raw.bound_device_at === "number" && Number.isFinite(raw.bound_device_at) ? raw.bound_device_at : undefined,
    boundDevices: normalizeBoundDevices(raw),
    maxDevices: Number.isSafeInteger(raw.max_devices) && Number(raw.max_devices) >= 1 ? Number(raw.max_devices) : 1,
    updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : undefined,
    lastSeen: typeof raw.lastSeen === "number" ? raw.lastSeen : undefined,
    connections,
  };
}

export function listenStores(callback: (stores: FirebaseStoreRecord[]) => void, onError: (error: Error) => void) {
  return onValue(ref(firebaseDatabase, "stores"), (snapshot) => {
    const value = snapshot.val() as Record<string, Record<string, unknown>> | null;
    callback(Object.entries(value ?? {}).map(([storeId, raw]) => toStoreRecord(storeId, raw))
      .sort((a, b) => a.storeName.localeCompare(b.storeName, "zh-Hant")));
  }, (error) => onError(error));
}

/** Re-read a single account immediately before a POS operation; null means deleted. */
export async function readStoreAccountStatus(storeId: string): Promise<FirebaseStoreRecord | null> {
  const snapshot = await get(ref(firebaseDatabase, `stores/${key(storeId)}`));
  const raw: unknown = snapshot.val();
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  return toStoreRecord(key(storeId), raw as Record<string, unknown>);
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

/** Idempotently uploads a locally queued signup, and never overwrites an existing merchant. */
export async function syncStoreRegistration(registration: PendingStoreRegistration): Promise<void> {
  const all = await get(ref(firebaseDatabase, "stores"));
  const stores = all.val() as Record<string, Record<string, unknown>> | null;
  const collision = Object.entries(stores ?? {}).find(([id, value]) => storeMatchesLoginIdentifier(id, value, registration.storeId));
  if (collision) {
    const [id, value] = collision;
    if (key(id) === key(registration.storeId) && value.password === registration.password && value.storeName === registration.storeName) return;
    throw new Error("此商家帳號已存在，待同步註冊未覆蓋原有資料。");
  }
  const target = ref(firebaseDatabase, `stores/${key(registration.storeId)}`);
  const { deviceId, ...storeData } = registration;
  const result = await runTransaction(target, (current: unknown) => current == null ? {
    ...storeData,
    bound_devices: [{ device_id: deviceId, device_name: "未命名裝置", bound_at: registration.createdAt }],
    bound_device_id: deviceId,
    bound_device_at: registration.createdAt,
    updatedAt: Date.now(),
  } : undefined);
  if (result.committed) return;
  const saved = result.snapshot.val() as Record<string, unknown> | null;
  if (saved?.password === registration.password && saved.storeName === registration.storeName) return;
  throw new Error("Firebase 已有同帳號資料，為避免覆蓋而停止補傳。");
}

export async function updateStoreAuthorization(storeId: string, maxDevices: number): Promise<void> {
  if (!Number.isSafeInteger(maxDevices) || maxDevices < 1 || maxDevices > 100) throw new Error("允許台數上限須為 1 到 100 的整數。");
  const result = await runTransaction(ref(firebaseDatabase, `stores/${key(storeId)}`), (value: unknown) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return;
    const current = value as Record<string, unknown>;
    const devices = normalizeBoundDevices(current).sort((left, right) => right.boundAt - left.boundAt).slice(0, maxDevices);
    const remaining = toFirebaseBoundDevices(devices);
    const legacyStillBound = typeof current.bound_device_id === "string" && devices.some((device) => device.deviceId === current.bound_device_id);
    const newest = devices[0];
    return {
      ...current,
      max_devices: maxDevices,
      bound_devices: remaining,
      bound_device_id: legacyStillBound ? current.bound_device_id : newest?.deviceId ?? null,
      bound_device_at: legacyStillBound ? current.bound_device_at ?? null : newest?.boundAt ?? null,
      updatedAt: Date.now(),
    };
  });
  if (!result.committed) throw new Error("Firebase 分店授權更新未提交；請確認分店仍存在且資料庫規則允許寫入。");
}

export async function updateStoreFlags(storeId: string, changes: Partial<Pick<FirebaseStoreRecord, "isActive" | "enableScan">>) {
  const safeId = key(storeId);
  await update(ref(firebaseDatabase, `stores/${safeId}`), {
    ...changes,
    updatedAt: serverTimestamp(),
  });
}

export class StoreDeviceAlreadyBoundError extends Error {
  constructor(readonly storeId: string) {
    super("此帳號已綁定其他裝置，請聯絡總管解除裝置綁定。");
    this.name = "StoreDeviceAlreadyBoundError";
  }
}

export class StoreDeviceLimitError extends Error {
  constructor(readonly storeId: string, readonly current: number, readonly max: number) {
    super(`此商家已達授權台數上限（目前 ${current} / ${max} 台），請聯絡總管解除裝置綁定。`);
    this.name = "StoreDeviceLimitError";
  }
}

async function bindStoreDevice(storeId: string, username: string, password: string, deviceId: string, allowReplace = false): Promise<FirebaseStoreRecord> {
  const storeRef = ref(firebaseDatabase, `stores/${key(storeId)}`);
  const result = await runTransaction(storeRef, (value: unknown) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return;
    const current = value as Record<string, unknown>;
    if (!isStoreAccountActive(current) || !storeMatchesLoginIdentifier(key(storeId), current, username) || current.password !== password) return;
    const devices = normalizeBoundDevices(current);
    if (devices.some((device) => device.deviceId === deviceId)) return { ...current, online: true, updatedAt: Date.now() };
    const maxDevices = Number.isSafeInteger(current.max_devices) && Number(current.max_devices) >= 1 ? Number(current.max_devices) : 1;
    let nextDevices = devices;
    if (devices.length >= maxDevices) {
      if (!allowReplace) return;
      nextDevices = devices.slice().sort((left, right) => left.boundAt - right.boundAt).slice(1);
    }
    const boundAt = Date.now();
    const persistedDevices = nextDevices.map((device) => ({ device_id: device.deviceId, device_name: device.deviceName, bound_at: device.boundAt }));
    return { ...current, bound_devices: [...persistedDevices, { device_id: deviceId, device_name: "未命名裝置", bound_at: boundAt }], bound_device_id: deviceId, bound_device_at: boundAt, online: true, updatedAt: Date.now() };
  }).catch((cause: unknown) => { throw new Error(firebaseConnectionErrorMessage(cause)); });
  const latest = result.snapshot.val();
  if (!latest || typeof latest !== "object" || Array.isArray(latest)) throw new Error(STORE_ACCOUNT_NOT_FOUND_MESSAGE);
  const raw = latest as Record<string, unknown>;
  if (!isStoreAccountActive(raw)) throw new Error("此商家帳號已停用，請聯絡總部。");
  if (!storeMatchesLoginIdentifier(key(storeId), raw, username) || raw.password !== password) throw new Error("登入資訊已變更，請重新輸入商家帳號密碼。");
  const boundDevices = normalizeBoundDevices(raw);
  if (!boundDevices.some((device) => device.deviceId === deviceId)) {
    const maxDevices = Number.isSafeInteger(raw.max_devices) && Number(raw.max_devices) >= 1 ? Number(raw.max_devices) : 1;
    if (boundDevices.length >= maxDevices) throw new StoreDeviceLimitError(storeId, boundDevices.length, maxDevices);
    if (boundDevices.length) throw new StoreDeviceAlreadyBoundError(storeId);
    throw new Error("裝置授權未完成，請確認 Firebase 寫入規則與網路後重試。");
  }
  return toStoreRecord(key(storeId), raw);
}

/** After read-only credential validation, atomically register this device and mark it online. */
export async function bindVerifiedStoreDevice(storeId: string, username: string, password: string, deviceId: string): Promise<FirebaseStoreRecord> {
  return bindStoreDevice(storeId, username, password, deviceId, false);
}

export async function verifyStoreAccount(username: string, password: string, _deviceId: string): Promise<FirebaseStoreRecord> {
  if (!username.trim() || !password) throw new Error("請輸入商家帳號與密碼。");
  const snapshot = await get(ref(firebaseDatabase, "stores")).catch((cause: unknown) => { throw new Error(firebaseConnectionErrorMessage(cause)); });
  const stores: unknown = snapshot.val();
  if (!stores || typeof stores !== "object" || Array.isArray(stores)) throw new Error(STORE_ACCOUNT_NOT_FOUND_MESSAGE);
  const match = findStoreByLoginIdentifier(stores as Record<string, Record<string, unknown>>, username);
  if (!match) throw new Error(STORE_ACCOUNT_NOT_FOUND_MESSAGE);
  const [storeId, raw] = match;
  if (typeof raw.password !== "string" || raw.password !== password) throw new Error("商家帳號或密碼錯誤");
  if (!isStoreAccountActive(raw)) throw new Error("此商家帳號已停用，請聯絡總部。");
  // Login is read-only: device binding and account registration are not written here.
  return toStoreRecord(storeId, raw);
}

export function listenFirebaseConnectivity(callback: (connected: boolean) => void, onError: (error: Error) => void) {
  return onValue(ref(firebaseDatabase, ".info/connected"), (snapshot) => callback(snapshot.val() === true), onError);
}

/** Atomically deletes this merchant account and its independent Firebase menu. */
export async function deleteStoreAccount(storeId: string): Promise<void> {
  const storeKey = key(storeId);
  if (!storeKey) throw new Error("商家 ID 無效，未執行刪除。");
  await update(ref(firebaseDatabase), {
    [`stores/${storeKey}`]: null,
    [`store_menus/${storeKey}`]: null,
  });
  const [storeSnapshot, menuSnapshot] = await Promise.all([
    get(ref(firebaseDatabase, `stores/${storeKey}`)),
    get(ref(firebaseDatabase, `store_menus/${storeKey}`)),
  ]);
  if (storeSnapshot.exists() || menuSnapshot.exists()) throw new Error("Firebase 尚未確認商家與菜單節點均已刪除，請重試。");
}

export async function resetStoreDeviceBinding(storeId: string): Promise<void> {
  await update(ref(firebaseDatabase, `stores/${key(storeId)}`), {
    bound_device_id: null,
    bound_device_at: null,
    bound_devices: [],
    updatedAt: serverTimestamp(),
  });
}

function toFirebaseBoundDevices(devices: ReturnType<typeof normalizeBoundDevices>) {
  return devices.map((device) => ({ device_id: device.deviceId, device_name: device.deviceName, bound_at: device.boundAt }));
}

export async function updateStoreDeviceName(storeId: string, deviceId: string, deviceName: string): Promise<void> {
  const name = deviceName.trim();
  if (!name || name.length > 40) throw new Error("裝置備註名稱須為 1 到 40 個字元。");
  const target = ref(firebaseDatabase, `stores/${key(storeId)}`);
  await runTransaction(target, (value: unknown) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return;
    const current = value as Record<string, unknown>;
    const devices = normalizeBoundDevices(current);
    if (!devices.some((device) => device.deviceId === deviceId)) return;
    return { ...current, bound_devices: toFirebaseBoundDevices(devices.map((device) => device.deviceId === deviceId ? { ...device, deviceName: name } : device)), updatedAt: Date.now() };
  });
}

export async function removeStoreDevice(storeId: string, deviceId: string): Promise<void> {
  const target = ref(firebaseDatabase, `stores/${key(storeId)}`);
  await runTransaction(target, (value: unknown) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return;
    const current = value as Record<string, unknown>;
    const devices = normalizeBoundDevices(current);
    if (!devices.some((device) => device.deviceId === deviceId)) return;
    const remaining = devices.filter((device) => device.deviceId !== deviceId);
    const legacyBindingStillPresent = typeof current.bound_device_id === "string" && remaining.some((device) => device.deviceId === current.bound_device_id);
    const fallback = remaining[0];
    return {
      ...current,
      bound_devices: toFirebaseBoundDevices(remaining),
      bound_device_id: legacyBindingStillPresent ? current.bound_device_id : fallback?.deviceId ?? null,
      bound_device_at: legacyBindingStillPresent ? current.bound_device_at ?? null : fallback?.boundAt ?? null,
      updatedAt: Date.now(),
    };
  });
}

export function connectStorePresence(storeId: string, onStoreChanged: (store: FirebaseStoreRecord | null) => void, onError: (error: Error) => void) {
  const storePath = `stores/${key(storeId)}`;
  const storeRef = ref(firebaseDatabase, storePath);
  const connectionsRef = ref(firebaseDatabase, `${storePath}/connections`);
  const unsubscribeStore = onValue(storeRef, (snapshot) => {
    const raw = snapshot.val() as Record<string, unknown> | null;
    onStoreChanged(raw && typeof raw === "object" && !Array.isArray(raw) ? toStoreRecord(key(storeId), raw) : null);
  }, onError);
  const unsubscribePresence = onValue(connectionsRef, (snapshot) => {
    const connections = snapshot.val() as Record<string, unknown> | null;
    const online = hasActiveConnections(connections);
    // Transaction on the account parent: if HQ deleted the merchant, never recreate a child node.
    void runTransaction(storeRef, (value: unknown) => {
      if (!value || typeof value !== "object" || Array.isArray(value)) return;
      const current = value as Record<string, unknown>;
      return current.online === online ? undefined : { ...current, online };
    }).catch(onError);
  }, onError);
  let connectionRef: ReturnType<typeof ref> | null = null;
  const unsubscribeConnection = onValue(ref(firebaseDatabase, ".info/connected"), (snapshot) => {
    if (snapshot.val() !== true) return;
    const ownConnection = push(connectionsRef);
    connectionRef = ownConnection;
    void onDisconnect(ownConnection).remove()
      .then(() => runTransaction(storeRef, (value: unknown) => {
        if (!value || typeof value !== "object" || Array.isArray(value)) return;
        const current = value as Record<string, unknown>;
        const rawConnections = current.connections;
        const connections = rawConnections && typeof rawConnections === "object" && !Array.isArray(rawConnections)
          ? rawConnections as Record<string, unknown> : {};
        return {
          ...current,
          connections: { ...connections, [ownConnection.key ?? ""]: { connectedAt: serverTimestamp() } },
          online: true,
          lastSeen: serverTimestamp(),
        };
      }))
      .then((result) => {
        if (!result.committed && !result.snapshot.exists()) connectionRef = null;
      })
      .catch((error: unknown) => onError(error instanceof Error ? error : new Error("無法建立分店在線狀態。")));
  }, onError);
  return () => {
    unsubscribeStore();
    unsubscribeConnection();
    unsubscribePresence();
    if (connectionRef) void remove(connectionRef).catch(onError);
  };
}

export async function setStoreOpen(storeId: string, isOpen: boolean) {
  await update(ref(firebaseDatabase, `stores/${key(storeId)}`), { isOpen, updatedAt: serverTimestamp() });
}

/** Branch menus are isolated by store and never read from the legacy shared `menu` node. */
export function listenStoreMenu(storeId: string, callback: (menu: FirebaseSharedMenu | null) => void, onError: (error: Error) => void) {
  return onValue(ref(firebaseDatabase, `store_menus/${key(storeId)}`), (snapshot) => {
    const value: unknown = snapshot.val();
    callback(isValidSharedMenu(value) ? projectMenuOnly(value) : null);
  }, onError);
}

export async function readStoreMenuForExport(storeId: string): Promise<FirebaseSharedMenu | null> {
  const snapshot = await get(ref(firebaseDatabase, `store_menus/${key(storeId)}`));
  const value: unknown = snapshot.val();
  return isValidSharedMenu(value) ? projectMenuOnly(value) : null;
}

/** Remove a possibly raced menu write after the account listener has confirmed the store was deleted. */
export async function removeStoreMenu(storeId: string): Promise<void> {
  await remove(ref(firebaseDatabase, `store_menus/${key(storeId)}`));
}

/** Imports intentionally replace this branch's complete menu node, leaving every other branch untouched. */
export async function writeStoreMenu(storeId: string, menu: FirebaseSharedMenu): Promise<FirebaseSharedMenu> {
  const projected = projectMenuOnly(menu);
  if (!isValidSharedMenu(projected)) throw new Error("分店菜單資料結構無效，未寫入 Firebase。");
  const next = { ...projected, updatedAt: Date.now() };
  const target = ref(firebaseDatabase, `store_menus/${key(storeId)}`);
  await set(target, next);
  const snapshot = await get(target);
  const saved: unknown = snapshot.val();
  if (!isValidSharedMenu(saved)) throw new Error("Firebase 寫入後的分店菜單結構無效。");
  return projectMenuOnly(saved);
}
