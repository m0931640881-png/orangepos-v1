import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AdaptiveText as Text, AdaptiveTextInput as TextInput } from "@/components/pos/AdaptiveTypography";
import { Alert, Modal, Platform, ScrollView, StyleSheet, Switch, View } from "react-native";
import { createLocalStoreRegistration, bindVerifiedStoreDevice, connectStorePresence, firebaseConnectionErrorMessage, listenFirebaseConnectivity, listenStoreMenu, readStoreAccountStatus, removeStoreMenu, setFirebaseCustomerOrdering, setStoreOpen, syncStoreRegistration, writeStoreMenu, verifyStoreAccount, type FirebaseSharedMenu, type FirebaseStoreRecord } from "@/lib/pos/firebase-realtime";
import { clearCloudflareAccessToken, readCloudflareAccessToken } from "@/lib/pos/cloudflare-session";
import { getOrCreateDeviceId } from "@/lib/pos/device-id";
import { withTimeout } from "@/lib/pos/timeout";
import { clearLocalFirebaseStoreInfo, clearPendingMenuSync, clearPendingStoreLogin, queueStoreRegistration, readLocalFirebaseStoreInfo, readPendingMenuSync, readPendingStoreLogin, readPendingStoreRegistrations, readStoreMenuCache, removePendingStoreRegistration, removeStoreMenuCache, saveLocalFirebaseStoreInfo, savePendingMenuSync, savePendingStoreLogin, saveStoreMenuCache, type LocalFirebaseStoreInfo, type PendingStoreLogin, type PendingStoreRegistration } from "@/lib/pos/firebase-store-session";
import { isDateAuthorizationCodeValid } from "@/lib/pos/license-code";
import { readLocalActivation, saveLocalActivation, subscribeLocalActivation } from "@/lib/pos/license";
import { resetLocalDatabaseForStore, saveLocalState, setActiveLocalBranchId } from "@/lib/pos/database";
import { getMachineCode } from "@/lib/pos/machine-code";
import type { PosState } from "@/lib/pos/types";
import { isExternalRoute } from "@/lib/pos/browser-route";
import { AppNumericInput } from "@/components/pos/AppNumericInput";
import { postProductionMenu } from "@/lib/pos/production-cloud-sync";

const LOGIN_KEY = "orangepos-firebase-store-session";
const DB_URL = "https://orange-pos-1b2e5-default-rtdb.firebaseio.com";
const C = { ink: "#292724", muted: "#716B64", line: "#E2DED7", orange: "#F15A24", cream: "#F6F2EB", red: "#B83D38", green: "#278052" };
export type FirebaseSession = { store: FirebaseStoreRecord; menu: FirebaseSharedMenu | null; cloudOnline: boolean; syncLocalMenu(menu: FirebaseSharedMenu, state: PosState): Promise<void>; isLocalMenuSyncPending(): boolean; setOpen(value: boolean): Promise<void>; setCustomerOrderingEnabled(value: boolean): Promise<void>; getSessionRevision(): number; isSessionRevisionCurrent(revision: number): boolean; ensureStoreActive(revision?: number): Promise<boolean>; logout(): void };
const SessionContext = createContext<FirebaseSession | null>(null);
export const useFirebaseStoreSession = () => useContext(SessionContext);
const STORE_REVOKED = "此商家帳號已被刪除或停用，系統已自動登出，無法繼續作業。";
function sessionRecord(info: LocalFirebaseStoreInfo): FirebaseStoreRecord { return { ...info, password: "" }; }
function isConfirmedLoginRejection(message: string) {
  return message.includes("商家帳號不存在") || message.includes("商家帳號或密碼錯誤") || message.includes("商家密碼錯誤") || message.includes("此商家帳號已停用") || message.includes("商家帳號已刪除或停用") || message.includes("登入工作階段無效") || message.includes("登入資訊已變更");
}

