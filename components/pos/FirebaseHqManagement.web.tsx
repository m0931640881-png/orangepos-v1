import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import { useEffect, useMemo, useState } from "react";
import { StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { buildSharedMenuWorkbook, parseSharedMenuWorkbook } from "@/lib/pos/shared-menu-spreadsheet";
import {
  createStoreAccount,
  listenStores,
  removeStoreDevice,
  deleteStoreAccount,
  resetStoreDeviceBinding,
  readStoreMenuForExport,
  writeStoreMenu,
  updateStoreAuthorization,
  updateStoreDeviceName,
  updateStoreFlags,
  type FirebaseStoreRecord,
} from "@/lib/pos/firebase-realtime.web";
import { withTimeout } from "@/lib/pos/timeout";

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

function errorMessage(cause: unknown, fallback: string) {
  return cause instanceof Error && cause.message ? cause.message : fallback;
}

export function FirebaseHqManagement() {
  const [stores, setStores] = useState<FirebaseStoreRecord[]>([]);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [storeName, setStoreName] = useState("");
  const [maxDevices, setMaxDevices] = useState("1");
  const [licenseDrafts, setLicenseDrafts] = useState<Record<string, { maxDevices: string }>>({});
  const [menuActionStoreId, setMenuActionStoreId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [resettingStoreId, setResettingStoreId] = useState("");
  const [savingAuthorizationStoreId, setSavingAuthorizationStoreId] = useState("");
  const [deletingStoreId, setDeletingStoreId] = useState("");
  const [deviceNameDrafts, setDeviceNameDrafts] = useState<Record<string, string>>({});

  useEffect(() => listenStores(
    (value) => setStores(value),
    (cause) => setError(`讀取 Firebase 分店資料失敗：${cause.message}`),
  ), []);

  const sortedStores = useMemo(
    () => [...stores].sort((a, b) => a.storeName.localeCompare(b.storeName, "zh-Hant")),
    [stores],
  );
  const createAccount = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await withTimeout(createStoreAccount({ username, password, storeName, maxDevices: Number(maxDevices) }), 5000, "建立分店 Firebase 帳號");
      setUsername("");
      setPassword("");
      setStoreName("");
      setMaxDevices("1");
      setNotice("分店帳號已建立於 Firebase stores 節點。");
    } catch (cause) {
      setError(errorMessage(cause, "建立分店帳號失敗。"));
    } finally {
      setBusy(false);
    }
  };

  const saveAuthorization = async (store: FirebaseStoreRecord) => {
    const draft = licenseDrafts[store.storeId] ?? { maxDevices: String(store.maxDevices) };
    setSavingAuthorizationStoreId(store.storeId);
    setError("");
    setNotice("");
    try {
      await withTimeout(updateStoreAuthorization(store.storeId, Number(draft.maxDevices)), 5000, "儲存分店綁定台數");
      setNotice(`${store.storeName} 的綁定台數上限已更新。`);
    } catch (cause) {
      setError(errorMessage(cause, "更新分店授權失敗。"));
    } finally {
      setSavingAuthorizationStoreId("");
    }
  };

  const copyStoreCredentials = async (store: FirebaseStoreRecord) => {
    const credentials = [
      `商家 ID：${store.storeId}`,
      `商家名稱：${store.storeName}`,
      `登入帳號：${store.username}`,
      `登入密碼：${store.password}`,
    ].join("\n");
    try {
      if (!navigator.clipboard?.writeText) throw new Error("clipboard unavailable");
      await navigator.clipboard.writeText(credentials);
      setError("");
      setNotice(`「${store.storeName}」的商家帳密已複製。`);
    } catch {
      setError("無法複製帳密；請在商家資料區手動選取並複製。");
    }
  };

  const deleteAccount = async (store: FirebaseStoreRecord) => {
    const confirmed = window.confirm(`確定要永久刪除『${store.storeName}』嗎？刪除後前台將立即強制登出且無法復原。`);
    if (!confirmed) return;
    setDeletingStoreId(store.storeId);
    setError("");
    setNotice("");
    try {
      await withTimeout(deleteStoreAccount(store.storeId), 5000, "刪除 Firebase 商家帳號與菜單");
      setLicenseDrafts((current) => { const next = { ...current }; delete next[store.storeId]; return next; });
      setNotice(`已永久刪除「${store.storeName}」帳號與分店菜單，前台會因帳號節點移除而立即登出。`);
    } catch (cause) {
      setError(errorMessage(cause, "刪除商家帳號失敗。"));
    } finally {
      setDeletingStoreId("");
    }
  };

  const toggleFlag = async (store: FirebaseStoreRecord, field: "isActive" | "enableScan", value: boolean) => {
    setError("");
    setNotice("");
    try {
      await withTimeout(updateStoreFlags(store.storeId, { [field]: value }), 5000, "更新分店 Firebase 權限");
      setNotice(`${store.storeName} 的${field === "isActive" ? "帳號狀態" : "掃碼權限"}已更新。`);
    } catch (cause) {
      setError(errorMessage(cause, "分店設定更新失敗。"));
    }
  };

  const resetDeviceBinding = async (store: FirebaseStoreRecord) => {
    if (!window.confirm(`確定解除「${store.storeName}」的裝置綁定？目前裝置將在下次連線檢查時登出，該帳號可由其他裝置重新綁定。`)) return;
    setResettingStoreId(store.storeId);
    setError("");
    setNotice("");
    try {
      await withTimeout(resetStoreDeviceBinding(store.storeId), 5000, "重置分店裝置授權");
      setNotice(`${store.storeName} 的裝置綁定已解除。`);
    } catch (cause) {
      setError(errorMessage(cause, "解除裝置綁定失敗。"));
    } finally {
      setResettingStoreId("");
    }
  };

  const formatBindingTime = (timestamp?: number) => timestamp
    ? new Date(timestamp).toLocaleString("zh-TW", { dateStyle: "short", timeStyle: "short" })
    : "—";

  const saveDeviceName = async (store: FirebaseStoreRecord, deviceId: string, currentName: string) => {
    const name = deviceNameDrafts[`${store.storeId}:${deviceId}`] ?? currentName;
    try {
      await withTimeout(updateStoreDeviceName(store.storeId, deviceId, name), 5000, "更新裝置備註名稱");
      setNotice(`${store.storeName} 的裝置備註已更新。`);
      setError("");
    } catch (cause) {
      setError(errorMessage(cause, "更新裝置備註失敗。"));
    }
  };

  const kickStoreDevice = async (store: FirebaseStoreRecord, deviceId: string, deviceName: string) => {
    if (!window.confirm(`確定踢除「${deviceName}」？該設備下次收到 Firebase 狀態更新時會被登出。`)) return;
    setResettingStoreId(store.storeId);
    try {
      await withTimeout(removeStoreDevice(store.storeId, deviceId), 5000, "踢除分店設備");
      setNotice(`${store.storeName} 的設備「${deviceName}」已解除綁定。`);
      setError("");
    } catch (cause) {
      setError(errorMessage(cause, "踢除設備失敗。"));
    } finally {
      setResettingStoreId("");
    }
  };

  const downloadWorkbook = (bytes: Uint8Array, filename: string) => {
    const buffer = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(buffer).set(bytes);
    const url = URL.createObjectURL(new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
  };

  const exportStoreMenu = async (store: FirebaseStoreRecord) => {
    setMenuActionStoreId(store.storeId);
    setError("");
    setNotice("");
    try {
      const menu = await withTimeout(readStoreMenuForExport(store.storeId), 5000, "讀取分店菜單匯出");
      if (!menu) throw new Error("此分店尚未有有效菜單，請先匯入 Excel 菜單。");
      const bytes = buildSharedMenuWorkbook(menu);
      downloadWorkbook(bytes, `orangepos-${store.storeId}-menu-${new Date().toISOString().slice(0, 10)}.xlsx`);
      setNotice(`已匯出「${store.storeName}」的分店菜單 Excel。`);
    } catch (cause) {
      setError(`匯出「${store.storeName}」菜單失敗：${errorMessage(cause, "請稍後重試。")}`);
    } finally {
      setMenuActionStoreId("");
    }
  };

  const importStoreMenu = (store: FirebaseStoreRecord) => {
    const picker = document.createElement("input");
    picker.type = "file";
    picker.accept = ".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel";
    picker.onchange = () => {
      const file = picker.files?.[0];
      if (!file) return;
      if (file.size > 32 * 1024 * 1024) {
        setError("Excel 菜單超過 32 MB，請縮小檔案後再匯入。");
        return;
      }
      setMenuActionStoreId(store.storeId);
      setError("");
      setNotice("");
      void (async () => {
        try {
          const current = await withTimeout(readStoreMenuForExport(store.storeId), 5000, "讀取分店目前菜單");
          const buffer = await withTimeout(file.arrayBuffer(), 5000, "讀取 Excel 檔案");
          // Keep the established workbook column names and parser rules unchanged.
          const parsed = parseSharedMenuWorkbook(new Uint8Array(buffer), current ?? undefined);
          if (!parsed.categories.length || !parsed.products.length) throw new Error("Excel 菜單需至少有一個分類與一項商品。");
          const saved = await withTimeout(writeStoreMenu(store.storeId, parsed), 5000, "覆蓋 Firebase 分店菜單");
          setNotice(`已匯入「${store.storeName}」菜單：${saved.categories.length} 個分類、${saved.products.length} 項商品、${saved.groups.length} 組客製規格；僅更新此分店。`);
        } catch (cause) {
          setError(`匯入「${store.storeName}」菜單失敗：${errorMessage(cause, "請確認工作表格式及必填欄位。")}`);
        } finally {
          setMenuActionStoreId("");
        }
      })();
    };
    picker.click();
  };

  const downloadStoreMenuTemplate = (store: FirebaseStoreRecord) => {
    const bytes = buildSharedMenuWorkbook({ categories: [], products: [], groups: [] });
    downloadWorkbook(bytes, `orangepos-${store.storeId}-menu-template.xlsx`);
    setNotice(`已下載「${store.storeName}」專用 Excel 範本；請保留既有工作表名稱與欄位標題。`);
  };

  return (
    <View style={s.panel}>
      <Text style={s.eyebrow}>FIREBASE REALTIME DATABASE</Text>
      <Text style={s.title}>總店即時分店與菜單管理</Text>
      <Text style={s.copy}>
        帳號、設備狀態與掃碼權限儲存在 stores；各分店 Excel 菜單獨立儲存在 store_menus/{"{storeId}"}，不影響其他分店。員工薪資／打卡、訂單明細及營業額仍留在分店本機。
        依目前無 Firebase Authentication 的設計，分店密碼會以明文保存在資料庫；請留意 Realtime Database 規則。
      </Text>

      {!!notice && <Text accessibilityLiveRegion="polite" style={s.notice}>{notice}</Text>}
      {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
      <View style={s.card}>
        <Text style={s.section}>新增 Firebase 分店帳號</Text>
        <TextInput style={s.input} value={storeName} onChangeText={setStoreName} placeholder="分店名稱" />
        <TextInput style={s.input} value={username} onChangeText={setUsername} placeholder="登入帳號" autoCapitalize="none" />
        <TextInput style={s.input} value={password} onChangeText={setPassword} placeholder="登入密碼（至少 4 位）" secureTextEntry autoCapitalize="none" />
        <TextInput style={s.input} value={maxDevices} onChangeText={setMaxDevices} placeholder="允許台數上限（預設 1）" keyboardType="number-pad" />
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
                <Text style={s.storeMeta}>商家資料與即時狀態</Text>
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
            <View style={s.merchantInfo}>
              <View style={s.merchantInfoHead}>
                <Text style={s.merchantInfoTitle}>商家資料</Text>
                <FeedbackPressable onPress={() => void copyStoreCredentials(store)} style={[s.button, s.copyButton]}>
                  <Text style={s.copyButtonText}>複製帳密</Text>
                </FeedbackPressable>
              </View>
              <View style={s.merchantInfoRow}><Text style={s.merchantInfoLabel}>商家 ID</Text><Text selectable style={s.merchantInfoValue}>{store.storeId}</Text></View>
              <View style={s.merchantInfoRow}><Text style={s.merchantInfoLabel}>商家名稱</Text><Text selectable style={s.merchantInfoValue}>{store.storeName}</Text></View>
              <View style={s.merchantInfoRow}><Text style={s.merchantInfoLabel}>登入帳號</Text><Text selectable style={s.merchantInfoValue}>{store.username}</Text></View>
              <View style={s.merchantInfoRow}><Text style={s.merchantInfoLabel}>登入密碼</Text><Text selectable style={s.merchantInfoPassword}>{store.password || "（未設定）"}</Text></View>
            </View>
            <View style={s.switchRow}>
              <Text style={s.switchText}>帳號啟用</Text>
              <Switch value={store.isActive} onValueChange={(value) => void toggleFlag(store, "isActive", value)} />
              <Text style={s.switchText}>掃碼權限</Text>
              <Switch value={store.enableScan} onValueChange={(value) => void toggleFlag(store, "enableScan", value)} />
            </View>
            <View style={s.subcard}>
              <Text style={s.deviceBindingText}>已綁定 {store.boundDevices.length} / {store.maxDevices} 台</Text>
              <TextInput style={s.input} value={licenseDrafts[store.storeId]?.maxDevices ?? String(store.maxDevices)} onChangeText={(value) => setLicenseDrafts((current) => ({ ...current, [store.storeId]: { maxDevices: value } }))} placeholder="允許設備台數" keyboardType="number-pad" />
              <FeedbackPressable disabled={savingAuthorizationStoreId === store.storeId} onPress={() => void saveAuthorization(store)} style={[s.button, s.secondary, savingAuthorizationStoreId === store.storeId && s.disabled]}>
                <Text style={s.secondaryText}>{savingAuthorizationStoreId === store.storeId ? "儲存中…" : "儲存綁定台數"}</Text>
              </FeedbackPressable>
            </View>
            <View style={s.deviceBindingRow}>
              <Text style={s.deviceBindingText}>{store.boundDevices.length ? `已綁定 ${store.boundDevices.length} 台設備` : "尚未綁定裝置"}</Text>
              <FeedbackPressable disabled={!store.boundDevices.length || resettingStoreId === store.storeId || deletingStoreId === store.storeId} onPress={() => void resetDeviceBinding(store)} style={[s.button, s.danger, (!store.boundDevices.length || resettingStoreId === store.storeId || deletingStoreId === store.storeId) && s.disabled]}>
                <Text style={s.dangerText}>{resettingStoreId === store.storeId ? "解除中…" : "重置／解除裝置綁定"}</Text>
              </FeedbackPressable>
              <FeedbackPressable disabled={deletingStoreId === store.storeId} onPress={() => void deleteAccount(store)} style={[s.button, s.deleteAccountButton, deletingStoreId === store.storeId && s.disabled]}>
                <Text style={s.deleteAccountText}>{deletingStoreId === store.storeId ? "刪除中…" : "刪除帳號"}</Text>
              </FeedbackPressable>
            </View>
            <View style={s.actionRow}>
              <FeedbackPressable disabled={menuActionStoreId === store.storeId} onPress={() => importStoreMenu(store)} style={[s.button, s.primary, menuActionStoreId === store.storeId && s.disabled]}>
                <Text style={s.primaryText}>{menuActionStoreId === store.storeId ? "處理中…" : "匯入分店菜單 (.xlsx)"}</Text>
              </FeedbackPressable>
              <FeedbackPressable disabled={menuActionStoreId === store.storeId} onPress={() => void exportStoreMenu(store)} style={[s.button, s.secondary, menuActionStoreId === store.storeId && s.disabled]}>
                <Text style={s.secondaryText}>匯出分店菜單 (.xlsx)</Text>
              </FeedbackPressable>
              <FeedbackPressable onPress={() => downloadStoreMenuTemplate(store)} style={[s.button, s.secondary]}>
                <Text style={s.secondaryText}>下載 Excel 範本</Text>
              </FeedbackPressable>
            </View>
            {store.boundDevices.map((device) => {
              const draftKey = `${store.storeId}:${device.deviceId}`;
              return <View key={device.deviceId} style={s.deviceItem}>
                <Text style={s.meta}>ID：{device.deviceId} · 綁定：{formatBindingTime(device.boundAt)}</Text>
                <TextInput style={s.input} value={deviceNameDrafts[draftKey] ?? device.deviceName} onChangeText={(value) => setDeviceNameDrafts((current) => ({ ...current, [draftKey]: value }))} placeholder="裝置備註名稱" />
                <View style={s.actionRow}>
                  <FeedbackPressable onPress={() => void saveDeviceName(store, device.deviceId, device.deviceName)} style={[s.button, s.secondary]}><Text style={s.secondaryText}>儲存裝置名稱</Text></FeedbackPressable>
                  <FeedbackPressable disabled={resettingStoreId === store.storeId} onPress={() => void kickStoreDevice(store, device.deviceId, device.deviceName)} style={[s.button, s.danger, resettingStoreId === store.storeId && s.disabled]}><Text style={s.dangerText}>踢除解綁</Text></FeedbackPressable>
                </View>
              </View>;
            })}
          </View>
        ))}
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
  deleteAccountButton: { backgroundColor: "#B42318", borderColor: "#941D16" },
  deleteAccountText: { color: "white", fontSize: 11, fontWeight: "900" },
  merchantInfo: { padding: 10, gap: 6, borderRadius: 9, borderWidth: 1, borderColor: "#E8C9B8", backgroundColor: "#FFF9F5" },
  merchantInfoHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, paddingBottom: 2 },
  merchantInfoTitle: { color: C.ink, fontSize: 12, fontWeight: "900" },
  merchantInfoRow: { flexDirection: "row", alignItems: "flex-start", gap: 8, flexWrap: "wrap" },
  merchantInfoLabel: { minWidth: 68, color: C.muted, fontSize: 11, fontWeight: "800" },
  merchantInfoValue: { flex: 1, color: C.ink, fontSize: 11, fontWeight: "700" },
  merchantInfoPassword: { flex: 1, color: "#8F1D16", fontSize: 12, fontWeight: "900" },
  copyButton: { minHeight: 30, borderColor: "#E8AF92", backgroundColor: "#FFF1E9" },
  copyButtonText: { color: "#8E3818", fontSize: 10, fontWeight: "900" },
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
  deviceBindingRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8, paddingTop: 3, borderTopWidth: 1, borderColor: "#EFEAE3" },
  deviceBindingText: { color: C.muted, fontSize: 11, fontWeight: "700" },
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
  deviceItem: { padding: 8, borderWidth: 1, borderColor: C.line, borderRadius: 8, gap: 6, backgroundColor: "white" },
  productRow: { padding: 9, borderWidth: 1, borderColor: C.line, borderRadius: 9, gap: 6, backgroundColor: "#FFFEFC" },
});
