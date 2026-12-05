import { getApp, getApps, initializeApp } from "firebase/app";
import { getDatabase, get, onValue, onDisconnect, push, ref, remove, runTransaction, serverTimestamp, set, update } from "firebase/database";
import { findStoreByCredentials, hasActiveConnections, isValidSharedMenu, needsDefaultSharedMenu, projectMenuOnly, sharedMenuRevisionMatches, type FirebaseSharedMenu, type FirebaseStoreRecord } from "@/lib/pos/firebase-realtime-model";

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

export type { FirebaseSharedMenu, FirebaseStoreRecord } from "@/lib/pos/firebase-realtime-model";

const key = (value: string) => value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 80);
function toStoreRecord(storeId: string, raw: Record<string, unknown>): FirebaseStoreRecord {
  const connections = raw.connections && typeof raw.connections === "object" && !Array.isArray(raw.connections)
    ? raw.connections as Record<string, unknown> : {};
  return {
    storeId,
    username: typeof raw.username === "string" ? raw.username : storeId,
    password: typeof raw.password === "string" ? raw.password : "",
    storeName: typeof raw.storeName === "string" ? raw.storeName : storeId,
    isActive: raw.isActive === true,
    enableScan: raw.enableScan === true,
    online: hasActiveConnections(connections),
    isOpen: raw.isOpen === true,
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

export async function createStoreAccount(input: { storeId: string; username: string; password: string; storeName: string }) {
  const storeId = key(input.storeId);
  const username = input.username.trim();
  const password = input.password;
  const storeName = input.storeName.trim();
  if (!storeId || !username || password.length < 4 || !storeName) throw new Error("請填寫分店 ID、帳號、至少 4 位密碼與分店名稱。");
  const target = ref(firebaseDatabase, `stores/${storeId}`);
  const current = await get(target);
  if (current.exists()) throw new Error("此分店 ID 已存在。");
  await set(target, { storeId, username, password, storeName, isActive: true, enableScan: false, online: false, isOpen: false, updatedAt: serverTimestamp() });
}

export async function updateStoreFlags(storeId: string, changes: Partial<Pick<FirebaseStoreRecord, "isActive" | "enableScan">>) {
  const safeId = key(storeId);
  await update(ref(firebaseDatabase, `stores/${safeId}`), { ...changes, updatedAt: serverTimestamp() });
}

export async function verifyStoreAccount(username: string, password: string): Promise<FirebaseStoreRecord> {
  if (!username.trim() || !password) throw new Error("請輸入分店帳號與密碼。");
  const snapshot = await get(ref(firebaseDatabase, "stores"));
  const stores = snapshot.val() as Record<string, Record<string, unknown>> | null;
  const match = findStoreByCredentials(stores ?? {}, username, password);
  if (!match) throw new Error("分店帳號或密碼錯誤。");
  const [storeId, raw] = match;
  if (raw.isActive !== true) throw new Error("此分店帳號已停用，請聯絡總部。");
  return toStoreRecord(storeId, raw);
}

export function connectStorePresence(storeId: string, onStoreChanged: (store: FirebaseStoreRecord) => void, onError: (error: Error) => void) {
  const storePath = `stores/${key(storeId)}`;
  const storeRef = ref(firebaseDatabase, storePath);
  const connectionsRef = ref(firebaseDatabase, `${storePath}/connections`);
  const onlineRef = ref(firebaseDatabase, `${storePath}/online`);
  const unsubscribeStore = onValue(storeRef, (snapshot) => {
    const raw = snapshot.val() as Record<string, unknown> | null;
    if (raw) onStoreChanged(toStoreRecord(key(storeId), raw));
  }, onError);
  const unsubscribePresence = onValue(connectionsRef, (snapshot) => {
    const connections = snapshot.val() as Record<string, unknown> | null;
    const online = hasActiveConnections(connections);
    // Keep the convenience field consistent while deriving the actual UI state from connections.
    void runTransaction(onlineRef, (current) => current === online ? undefined : online).catch(onError);
  }, onError);
  let connectionRef: ReturnType<typeof ref> | null = null;
  const unsubscribeConnection = onValue(ref(firebaseDatabase, ".info/connected"), (snapshot) => {
    if (snapshot.val() !== true) return;
    const ownConnection = push(connectionsRef);
    connectionRef = ownConnection;
    void onDisconnect(ownConnection).remove()
      .then(() => set(ownConnection, { connectedAt: serverTimestamp() }))
      .then(() => update(storeRef, { online: true, lastSeen: serverTimestamp() }))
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

export function listenSharedMenu(callback: (menu: FirebaseSharedMenu | null) => void, onError: (error: Error) => void) {
  return onValue(ref(firebaseDatabase, "menu"), (snapshot) => {
    const value: unknown = snapshot.val();
    callback(needsDefaultSharedMenu(value) ? null : isValidSharedMenu(value) ? projectMenuOnly(value) : null);
  }, onError);
}

export async function readSharedMenuForExport(): Promise<unknown> {
  const snapshot = await get(ref(firebaseDatabase, "menu"));
  return snapshot.val();
}

export async function writeSharedMenu(menu: FirebaseSharedMenu, options: { force?: boolean } = {}): Promise<FirebaseSharedMenu> {
  const onlyMenu = projectMenuOnly(menu);
  let revisionConflict = false;
  const result = await runTransaction(ref(firebaseDatabase, "menu"), (current: unknown) => {
    if (!options.force && !sharedMenuRevisionMatches(current, menu.updatedAt)) {
      revisionConflict = true;
      return;
    }
    const revision = isValidSharedMenu(current) && typeof current.updatedAt === "number" ? current.updatedAt : 0;
    return { ...onlyMenu, updatedAt: Math.max(Date.now(), revision + 1) };
  });
  if (!result.committed) {
    if (revisionConflict) throw new Error("雲端菜單已被其他總店分頁更新；請先按「重試同步」載入最新資料後再套用編輯。");
    throw new Error("Firebase 菜單交易未提交，請確認資料庫規則與網路後重試。");
  }
  const value: unknown = result.snapshot.val();
  if (!isValidSharedMenu(value)) throw new Error("Firebase 寫入後的菜單結構無效。");
  return projectMenuOnly(value);
}

export async function seedSharedMenuIfEmpty(defaultMenu: FirebaseSharedMenu): Promise<FirebaseSharedMenu> {
  const target = ref(firebaseDatabase, "menu");
  const projectedDefault = projectMenuOnly(defaultMenu);
  // Transaction prevents HQ and branch startup from racing to replace one another's first menu.
  const result = await runTransaction(target, (current: unknown) => needsDefaultSharedMenu(current)
    ? { ...projectedDefault, updatedAt: Date.now() }
    : undefined);
  const value: unknown = result.snapshot.val();
  if (!isValidSharedMenu(value)) {
    throw new Error("Firebase 已有不相容的共用菜單資料；為避免覆蓋既有內容，系統已停止自動初始化。請匯入經驗證的菜單 JSON 修復。");
  }
  if (needsDefaultSharedMenu(value)) {
    throw new Error("Firebase 菜單交易完成後仍沒有有效菜單；請確認 Realtime Database 讀寫規則與網路連線。");
  }
  return projectMenuOnly(value);
}
