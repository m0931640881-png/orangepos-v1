import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { authorizeStoreDeviceChange, connectStorePresence, listenStoreMenu, readStoreAccountStatus, setStoreOpen, StoreDeviceAlreadyBoundError, StoreDeviceLimitError, verifyStoreAccount, type FirebaseSharedMenu, type FirebaseStoreRecord } from "@/lib/pos/firebase-realtime.web";
import { isStoreLeaseExpired } from "@/lib/pos/firebase-realtime-model";
import { getOrCreateDeviceId } from "@/lib/pos/device-id";
import { withTimeout } from "@/lib/pos/timeout";
import { clearLocalFirebaseStoreInfo, saveLocalFirebaseStoreInfo } from "@/lib/pos/firebase-store-session";

export type FirebaseSession = { store: FirebaseStoreRecord; menu: FirebaseSharedMenu | null; setOpen(value: boolean): Promise<void>; getSessionRevision(): number; isSessionRevisionCurrent(revision: number): boolean; ensureStoreActive(revision?: number): Promise<boolean>; logout(): void };
const SessionContext = createContext<FirebaseSession | null>(null);
export const useFirebaseStoreSession = () => useContext(SessionContext);
const LOGIN_KEY = "orangepos-firebase-store-session";
const C = { ink: "#292724", muted: "#716B64", line: "#E2DED7", orange: "#F15A24", cream: "#F6F2EB", red: "#B83D38", green: "#278052" };
function isExternalRoute() { if (typeof window === "undefined") return false; const query = new URLSearchParams(window.location.search); return query.has("host") || query.get("mode") === "hq" || window.location.pathname.startsWith("/customer-order"); }
export function FirebaseStoreGate({ children }: { children: ReactNode }) {
  const [external, setExternal] = useState(isExternalRoute);
  const [store, setStore] = useState<FirebaseStoreRecord | null>(null);
  const [menu, setMenu] = useState<FirebaseSharedMenu | null>(null);
  const [username, setUsername] = useState(""); const [password, setPassword] = useState("");
  const [masterPassword, setMasterPassword] = useState(""); const [boundStoreId, setBoundStoreId] = useState(""); const [deviceId, setDeviceId] = useState("");
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [notice, setNotice] = useState("");
  const forcedLogoutRef = useRef(false);
  const sessionRevisionRef = useRef(0);
  useEffect(() => { const sync = () => setExternal(isExternalRoute()); window.addEventListener("popstate", sync); return () => window.removeEventListener("popstate", sync); }, []);
  useEffect(() => { if (external) return; void getOrCreateDeviceId().then(setDeviceId).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "無法建立裝置識別碼。")); }, [external]);
  const forceLogout = useCallback((message: string) => {
    if (forcedLogoutRef.current) return;
    forcedLogoutRef.current = true;
    sessionRevisionRef.current += 1;
    setStore(null); setMenu(null); setBoundStoreId(""); setMasterPassword(""); setPassword("");
    try { localStorage.removeItem(LOGIN_KEY); } catch { /* session still clears in memory */ }
    void clearLocalFirebaseStoreInfo().catch(() => undefined);
    setNotice(""); setError(message);
    if (typeof window !== "undefined") window.alert(message);
  }, []);
  const getSessionRevision = useCallback(() => sessionRevisionRef.current, []);
  const isSessionRevisionCurrent = useCallback((revision: number) => !forcedLogoutRef.current && sessionRevisionRef.current === revision, []);
  const ensureStoreActive = useCallback(async (revision = sessionRevisionRef.current) => {
    const storeId = store?.storeId;
    if (!storeId || !isSessionRevisionCurrent(revision)) return false;
    const latest = await withTimeout(readStoreAccountStatus(storeId), 5000, "檢查商家帳號狀態");
    if (!isSessionRevisionCurrent(revision)) return false;
    if (!latest || !latest.isActive) {
      forceLogout("此商家帳號已被刪除或停用，系統已自動登出，無法繼續作業。");
      return false;
    }
    if (isStoreLeaseExpired(latest.expiryDate)) {
      forceLogout(`您的系統授權已於 ${latest.expiryDate} 到期，請聯繫總部續約。`);
      return false;
    }
    const allowed = latest.boundDevices.length ? latest.boundDevices.some((item) => item.deviceId === deviceId) : latest.boundDeviceId === deviceId;
    if (!allowed) {
      forceLogout("此裝置的綁定已被總部或新裝置取代，POS 已自動登出。");
      return false;
    }
    void saveLocalFirebaseStoreInfo(latest).catch(() => undefined);
    setStore(latest);
    return true;
  }, [store?.storeId, deviceId, forceLogout, isSessionRevisionCurrent]);
  useEffect(() => {
    if (external || !store || !deviceId) return;
    const subscribedStoreId = store.storeId;
    const subscribedRevision = sessionRevisionRef.current;
    if (!isSessionRevisionCurrent(subscribedRevision)) return;
    return connectStorePresence(subscribedStoreId, (next) => {
      if (!isSessionRevisionCurrent(subscribedRevision)) return;
      if (!next || !next.isActive) { forceLogout("此商家帳號已被刪除或停用，系統已自動登出，無法繼續作業。"); return; }
      if (isStoreLeaseExpired(next.expiryDate)) { forceLogout(`您的系統授權已於 ${next.expiryDate} 到期，請聯繫總部續約。`); return; }
      const allowed = next.boundDevices.length ? next.boundDevices.some((item) => item.deviceId === deviceId) : next.boundDeviceId === deviceId;
      if (!allowed) { forceLogout("此裝置的綁定已被總部或新裝置取代，POS 已自動登出。"); return; }
      void saveLocalFirebaseStoreInfo(next).catch((cause) => setError(`分店資料本機保存失敗：${cause instanceof Error ? cause.message : "未知錯誤"}`));
      setStore(next);
    }, (cause) => setError(`Firebase 連線失敗：${cause.message}`));
  }, [external, store?.storeId, deviceId, forceLogout, isSessionRevisionCurrent]);
  useEffect(() => { if (external || !store?.expiryDate) return; const timer = window.setInterval(() => { if (!isStoreLeaseExpired(store.expiryDate)) return; forceLogout(`您的系統授權已於 ${store.expiryDate} 到期，請聯繫總部續約。`); }, 60_000); return () => window.clearInterval(timer); }, [external, store?.storeId, store?.expiryDate, forceLogout]);
  useEffect(() => { if (external || !store) return; const storeId = store.storeId; return listenStoreMenu(storeId, setMenu, (cause) => setError(`分店菜單同步失敗：${cause.message}`)); }, [external, store?.storeId]);
  const acceptLogin = async (record: FirebaseStoreRecord) => { forcedLogoutRef.current = false; sessionRevisionRef.current += 1; await saveLocalFirebaseStoreInfo(record); setStore(record); setBoundStoreId(""); setMasterPassword(""); localStorage.setItem(LOGIN_KEY, record.storeId); setPassword(""); setNotice(`已連線至 ${record.storeName}。`); };
  const login = async () => { if (busy || !deviceId) return; setBusy(true); setError(""); setNotice(""); try { await withTimeout((async () => acceptLogin(await verifyStoreAccount(username, password, deviceId)))(), 5000, "分店登入與本機授權保存"); } catch (cause) { if (cause instanceof StoreDeviceAlreadyBoundError || cause instanceof StoreDeviceLimitError) setBoundStoreId(cause.storeId); setError(cause instanceof Error ? cause.message : "商家登入失敗。"); } finally { setBusy(false); } };
  const authorizeDeviceChange = async () => { if (busy || !deviceId || !boundStoreId) return; setBusy(true); setError(""); setNotice(""); try { await withTimeout((async () => acceptLogin(await authorizeStoreDeviceChange(boundStoreId, username, password, deviceId, masterPassword)))(), 5000, "管理員裝置授權與本機保存"); } catch (cause) { setError(cause instanceof Error ? cause.message : "換機授權失敗。"); } finally { setBusy(false); } };
  const logout = () => { forcedLogoutRef.current = true; sessionRevisionRef.current += 1; setStore(null); setMenu(null); setBoundStoreId(""); setMasterPassword(""); try { localStorage.removeItem(LOGIN_KEY); } catch { /* session still clears in memory */ } void clearLocalFirebaseStoreInfo(); setPassword(""); setNotice("已登出分店雲端帳號。"); };
  const value = useMemo<FirebaseSession | null>(() => store ? ({ store, menu, getSessionRevision, isSessionRevisionCurrent, ensureStoreActive, setOpen: async (open) => { if (!(await ensureStoreActive())) return; await withTimeout(setStoreOpen(store.storeId, open), 5000, "更新 Firebase 營業狀態"); }, logout }) : null, [store, menu, getSessionRevision, isSessionRevisionCurrent, ensureStoreActive]);
  if (external) return <>{children}</>;
  if (!store) return <View style={s.root}><View style={s.card}><Text style={s.title}>商家系統登入</Text><Text style={s.copy}>請輸入系統配發的商家帳號與密碼，不需手動輸入 Firebase ID。停用、授權過期或網路不可用時無法登入。</Text><Text style={s.label}>商家帳號</Text><TextInput autoCapitalize="none" autoCorrect={false} value={username} onChangeText={setUsername} placeholder="商家帳號" style={s.input}/><Text style={s.label}>商家密碼</Text><TextInput secureTextEntry autoCapitalize="none" value={password} onChangeText={setPassword} placeholder="商家密碼" style={s.input}/>{!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}{!!notice && <Text style={s.notice}>{notice}</Text>}{!!boundStoreId && <><Text style={s.copy}>此商家裝置授權已滿或此帳號已綁定其他裝置。若已達台數上限，管理員萬用密碼授權會移除最早綁定的設備，再加入這台。</Text><Text style={s.label}>管理員萬用密碼</Text><TextInput secureTextEntry autoCapitalize="none" value={masterPassword} onChangeText={setMasterPassword} placeholder="輸入萬用密碼" style={s.input}/><FeedbackPressable disabled={busy || !masterPassword || !deviceId} onPress={() => void authorizeDeviceChange()} style={[s.button,(busy||!masterPassword||!deviceId)&&s.disabled]}><Text style={s.buttonText}>{busy?"授權中…":"萬用密碼授權並登入此裝置"}</Text></FeedbackPressable></>}<FeedbackPressable disabled={busy || !username || !password || !deviceId} onPress={() => void login()} style={[s.button,(busy||!username||!password||!deviceId)&&s.disabled]}><Text style={s.buttonText}>{!deviceId?"準備裝置識別碼…":busy?"連線驗證中…":"登入商家 POS"}</Text></FeedbackPressable><Text style={s.warning}>資料庫採 Firebase Realtime Database 測試模式；商家密碼以明文保存，任何能讀取資料庫的人都可能看到帳密。裝置綁定為客戶端控制，無法防止直接操作資料庫的管理者繞過；本系統不會將訂單明細或營業額上傳 Firebase。</Text></View></View>;
  if (!store.isActive) return <View style={s.root}><Text style={s.error}>商家帳號已停用，無法使用 POS。</Text><FeedbackPressable onPress={logout} style={s.button}><Text style={s.buttonText}>返回登入</Text></FeedbackPressable></View>;
  return <SessionContext.Provider value={value}><View style={{ flex: 1 }}><View style={s.toolbar}><View style={s.state}><View style={[s.dot,{backgroundColor:store.online?C.green:C.red}]}/><Text style={s.toolbarTitle}>{store.storeName} · {store.online?"在線":"離線"} · {store.isOpen?"營業中":"已打烊"}</Text></View><View style={s.control}><Text style={s.controlLabel}>營業</Text><Switch value={store.isOpen} onValueChange={(open)=>void value?.setOpen(open).catch((cause)=>setError(cause instanceof Error?cause.message:"營業狀態更新失敗。"))}/></View><View style={s.control}><Text style={s.controlLabel}>掃碼</Text><Switch value={store.enableScan} disabled/></View><FeedbackPressable onPress={logout} style={s.logout}><Text style={s.logoutText}>登出</Text></FeedbackPressable></View>{!!error&&<Text style={s.bannerError}>{error}</Text>}{children}</View></SessionContext.Provider>;
}
const s=StyleSheet.create({root:{flex:1,backgroundColor:C.cream,alignItems:"center",justifyContent:"center",padding:20},card:{width:"100%",maxWidth:420,padding:22,borderRadius:18,borderWidth:1,borderColor:C.line,backgroundColor:"white",gap:10},title:{color:C.ink,fontSize:22,fontWeight:"900"},copy:{color:C.muted,fontSize:13,lineHeight:19},label:{color:C.ink,fontSize:12,fontWeight:"800"},input:{height:46,borderWidth:1,borderColor:C.line,borderRadius:9,paddingHorizontal:12,fontSize:15,color:C.ink},button:{height:46,borderRadius:9,backgroundColor:C.orange,alignItems:"center",justifyContent:"center",marginTop:4},disabled:{opacity:.5},buttonText:{color:"white",fontSize:14,fontWeight:"900"},error:{color:C.red,fontSize:13,fontWeight:"800"},notice:{color:C.green,fontSize:12},warning:{color:"#8A541B",fontSize:10,lineHeight:15,backgroundColor:"#FFF5E8",padding:8,borderRadius:7},toolbar:{minHeight:42,paddingHorizontal:8,flexDirection:"row",alignItems:"center",gap:8,backgroundColor:"#FFF8F2",borderBottomWidth:1,borderColor:C.line},state:{flex:1,minWidth:0,flexDirection:"row",alignItems:"center",gap:6},dot:{width:9,height:9,borderRadius:8},toolbarTitle:{fontSize:11,fontWeight:"800",color:C.ink},control:{flexDirection:"row",alignItems:"center",gap:3},controlLabel:{fontSize:10,color:C.muted},logout:{padding:7},logoutText:{color:C.red,fontSize:11,fontWeight:"800"},bannerError:{padding:6,color:C.red,fontSize:11,backgroundColor:"#FFF0EE"}});
