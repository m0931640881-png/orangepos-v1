import { useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import { readCustomerStore, submitFirebaseCustomerOrder } from "@/lib/pos/firebase-online-orders";
import type { FirebaseSharedMenu } from "@/lib/pos/firebase-realtime-model";
import type { Product } from "@/lib/pos/types";

const C = { ink: "#292724", muted: "#716B64", line: "#E2DED7", orange: "#F15A24", cream: "#F6F2EB", red: "#B83D38", green: "#278052" };
type CartLine = { productId: string; quantity: number; choices: Array<{ groupId: string; optionId: string; quantity: number }> };
const money = (value: number) => `NT$ ${Math.round(value).toLocaleString("zh-TW")}`;
const makeId = () => `guest-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

export function CustomerOrderWebView({ storeIdOverride }: { storeIdOverride?: string } = {}) {
  const params = useLocalSearchParams<{ host?: string | string[]; store?: string | string[]; storeId?: string | string[]; table?: string | string[] }>();
  const storeParam = Array.isArray(params.storeId) ? params.storeId[0] : params.storeId ?? (Array.isArray(params.store) ? params.store[0] : params.store) ?? (Array.isArray(params.host) ? params.host[0] : params.host);
  const storeId = (storeIdOverride ?? storeParam ?? "").trim();
  const tableParam = Array.isArray(params.table) ? params.table[0] : params.table;
  const [storeName, setStoreName] = useState("");
  const [menu, setMenu] = useState<FirebaseSharedMenu | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [mode, setMode] = useState<"內用" | "外帶">(tableParam ? "內用" : "外帶");
  const [table, setTable] = useState(tableParam ?? "");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState("");
  const [categoryId, setCategoryId] = useState("all");

  useEffect(() => {
    if (!storeId) { setError("點餐連結缺少商家 ID。"); setLoading(false); return; }
    let live = true;
    const load = async () => {
      setLoading(true); setError("");
      try {
        const result = await readCustomerStore(storeId);
        if (!live) return;
        if (!result.store) throw new Error("找不到店家，請確認 QR Code 是否正確。");
        setStoreName(result.store.storeName);
        if (result.store.isActive !== true) throw new Error("店家目前暫停服務。");
        if (result.store.enableScan !== true || result.store.customerOrderingEnabled !== true) throw new Error("店家尚未開放顧客線上點餐。");
        if (result.store.isOpen !== true) throw new Error("店家目前已打烊，暫不接受線上訂單。");
        if (!result.menu || !result.menu.products.some((product) => product.active)) throw new Error("店家菜單尚未準備完成，請稍後再試。");
        setMenu(result.menu);
      } catch (cause) { if (live) setError(cause instanceof Error ? cause.message : "無法載入店家菜單，請檢查網路後重試。"); }
      finally { if (live) setLoading(false); }
    };
    void load();
    return () => { live = false; };
  }, [storeId]);

  const categories = useMemo(() => [{ id: "all", name: "全部" }, ...(menu?.categories ?? [])], [menu]);
  const products = (menu?.products ?? []).filter((product) => product.active && (categoryId === "all" || product.categoryId === categoryId));
  const total = useMemo(() => cart.reduce((sum, line) => {
    const product = menu?.products.find((item) => item.id === line.productId);
    const addon = line.choices.reduce((amount, choice) => amount + (menu?.groups.find((group) => group.id === choice.groupId)?.options.find((option) => option.id === choice.optionId)?.price ?? 0) * choice.quantity, 0);
    return sum + ((product?.price ?? 0) + addon) * line.quantity;
  }, 0), [cart, menu]);

  const addProduct = (product: Product) => {
    const choices = product.groupIds.flatMap((groupId) => {
      const group = menu?.groups.find((item) => item.id === groupId);
      return group?.required && group.options[0] ? [{ groupId, optionId: group.options[0].id, quantity: 1 }] : [];
    });
    setCart((current) => [...current, { productId: product.id, quantity: 1, choices }]);
    setSuccess("");
  };
  const submit = async () => {
    if (!cart.length || busy) return;
    if (mode === "內用" && !table.trim()) { setError("請輸入桌號。"); return; }
    setBusy(true); setError("");
    try {
      const saved = await submitFirebaseCustomerOrder(storeId, { clientRequestId: makeId(), mode, ...(mode === "內用" ? { tableName: table.trim() } : {}), note: note.trim(), lines: cart });
      setSuccess(`已送出訂單 ${saved.id.slice(-6)}，請等候店家確認。`); setCart([]); setNote("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "訂單送出失敗，請確認網路後重試。"); }
    finally { setBusy(false); }
  };

  return <View style={s.page}>
    <View style={s.header}><Text style={s.brand}>{storeName || "線上點餐"}</Text><Text style={s.caption}>顧客自助點餐</Text></View>
    {loading ? <View style={s.center}><ActivityIndicator color={C.orange}/><Text style={s.muted}>正在載入店家菜單…</Text></View> : error && !menu ? <View style={s.center}><Text style={s.error}>{error}</Text></View> : <ScrollView contentContainerStyle={s.content}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.categories}>{categories.map((category) => <FeedbackPressable key={category.id} onPress={() => setCategoryId(category.id)} style={[s.category,categoryId === category.id && s.categoryActive]}><Text style={[s.categoryText,categoryId === category.id && s.categoryTextActive]}>{category.name}</Text></FeedbackPressable>)}</ScrollView>
      {products.map((product) => <View key={product.id} style={s.product}><View style={{flex:1}}><Text style={s.productName}>{product.name}</Text>{product.subtitle ? <Text style={s.muted}>{product.subtitle}</Text> : null}<Text style={s.price}>{money(product.price)}</Text></View><FeedbackPressable onPress={() => addProduct(product)} style={s.add}><Text style={s.addText}>加入</Text></FeedbackPressable></View>)}
      <View style={s.card}><Text style={s.section}>訂單資訊</Text><View style={s.row}><FeedbackPressable onPress={() => setMode("內用")} style={[s.category,mode === "內用" && s.categoryActive]}><Text style={[s.categoryText,mode === "內用" && s.categoryTextActive]}>內用</Text></FeedbackPressable><FeedbackPressable onPress={() => setMode("外帶")} style={[s.category,mode === "外帶" && s.categoryActive]}><Text style={[s.categoryText,mode === "外帶" && s.categoryTextActive]}>外帶</Text></FeedbackPressable></View>{mode === "內用" ? <TextInput value={table} onChangeText={setTable} placeholder="桌號" style={s.input}/> : null}<TextInput value={note} onChangeText={setNote} placeholder="備註（選填）" style={s.input}/><Text style={s.section}>購物車 · {cart.reduce((sum,line)=>sum+line.quantity,0)} 項</Text>{cart.map((line,index)=>{const product=menu?.products.find((item)=>item.id===line.productId);return <View key={`${line.productId}-${index}`} style={s.cartLine}><Text style={s.muted}>{product?.name ?? "商品"} × {line.quantity}</Text><FeedbackPressable onPress={() => setCart((current)=>current.filter((_,i)=>i!==index))}><Text style={s.remove}>移除</Text></FeedbackPressable></View>;})}<View style={s.total}><Text style={s.section}>合計</Text><Text style={s.price}>{money(total)}</Text></View><FeedbackPressable disabled={!cart.length || busy} onPress={() => void submit()} style={[s.submit,(!cart.length||busy)&&{opacity:.55}]}><Text style={s.submitText}>{busy ? "送單中…" : "送出訂單"}</Text></FeedbackPressable>{success ? <Text style={s.success}>{success}</Text> : null}{error ? <Text style={s.error}>{error}</Text> : null}</View>
    </ScrollView>}
  </View>;
}

export default CustomerOrderWebView;

const s = StyleSheet.create({
  page:{flex:1,backgroundColor:C.cream}, header:{padding:18,backgroundColor:"white",borderBottomWidth:1,borderColor:C.line},
  brand:{color:C.ink,fontSize:23,fontWeight:"900"}, caption:{color:C.muted,fontSize:13,marginTop:3},
  content:{padding:14,gap:10,paddingBottom:32,maxWidth:680,width:"100%",alignSelf:"center"}, center:{flex:1,alignItems:"center",justifyContent:"center",gap:10,padding:24},
  muted:{color:C.muted,fontSize:12}, error:{color:C.red,fontSize:13,fontWeight:"800",lineHeight:20}, success:{color:C.green,fontSize:13,fontWeight:"800"},
  categories:{gap:7,paddingVertical:5}, category:{paddingHorizontal:14,paddingVertical:9,borderRadius:18,borderWidth:1,borderColor:C.line,backgroundColor:"white"}, categoryActive:{backgroundColor:"#FFF0E8",borderColor:C.orange}, categoryText:{color:C.ink,fontSize:12,fontWeight:"800"}, categoryTextActive:{color:C.orange},
  product:{flexDirection:"row",alignItems:"center",gap:10,padding:13,backgroundColor:"white",borderRadius:12,borderWidth:1,borderColor:C.line}, productName:{fontSize:15,color:C.ink,fontWeight:"900"}, price:{fontSize:16,color:C.orange,fontWeight:"900",marginTop:4}, add:{paddingHorizontal:20,paddingVertical:11,backgroundColor:C.orange,borderRadius:9}, addText:{color:"white",fontSize:13,fontWeight:"900"},
  card:{backgroundColor:"white",padding:14,borderRadius:14,borderWidth:1,borderColor:C.line,gap:10}, section:{color:C.ink,fontSize:14,fontWeight:"900"}, row:{flexDirection:"row",gap:8}, input:{height:44,borderWidth:1,borderColor:C.line,borderRadius:8,paddingHorizontal:11,color:C.ink}, cartLine:{flexDirection:"row",justifyContent:"space-between",paddingVertical:5,borderBottomWidth:1,borderColor:C.line}, remove:{color:C.red,fontSize:12,fontWeight:"800"}, total:{flexDirection:"row",justifyContent:"space-between",alignItems:"center",paddingTop:4}, submit:{height:48,alignItems:"center",justifyContent:"center",backgroundColor:C.orange,borderRadius:10}, submitText:{color:"white",fontSize:15,fontWeight:"900"},
});
