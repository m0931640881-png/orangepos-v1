import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const gate = read("../components/pos/FirebaseStoreGate.shared.tsx");
const session = read("../lib/pos/firebase-store-session.ts");
const sessionWeb = read("../lib/pos/firebase-store-session.web.ts");
const firebase = read("../lib/pos/firebase-realtime.web.ts");
const hq = read("../components/pos/FirebaseHqManagement.web.tsx");
const pos = read("../app/(tabs)/index.tsx");

describe("v4.0 offline-first merchant registration", () => {
  it("validates authorization locally and removes cloud master-password flows", () => {
    expect(gate).toContain("isDateAuthorizationCodeValid(authorizationCode, new Date())");
    expect(gate).not.toContain("萬用密碼");
    expect(firebase).not.toContain("config/master_password");
    expect(firebase).not.toContain("authorizeStoreDeviceChange");
  });
  it("stores only non-sensitive session data while retaining an offline registration queue", () => {
    expect(session).toContain("const { password: _password, connections: _connections, ...safeInfo } = info");
    expect(session).toContain("queueStoreRegistration");
    expect(session).toContain("readPendingStoreRegistrations");
    expect(session).toContain("saveStoreMenuCache");
    expect(session).toContain("readStoreMenuCache");
  });
  it("creates accounts at stores/{account} without overwriting existing data", () => {
    expect(firebase).toContain("export function createLocalStoreRegistration");
    expect(firebase).toContain("export async function syncStoreRegistration");
    expect(firebase).toContain("current == null ? {");
    expect(firebase).toContain("...storeData");
    expect(firebase).toContain("max_devices: 1");
    expect(firebase).toContain("bound_devices: [{ device_id: deviceId, device_name: \"未命名裝置\"");
    expect(gate).toContain("boundDevices: [{ deviceId, deviceName: \"未命名裝置\"");
  });
  it("keeps employee and owner login details local; only merchant registration syncs account data", () => {
    expect(pos).toContain("upsertOwnerEmployee(existingAccess.employees, name, uid)");
    expect(pos).toContain("saveLocalAccessState({ employees: upserted.employees");
    expect(pos).not.toContain("writeStoreOwnerSummary");
    expect(firebase).not.toContain("writeStoreOwnerSummary");
  });
  it("removes HQ account-creation controls while keeping merchant management", () => {
    expect(hq).not.toContain("新增 Firebase 分店帳號");
    expect(hq).toContain("商家即時狀態與權限");
  });
  it("restores local sessions and treats offline state separately from revocation", () => {
    expect(gate).toContain("readLocalFirebaseStoreInfo()");
    expect(gate).toContain('accessibilityLabel={cloudOnline ? "Firebase 雲端已連線" : "Firebase 雲端離線；本機作業中"}');
    expect(gate).toContain("if (!cloudRef.current) return true");
    expect(gate).toContain("catch { markOffline(); return true; }");
    expect(gate).toContain("if (!next) { setMenu(null); return; }");
  });

  it("opens on merchant login and presents registration in a closable modal", () => {
    expect(gate).toContain('const [registrationOpen, setRegistrationOpen] = useState(false)');
    expect(gate).toContain(">商家系統登入</Text>");
    expect(gate).toContain('onPress={() => void login()}');
    expect(gate).toContain("初次使用？點此進行 商家註冊");
    expect(gate).toContain('<Modal visible={registrationOpen} transparent animationType="fade"');
    expect(gate).toContain(">建立商家帳號</Text>");
    expect(gate).toContain("關閉商家註冊視窗");
    expect(gate).toContain("版本：v4.8");
    expect(gate).toContain("https://orange-pos-1b2e5-default-rtdb.firebaseio.com");
  });

  it("returns a confirmed-deleted merchant to registration with the same account prefilled", () => {
    expect(gate).toContain('if (!latest) { forceLogout(STORE_REVOKED, id, true); return false; }');
    expect(gate).toContain('if (!confirmed) forceLogout(STORE_REVOKED, id, true);');
    expect(gate).toContain('setRegistrationOpen(false); setUsername(revokedStoreId);');
    expect(gate).toContain("請點選「商家註冊」");
  });

  it("enters POS before Firebase and defers credential checks, presence, and device binding to the background", () => {
    expect(gate).toContain("const login = () => {");
    expect(gate).toContain("setStore(optimistic)");
    expect(gate).toContain("runPendingLoginRef.current()");
    expect(gate).toContain("verifyStoreAccount(candidate.username, candidate.password, candidate.deviceId)");
    expect(gate).toContain("bindVerifiedStoreDevice(verified.storeId, candidate.username, candidate.password, candidate.deviceId)");
    expect(gate).toContain("isConfirmedLoginRejection(message)");
    expect(gate).toContain("if (!store || external || !sessionVerified) return;");
    expect(gate).toContain("離線模式（本機作業中）");
    expect(gate).not.toContain("await withTimeout(verifyStoreAccount(username.trim()");
    for (const source of [session, sessionWeb]) {
      expect(source).toContain("savePendingStoreLogin");
      expect(source).toContain("clearPendingStoreLogin");
    }
  });

  it("shows the empty-menu message only when no local products exist", () => {
    expect(pos).toContain("(data?.products.length ?? 0) === 0");
    expect(pos).toContain("cloudMenuMissing?\"目前尚無菜單資料，請至總管後台匯入 Excel 菜單\"");
  });
});

describe("v4.5 bidirectional store menu sync", () => {
  it("routes local menu edits through the shared commit point into the store menu uploader", () => {
    expect(pos).toContain("session.syncLocalMenu(nextMenu, next)");
    expect(pos).toContain("const menuChanged = !!previous");
    expect(gate).toContain("writeStoreMenu(storeId, pending.menu)");
    expect(gate).toContain("const localMenu = { ...sharedMenu, updatedAt: Date.now() }");
    expect(firebase).toContain("store_menus/${key(storeId)}");
  });
  it("persists per-store pending revisions in both platform caches and clears only the uploaded revision", () => {
    for (const source of [session, sessionWeb]) {
      expect(source).toContain("pendingMenuSync: true");
      expect(source).toContain("savePendingMenuSync");
      expect(source).toContain("readPendingMenuSync");
    }
    expect(session).toContain("current?.revision === revision");
    expect(sessionWeb).toContain("parsed.revision === revision");
    expect(gate).toContain("savePendingMenuSync(storeId, localMenu)");
    expect(gate).toContain("clearPendingMenuSync(storeId, pending.revision)");
  });
  it("gives a local pending menu priority over remote snapshots and suppresses remote write echoes", () => {
    expect(gate).toContain("if (pending || localMenuSyncPendingRef.current)");
    expect(gate).toContain("enqueueMenuSync(() => flushPendingMenu(id, revision))");
    expect(pos).toContain("firebaseSession?.isLocalMenuSyncPending()");
    expect(pos).toContain("remoteSignature !== menuContentSignature(nextMenu)");
  });
});
