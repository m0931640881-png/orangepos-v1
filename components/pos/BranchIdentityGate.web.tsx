import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { AdaptiveText as Text, AdaptiveTextInput as TextInput } from "@/components/pos/AdaptiveTypography";
import { StyleSheet, View } from "react-native";
import { useFirebaseStoreSession } from "@/components/pos/FirebaseStoreGate";
import { setActiveLocalBranchId } from "@/lib/pos/database.web";
import { getActiveBranchIdentityAsync, saveBranchIdentityAsync } from "@/lib/pos/branch-identity-store";
import { verifyBranchActivationCode } from "@/lib/pos/branch-identity";
import { saveLocalActivation } from "@/lib/pos/license";
import { hasLocalActivation } from "@/lib/pos/license";
import { getMachineCode } from "@/lib/pos/machine-code";
import type { BranchIdentity } from "@/lib/pos/branch-identity";
const C = { orange: "#F15A24", ink: "#292724", muted: "#716B64", line: "#E2DED7", cream: "#F6F2EB" };
function isExternalMode(): boolean {
 if (typeof window === "undefined") return false;
 try {
  const search = typeof window.location?.search === "string" ? window.location.search : "";
  const pathname = typeof window.location?.pathname === "string" ? window.location.pathname : "";
  const q = new URLSearchParams(search);
  return q.has("host") || q.get("mode") === "hq" || pathname.startsWith("/customer-order");
 } catch { return false; }
}
export function BranchIdentityGate({ children }: { children: ReactNode }) {
 const firebaseSession=useFirebaseStoreSession();
 const [identity,setIdentity]=useState<BranchIdentity|null>(null); const [legacyAllowed,setLegacyAllowed]=useState(false); const [loaded,setLoaded]=useState(false); const [branchId,setBranchId]=useState(""); const [displayName,setDisplayName]=useState(""); const [code,setCode]=useState(""); const [error,setError]=useState(""); const [saving,setSaving]=useState(false);
 useLayoutEffect(()=>{if(firebaseSession){setActiveLocalBranchId(firebaseSession.store.storeId);}},[firebaseSession?.store.storeId]);
 useEffect(()=>{ if(isExternalMode()||firebaseSession)return;let active=true;const timeout=setTimeout(()=>{if(active)setLoaded(true);},2000);void(async()=>{const saved=await getActiveBranchIdentityAsync();if(!active)return;setIdentity(saved);setBranchId(saved?.branchId??"");setDisplayName(saved?.displayName??"");if(!saved&&await hasLocalActivation())setLegacyAllowed(true);setLoaded(true);})().catch(()=>{if(active)setLoaded(true);}).finally(()=>clearTimeout(timeout));return()=>{active=false;clearTimeout(timeout);};},[firebaseSession]);
 if(isExternalMode()||firebaseSession)return <>{children}</>; if(!loaded)return <View style={s.screen}><Text>正在載入商家 POS 系統...</Text></View>; if(identity||legacyAllowed)return <>{children}</>;
 const activate=async()=>{if(saving)return;setSaving(true);setError("");try{if(!await verifyBranchActivationCode(branchId,code))throw new Error("帳號或開通驗證碼錯誤，請向總部確認");const next=await saveBranchIdentityAsync({branchId,displayName:displayName||branchId});await saveLocalActivation(await getMachineCode());if(typeof window!=="undefined")window.localStorage?.setItem("orangepos-branch-activated-v1",JSON.stringify({branchId:next.branchId,activated:true}));setIdentity(next);}catch(e){setError(e instanceof Error?e.message:"帳號或開通驗證碼錯誤，請向總部確認");}finally{setSaving(false);}};
 return <View style={s.screen}><View style={s.card}><Text style={s.title}>分店系統開通驗證</Text><Text style={s.description}>請輸入總部提供的分店 ID 與 6 位開通驗證碼；成功後此裝置會保存分店身分。</Text><Text style={s.label}>分店帳號 ID</Text><TextInput value={branchId} onChangeText={v=>setBranchId(v.toLowerCase().replace(/[^a-z0-9-]/g,"").slice(0,63))} autoCapitalize="none" placeholder="例如 op-a-001" style={s.input}/><Text style={s.label}>總店開通驗證碼</Text><TextInput value={code} onChangeText={v=>setCode(v.toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,8))} autoCapitalize="characters" placeholder="6 位英數碼" style={s.input}/>{error?<Text accessibilityRole="alert" style={s.error}>{error}</Text>:null}<FeedbackPressable disabled={saving||!branchId||code.length<6} onPress={()=>void activate()} style={s.button}><Text style={s.buttonText}>{saving?"驗證中…":"驗證並開通"}</Text></FeedbackPressable></View></View>;
}
const s=StyleSheet.create({screen:{flex:1,minHeight:"100%",justifyContent:"center",alignItems:"center",padding:20,backgroundColor:C.cream},card:{width:"100%",maxWidth:520,padding:24,gap:12,borderRadius:18,borderWidth:1,borderColor:C.line,backgroundColor:"white"},title:{color:C.ink,fontSize:22,fontWeight:"900"},description:{color:C.muted,fontSize:13,lineHeight:20},label:{color:C.ink,fontSize:12,fontWeight:"800"},input:{minHeight:46,paddingHorizontal:12,borderWidth:1,borderColor:C.line,borderRadius:10,color:C.ink,backgroundColor:"#FFFEFC"},error:{color:"#B83D38",fontSize:12,fontWeight:"700"},button:{minHeight:48,borderRadius:10,backgroundColor:C.orange,justifyContent:"center",alignItems:"center"},buttonText:{color:"white",fontWeight:"900"}});
