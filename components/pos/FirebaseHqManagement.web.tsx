import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import { useEffect, useMemo, useState } from "react";
import { StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { createStoreAccount, listenSharedMenu, listenStores, seedSharedMenuIfEmpty, updateStoreFlags, writeSharedMenu, type FirebaseSharedMenu, type FirebaseStoreRecord } from "@/lib/pos/firebase-realtime.web";
import { seedState } from "@/lib/pos/seed";

const seedMenu: FirebaseSharedMenu = { categories: seedState.categories, products: seedState.products, groups: seedState.groups };
const C = { ink: "#292724", muted: "#716B64", line: "#E2DED7", orange: "#F15A24", cream: "#F6F2EB", green: "#278052", red: "#B83D38", gold: "#8B6500" };
const idFromName = (name: string) => name.trim().toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || `category-${Date.now().toString(36)}`;
export function FirebaseHqManagement() {
  const [stores, setStores] = useState<FirebaseStoreRecord[]>([]);
  const [menu, setMenu] = useState<FirebaseSharedMenu | null>(null);
  const [storeId, setStoreId] = useState(""); const [username, setUsername] = useState(""); const [password, setPassword] = useState(""); const [storeName, setStoreName] = useState("");
  const [newCategory, setNewCategory] = useState(""); const [newProduct, setNewProduct] = useState(""); const [newPrice, setNewPrice] = useState(""); const [newProductCategory, setNewProductCategory] = useState("");
  const [drafts, setDrafts] = useState<Record<string, { name: string; price: string }>>({});
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [notice, setNotice] = useState("");
  useEffect(() => {
    const stopStores = listenStores(setStores, (cause) => setError(`讀取 Firebase 分店資料失敗：${cause.message}`));
    const stopMenu = listenSharedMenu((value) => setMenu(value), (cause) => setError(`讀取 Firebase 菜單失敗：${cause.message}`));
    void seedSharedMenuIfEmpty(seedMenu).catch((cause) => setError(`初始化預設菜單失敗：${cause instanceof Error ? cause.message : "Firebase 寫入遭拒"}`));
    return () => { stopStores(); stopMenu(); };
  }, []);
  useEffect(() => { if (menu) setDrafts(Object.fromEntries(menu.products.map((p) => [p.id, { name: p.name, price: String(p.price) }]))); }, [menu]);
  const sortedStores = useMemo(() => [...stores].sort((a,b) => a.storeName.localeCompare(b.storeName, "zh-Hant")), [stores]);
  const createAccount = async () => {
    setBusy(true); setError(""); setNotice("");
    try { await createStoreAccount({ storeId, username, password, storeName }); setStoreId(""); setUsername(""); setPassword(""); setStoreName(""); setNotice("分店帳號已建立於 Firebase stores 節點。" ); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "建立分店帳號失敗。"); }
    finally { setBusy(false); }
  };
  const saveMenu = async (next: FirebaseSharedMenu, success: string) => {
    setBusy(true); setError(""); setNotice("");
    try { await writeSharedMenu(next); setNotice(success); }
    catch (cause) { setError(`菜單寫入 Firebase 失敗：${cause instanceof Error ? cause.message : "請檢查資料庫規則與網路"}`); }
    finally { setBusy(false); }
  };
  const toggleFlag = async (store: FirebaseStoreRecord, field: "isActive" | "enableScan", value: boolean) => {
    setError(""); setNotice("");
    try { await updateStoreFlags(store.storeId, { [field]: value }); setNotice(`${store.storeName} 的${field === "isActive" ? "帳號狀態" : "掃碼權限"}已更新。`); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "分店設定更新失敗。"); }
  };
  const addCategory = () => {
    if (!menu || !newCategory.trim()) return;
    const name = newCategory.trim(); const id = idFromName(name);
    if (menu.categories.some((category) => category.id === id || category.name === name)) { setError("已有相同分類，請更換名稱。"); return; }
    setNewCategory(""); void saveMenu({ ...menu, categories: [...menu.categories, { id, name, color: "#E9C9AF", sort: menu.categories.length }] }, "分類已同步至共用菜單。");
  };
  const addProduct = () => {
    if (!menu || !newProduct.trim() || !/^\d+(\.\d{1,2})?$/.test(newPrice)) { setError("請輸入商品名稱與有效數字價格。"); return; }
    const category = menu.categories.find((item) => item.id === newProductCategory || item.name === newProductCategory) ?? menu.categories[0];
    if (!category) { setError("請先建立至少一個分類。"); return; }
    const id = `hq-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,6)}`;
    const products = [...menu.products, { id, name: newProduct.trim(), subtitle: "", price: Number(newPrice), categoryId: category.id, groupIds: [], active: true }];
    setNewProduct(""); setNewPrice(""); setNewProductCategory(""); void saveMenu({ ...menu, products }, "商品已新增並同步至共用菜單。");
  };
  const saveProduct = (productId: string) => {
    if (!menu) return; const draft = drafts[productId];
    if (!draft?.name.trim() || !/^\d+(\.\d{1,2})?$/.test(draft.price)) { setError("商品名稱不得空白，價格必須為有效數字。"); return; }
    void saveMenu({ ...menu, products: menu.products.map((p) => p.id === productId ? { ...p, name: draft.name.trim(), price: Number(draft.price) } : p) }, "商品名稱與價格已同步。");
  };
  const deleteProduct = (productId: string) => { if (!menu) return; const removed = menu.products.find((p) => p.id === productId); void saveMenu({ ...menu, products: menu.products.filter((p) => p.id !== productId) }, `已刪除 ${removed?.name ?? "商品"} 並同步共用菜單。`); };
  return <View style={s.panel}>
    <Text style={s.eyebrow}>FIREBASE REALTIME DATABASE</Text><Text style={s.title}>總店即時分店與共用菜單管理</Text>
    <Text style={s.copy}>帳號、狀態、掃碼權限儲存在 stores；共用菜單僅保存分類、商品與客製群組。Firebase 不會收到訂單明細或營業額。請注意：依你選擇的無 Authentication 設計，分店密碼會以明文保存，測試模式讀寫規則可能讓未授權者讀取或修改資料。</Text>
    {!!notice && <Text accessibilityLiveRegion="polite" style={s.notice}>{notice}</Text>}{!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
    <View style={s.card}><Text style={s.section}>新增 Firebase 分店帳號</Text>
      <TextInput style={s.input} value={storeId} onChangeText={setStoreId} placeholder="分店 ID，例如 op-a-001" autoCapitalize="none" />
      <TextInput style={s.input} value={username} onChangeText={setUsername} placeholder="登入帳號" autoCapitalize="none" />
      <TextInput style={s.input} value={password} onChangeText={setPassword} placeholder="登入密碼（至少 4 位）" secureTextEntry autoCapitalize="none" />
      <TextInput style={s.input} value={storeName} onChangeText={setStoreName} placeholder="分店名稱" />
      <FeedbackPressable disabled={busy} onPress={() => void createAccount()} style={[s.button,s.primary,busy&&s.disabled]}><Text style={s.primaryText}>{busy?"處理中…":"建立帳號"}</Text></FeedbackPressable>
    </View>
    <View style={s.card}><Text style={s.section}>分店即時狀態與權限（{sortedStores.length}）</Text>
      {!sortedStores.length ? <Text style={s.empty}>Firebase stores 尚無分店資料。</Text> : sortedStores.map((store) => <View style={s.storeRow} key={store.storeId}>
        <View style={s.storeHeader}><View style={[s.dot,{backgroundColor:store.online?C.green:C.red}]} /><View style={{flex:1}}><Text style={s.storeTitle}>{store.storeName}</Text><Text style={s.muted}>{store.storeId} · 帳號 {store.username} · {store.online?"在線":"離線"} · {store.isOpen?"營業中":"已打烊"}</Text></View></View>
        <View style={s.switchRow}><Text style={s.switchText}>帳號啟用</Text><Switch value={store.isActive} onValueChange={(value)=>void toggleFlag(store,"isActive",value)}/><Text style={s.switchText}>掃碼權限</Text><Switch value={store.enableScan} onValueChange={(value)=>void toggleFlag(store,"enableScan",value)}/></View>
      </View>)}
    </View>
    <View style={s.card}><Text style={s.section}>共用菜單同步</Text>{!menu ? <Text style={s.muted}>正在初始化／讀取分類、商品與客製群組…</Text> : <>
      <Text style={s.muted}>目前 {menu.categories.length} 個分類、{menu.products.length} 項商品、{menu.groups.length} 組客製規格。第一次連線若 menu 為空，會只寫入系統預設分類、商品和客製群組。</Text>
      <View style={s.subcard}><Text style={s.subhead}>新增分類</Text><TextInput style={s.input} value={newCategory} onChangeText={setNewCategory} placeholder="分類名稱"/><FeedbackPressable disabled={!newCategory.trim()||busy} onPress={addCategory} style={[s.button,!newCategory.trim()&&s.disabled]}><Text style={s.buttonText}>新增分類並同步</Text></FeedbackPressable></View>
      <View style={s.subcard}><Text style={s.subhead}>新增商品</Text><TextInput style={s.input} value={newProduct} onChangeText={setNewProduct} placeholder="商品名稱"/><TextInput style={s.input} value={newPrice} onChangeText={setNewPrice} placeholder="價格" keyboardType="decimal-pad"/><TextInput style={s.input} value={newProductCategory} onChangeText={setNewProductCategory} placeholder={`分類 ID 或名稱（預設 ${menu.categories[0]?.name??"無"}）`}/><FeedbackPressable disabled={busy} onPress={addProduct} style={[s.button,s.primary,busy&&s.disabled]}><Text style={s.primaryText}>新增商品並同步</Text></FeedbackPressable></View>
      {menu.products.map((product) => { const draft = drafts[product.id] ?? { name: product.name, price: String(product.price) }; return <View key={product.id} style={s.productRow}>
        <Text style={s.muted}>{menu.categories.find((category)=>category.id===product.categoryId)?.name??"未分類"} · {product.id}</Text>
        <TextInput style={s.input} value={draft.name} onChangeText={(name)=>setDrafts((current)=>({...current,[product.id]:{...draft,name}}))} placeholder="商品名稱"/>
        <TextInput style={s.input} value={draft.price} onChangeText={(price)=>setDrafts((current)=>({...current,[product.id]:{...draft,price}}))} placeholder="價格" keyboardType="decimal-pad"/>
        <View style={s.actions}><FeedbackPressable disabled={busy} onPress={()=>saveProduct(product.id)} style={[s.button,s.primary,busy&&s.disabled]}><Text style={s.primaryText}>儲存修改／價格</Text></FeedbackPressable><FeedbackPressable disabled={busy} onPress={()=>deleteProduct(product.id)} style={[s.button,s.danger,busy&&s.disabled]}><Text style={s.dangerText}>刪除商品</Text></FeedbackPressable></View>
      </View>; })}
    </>}</View>
  </View>;
}
const s=StyleSheet.create({panel:{gap:10},eyebrow:{color:C.orange,fontSize:10,fontWeight:"900",letterSpacing:1.1},title:{color:C.ink,fontSize:19,fontWeight:"900"},copy:{color:C.muted,fontSize:11,lineHeight:17},card:{padding:12,borderWidth:1,borderColor:C.line,borderRadius:12,backgroundColor:"white",gap:9},section:{fontSize:14,color:C.ink,fontWeight:"900"},input:{minHeight:39,borderWidth:1,borderColor:C.line,borderRadius:8,paddingHorizontal:10,color:C.ink,fontSize:13,backgroundColor:"#FFFEFC"},button:{minHeight:36,paddingHorizontal:10,borderWidth:1,borderColor:C.line,borderRadius:8,alignItems:"center",justifyContent:"center",backgroundColor:"white"},primary:{backgroundColor:C.orange,borderColor:C.orange},primaryText:{color:"white",fontWeight:"900",fontSize:11},buttonText:{color:C.ink,fontWeight:"800",fontSize:11},danger:{borderColor:"#E6C4C0",backgroundColor:"#FFF4F2"},dangerText:{color:C.red,fontSize:11,fontWeight:"900"},disabled:{opacity:.5},notice:{color:C.green,fontWeight:"800",fontSize:11},error:{color:C.red,fontWeight:"800",fontSize:11},empty:{color:C.muted,fontSize:11,padding:6},muted:{color:C.muted,fontSize:10,lineHeight:15},storeRow:{borderWidth:1,borderColor:C.line,borderRadius:9,padding:9,gap:6,backgroundColor:"#FFFEFC"},storeHeader:{flexDirection:"row",alignItems:"center",gap:8},dot:{width:10,height:10,borderRadius:6},storeTitle:{color:C.ink,fontSize:12,fontWeight:"900"},switchRow:{flexDirection:"row",alignItems:"center",gap:4,flexWrap:"wrap"},switchText:{fontSize:10,color:C.ink,fontWeight:"800"},subcard:{padding:9,borderWidth:1,borderColor:C.line,borderRadius:9,gap:7,backgroundColor:"#FAF8F4"},subhead:{fontSize:12,fontWeight:"900",color:C.ink},productRow:{padding:9,borderWidth:1,borderColor:C.line,borderRadius:9,gap:6},actions:{flexDirection:"row",flexWrap:"wrap",gap:6}});
