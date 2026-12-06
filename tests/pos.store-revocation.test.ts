import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const model = read("../lib/pos/firebase-realtime-model.ts");
const firebase = read("../lib/pos/firebase-realtime.web.ts");
const database = read("../lib/pos/database.ts");
const nativeGate = read("../components/pos/FirebaseStoreGate.shared.tsx");
const webGate = nativeGate;
const hq = read("../components/pos/FirebaseHqManagement.web.tsx");
const pos = read("../app/(tabs)/index.tsx");

const revokedMessage = "此商家帳號已被刪除或停用，系統已自動登出，無法繼續作業。";

describe("商家帳號刪除／停用即時撤銷", () => {
  it("只有 isActive === true 才允許登入；不再讀取 enabled，並採用登入欄位回退", () => {
    expect(model).toContain("export function isStoreAccountActive(value: unknown)");
    expect(model).toContain("return isRecord(value) && value.isActive === true");
    expect(model).not.toContain("value.enabled");
    expect(firebase).toContain("isActive: isStoreAccountActive(raw)");
    expect(firebase).toContain("if (!isStoreAccountActive(raw))");
    expect(firebase).toContain("username: typeof raw.username === \"string\"");
    expect(firebase).toContain("typeof raw.account === \"string\"");
    expect(firebase).toContain("typeof raw.loginAccount === \"string\"");
    expect(firebase).toContain("online: raw.online === true");
    expect(firebase).not.toContain("{ enabled: changes.isActive }");
    expect(model).toContain("[storeId, store.id, store.storeId, store.username, store.account, store.loginAccount]");
  });

  it("商家節點 onValue 的 null 快照會通知登入 Gate，且可即時重新讀取帳號狀態", () => {
    expect(firebase).toContain("onStoreChanged: (store: FirebaseStoreRecord | null)");
    expect(firebase).toContain("onStoreChanged(raw && typeof raw === \"object\" && !Array.isArray(raw) ? toStoreRecord(key(storeId), raw) : null)");
    expect(firebase).toContain("export async function readStoreAccountStatus(storeId: string)");
  });

  it("總店可二次確認並原子刪除商家帳號與該店專屬菜單", () => {
    expect(firebase).toContain("export async function deleteStoreAccount(storeId: string)");
    expect(firebase).toContain("[`stores/${storeKey}`]: null");
    expect(firebase).toContain("[`store_menus/${storeKey}`]: null");
    expect(hq).toContain("確定要永久刪除『${store.storeName}』嗎？刪除後前台將立即強制登出且無法復原。");
    expect(hq).toContain("刪除帳號");
    expect(hq).toContain("deleteStoreAccount(store.storeId)");
  });

  it("移除所有到期日檢查，且連線狀態交易不會重建已刪除商家節點", () => {
    expect(firebase).not.toContain("expiry_date");
    expect(model).not.toContain("expiryDate");
    expect(firebase).toContain("runTransaction(storeRef");
    expect(firebase).toContain("if (!value || typeof value !== \"object\" || Array.isArray(value)) return;");
  });

  it("商家登入只讀取 stores 驗證，不執行帳號或裝置綁定寫入", () => {
    const start = firebase.indexOf("export async function verifyStoreAccount");
    const end = firebase.indexOf("export function listenFirebaseConnectivity", start);
    const login = firebase.slice(start, end);
    expect(login).toContain('get(ref(firebaseDatabase, "stores"))');
    expect(login).toContain("findStoreByLoginIdentifier");
    expect(login).toContain("raw.password !== password");
    expect(login).toContain("isStoreAccountActive(raw)");
    expect(login).not.toContain("runTransaction");
    expect(login).not.toContain("bindStoreDevice");
  });

  it("原生與 Web Gate 清除 session 摘要並將強制登出訊息呈現給使用者", () => {
    for (const source of [nativeGate, webGate]) {
      expect(source).toContain("if (!next || !next.isActive)");
      expect(source).toContain(revokedMessage);
      expect(source).toContain("localStorage.removeItem(LOGIN_KEY)");
      expect(source).toContain("clearLocalFirebaseStoreInfo()");
      expect(source).toContain("ensureStoreActive");
    }
    expect(nativeGate).toContain("Alert.alert(\"商家帳號狀態變更\", message)");
    expect(webGate).toContain("window.alert(message)");
  });

  it("網頁與 Android 共用指定 Firebase 專案，登入比對四欄且使用分店菜單節點", () => {
    expect(firebase).toContain('export const FIREBASE_DATABASE_URL = "https://orange-pos-1b2e5-default-rtdb.firebaseio.com"');
    expect(firebase).toContain('projectId: "orange-pos-1b2e5"');
    expect(model).toContain("[storeId, store.id, store.storeId, store.username, store.account, store.loginAccount]");
    expect(firebase).toContain("ref(firebaseDatabase, \"stores\")");
    expect(firebase).toContain("store_menus/${key(storeId)}");
    expect(nativeGate).toContain("listenStoreMenu(store.storeId");
    expect(webGate).toContain("listenStoreMenu(store.storeId");
  });

  it("Firebase 讀取錯誤保留 SDK code/detail 並以連線錯誤呈現", () => {
    expect(firebase).toContain("const diagnostics = [code, detail].filter(Boolean).join(\": \"");
    expect(firebase).toContain("`連線錯誤：${diagnostics}`");
    expect(firebase).toContain("await get(ref(firebaseDatabase, \"stores\")).catch((cause: unknown) => { throw new Error(firebaseConnectionErrorMessage(cause)); }");
  });

  it("結帳、Firebase 菜單套用和 Peer 菜單同步前都先確認商家帳號", () => {
    expect(pos).toContain("const completePayment = async () =>");
    expect(pos).toContain("if (firebaseSession && !(await firebaseSession.ensureStoreActive(sessionRevision))) return;");
    expect(pos).toContain("if (firebaseSession && !(await firebaseSession.ensureStoreActive(sessionRevision))) throw new Error(\"商家帳號已失效，已阻擋菜單同步。\")");
    expect(pos).toContain("firebaseSession.isSessionRevisionCurrent(sessionRevision!)");
    expect(pos).toContain("shouldCommit: () => firebaseSession.isSessionRevisionCurrent(sessionRevision!)");
    expect(database).toContain("if (options.shouldCommit && !options.shouldCommit()) throw new Error");
    for (const gate of [nativeGate, webGate]) {
      expect(gate).toContain("sessionRevisionRef.current += 1");
      expect(gate).toContain("if (!isSessionRevisionCurrent(revision)) return false");
      expect(gate).toContain("const id = store.storeId, revision = sessionRevisionRef.current");
      expect(gate).toContain("if (!isSessionRevisionCurrent(revision) || !cloudRef.current) return;");
      expect(gate.match(/isSessionRevisionCurrent\(revision\)/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
    }
  });
});