export function FirebaseStoreGate({ children }: { children: ReactNode }) {
  const [external, setExternal] = useState(isExternalRoute);
  const [store, setStore] = useState<FirebaseStoreRecord | null>(null), [menu, setMenu] = useState<FirebaseSharedMenu | null>(null);
  const [registrationOpen, setRegistrationOpen] = useState(false);
  const [storeName, setStoreName] = useState(""), [username, setUsername] = useState(""), [password, setPassword] = useState(""), [authorizationCode, setAuthorizationCode] = useState("");
  const [deviceId, setDeviceId] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [cloudOnline, setCloudOnline] = useState(false), [hydrating, setHydrating] = useState(true), [sessionVerified, setSessionVerified] = useState(true);
  const [localLicenseChecked, setLocalLicenseChecked] = useState(false), [localLicenseActive, setLocalLicenseActive] = useState(false);
  const [localLicenseReadError, setLocalLicenseReadError] = useState("");
  useEffect(() => {
    let mounted = true;
    let activationChanges = 0;
    const unsubscribe = subscribeLocalActivation((active) => {
      activationChanges += 1;
      setLocalLicenseActive(active);
      setLocalLicenseReadError("");
      setLocalLicenseChecked(true);
    });
    const readVersion = activationChanges;
    void readLocalActivation().then((active) => {
      if (mounted && activationChanges === readVersion) {
        setLocalLicenseActive(active);
        setLocalLicenseReadError("");
        setLocalLicenseChecked(true);
      }
    }).catch((cause: unknown) => {
      if (mounted && activationChanges === readVersion) {
        setLocalLicenseReadError(cause instanceof Error ? cause.message : "無法讀取本機授權狀態。");
        setLocalLicenseChecked(true);
      }
    });
    return () => { mounted = false; unsubscribe(); };
  }, []);
  const cloudRef = useRef(false), generationRef = useRef(0), sessionRevisionRef = useRef(0), revokedRef = useRef(false);
  const pendingLoginRef = useRef<(PendingStoreLogin & { attempt: number; verifiedRecord?: FirebaseStoreRecord }) | null>(null);
  const pendingLoginReadyRef = useRef(false), pendingLoginInFlightRef = useRef(false);
  const loginSubmittedRef = useRef(false);
  const pendingLoginRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const runPendingLoginRef = useRef<() => Promise<void>>(async () => undefined);
  const menuSyncQueueRef = useRef<Promise<void>>(Promise.resolve());
  const menuSyncInFlightRef = useRef(false), localMenuSyncPendingRef = useRef(false), localMenuChangeGenerationRef = useRef(0);
  const ensureStoreActiveRef = useRef<(revision?: number) => Promise<boolean>>(async () => true);
  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined" || typeof window.addEventListener !== "function") return;
    const sync = () => setExternal(isExternalRoute());
    window.addEventListener("popstate", sync);
    return () => { if (typeof window.removeEventListener === "function") window.removeEventListener("popstate", sync); };
  }, []);
  useEffect(() => { if (external) return; void getOrCreateDeviceId().then(setDeviceId).catch((e: unknown) => setError(e instanceof Error ? e.message : "無法建立裝置識別碼。")); }, [external]);
  const markOffline = useCallback(() => { cloudRef.current = false; setCloudOnline(false); }, []);
  const forceLogout = useCallback((message: string, revokedStoreId?: string, deleted = false) => {
    if (revokedRef.current) return;
    revokedRef.current = true; generationRef.current += 1; sessionRevisionRef.current += 1;
    loginSubmittedRef.current = false;
    pendingLoginRef.current = null; pendingLoginReadyRef.current = false; setSessionVerified(false);
    if (pendingLoginRetryTimerRef.current) clearTimeout(pendingLoginRetryTimerRef.current);
    void clearPendingStoreLogin();
    void clearCloudflareAccessToken();
    localMenuChangeGenerationRef.current += 1; localMenuSyncPendingRef.current = false;
    setStore(null); setMenu(null); setError(deleted ? "" : message);
    if (deleted && revokedStoreId) {
      setRegistrationOpen(false); setUsername(revokedStoreId); setPassword(""); setAuthorizationCode("");
      setNotice("此商家帳號已刪除；如需重新建立，請點選「商家註冊」。");
    } else setNotice("");
    try { if (Platform.OS === "web" && typeof window !== "undefined") window.localStorage?.removeItem(LOGIN_KEY); } catch { /* in-memory state is cleared */ }
    void clearLocalFirebaseStoreInfo();
    if (revokedStoreId && deleted) void removeStoreMenu(revokedStoreId).catch(() => undefined);
    if (revokedStoreId) {
      void removeStoreMenuCache(revokedStoreId);
      void readPendingMenuSync(revokedStoreId).then((pending) => pending && clearPendingMenuSync(revokedStoreId, pending.revision));
    }
    if (Platform.OS === "web" && typeof window !== "undefined") window.alert(message); else Alert.alert("商家帳號狀態變更", message);
  }, []);
  const getSessionRevision = useCallback(() => sessionRevisionRef.current, []);
  const isSessionRevisionCurrent = useCallback((revision: number) => !revokedRef.current && sessionRevisionRef.current === revision, []);
  const enqueueMenuSync = useCallback((task: () => Promise<void>) => {
    const work = menuSyncQueueRef.current.catch(() => undefined).then(task);
    menuSyncQueueRef.current = work.catch(() => undefined);
    return work;
  }, []);
  const flushPendingMenu = useCallback(async (storeId: string, revision: number) => {
    if (menuSyncInFlightRef.current || !cloudRef.current || !sessionVerified || !isSessionRevisionCurrent(revision)) return;
    menuSyncInFlightRef.current = true;
    const startGeneration = localMenuChangeGenerationRef.current;
    try {
      let pending = await readPendingMenuSync(storeId);
      while (pending && cloudRef.current && sessionVerified && isSessionRevisionCurrent(revision)) {
        if (!(await ensureStoreActiveRef.current(revision)) || !cloudRef.current) return;
        const uploaded = await withTimeout(writeStoreMenu(storeId, pending.menu), 10000, "同步商家菜單");
        if (!isSessionRevisionCurrent(revision)) {
          const status = await readStoreAccountStatus(storeId).catch(() => null);
          if (!status) await removeStoreMenu(storeId).catch(() => undefined);
          return;
        }
        if (!(await ensureStoreActiveRef.current(revision)) || !cloudRef.current) return;
        await saveStoreMenuCache(storeId, uploaded);
        await clearPendingMenuSync(storeId, pending.revision);
        if (localMenuChangeGenerationRef.current === startGeneration) setMenu(uploaded);
        pending = await readPendingMenuSync(storeId);
      }
      if (!pending && localMenuChangeGenerationRef.current === startGeneration) localMenuSyncPendingRef.current = false;
    } catch (e) {
      setNotice(`菜單已保存在本機，雲端同步待重試：${e instanceof Error ? e.message : "連線失敗"}`);
    } finally {
      menuSyncInFlightRef.current = false;
      if (localMenuChangeGenerationRef.current === startGeneration) {
        const remaining = await readPendingMenuSync(storeId).catch(() => null);
        if (!remaining) localMenuSyncPendingRef.current = false;
      }
    }
  }, [isSessionRevisionCurrent, sessionVerified]);
  const syncLocalMenu = useCallback((sharedMenu: FirebaseSharedMenu, state: PosState) => {
    const storeId = store?.storeId;
    if (!storeId) return Promise.resolve();
    const revision = sessionRevisionRef.current;
    localMenuSyncPendingRef.current = true;
    localMenuChangeGenerationRef.current += 1;
    const changeGeneration = localMenuChangeGenerationRef.current;
    const localMenu = { ...sharedMenu, updatedAt: Date.now() };
    // Persist the outbox immediately, before waiting behind any in-flight network upload.
    const pendingWrite = savePendingMenuSync(storeId, localMenu);
    return enqueueMenuSync(async () => {
      if (!isSessionRevisionCurrent(revision)) return;
      await pendingWrite;
      await saveLocalState(state, { shouldCommit: () => isSessionRevisionCurrent(revision) });
      void readCloudflareAccessToken().then((token) => postProductionMenu(storeId, localMenu, { token })).catch((error) => {
        console.warn("正式網域菜單背景同步失敗；本機菜單與既有同步佇列維持不變：", error);
      });
      await saveStoreMenuCache(storeId, localMenu);
      if (!cloudRef.current || !sessionVerified) {
        setNotice("菜單已保存本機；目前離線，恢復連線後會自動同步。");
        return;
      }
      await flushPendingMenu(storeId, revision);
    }).catch(async (error: unknown) => {
      if (localMenuChangeGenerationRef.current === changeGeneration && !(await readPendingMenuSync(storeId).catch(() => null))) {
        localMenuSyncPendingRef.current = false;
      }
      throw error;
    });
  }, [store?.storeId, enqueueMenuSync, isSessionRevisionCurrent, flushPendingMenu, sessionVerified]);
  const ensureStoreActive = useCallback(async (revision = sessionRevisionRef.current) => {
    const id = store?.storeId;
    if (!id || !isSessionRevisionCurrent(revision)) return false;
    if (!sessionVerified) return true;
    if (!cloudRef.current) return true;
    try {
      const latest = await withTimeout(readStoreAccountStatus(id), 5000, "確認商家狀態");
      if (!isSessionRevisionCurrent(revision)) return false;
      if (!cloudRef.current) return true;
      if (!latest) { forceLogout(STORE_REVOKED, id, true); return false; }
      if (latest.isActive !== true) { forceLogout(STORE_REVOKED, id); return false; }
      const safe = { ...latest, password: "" };
      void saveLocalFirebaseStoreInfo(safe).catch(() => undefined);
      setStore(safe); return true;
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "";
      if (isConfirmedLoginRejection(message)) { forceLogout(message || STORE_REVOKED, id, message.includes("已刪除")); return false; }
      markOffline(); return true;
    }
  }, [store?.storeId, isSessionRevisionCurrent, forceLogout, markOffline, sessionVerified]);
  ensureStoreActiveRef.current = ensureStoreActive;
  const acceptLogin = useCallback(async (record: FirebaseStoreRecord, message?: string) => {
    const safe = { ...record, password: "" };
    revokedRef.current = false; sessionRevisionRef.current += 1;
    setActiveLocalBranchId(record.storeId, false);
    await saveLocalFirebaseStoreInfo(safe);
    const cachedMenu = await readStoreMenuCache(record.storeId).catch(() => null);
    localMenuSyncPendingRef.current = !!(await readPendingMenuSync(record.storeId).catch(() => null));
    localMenuChangeGenerationRef.current += 1;
    setStore(safe); setMenu(cachedMenu);
    try { if (Platform.OS === "web" && typeof window !== "undefined") window.localStorage?.setItem(LOGIN_KEY, record.storeId); } catch { /* secure session store remains authoritative */ }
    setPassword(""); setAuthorizationCode(""); setNotice(message ?? `已連線至 ${record.storeName}。`); setSessionVerified(true);
  }, []);
  const runPendingLogin = useCallback(async () => {
    const candidate = pendingLoginRef.current;
    if (!candidate || !pendingLoginReadyRef.current || pendingLoginInFlightRef.current || external) return;
    pendingLoginInFlightRef.current = true;
    if (pendingLoginRetryTimerRef.current) clearTimeout(pendingLoginRetryTimerRef.current);
    try {
      const verified = candidate.verifiedRecord ?? await withTimeout(
        verifyStoreAccount(candidate.username, candidate.password, candidate.deviceId), 8000, "背景商家帳密驗證",
      );
      if (pendingLoginRef.current !== candidate || generationRef.current !== candidate.attempt) return;
      candidate.verifiedRecord = verified;
      const bound = await withTimeout(
        bindVerifiedStoreDevice(verified.storeId, candidate.username, candidate.password, candidate.deviceId), 8000, "背景設備綁定同步",
      );
      if (pendingLoginRef.current !== candidate || generationRef.current !== candidate.attempt) return;
      await acceptLogin(bound, "商家帳密已驗證；菜單與設備狀態正在背景同步。");
      if (pendingLoginRef.current !== candidate || generationRef.current !== candidate.attempt) return;
      pendingLoginRef.current = null; pendingLoginReadyRef.current = false; setSessionVerified(true);
      await clearPendingStoreLogin();
    } catch (cause) {
      if (pendingLoginRef.current !== candidate || generationRef.current !== candidate.attempt) return;
      const message = cause instanceof Error ? cause.message : firebaseConnectionErrorMessage(cause);
      if (isConfirmedLoginRejection(message)) {
        pendingLoginRef.current = null; pendingLoginReadyRef.current = false; setSessionVerified(false);
        await clearPendingStoreLogin();
        forceLogout(message, candidate.provisionalStoreId);
        return;
      }
      // A failed read or device-binding transaction is not proof that the merchant is invalid.
      // Preserve the provisional POS and retry when connectivity returns (and periodically).
      setSessionVerified(false);
      const networkFailure = /連線錯誤|逾時|timeout|timed out|network|unavailable/i.test(message);
      if (networkFailure) markOffline();
      setNotice(`${networkFailure ? "離線模式（本機作業中）" : "本機 POS 作業中；雲端／設備授權同步待重試"}：${message}`);
      pendingLoginRetryTimerRef.current = setTimeout(() => { void runPendingLoginRef.current(); }, 10000);
    } finally {
      pendingLoginInFlightRef.current = false;
    }
  }, [acceptLogin, external, forceLogout, markOffline]);
  runPendingLoginRef.current = runPendingLogin;
  useEffect(() => {
    if (external) return;
    let live = true;
    void (async () => {
      try {
        const [saved, pendingLogin] = await Promise.all([readLocalFirebaseStoreInfo(), readPendingStoreLogin()]);
        if (!live) return;
        if (pendingLogin) {
          const candidate = { ...pendingLogin, attempt: ++generationRef.current };
          pendingLoginRef.current = candidate; pendingLoginReadyRef.current = true; setSessionVerified(false);
        }
        const activeInfo = saved ?? (pendingLogin ? {
          storeId: pendingLogin.provisionalStoreId, username: pendingLogin.username, storeName: pendingLogin.username,
          isActive: true, enableScan: false, online: false, isOpen: false, boundDevices: [], maxDevices: 1,
        } as LocalFirebaseStoreInfo : null);
        if (!activeInfo) return;
        setActiveLocalBranchId(activeInfo.storeId, false);
        const cached = await readStoreMenuCache(activeInfo.storeId).catch(() => null);
        const pending = await readPendingMenuSync(activeInfo.storeId).catch(() => null);
        if (!live) return;
        revokedRef.current = false; sessionRevisionRef.current += 1;
        localMenuSyncPendingRef.current = !!pending; localMenuChangeGenerationRef.current += 1;
        setStore(sessionRecord(activeInfo)); setMenu(cached);
        try { if (Platform.OS === "web" && typeof window !== "undefined") window.localStorage?.setItem(LOGIN_KEY, activeInfo.storeId); } catch { /* ignore */ }
      } catch (e) { if (live) setError(e instanceof Error ? `讀取本機商家快取失敗：${e.message}` : "讀取本機商家快取失敗。"); }
      finally { if (live) setHydrating(false); }
    })();
    return () => { live = false; };
  }, [external]);
  useEffect(() => {
    if (external) return;
    return listenFirebaseConnectivity((connected) => {
      cloudRef.current = connected; setCloudOnline(connected);
      if (!connected) return;
      if (pendingLoginRef.current) void runPendingLoginRef.current();
      const activeStoreId = store?.storeId, activeRevision = sessionRevisionRef.current;
      if (activeStoreId && sessionVerified) void enqueueMenuSync(() => flushPendingMenu(activeStoreId, activeRevision));
      void (async () => {
        const pending = await readPendingStoreRegistrations().catch(() => [] as PendingStoreRegistration[]);
        for (const registration of pending) {
          try { await withTimeout(syncStoreRegistration(registration), 5000, "補傳商家註冊"); await removePendingStoreRegistration(registration.storeId); setNotice("商家帳號已同步至雲端。"); }
          catch (e) { setNotice(`本機作業中；商家註冊待同步：${e instanceof Error ? e.message : "連線失敗"}`); }
        }
      })();
    }, () => markOffline());
  }, [external, markOffline, store?.storeId, sessionVerified, enqueueMenuSync, flushPendingMenu]);
  useEffect(() => {
    if (!store || external || !sessionVerified) return;
    const id = store.storeId, revision = sessionRevisionRef.current;
    return connectStorePresence(id, (next) => {
      if (!isSessionRevisionCurrent(revision) || !cloudRef.current) return;
      if (!next || !next.isActive) {
        void readStoreAccountStatus(id).then((confirmed) => {
          if (!cloudRef.current) return;
          if (!confirmed) forceLogout(STORE_REVOKED, id, true);
          else if (!confirmed.isActive) forceLogout(STORE_REVOKED, id);
        }).catch(() => markOffline());
        return;
      }
      const safe = { ...next, password: "" };
      void saveLocalFirebaseStoreInfo(safe).catch(() => markOffline()); setStore(safe);
    }, () => markOffline());
  }, [store?.storeId, external, sessionVerified, isSessionRevisionCurrent, forceLogout, markOffline]);
  useEffect(() => {
    if (!store || external || !sessionVerified) return;
    const id = store.storeId, revision = sessionRevisionRef.current;
    return listenStoreMenu(id, (next) => {
      if (!isSessionRevisionCurrent(revision) || !cloudRef.current) return;
      if (localMenuSyncPendingRef.current) {
        void enqueueMenuSync(() => flushPendingMenu(id, revision));
        return;
      }
      void (async () => {
        const pending = await readPendingMenuSync(id).catch(() => null);
        if (!isSessionRevisionCurrent(revision) || !cloudRef.current) return;
        if (pending || localMenuSyncPendingRef.current) {
          localMenuSyncPendingRef.current = true;
          void enqueueMenuSync(() => flushPendingMenu(id, revision));
          return;
        }
        if (!next) { setMenu(null); return; } // keep the disk cache for offline restart, but report an online empty menu
        setMenu(next); void saveStoreMenuCache(id, next).catch(() => markOffline());
      })();
    }, () => markOffline());
  }, [store?.storeId, external, sessionVerified, markOffline, isSessionRevisionCurrent, enqueueMenuSync, flushPendingMenu]);
  const register = async () => {
    if (busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      if (!isDateAuthorizationCodeValid(authorizationCode, new Date())) throw new Error("授權碼錯誤，請確認今日授權碼。");
        const registration = createLocalStoreRegistration({ storeName, account: username, password, deviceId });
        setActiveLocalBranchId(registration.storeId, false);
        await resetLocalDatabaseForStore(registration.storeId);
        await saveLocalActivation(await getMachineCode());
        await queueStoreRegistration(registration);
      const local = { storeId: registration.storeId, username: registration.username, storeName: registration.storeName, password: "", isActive: true, enableScan: false, online: false, isOpen: false, boundDeviceId: deviceId, boundDeviceAt: registration.createdAt, boundDevices: [{ deviceId, deviceName: "未命名裝置", boundAt: registration.createdAt }], maxDevices: 1 } as FirebaseStoreRecord;
      await saveLocalFirebaseStoreInfo(local);
      await acceptLogin(local, cloudRef.current ? "帳號已在本機建立，正在背景同步。" : "帳號已先保存本機，離線作業中；恢復網路後會自動同步。");
      setRegistrationOpen(false);
      if (cloudRef.current) void syncStoreRegistration(registration).then(() => removePendingStoreRegistration(registration.storeId)).then(() => setNotice("商家帳號已同步至雲端。" )).catch((e) => setNotice(`本機作業中；雲端同步待重試：${e instanceof Error ? e.message : "連線失敗"}`));
    } catch (e) { setError(e instanceof Error ? e.message : "建立商家帳號失敗。"); }
    finally { setBusy(false); }
  };
  const login = () => {
    if (busy || loginSubmittedRef.current) return;
    const account = username.trim();
    if (!account || !password) { setError("請輸入商家帳號與密碼。"); return; }
    if (!deviceId) { setError("本機裝置識別碼尚未準備完成。"); return; }
    loginSubmittedRef.current = true;
    setError(""); setNotice("已先進入本機 POS；Firebase 帳密驗證與設備同步在背景進行。");
    const attempt = ++generationRef.current;
    const candidate: PendingStoreLogin & { attempt: number } = { username: account, password, deviceId, provisionalStoreId: account, attempt };
    pendingLoginRef.current = candidate; pendingLoginReadyRef.current = false; revokedRef.current = false;
    sessionRevisionRef.current += 1; setSessionVerified(false); setActiveLocalBranchId(account, false);
    const optimistic: FirebaseStoreRecord = { storeId: account, username: account, password: "", storeName: account, isActive: true, enableScan: false, online: false, isOpen: false, boundDevices: [], maxDevices: 1 };
    setStore(optimistic); setMenu(null); localMenuSyncPendingRef.current = false; localMenuChangeGenerationRef.current += 1;
    void saveLocalFirebaseStoreInfo(optimistic).catch(() => setNotice("已進入本機 POS；登入摘要未能寫入快取，仍會在背景驗證。"));
    void readStoreMenuCache(account).then((cached) => { if (pendingLoginRef.current === candidate) setMenu(cached); }).catch(() => undefined);
    setPassword("");
    void savePendingStoreLogin({ username: account, password: candidate.password, deviceId, provisionalStoreId: account }).then(() => {
      if (pendingLoginRef.current !== candidate) return;
      pendingLoginReadyRef.current = true;
      void runPendingLoginRef.current();
    }).catch((cause: unknown) => {
      if (pendingLoginRef.current !== candidate) return;
      // Keep the candidate in memory for this running session even if persistent storage is unavailable.
      pendingLoginReadyRef.current = true;
      setNotice(`已進入本機 POS；待驗證憑證無法持久保存：${cause instanceof Error ? cause.message : "本機儲存失敗"}`);
      void runPendingLoginRef.current();
    });
  };
  const logout = useCallback(() => { generationRef.current += 1; revokedRef.current = true; sessionRevisionRef.current += 1; loginSubmittedRef.current = false; localMenuChangeGenerationRef.current += 1; localMenuSyncPendingRef.current = false; pendingLoginRef.current = null; pendingLoginReadyRef.current = false; setSessionVerified(false); if (pendingLoginRetryTimerRef.current) clearTimeout(pendingLoginRetryTimerRef.current); void clearPendingStoreLogin(); setStore(null); setMenu(null); setPassword(""); void clearLocalFirebaseStoreInfo(); try { if (Platform.OS === "web" && typeof window !== "undefined") window.localStorage?.removeItem(LOGIN_KEY); } catch { /* ignore */ } setNotice("已登出商家 POS。"); }, []);
  const value = useMemo<FirebaseSession | null>(() => store ? ({
    store, menu, cloudOnline, syncLocalMenu, isLocalMenuSyncPending: () => localMenuSyncPendingRef.current,
    getSessionRevision, isSessionRevisionCurrent, ensureStoreActive, logout,
    setOpen: async (open) => {
      if (!sessionVerified) throw new Error("商家帳密驗證／設備同步尚在背景進行，完成後再變更營業狀態。");
      if (!(await ensureStoreActive())) return;
      if (!cloudRef.current) throw new Error("離線模式下無法同步營業狀態，POS 本機作業不受影響。");
      await withTimeout(setStoreOpen(store.storeId, open), 5000, "更新營業狀態");
    },
    setCustomerOrderingEnabled: async (enabled) => {
      if (!sessionVerified) throw new Error("商家帳密驗證／設備同步尚在背景進行，完成後再變更掃碼點餐狀態。");
      if (!store.enableScan) throw new Error("總部尚未開通掃碼點餐權限。");
      if (!(await ensureStoreActive())) return;
      if (!cloudRef.current) throw new Error("離線模式下無法同步掃碼點餐狀態。");
      await withTimeout(setFirebaseCustomerOrdering(store.storeId, enabled), 5000, "更新掃碼點餐狀態");
      setStore((current) => current?.storeId === store.storeId ? { ...current, customerOrderingEnabled: enabled } : current);
    },
  }) : null, [store, menu, cloudOnline, sessionVerified, syncLocalMenu, getSessionRevision, isSessionRevisionCurrent, ensureStoreActive, logout]);
  if (external) return <>{children}</>;
  if (!store && (hydrating || !localLicenseChecked)) return <View style={s.root}/>;
  if (!store && localLicenseReadError) return <View style={s.root}><View style={s.card}><Text style={s.title}>無法讀取本機授權狀態</Text><Text accessibilityRole="alert" style={s.error}>{localLicenseReadError}</Text><Text style={s.copy}>請確認裝置儲存空間正常後重試；系統不會將讀取錯誤當成未授權。</Text><FeedbackPressable onPress={() => { setLocalLicenseChecked(false); setLocalLicenseReadError(""); void readLocalActivation().then((active) => { setLocalLicenseActive(active); setLocalLicenseChecked(true); }).catch((cause: unknown) => { setLocalLicenseReadError(cause instanceof Error ? cause.message : "無法讀取本機授權狀態。"); setLocalLicenseChecked(true); }); }} style={s.button}><Text style={s.buttonText}>重試讀取授權狀態</Text></FeedbackPressable></View></View>;
  if (!store && localLicenseActive) return <SessionContext.Provider value={null}><View style={{ flex: 1 }}>{children}</View></SessionContext.Provider>;
  if (!store) return <View style={s.root}>
    <View style={s.card}>
      <Text style={s.title}>商家系統登入</Text>
      <Text style={s.copy}>請輸入系統配發的商家帳號與密碼，不需手動輸入 Firebase ID。</Text>
      <Text style={s.label}>商家帳號</Text><TextInput autoCapitalize="none" autoCorrect={false} value={username} onChangeText={setUsername} placeholder="商家帳號" style={s.input}/>
      <Text style={s.label}>商家密碼</Text><TextInput secureTextEntry autoCapitalize="none" value={password} onChangeText={setPassword} placeholder="商家密碼" style={s.input}/>
      {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}{!!notice && <Text style={s.notice}>{notice}</Text>}
      <FeedbackPressable disabled={busy || !deviceId} onPress={() => void login()} style={[s.button,(busy||!deviceId)&&s.disabled]}><Text style={s.buttonText}>{busy ? "處理中…" : "登入商家 POS"}</Text></FeedbackPressable>
      <FeedbackPressable disabled={busy} onPress={() => { setError(""); setNotice(""); setRegistrationOpen(true); }} style={s.switchMode}><Text style={s.switchText}>初次使用？點此進行 商家註冊</Text></FeedbackPressable>
      <View style={s.statusRow}><View accessibilityLabel={cloudOnline ? "Firebase 雲端已連線" : "Firebase 雲端離線；本機作業中"} style={[s.cloudDot, { backgroundColor: cloudOnline ? C.green : C.red }]}/></View>
      <Text style={s.version}>版本：v4.8</Text><Text style={s.version}>{DB_URL}</Text>
    </View>
    <Modal visible={registrationOpen} transparent animationType="fade" onRequestClose={() => setRegistrationOpen(false)}>
      <View style={s.modalBackdrop}>
        <View style={s.modalCard}>
          <View style={s.modalHeader}><Text style={s.title}>建立商家帳號</Text><FeedbackPressable accessibilityLabel="關閉商家註冊視窗" onPress={() => setRegistrationOpen(false)} style={s.closeButton}><Text style={s.closeText}>✕</Text></FeedbackPressable></View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.modalContent}>
            <Text style={s.copy}>授權碼只在本機驗證，不會傳送至 Firebase。建立後可先離線進入 POS。</Text>
            <Text style={s.label}>商家名稱</Text><TextInput value={storeName} onChangeText={setStoreName} placeholder="商家名稱" style={s.input}/>
            <Text style={s.label}>商家帳號</Text><TextInput autoCapitalize="none" autoCorrect={false} value={username} onChangeText={setUsername} placeholder="商家帳號（英數字）" style={s.input}/>
            <Text style={s.label}>設定密碼</Text><TextInput secureTextEntry autoCapitalize="none" value={password} onChangeText={setPassword} placeholder="至少 4 碼" style={s.input}/>
            <Text style={s.label}>本機授權碼</Text><AppNumericInput keyboardType="number-pad" value={authorizationCode} onChangeText={setAuthorizationCode} placeholder="輸入今日授權碼" style={s.input}/>
            {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}{!!notice && <Text style={s.notice}>{notice}</Text>}
            <FeedbackPressable disabled={busy || !deviceId} onPress={() => void register()} style={[s.button,(busy||!deviceId)&&s.disabled]}><Text style={s.buttonText}>{busy ? "處理中…" : "建立帳號並進入 POS"}</Text></FeedbackPressable>
          </ScrollView>
        </View>
      </View>
    </Modal>
  </View>;
  return (
    <SessionContext.Provider value={value}>
      <View key={store.storeId} style={{ flex: 1, paddingBottom: Platform.OS === "web" ? 96 : 0 }}>
        {Platform.OS === "web" ? <>
          <View style={s.toolbar}>
            <Text numberOfLines={1} style={s.toolbarTitle}>{store.storeName} · {store.isOpen ? "營業中" : "已打烊"}</Text>
            <View accessibilityLabel={cloudOnline ? "Firebase 雲端已連線" : "Firebase 雲端離線；本機作業中"} style={[s.cloudDot, { backgroundColor: cloudOnline ? C.green : C.red }]}/>
            <View style={s.control}><Text style={s.controlLabel}>營業</Text><Switch value={store.isOpen} onValueChange={(open) => void value?.setOpen(open).catch((e) => setNotice(e instanceof Error ? e.message : "狀態同步失敗"))}/></View>
            <FeedbackPressable onPress={logout} style={s.logout}><Text style={s.logoutText}>登出</Text></FeedbackPressable>
          </View>
          {!!notice && <Text style={s.notice}>{notice}</Text>}
        </> : null}
        {children}
        {Platform.OS === "web" && <Text style={s.footer}>版本：v4.8 · {DB_URL}</Text>}
      </View>
    </SessionContext.Provider>
  );
}
const s=StyleSheet.create({root:{flex:1,backgroundColor:C.cream,alignItems:"center",justifyContent:"center",padding:20,paddingBottom:Platform.OS==="web"?96:20},card:{width:"100%",maxWidth:440,padding:22,borderRadius:18,borderWidth:1,borderColor:C.line,backgroundColor:"white",gap:9},title:{color:C.ink,fontSize:22,fontWeight:"900"},copy:{color:C.muted,fontSize:13,lineHeight:19},label:{color:C.ink,fontSize:12,fontWeight:"800"},input:{height:44,borderWidth:1,borderColor:C.line,borderRadius:9,paddingHorizontal:12,fontSize:15,color:C.ink},button:{height:46,borderRadius:9,backgroundColor:C.orange,alignItems:"center",justifyContent:"center",marginTop:4},disabled:{opacity:.5},buttonText:{color:"white",fontSize:14,fontWeight:"900"},switchMode:{padding:8,alignItems:"center"},switchText:{color:C.orange,fontWeight:"800",fontSize:13},error:{color:C.red,fontSize:13,fontWeight:"800"},notice:{color:C.muted,fontSize:11},status:{color:C.muted,fontSize:10,textAlign:"center"},version:{color:C.muted,fontSize:9,textAlign:"center"},cloudDot:{width:11,height:11,borderRadius:6,marginHorizontal:4,borderWidth:1,borderColor:"#FFFFFF"},statusRow:{alignItems:"center",justifyContent:"center",paddingTop:2},modalBackdrop:{flex:1,backgroundColor:"rgba(0,0,0,0.45)",alignItems:"center",justifyContent:"center",padding:18},modalCard:{width:"100%",maxWidth:460,maxHeight:"90%",backgroundColor:"white",borderRadius:18,padding:20,borderWidth:1,borderColor:C.line},modalHeader:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:10},closeButton:{width:36,height:36,borderRadius:18,alignItems:"center",justifyContent:"center",backgroundColor:C.cream},closeText:{fontSize:19,fontWeight:"900",color:C.ink},modalContent:{gap:9,paddingBottom:4},toolbar:{minHeight:42,paddingHorizontal:8,flexDirection:"row",alignItems:"center",gap:8,backgroundColor:"#FFF8F2",borderBottomWidth:1,borderColor:C.line},toolbarTitle:{flex:1,fontSize:11,fontWeight:"800",color:C.ink},control:{flexDirection:"row",alignItems:"center",gap:3},controlLabel:{fontSize:10,color:C.muted},logout:{padding:7},logoutText:{color:C.red,fontSize:11,fontWeight:"800"},footer:{fontSize:8,color:C.muted,textAlign:"center",marginTop:4,paddingVertical:6}});
