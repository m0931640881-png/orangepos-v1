import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import { useEffect, useMemo, useState } from "react";
import { StyleSheet, Switch, Text, TextInput, View } from "react-native";
import {
  createStoreAccount,
  listenSharedMenu,
  listenStores,
  readSharedMenuForExport,
  seedSharedMenuIfEmpty,
  updateStoreFlags,
  writeSharedMenu,
  type FirebaseSharedMenu,
  type FirebaseStoreRecord,
} from "@/lib/pos/firebase-realtime.web";
import { isValidSharedMenu, MAX_SHARED_MENU_JSON_BYTES, parseSharedMenuJson, projectMenuOnly } from "@/lib/pos/firebase-realtime-model";
import { seedState } from "@/lib/pos/seed";

const seedMenu: FirebaseSharedMenu = {
  categories: seedState.categories,
  products: seedState.products,
  groups: seedState.groups,
};
const C = {
  ink: "#292724",
  muted: "#716B64",
  line: "#E2DED7",
  orange: "#F15A24",
  cream: "#F6F2EB",
  green: "#16753F",
  red: "#A82028",
  dark: "#343434",
  gold: "#8B6500",
};
const idFromName = (name: string) =>
  name.trim().toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48)
  || `category-${Date.now().toString(36)}`;

type MenuLoadState = "loading" | "ready" | "error";
type CategoryDraft = { name: string };
type ProductDraft = { name: string; price: string; categoryId: string };
type PendingMenuWrite = { menu: FirebaseSharedMenu; success: string; force: boolean };

function errorMessage(cause: unknown, fallback: string) {
  return cause instanceof Error && cause.message ? cause.message : fallback;
}

