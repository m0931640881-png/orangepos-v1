import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import { useMemo, useRef, useState } from "react";
import { Modal, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { validatePeerEditableMenu, type PeerEditableMenu } from "@/lib/pos/peer-ordering";
import { applyPeerMenuImport, parsePeerMenuSpreadsheet, PEER_MENU_TEMPLATE_CSV, type MenuImportIssue, type MenuImportResult, type ParsedMenuRow, type PeerMenuImportMode } from "@/lib/pos/peer-menu-import";

type Props = {
  visible: boolean;
  branchName: string;
  menu: PeerEditableMenu | null;
  busy: boolean;
  notice: string;
  error: string;
  onChange(menu: PeerEditableMenu): void;
  onPush(): void;
  onClose(): void;
};

const C = { ink: "#292724", muted: "#716B64", line: "#E2DED7", orange: "#F15A24", cream: "#F6F2EB", green: "#278052", red: "#B83D38", pale: "#FFF4ED" };
const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;

export function PeerRemoteMenuEditor({ visible, branchName, menu, busy, notice, error, onChange, onPush, onClose }: Props) {
  const [importRows, setImportRows] = useState<ParsedMenuRow[]>([]);
  const [importIssues, setImportIssues] = useState<MenuImportIssue[]>([]);
  const [importMode, setImportMode] = useState<PeerMenuImportMode>("merge");
  const [importError, setImportError] = useState("");
  const [importFileName, setImportFileName] = useState("");
  const importGeneration = useRef(0);
  const importResult = useMemo<MenuImportResult | null>(() => {
    if (!menu || !importRows.length) return null;
    try { return applyPeerMenuImport(menu, importRows, importMode); }
    catch { return null; }
  }, [menu, importRows, importMode]);
  const clearImport = () => { importGeneration.current += 1; setImportRows([]); setImportIssues([]); setImportError(""); setImportFileName(""); };
  const downloadTemplate = () => {
    const url = URL.createObjectURL(new Blob([PEER_MENU_TEMPLATE_CSV], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = "orangepos-menu-template.csv"; anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const chooseMenuFile = () => {
    const picker = document.createElement("input"); picker.type = "file"; picker.accept = ".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv";
    picker.onchange = () => {
      const file = picker.files?.[0]; if (!file) return;
      const generation = ++importGeneration.current;
      setImportError(""); setImportRows([]); setImportIssues([]); setImportFileName(file.name);
      if (file.size > 5_000_000) { setImportError("菜單檔案超過 5 MB，請縮小檔案後再匯入。"); return; }
      void file.arrayBuffer().then((buffer) => {
        if (generation !== importGeneration.current) return;
        const parsed = parsePeerMenuSpreadsheet(new Uint8Array(buffer));
        setImportRows(parsed.rows); setImportIssues(parsed.issues);
        if (!parsed.rows.length && !parsed.issues.length) setImportError("檔案沒有可匯入資料。");
      }).catch((cause: unknown) => { if (generation === importGeneration.current) setImportError(cause instanceof Error ? cause.message : "無法讀取菜單檔案。"); });
    };
    picker.click();
  };
  const applyImport = () => {
    if (!importResult || importIssues.length) return;
    try { onChange(validatePeerEditableMenu(importResult.menu)); }
    catch (cause) { setImportError(cause instanceof Error ? cause.message : "菜單匯入結果格式無效。"); return; }
    setImportRows([]); setImportIssues([]); setImportFileName(""); setImportError("");
  };
  const patch = (change: (current: PeerEditableMenu) => PeerEditableMenu) => {
    if (menu) onChange(change(menu));
  };
  const addCategory = () => patch((current) => ({
    ...current,
    categories: [...current.categories, { id: newId("hq-category"), name: "新分類", color: "#F15A24", sort: current.categories.length }],
  }));
  const addProduct = () => patch((current) => {
    const categories = current.categories.length ? current.categories : [{ id: newId("hq-category"), name: "新分類", color: "#F15A24", sort: 0 }];
    return {
      ...current,
      categories,
      products: [...current.products, { id: newId("hq-product"), name: "新商品", subtitle: "", price: 0, categoryId: categories[0].id, groupIds: [], active: true }],
    };
  });
  const addGroup = () => patch((current) => ({
    ...current,
    groups: [...current.groups, { id: newId("hq-group"), name: "新客製群組", required: false, multi: false, options: [{ id: newId("hq-option"), name: "新選項", price: 0 }] }],
  }));

  return <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={() => { clearImport(); onClose(); }}>
    <View style={s.screen}>
      <View style={s.header}>
        <View style={s.headerText}><Text style={s.eyebrow}>HQ · P2P MENU EDITOR</Text><Text style={s.title}>遠端改菜單</Text><Text style={s.subtitle}>{branchName} · 變更只會推送分類、商品與客製群組</Text></View>
        <FeedbackPressable accessibilityRole="button" onPress={() => { clearImport(); onClose(); }} style={s.close}><Text style={s.closeText}>關閉</Text></FeedbackPressable>
      </View>
      <ScrollView style={s.scroll} contentContainerStyle={s.content}>
        {!menu ? <Text style={s.hint}>尚未讀取菜單。</Text> : <>
          <View style={s.importCard}>
            <Text style={s.sectionTitle}>Excel / CSV 批次匯入菜單</Text>
            <Text style={s.hint}>支援 .xlsx、.xls、.csv；客製化格式：甜度:正常/半糖/微糖; 加料:起司+15/加蛋+15。匯入只編輯目前預覽，仍須按下方「推送更新至分店」才會送出原有 UPDATE_MENU。</Text>
            <View style={s.actions}>
              <FeedbackPressable accessibilityRole="button" onPress={downloadTemplate} style={s.smallButton}><Text style={s.smallButtonText}>下載 Excel 菜單範本（CSV）</Text></FeedbackPressable>
              <FeedbackPressable accessibilityRole="button" onPress={chooseMenuFile} style={[s.smallButton, s.uploadButton]}><Text style={s.smallButtonText}>選擇 Excel / CSV 檔案</Text></FeedbackPressable>
            </View>
            <Text style={s.label}>匯入模式</Text>
            <View style={s.modeRow}>
              <FeedbackPressable accessibilityRole="button" accessibilityState={{ selected: importMode === "replace" }} onPress={() => setImportMode("replace")} style={[s.modeButton, importMode === "replace" && s.modeActive]}><Text style={[s.modeText, importMode === "replace" && s.modeTextActive]}>覆蓋整份分店菜單</Text></FeedbackPressable>
              <FeedbackPressable accessibilityRole="button" accessibilityState={{ selected: importMode === "merge" }} onPress={() => setImportMode("merge")} style={[s.modeButton, importMode === "merge" && s.modeActive]}><Text style={[s.modeText, importMode === "merge" && s.modeTextActive]}>保留原菜單並追加／更新</Text></FeedbackPressable>
            </View>
            {!!importFileName && <Text style={s.hint}>目前檔案：{importFileName}</Text>}
            {!!importError && <Text accessibilityRole="alert" style={s.error}>{importError}</Text>}
            {importIssues.map((issue, index) => <Text key={`${issue.rowNumber}-${index}`} accessibilityRole="alert" style={s.importIssue}>第 {issue.rowNumber} 列：{issue.message}</Text>)}
            {!!importIssues.length && !importResult && <Text style={s.hint}>請修正紅字錯誤並重新選檔；有錯誤時不會套用部分菜單。</Text>}
            {importResult && <>
              <Text style={s.importSummary}>解析 {importRows.length} 筆：新增 {importResult.addedCount} 項、更新 {importResult.updatedCount} 項{importMode === "replace" && importResult.removedCount ? `；覆蓋將移除原有 ${importResult.removedCount} 項` : ""}{importIssues.length ? `；另有 ${importIssues.length} 項格式錯誤` : ""}</Text>
              {importMode === "replace" && importResult.removedCount > 0 && <Text style={s.importIssue}>覆蓋模式會移除未列在檔案內的 {importResult.removedCount} 個原有商品，請確認後再套用。</Text>}
              {importResult.rows.map((row, index) => <View key={`${row.rowNumber}-${index}`} style={s.previewRow}>
                <View style={s.previewHeading}><Text style={s.previewName}>{row.categoryName}／{row.productName}</Text><Text style={[s.previewAction, row.action === "新增" ? s.addedAction : s.updatedAction]}>{row.action}</Text></View>
                <Text style={s.hint}>價格：{row.price} 元{row.groups.length ? `　客製：${row.groups.map((group) => `${group.name}:${group.options.map((option) => `${option.name}${option.price ? `+${option.price}` : ""}`).join("/")}`).join("; ")}` : "　無客製規格"}</Text>
              </View>)}
              <View style={s.actions}>
                <FeedbackPressable accessibilityRole="button" disabled={!!importIssues.length} onPress={applyImport} style={[s.smallButton, !!importIssues.length && s.disabled]}><Text style={s.smallButtonText}>確認並套用匯入預覽</Text></FeedbackPressable>
                <FeedbackPressable accessibilityRole="button" onPress={clearImport} style={s.smallButton}><Text style={s.smallButtonText}>取消本次匯入</Text></FeedbackPressable>
              </View>
              {!!importIssues.length && <Text style={s.hint}>請修正紅字錯誤並重新選檔；有錯誤時不會套用部分菜單。</Text>}
            </>}
          </View>
          <View style={s.sectionHeading}><View><Text style={s.sectionTitle}>商品分類（{menu.categories.length}）</Text><Text style={s.hint}>刪除分類前，請先將商品改到其他分類。</Text></View><FeedbackPressable accessibilityRole="button" onPress={addCategory} style={s.smallButton}><Text style={s.smallButtonText}>＋ 新增分類</Text></FeedbackPressable></View>
          {menu.categories.map((category) => {
            const inUse = menu.products.some((product) => product.categoryId === category.id);
            return <View key={category.id} style={s.row}>
              <TextInput value={category.name} onChangeText={(name) => patch((current) => ({ ...current, categories: current.categories.map((item) => item.id === category.id ? { ...item, name } : item) }))} style={[s.input, s.flexInput]} placeholder="分類名稱" maxLength={120} />
              <FeedbackPressable accessibilityRole="button" disabled={inUse} onPress={() => patch((current) => ({ ...current, categories: current.categories.filter((item) => item.id !== category.id) }))} style={[s.deleteButton, inUse && s.disabled]}><Text style={s.deleteText}>{inUse ? "有商品" : "刪除"}</Text></FeedbackPressable>
            </View>;
          })}

          <View style={s.sectionHeading}><View><Text style={s.sectionTitle}>商品（{menu.products.length}）</Text><Text style={s.hint}>可修改商品名稱、價格、分類、客製關聯與販售狀態。</Text></View><FeedbackPressable accessibilityRole="button" onPress={addProduct} style={s.smallButton}><Text style={s.smallButtonText}>＋ 新增商品</Text></FeedbackPressable></View>
          {!menu.products.length ? <Text style={s.empty}>目前沒有商品。</Text> : menu.products.map((product) => <View key={product.id} style={s.card}>
            <View style={s.productTitle}><Text style={s.cardTitle}>{product.name || "未命名商品"}</Text><View style={s.switchLine}><Text style={s.hint}>販售中</Text><Switch value={product.active} onValueChange={(active) => patch((current) => ({ ...current, products: current.products.map((item) => item.id === product.id ? { ...item, active } : item) }))} trackColor={{ false: C.line, true: "#F7B69E" }} thumbColor={product.active ? C.orange : "#F4F3F1"} /></View></View>
            <View style={s.twoCol}>
              <View style={s.field}><Text style={s.label}>商品名稱</Text><TextInput value={product.name} onChangeText={(name) => patch((current) => ({ ...current, products: current.products.map((item) => item.id === product.id ? { ...item, name } : item) }))} style={s.input} maxLength={120} /></View>
              <View style={s.field}><Text style={s.label}>價格</Text><TextInput value={String(product.price)} onChangeText={(raw) => patch((current) => ({ ...current, products: current.products.map((item) => item.id === product.id ? { ...item, price: raw.trim() === "" ? 0 : Number(raw) } : item) }))} style={s.input} keyboardType="decimal-pad" /></View>
            </View>
            <View style={s.field}><Text style={s.label}>商品副標</Text><TextInput value={product.subtitle} onChangeText={(subtitle) => patch((current) => ({ ...current, products: current.products.map((item) => item.id === product.id ? { ...item, subtitle } : item) }))} style={s.input} maxLength={200} /></View>
            <Text style={s.label}>商品分類</Text><View style={s.chips}>{menu.categories.map((category) => <FeedbackPressable key={category.id} accessibilityRole="button" onPress={() => patch((current) => ({ ...current, products: current.products.map((item) => item.id === product.id ? { ...item, categoryId: category.id } : item) }))} style={[s.chip, product.categoryId === category.id && s.chipActive]}><Text style={[s.chipText, product.categoryId === category.id && s.chipTextActive]}>{category.name}</Text></FeedbackPressable>)}</View>
            <Text style={s.label}>套用客製群組</Text><View style={s.chips}>{menu.groups.map((group) => {
              const selected = product.groupIds.includes(group.id);
              return <FeedbackPressable key={group.id} accessibilityRole="button" onPress={() => patch((current) => ({ ...current, products: current.products.map((item) => item.id === product.id ? { ...item, groupIds: selected ? item.groupIds.filter((id) => id !== group.id) : [...item.groupIds, group.id] } : item) }))} style={[s.chip, selected && s.chipActive]}><Text style={[s.chipText, selected && s.chipTextActive]}>{group.name}</Text></FeedbackPressable>;
            })}{!menu.groups.length && <Text style={s.hint}>尚無客製群組，可在下方新增。</Text>}</View>
            <FeedbackPressable accessibilityRole="button" onPress={() => patch((current) => ({ ...current, products: current.products.filter((item) => item.id !== product.id) }))} style={s.deleteOutline}><Text style={s.deleteText}>刪除商品</Text></FeedbackPressable>
          </View>)}

          <View style={s.sectionHeading}><View><Text style={s.sectionTitle}>客製群組與選項（{menu.groups.length}）</Text><Text style={s.hint}>每個群組至少保留一個選項；單選／多選與必選設定會同步至分店。</Text></View><FeedbackPressable accessibilityRole="button" onPress={addGroup} style={s.smallButton}><Text style={s.smallButtonText}>＋ 新增群組</Text></FeedbackPressable></View>
          {!menu.groups.length ? <Text style={s.empty}>目前沒有客製群組。</Text> : menu.groups.map((group) => <View key={group.id} style={s.card}>
            <View style={s.field}><Text style={s.label}>群組名稱</Text><TextInput value={group.name} onChangeText={(name) => patch((current) => ({ ...current, groups: current.groups.map((item) => item.id === group.id ? { ...item, name } : item) }))} style={s.input} maxLength={120} /></View>
            <View style={s.groupSwitches}><View style={s.switchLine}><Text style={s.label}>必選</Text><Switch value={group.required} onValueChange={(required) => patch((current) => ({ ...current, groups: current.groups.map((item) => item.id === group.id ? { ...item, required } : item) }))} /></View><View style={s.switchLine}><Text style={s.label}>多選</Text><Switch value={group.multi} onValueChange={(multi) => patch((current) => ({ ...current, groups: current.groups.map((item) => item.id === group.id ? { ...item, multi } : item) }))} /></View></View>
            <Text style={s.label}>選項與加價</Text>
            {group.options.map((option) => <View key={option.id} style={s.row}>
              <TextInput value={option.name} onChangeText={(name) => patch((current) => ({ ...current, groups: current.groups.map((item) => item.id === group.id ? { ...item, options: item.options.map((choice) => choice.id === option.id ? { ...choice, name } : choice) } : item) }))} style={[s.input, s.flexInput]} placeholder="選項名稱" maxLength={120} />
              <TextInput value={String(option.price)} onChangeText={(raw) => patch((current) => ({ ...current, groups: current.groups.map((item) => item.id === group.id ? { ...item, options: item.options.map((choice) => choice.id === option.id ? { ...choice, price: raw.trim() === "" ? 0 : Number(raw) } : choice) } : item) }))} style={[s.input, s.priceInput]} keyboardType="decimal-pad" placeholder="加價" />
              <FeedbackPressable accessibilityRole="button" disabled={group.options.length <= 1} onPress={() => patch((current) => ({ ...current, groups: current.groups.map((item) => item.id === group.id ? { ...item, options: item.options.filter((choice) => choice.id !== option.id) } : item) }))} style={[s.deleteButton, group.options.length <= 1 && s.disabled]}><Text style={s.deleteText}>刪除</Text></FeedbackPressable>
            </View>)}
            <View style={s.actions}><FeedbackPressable accessibilityRole="button" onPress={() => patch((current) => ({ ...current, groups: current.groups.map((item) => item.id === group.id ? { ...item, options: [...item.options, { id: newId("hq-option"), name: "新選項", price: 0 }] } : item) }))} style={s.smallButton}><Text style={s.smallButtonText}>＋ 新增選項</Text></FeedbackPressable><FeedbackPressable accessibilityRole="button" onPress={() => patch((current) => ({ ...current, groups: current.groups.filter((item) => item.id !== group.id), products: current.products.map((product) => ({ ...product, groupIds: product.groupIds.filter((id) => id !== group.id) })) }))} style={s.deleteOutline}><Text style={s.deleteText}>刪除群組</Text></FeedbackPressable></View>
          </View>)}
        </>}
      </ScrollView>
      <View style={s.footer}>
        {!!notice && <Text accessibilityLiveRegion="polite" style={s.notice}>{notice}</Text>}
        {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
        <View style={s.footerActions}><FeedbackPressable accessibilityRole="button" onPress={() => { clearImport(); onClose(); }} style={s.secondary}><Text style={s.secondaryText}>取消</Text></FeedbackPressable><FeedbackPressable accessibilityRole="button" disabled={!menu || busy || importIssues.length > 0 || !!importError} onPress={onPush} style={[s.push, (!menu || busy || importIssues.length > 0 || !!importError) && s.disabled]}><Text style={s.pushText}>{busy ? "驗證並推送中…" : "推送更新至分店"}</Text></FeedbackPressable></View>
      </View>
    </View>
  </Modal>;
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.cream }, header: { paddingHorizontal: 16, paddingTop: 20, paddingBottom: 14, backgroundColor: "white", borderBottomWidth: 1, borderBottomColor: C.line, flexDirection: "row", alignItems: "center", gap: 12 }, headerText: { flex: 1, gap: 3 }, eyebrow: { color: C.orange, fontSize: 9, fontWeight: "900", letterSpacing: 1 }, title: { color: C.ink, fontSize: 20, fontWeight: "900" }, subtitle: { color: C.muted, fontSize: 11 }, close: { minHeight: 40, paddingHorizontal: 12, justifyContent: "center", borderWidth: 1, borderColor: C.line, borderRadius: 9 }, closeText: { color: C.ink, fontWeight: "800", fontSize: 12 }, scroll: { flex: 1 }, content: { width: "100%", maxWidth: 880, alignSelf: "center", padding: 14, paddingBottom: 30, gap: 10 }, sectionHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8, marginTop: 10 }, sectionTitle: { color: C.ink, fontSize: 15, fontWeight: "900" }, hint: { color: C.muted, fontSize: 11, lineHeight: 16 }, label: { color: C.ink, fontSize: 11, fontWeight: "800" }, importCard: { padding: 12, borderWidth: 1, borderColor: "#F2C3AE", borderRadius: 12, backgroundColor: "white", gap: 9 }, uploadButton: { backgroundColor: "#FFF9F5" }, modeRow: { flexDirection: "row", flexWrap: "wrap", gap: 7 }, modeButton: { minHeight: 38, justifyContent: "center", paddingHorizontal: 12, borderWidth: 1, borderColor: C.line, borderRadius: 9, backgroundColor: "#FFFEFC" }, modeActive: { backgroundColor: C.orange, borderColor: C.orange }, modeText: { color: C.ink, fontSize: 11, fontWeight: "800" }, modeTextActive: { color: "white" }, importSummary: { color: C.green, fontSize: 12, fontWeight: "900" }, importIssue: { color: C.red, fontSize: 12, fontWeight: "800" }, previewRow: { padding: 9, gap: 4, borderWidth: 1, borderColor: C.line, borderRadius: 8, backgroundColor: "#FFFEFC" }, previewHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }, previewName: { flex: 1, color: C.ink, fontSize: 12, fontWeight: "900" }, previewAction: { fontSize: 10, fontWeight: "900" }, addedAction: { color: C.green }, updatedAction: { color: C.orange }, row: { flexDirection: "row", alignItems: "center", gap: 7 }, flexInput: { flex: 1 }, input: { minHeight: 40, borderWidth: 1, borderColor: C.line, borderRadius: 8, backgroundColor: "white", paddingHorizontal: 10, color: C.ink, fontSize: 13 }, priceInput: { width: 95 }, card: { padding: 12, borderWidth: 1, borderColor: C.line, borderRadius: 12, backgroundColor: "white", gap: 10 }, cardTitle: { color: C.ink, fontSize: 14, fontWeight: "900" }, productTitle: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }, twoCol: { flexDirection: "row", flexWrap: "wrap", gap: 8 }, field: { flex: 1, minWidth: 160, gap: 5 }, switchLine: { flexDirection: "row", alignItems: "center", gap: 6 }, groupSwitches: { flexDirection: "row", gap: 18, flexWrap: "wrap" }, chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 }, chip: { minHeight: 34, paddingHorizontal: 10, justifyContent: "center", borderWidth: 1, borderColor: C.line, borderRadius: 18, backgroundColor: "#FFFEFC" }, chipActive: { backgroundColor: C.orange, borderColor: C.orange }, chipText: { color: C.ink, fontSize: 11, fontWeight: "800" }, chipTextActive: { color: "white" }, smallButton: { minHeight: 36, justifyContent: "center", alignItems: "center", paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderColor: "#F2C3AE", backgroundColor: C.pale }, smallButtonText: { color: C.orange, fontSize: 11, fontWeight: "900" }, deleteButton: { minHeight: 36, paddingHorizontal: 9, justifyContent: "center", borderRadius: 8, backgroundColor: "#FDEEEE" }, deleteOutline: { minHeight: 36, alignSelf: "flex-start", justifyContent: "center", paddingHorizontal: 10, borderWidth: 1, borderColor: "#E8C7C4", borderRadius: 8 }, deleteText: { color: C.red, fontSize: 11, fontWeight: "800" }, disabled: { opacity: 0.45 }, actions: { flexDirection: "row", flexWrap: "wrap", gap: 8 }, empty: { color: C.muted, padding: 14, textAlign: "center" }, footer: { padding: 12, borderTopWidth: 1, borderTopColor: C.line, backgroundColor: "white", gap: 6 }, footerActions: { flexDirection: "row", justifyContent: "flex-end", gap: 8 }, secondary: { minHeight: 44, paddingHorizontal: 18, justifyContent: "center", borderRadius: 9, borderWidth: 1, borderColor: C.line }, secondaryText: { color: C.ink, fontSize: 12, fontWeight: "900" }, push: { minHeight: 44, paddingHorizontal: 18, justifyContent: "center", borderRadius: 9, backgroundColor: C.orange }, pushText: { color: "white", fontSize: 12, fontWeight: "900" }, notice: { color: C.green, fontSize: 12, fontWeight: "800" }, error: { color: C.red, fontSize: 12, fontWeight: "800" },
});