export function FirebaseHqManagement() {
  const [stores, setStores] = useState<FirebaseStoreRecord[]>([]);
  const [menu, setMenu] = useState<FirebaseSharedMenu | null>(null);
  const [menuLoadState, setMenuLoadState] = useState<MenuLoadState>("loading");
  const [menuLoadError, setMenuLoadError] = useState("");
  const [menuRetryVersion, setMenuRetryVersion] = useState(0);
  const [storeId, setStoreId] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [storeName, setStoreName] = useState("");
  const [newCategory, setNewCategory] = useState("");
  const [newProduct, setNewProduct] = useState("");
  const [newPrice, setNewPrice] = useState("");
  const [newProductCategory, setNewProductCategory] = useState("");
  const [categoryDrafts, setCategoryDrafts] = useState<Record<string, CategoryDraft>>({});
  const [productDrafts, setProductDrafts] = useState<Record<string, ProductDraft>>({});
  const [menuImportText, setMenuImportText] = useState("");
  const [pendingMenuWrite, setPendingMenuWrite] = useState<PendingMenuWrite | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    let loadTimerSettled = false;
    const loadTimer = window.setTimeout(() => {
      if (!active || loadTimerSettled) return;
      loadTimerSettled = true;
      setMenuLoadState("error");
      setMenuLoadError("Firebase 共用菜單初始化逾時（15 秒）；請確認網路與資料庫規則後按「重試同步」。");
    }, 15_000);
    const settleLoadTimer = () => {
      if (loadTimerSettled) return;
      loadTimerSettled = true;
      window.clearTimeout(loadTimer);
    };
    setMenuLoadState("loading");
    setMenuLoadError("");
    const stopStores = listenStores(
      (value) => { if (active) setStores(value); },
      (cause) => { if (active) setError(`讀取 Firebase 分店資料失敗：${cause.message}`); },
    );
    const stopMenu = listenSharedMenu(
      (value) => {
        if (!active || !value) return;
        settleLoadTimer();
        setMenu(value);
        setMenuLoadState("ready");
        setMenuLoadError("");
      },
      (cause) => {
        if (!active) return;
        setMenuLoadState("error");
        setMenuLoadError(`Firebase 共用菜單讀取失敗：${cause.message}`);
      },
    );

    // The transaction returns its resulting snapshot so the UI can become ready even if
    // the initial value event is empty or the listener does not emit a second value.
    void seedSharedMenuIfEmpty(seedMenu)
      .then((value) => {
        if (!active) return;
        settleLoadTimer();
        setMenu(value);
        setMenuLoadState("ready");
        setMenuLoadError("");
      })
      .catch((cause: unknown) => {
        if (!active) return;
        settleLoadTimer();
        setMenuLoadState("error");
        setMenuLoadError(`共用菜單初始化／讀取失敗：${errorMessage(cause, "請檢查 Firebase 讀寫規則與網路後重試。")}`);
      });

    return () => {
      active = false;
      settleLoadTimer();
      stopStores();
      stopMenu();
    };
  }, [menuRetryVersion]);

  useEffect(() => {
    if (!menu) return;
    setCategoryDrafts(Object.fromEntries(menu.categories.map((category) => [category.id, { name: category.name }])));
    setProductDrafts(Object.fromEntries(menu.products.map((product) => [product.id, {
      name: product.name,
      price: String(product.price),
      categoryId: product.categoryId,
    }])));
  }, [menu]);

  const sortedStores = useMemo(
    () => [...stores].sort((a, b) => a.storeName.localeCompare(b.storeName, "zh-Hant")),
    [stores],
  );
  const menuReady = menuLoadState === "ready" && !!menu;

  const createAccount = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await createStoreAccount({ storeId, username, password, storeName });
      setStoreId("");
      setUsername("");
      setPassword("");
      setStoreName("");
      setNotice("分店帳號已建立於 Firebase stores 節點。");
    } catch (cause) {
      setError(errorMessage(cause, "建立分店帳號失敗。"));
    } finally {
      setBusy(false);
    }
  };

  const saveMenu = async (next: FirebaseSharedMenu, success: string, options: { force?: boolean } = {}): Promise<boolean> => {
    const force = options.force === true;
    if (!menuReady && !force) {
      setError("共用菜單尚未完成同步；請先重試載入，避免覆蓋未讀取的雲端資料。");
      return false;
    }
    setBusy(true);
    setError("");
    setNotice("");
    let sanitized = next;
    try {
      sanitized = projectMenuOnly(next);
      if (!isValidSharedMenu(sanitized)) throw new Error("菜單資料結構無效，尚未寫入雲端。");
      const saved = await writeSharedMenu(sanitized, { force });
      setMenu(saved);
      setMenuLoadState("ready");
      setMenuLoadError("");
      setPendingMenuWrite(null);
      setNotice(success);
      return true;
    } catch (cause) {
      const message = errorMessage(cause, "請檢查資料庫規則與網路。");
      if (message.includes("其他總店分頁更新")) setPendingMenuWrite(null);
      else setPendingMenuWrite({ menu: sanitized, success, force });
      setError(`菜單寫入 Firebase 失敗：${message}`);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const toggleFlag = async (store: FirebaseStoreRecord, field: "isActive" | "enableScan", value: boolean) => {
    setError("");
    setNotice("");
    try {
      await updateStoreFlags(store.storeId, { [field]: value });
      setNotice(`${store.storeName} 的${field === "isActive" ? "帳號狀態" : "掃碼權限"}已更新。`);
    } catch (cause) {
      setError(errorMessage(cause, "分店設定更新失敗。"));
    }
  };

  const addCategory = () => {
    if (!menu || !newCategory.trim()) return;
    const name = newCategory.trim();
    if (menu.categories.some((category) => category.name.trim().toLocaleLowerCase() === name.toLocaleLowerCase())) {
      setError("已有相同分類名稱，請更換名稱。");
      return;
    }
    const baseId = idFromName(name);
    const id = menu.categories.some((category) => category.id === baseId)
      ? `${baseId}-${Date.now().toString(36)}`
      : baseId;
    setNewCategory("");
    void saveMenu({
      ...menu,
      categories: [...menu.categories, { id, name, color: "#E9C9AF", sort: menu.categories.length }],
    }, "分類已新增並同步至共用菜單。");
  };

  const saveCategory = (categoryId: string) => {
    if (!menu) return;
    const name = categoryDrafts[categoryId]?.name.trim() ?? "";
    if (!name) {
      setError("分類名稱不得空白。");
      return;
    }
    if (menu.categories.some((category) => category.id !== categoryId && category.name.trim().toLocaleLowerCase() === name.toLocaleLowerCase())) {
      setError("已有相同分類名稱，請更換名稱。");
      return;
    }
    void saveMenu({
      ...menu,
      categories: menu.categories.map((category) => category.id === categoryId ? { ...category, name } : category),
    }, "分類名稱已更新並同步至共用菜單。");
  };

  const deleteCategory = (categoryId: string) => {
    if (!menu) return;
    const category = menu.categories.find((item) => item.id === categoryId);
    if (menu.products.some((product) => product.categoryId === categoryId)) {
      setError(`「${category?.name ?? "此分類"}」仍有商品；請先修改商品分類或刪除商品，再刪除此分類。`);
      return;
    }
    const categories = menu.categories.filter((item) => item.id !== categoryId).map((item, index) => ({ ...item, sort: index }));
    void saveMenu({ ...menu, categories }, `分類「${category?.name ?? ""}」已刪除並同步。`);
  };

  const addProduct = () => {
    if (!menu || !newProduct.trim() || !/^\d+(\.\d{1,2})?$/.test(newPrice)) {
      setError("請輸入商品名稱與有效數字價格。");
      return;
    }
    const typedCategory = newProductCategory.trim();
    const category = typedCategory
      ? menu.categories.find((item) => item.id === typedCategory || item.name === typedCategory)
      : menu.categories[0];
    if (!category) {
      setError("找不到指定分類；請輸入分類名稱或 ID，或先新增分類。");
      return;
    }
    const id = `hq-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const products = [...menu.products, {
      id,
      name: newProduct.trim(),
      subtitle: "",
      price: Number(newPrice),
      categoryId: category.id,
      groupIds: [],
      active: true,
    }];
    setNewProduct("");
    setNewPrice("");
    setNewProductCategory("");
    void saveMenu({ ...menu, products }, "商品已新增並同步至共用菜單。");
  };

  const saveProduct = (productId: string) => {
    if (!menu) return;
    const draft = productDrafts[productId];
    if (!draft?.name.trim() || !/^\d+(\.\d{1,2})?$/.test(draft.price)) {
      setError("商品名稱不得空白，價格必須為有效數字。");
      return;
    }
    const category = menu.categories.find((item) => item.id === draft.categoryId || item.name === draft.categoryId.trim());
    if (!category) {
      setError("找不到指定商品分類；請輸入現有分類名稱或 ID。");
      return;
    }
    void saveMenu({
      ...menu,
      products: menu.products.map((product) => product.id === productId
        ? { ...product, name: draft.name.trim(), price: Number(draft.price), categoryId: category.id }
        : product),
    }, "商品名稱、價格與分類已更新並同步。");
  };

  const deleteProduct = (productId: string) => {
    if (!menu) return;
    const removed = menu.products.find((product) => product.id === productId);
    void saveMenu({ ...menu, products: menu.products.filter((product) => product.id !== productId) }, `已刪除 ${removed?.name ?? "商品"} 並同步共用菜單。`);
  };

  const exportMenu = async () => {
    try {
      const currentValue = await readSharedMenuForExport();
      const payload = JSON.stringify(currentValue ?? null, null, 2);
      const url = URL.createObjectURL(new Blob([payload], { type: "application/json;charset=utf-8" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `orangepos-shared-menu-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
      setNotice(isValidSharedMenu(currentValue)
        ? "已匯出目前 Firebase 共用菜單 JSON（分類、商品、價格與客製群組／選項）。"
        : "已匯出 Firebase menu 節點原始 JSON，請先保留備份再進行修復。");
      setError("");
    } catch (cause) {
      setError(`匯出共用菜單失敗：${errorMessage(cause, "瀏覽器無法建立下載檔。")}`);
    }
  };

  const resetToDefaultMenu = async () => {
    if (busy) return;
    const confirmed = window.confirm("確定以橘點 POS 系統內建預設菜單覆蓋 Firebase menu？此操作會取代目前共用菜單並即時同步至分店。建議先匯出 JSON 備份。");
    if (!confirmed) return;
    await saveMenu(seedMenu, "已用系統預設菜單覆蓋 Firebase 共用菜單；菜單編輯器已解鎖並同步至分店。", { force: true });
  };

  const importMenuText = async (contents: string) => {
    if (busy) return;
    setError("");
    setNotice("");
    try {
      const byteLength = new TextEncoder().encode(contents).byteLength;
      if (byteLength > MAX_SHARED_MENU_JSON_BYTES) throw new Error("菜單 JSON 超過 8 MB，請縮小檔案後再匯入。");
      const parsed = parseSharedMenuJson(contents);
      const didSave = await saveMenu(parsed, `已驗證並覆蓋 Firebase 共用菜單：${parsed.categories.length} 個分類、${parsed.products.length} 項商品、${parsed.groups.length} 組客製規格。分店將透過即時監聽同步。`, { force: true });
      if (didSave) setMenuImportText("");
    } catch (cause) {
      setError(`菜單 JSON 匯入失敗：${errorMessage(cause, "請確認檔案內容符合橘點 POS 共用菜單格式。")}`);
    }
  };

  const chooseMenuFile = () => {
    const picker = document.createElement("input");
    picker.type = "file";
    picker.accept = ".json,application/json";
    picker.onchange = () => {
      const file = picker.files?.[0];
      if (!file) return;
      if (file.size > MAX_SHARED_MENU_JSON_BYTES) {
        setError("菜單 JSON 超過 8 MB，請縮小檔案後再匯入。");
        return;
      }
      void file.text()
        .then((contents) => importMenuText(contents))
        .catch((cause: unknown) => setError(`讀取菜單 JSON 檔案失敗：${errorMessage(cause, "無法讀取此檔案。")}`));
    };
    picker.click();
  };

  const retryMenuLoad = () => {
    setMenuLoadState("loading");
    setMenuLoadError("");
    setMenuRetryVersion((version) => version + 1);
  };

  return (
    <View style={s.panel}>
      <Text style={s.eyebrow}>FIREBASE REALTIME DATABASE</Text>
      <Text style={s.title}>總店即時分店與共用菜單管理</Text>
      <Text style={s.copy}>
        帳號、設備狀態與掃碼權限儲存在 stores；共用菜單只同步分類、商品與客製群組。員工薪資／打卡、訂單明細及營業額仍留在分店本機。
        依目前無 Firebase Authentication 的設計，分店密碼會以明文保存在資料庫；請留意 Realtime Database 規則。
      </Text>

      {!!notice && <Text accessibilityLiveRegion="polite" style={s.notice}>{notice}</Text>}
      {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
      {pendingMenuWrite && <FeedbackPressable disabled={busy} onPress={() => void saveMenu(pendingMenuWrite.menu, pendingMenuWrite.success, { force: pendingMenuWrite.force })} style={[s.button, s.secondary, busy && s.disabled]}>
        <Text style={s.secondaryText}>重試上次菜單寫入</Text>
      </FeedbackPressable>}

      <View style={s.card}>
        <Text style={s.section}>新增 Firebase 分店帳號</Text>
        <TextInput style={s.input} value={storeId} onChangeText={setStoreId} placeholder="分店 ID，例如 op-a-001" autoCapitalize="none" />
        <TextInput style={s.input} value={username} onChangeText={setUsername} placeholder="登入帳號" autoCapitalize="none" />
        <TextInput style={s.input} value={password} onChangeText={setPassword} placeholder="登入密碼（至少 4 位）" secureTextEntry autoCapitalize="none" />
        <TextInput style={s.input} value={storeName} onChangeText={setStoreName} placeholder="分店名稱" />
        <FeedbackPressable disabled={busy} onPress={() => void createAccount()} style={[s.button, s.primary, busy && s.disabled]}>
          <Text style={s.primaryText}>{busy ? "處理中…" : "建立帳號"}</Text>
        </FeedbackPressable>
      </View>

      <View style={s.card}>
        <Text style={s.section}>分店即時狀態與權限（{sortedStores.length}）</Text>
        {!sortedStores.length ? <Text style={s.empty}>Firebase stores 尚無分店資料。</Text> : sortedStores.map((store) => (
          <View style={s.storeRow} key={store.storeId}>
            <View style={s.storeHead}>
              <View style={s.storeIdentity}>
                <Text style={s.storeTitle}>{store.storeName}</Text>
                <Text style={s.storeMeta}>{store.storeId} · 登入帳號 {store.username}</Text>
              </View>
              <View style={s.badgeStack}>
                <View style={[s.statusBadge, store.online ? s.onlineBadge : s.offlineBadge]}>
                  <View style={s.badgeDot} />
                  <Text style={s.badgeText}>{store.online ? "設備在線" : "設備離線"}</Text>
                </View>
                <View style={[s.statusBadge, store.isOpen ? s.openBadge : s.closedBadge]}>
                  <View style={s.badgeDot} />
                  <Text style={s.badgeText}>{store.isOpen ? "營業中" : "已打烊"}</Text>
                </View>
              </View>
            </View>
            <View style={s.switchRow}>
              <Text style={s.switchText}>帳號啟用</Text>
              <Switch value={store.isActive} onValueChange={(value) => void toggleFlag(store, "isActive", value)} />
              <Text style={s.switchText}>掃碼權限</Text>
              <Switch value={store.enableScan} onValueChange={(value) => void toggleFlag(store, "enableScan", value)} />
            </View>
          </View>
        ))}
      </View>

      <View style={s.card}>
        <View style={s.menuHeading}>
          <Text style={s.section}>共用菜單同步</Text>
          <View style={s.actionRow}>
            <FeedbackPressable onPress={() => void exportMenu()} style={[s.button, s.secondary]}>
              <Text style={s.secondaryText}>匯出菜單 JSON</Text>
            </FeedbackPressable>
            <FeedbackPressable onPress={chooseMenuFile} style={[s.button, s.primary]}>
              <Text style={s.primaryText}>匯入菜單 JSON</Text>
            </FeedbackPressable>
            <FeedbackPressable disabled={busy || menuLoadState === "loading"} onPress={retryMenuLoad} style={[s.button, (busy || menuLoadState === "loading") && s.disabled]}>
              <Text style={s.buttonText}>{menuLoadState === "loading" ? "讀取中…" : "重試同步"}</Text>
            </FeedbackPressable>
          </View>
        </View>
        <View style={[s.loadBadge, menuLoadState === "ready" ? s.loadReady : menuLoadState === "error" ? s.loadError : s.loadPending]}>
          <View style={[s.loadDot, menuLoadState === "ready" ? s.loadDotReady : menuLoadState === "error" ? s.loadDotError : s.loadDotPending]} />
          <Text style={s.loadText}>
            {menuLoadState === "ready" ? "Firebase 菜單已同步" : menuLoadState === "error" ? "菜單同步發生錯誤" : "正在連線並確認雲端菜單…"}
          </Text>
        </View>
        {menuLoadState === "loading" && <Text style={s.muted}>若 Firebase 尚無有效菜單，系統正以交易寫入預設分類、商品與客製群組；完成後畫面會自動進入可管理狀態。</Text>}
        {!!menuLoadError && <View style={s.subcard}>
          <Text accessibilityRole="alert" style={s.error}>{menuLoadError}</Text>
          <FeedbackPressable disabled={busy} onPress={() => void resetToDefaultMenu()} style={[s.button, s.primary, busy && s.disabled]}>
            <Text style={s.primaryText}>一鍵寫入系統預設菜單</Text>
          </FeedbackPressable>
        </View>}
        {!menu && menuLoadState === "error" && <View style={s.subcard}>
          <Text style={s.subhead}>可貼上有效菜單 JSON 修復雲端格式</Text>
          <TextInput style={s.textArea} value={menuImportText} onChangeText={setMenuImportText} placeholder="貼上已驗證的共用菜單 JSON" multiline autoCapitalize="none" autoCorrect={false} textAlignVertical="top" />
          <FeedbackPressable disabled={busy || !menuImportText.trim()} onPress={() => void importMenuText(menuImportText)} style={[s.button, s.primary, (busy || !menuImportText.trim()) && s.disabled]}>
            <Text style={s.primaryText}>驗證 JSON 並覆蓋修復雲端菜單</Text>
          </FeedbackPressable>
        </View>}
        {menu ? <>
          <Text style={s.muted}>目前 {menu.categories.length} 個分類、{menu.products.length} 項商品、{menu.groups.length} 組客製規格。匯入只會寫入分類、商品及客製群組白名單，不會上傳訂單、營業額或員工資料。</Text>
          <FeedbackPressable disabled={busy} onPress={() => void resetToDefaultMenu()} style={[s.button, s.primary, busy && s.disabled]}>
            <Text style={s.primaryText}>一鍵寫入系統預設菜單</Text>
          </FeedbackPressable>
          {menuLoadState === "error" && <Text style={s.warning}>目前顯示最後一次成功讀取的菜單快照；分類與商品編輯會停用。JSON 匯入與預設菜單重置是明確覆蓋操作，建議先匯出備份。</Text>}
          <Text style={s.subhead}>貼上 JSON 內容匯入（驗證後會覆蓋雲端菜單）</Text>
          <TextInput
            style={s.textArea}
            value={menuImportText}
            onChangeText={setMenuImportText}
            placeholder={'貼上「匯出菜單 JSON」檔案中的內容，或含 menu 欄位的 JSON'}
            multiline
            autoCapitalize="none"
            autoCorrect={false}
            textAlignVertical="top"
          />
          <FeedbackPressable disabled={busy || menuLoadState === "loading" || !menuImportText.trim()} onPress={() => void importMenuText(menuImportText)} style={[s.button, s.primary, (busy || menuLoadState === "loading" || !menuImportText.trim()) && s.disabled]}>
            <Text style={s.primaryText}>{busy ? "處理中…" : "驗證並覆蓋匯入至 Firebase"}</Text>
          </FeedbackPressable>

          <View style={s.subcard}>
            <Text style={s.subhead}>分類管理（新增／修改／刪除）</Text>
            <TextInput style={s.input} value={newCategory} onChangeText={setNewCategory} placeholder="輸入新分類名稱" />
            <FeedbackPressable disabled={!menuReady || !newCategory.trim() || busy} onPress={addCategory} style={[s.button, s.secondary, (!menuReady || !newCategory.trim() || busy) && s.disabled]}>
              <Text style={s.secondaryText}>新增分類並同步</Text>
            </FeedbackPressable>
            {menu.categories.map((category) => (
              <View style={s.categoryRow} key={category.id}>
                <Text style={s.meta}>{category.id} · 排序 {category.sort}</Text>
                <TextInput
                  style={s.input}
                  value={categoryDrafts[category.id]?.name ?? category.name}
                  onChangeText={(name) => setCategoryDrafts((current) => ({ ...current, [category.id]: { name } }))}
                  placeholder="分類名稱"
                />
                <View style={s.actionRow}>
                  <FeedbackPressable disabled={!menuReady || busy} onPress={() => saveCategory(category.id)} style={[s.button, s.primary, (!menuReady || busy) && s.disabled]}>
                    <Text style={s.primaryText}>儲存分類修改</Text>
                  </FeedbackPressable>
                  <FeedbackPressable disabled={!menuReady || busy} onPress={() => deleteCategory(category.id)} style={[s.button, s.danger, (!menuReady || busy) && s.disabled]}>
                    <Text style={s.dangerText}>刪除分類</Text>
                  </FeedbackPressable>
                </View>
              </View>
            ))}
          </View>

          <View style={s.subcard}>
            <Text style={s.subhead}>新增商品</Text>
            <TextInput style={s.input} value={newProduct} onChangeText={setNewProduct} placeholder="商品名稱" />
            <TextInput style={s.input} value={newPrice} onChangeText={setNewPrice} placeholder="價格" keyboardType="decimal-pad" />
            <TextInput style={s.input} value={newProductCategory} onChangeText={setNewProductCategory} placeholder={`分類 ID 或名稱（留空使用 ${menu.categories[0]?.name ?? "無"}）`} />
            <FeedbackPressable disabled={!menuReady || busy} onPress={addProduct} style={[s.button, s.primary, (!menuReady || busy) && s.disabled]}>
              <Text style={s.primaryText}>新增商品並同步</Text>
            </FeedbackPressable>
          </View>

          <Text style={s.subhead}>商品管理（修改分類／名稱／價格、刪除）</Text>
          {menu.products.map((product) => {
            const draft = productDrafts[product.id] ?? { name: product.name, price: String(product.price), categoryId: product.categoryId };
            const categoryName = menu.categories.find((category) => category.id === product.categoryId)?.name ?? "未分類";
            return (
              <View key={product.id} style={s.productRow}>
                <Text style={s.meta}>{categoryName} · {product.id}</Text>
                <TextInput
                  style={s.input}
                  value={draft.name}
                  onChangeText={(name) => setProductDrafts((current) => ({ ...current, [product.id]: { ...draft, name } }))}
                  placeholder="商品名稱"
                />
                <TextInput
                  style={s.input}
                  value={draft.price}
                  onChangeText={(price) => setProductDrafts((current) => ({ ...current, [product.id]: { ...draft, price } }))}
                  placeholder="價格"
                  keyboardType="decimal-pad"
                />
                <TextInput
                  style={s.input}
                  value={draft.categoryId}
                  onChangeText={(categoryId) => setProductDrafts((current) => ({ ...current, [product.id]: { ...draft, categoryId } }))}
                  placeholder="分類 ID 或名稱"
                />
                <View style={s.actionRow}>
                  <FeedbackPressable disabled={!menuReady || busy} onPress={() => saveProduct(product.id)} style={[s.button, s.primary, (!menuReady || busy) && s.disabled]}>
                    <Text style={s.primaryText}>儲存商品修改</Text>
                  </FeedbackPressable>
                  <FeedbackPressable disabled={!menuReady || busy} onPress={() => deleteProduct(product.id)} style={[s.button, s.danger, (!menuReady || busy) && s.disabled]}>
                    <Text style={s.dangerText}>刪除商品</Text>
                  </FeedbackPressable>
                </View>
              </View>
            );
          })}
        </> : menuLoadState === "error" ? <Text style={s.warning}>無法讀取雲端菜單，因此未顯示編輯欄位；可按「重試同步」。</Text> : null}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  panel: { gap: 10 },
  eyebrow: { color: C.orange, fontSize: 10, fontWeight: "900", letterSpacing: 1.1 },
  title: { color: C.ink, fontSize: 19, fontWeight: "900" },
  copy: { color: C.muted, fontSize: 11, lineHeight: 17 },
  card: { padding: 12, borderWidth: 1, borderColor: C.line, borderRadius: 12, backgroundColor: "white", gap: 9 },
  section: { fontSize: 14, color: C.ink, fontWeight: "900" },
  input: { minHeight: 39, borderWidth: 1, borderColor: C.line, borderRadius: 8, paddingHorizontal: 10, color: C.ink, fontSize: 13, backgroundColor: "#FFFEFC" },
  textArea: { minHeight: 130, maxHeight: 260, borderWidth: 1, borderColor: C.line, borderRadius: 8, padding: 10, color: C.ink, fontSize: 12, backgroundColor: "#FFFEFC", textAlignVertical: "top" },
  button: { minHeight: 38, paddingHorizontal: 10, borderWidth: 1, borderColor: C.line, borderRadius: 8, alignItems: "center", justifyContent: "center", backgroundColor: "white" },
  primary: { backgroundColor: C.orange, borderColor: C.orange },
  secondary: { backgroundColor: "#FFF1E9", borderColor: "#E8AF92" },
  primaryText: { color: "white", fontWeight: "900", fontSize: 11 },
  secondaryText: { color: "#8E3818", fontWeight: "900", fontSize: 11 },
  buttonText: { color: C.ink, fontWeight: "800", fontSize: 11 },
  danger: { borderColor: "#E6C4C0", backgroundColor: "#FFF4F2" },
  dangerText: { color: C.red, fontSize: 11, fontWeight: "900" },
  disabled: { opacity: 0.5 },
  notice: { color: C.green, fontWeight: "800", fontSize: 11, lineHeight: 16 },
  error: { color: C.red, fontWeight: "800", fontSize: 11, lineHeight: 16 },
  warning: { color: "#7C5B2A", fontSize: 11, lineHeight: 17 },
  empty: { color: C.muted, fontSize: 11, padding: 6 },
  muted: { color: C.muted, fontSize: 10, lineHeight: 15 },
  meta: { color: C.muted, fontSize: 10, lineHeight: 15 },
  storeRow: { borderWidth: 1, borderColor: C.line, borderRadius: 10, padding: 10, gap: 9, backgroundColor: "#FFFEFC" },
  storeHead: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", flexWrap: "wrap", gap: 10 },
  storeIdentity: { flex: 1, minWidth: 145, gap: 2 },
  storeTitle: { color: C.ink, fontSize: 15, fontWeight: "900" },
  storeMeta: { color: C.muted, fontSize: 10, lineHeight: 15 },
  badgeStack: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: 6 },
  statusBadge: { minHeight: 34, borderRadius: 18, paddingHorizontal: 10, flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1 },
  onlineBadge: { backgroundColor: "#168044", borderColor: "#0E6D36" },
  offlineBadge: { backgroundColor: "#B62B32", borderColor: "#962027" },
  openBadge: { backgroundColor: "#B54708", borderColor: "#7A2E0E" },
  closedBadge: { backgroundColor: C.dark, borderColor: "#222222" },
  badgeDot: { width: 9, height: 9, borderRadius: 6, backgroundColor: "white", borderWidth: 1, borderColor: "rgba(255,255,255,0.65)" },
  badgeText: { color: "white", fontSize: 12, fontWeight: "900" },
  switchRow: { flexDirection: "row", alignItems: "center", gap: 5, flexWrap: "wrap" },
  switchText: { fontSize: 11, color: C.ink, fontWeight: "800" },
  menuHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 },
  loadBadge: { minHeight: 33, borderRadius: 9, paddingHorizontal: 10, flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1 },
  loadReady: { backgroundColor: "#E7F5EC", borderColor: "#9FCBAE" },
  loadError: { backgroundColor: "#FFF0EF", borderColor: "#E3AAA7" },
  loadPending: { backgroundColor: "#FFF4DD", borderColor: "#E6CA8D" },
  loadDot: { width: 10, height: 10, borderRadius: 6 },
  loadDotReady: { backgroundColor: C.green },
  loadDotError: { backgroundColor: C.red },
  loadDotPending: { backgroundColor: C.gold },
  loadText: { color: C.ink, fontSize: 11, fontWeight: "900" },
  actionRow: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  subcard: { padding: 10, borderWidth: 1, borderColor: C.line, borderRadius: 9, gap: 8, backgroundColor: "#FAF8F4" },
  subhead: { fontSize: 12, fontWeight: "900", color: C.ink },
  categoryRow: { padding: 9, borderWidth: 1, borderColor: C.line, borderRadius: 9, gap: 6, backgroundColor: "white" },
  productRow: { padding: 9, borderWidth: 1, borderColor: C.line, borderRadius: 9, gap: 6, backgroundColor: "#FFFEFC" },
});
