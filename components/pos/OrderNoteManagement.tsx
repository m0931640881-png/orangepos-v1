import { useState } from "react";
import { AdaptiveText as Text, AdaptiveTextInput as TextInput } from "@/components/pos/AdaptiveTypography";
import { Alert, Switch, View } from "react-native";
import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import type { OrderNoteGroup, OrderNoteOption } from "@/lib/pos/types";
import { moveOrderNoteItem, parseOrderNoteLimit } from "@/lib/pos/order-notes";
import { AppNumericInput } from "@/components/pos/AppNumericInput";

const C = { orange: "#F15A24", orangeDark: "#CE4B1D", ink: "#292724", muted: "#8A8580", line: "#E2DED7", pale: "#FFF0E8", green: "#3B8D65", red: "#A12E25" };

type Props = {
  groups: OrderNoteGroup[];
  enabled: boolean;
  onChange: (groups: OrderNoteGroup[]) => Promise<void>;
  onEnabledChange: (enabled: boolean) => Promise<void>;
  createId: () => string;
};

const copyGroup = (group: OrderNoteGroup): OrderNoteGroup => ({ ...group, options: group.options.map((option) => ({ ...option })) });

export function OrderNoteManagement({ groups, enabled, onChange, onEnabledChange, createId }: Props) {
  const [editing, setEditing] = useState<OrderNoteGroup | null>(null);
  const [groupName, setGroupName] = useState("");
  const [multi, setMulti] = useState(false);
  const [maxSelect, setMaxSelect] = useState("");
  const [newOptionName, setNewOptionName] = useState("");
  const [newOptionPrice, setNewOptionPrice] = useState("0");
  const [editingOptionId, setEditingOptionId] = useState<string | null>(null);
  const [optionDraft, setOptionDraft] = useState("");
  const [optionPriceDraft, setOptionPriceDraft] = useState("0");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const beginEdit = (group?: OrderNoteGroup) => {
    setEditing(group ? copyGroup(group) : { id: createId(), name: "", multi: false, options: [] });
    setGroupName(group?.name ?? "");
    setMulti(group?.multi ?? false);
    setMaxSelect(group?.multi && group.maxSelect && group.maxSelect > 0 ? String(group.maxSelect) : "");
    setNewOptionName("");
    setNewOptionPrice("0");
    setEditingOptionId(null);
    setOptionDraft("");
    setOptionPriceDraft("0");
    setError("");
  };

  const persistGroups = async (next: OrderNoteGroup[]): Promise<boolean> => {
    setBusy(true);
    try { await onChange(next); return true; }
    catch (saveError) { Alert.alert("保存失敗", saveError instanceof Error ? saveError.message : "備註設定未能保存，請稍後再試。"); return false; }
    finally { setBusy(false); }
  };

  const saveGroup = async () => {
    if (!editing) return;
    const cleanName = groupName.trim();
    if (!cleanName) { setError("請輸入備註群組名稱。"); return; }
    let limit: number | undefined;
    try { limit = parseOrderNoteLimit(maxSelect); }
    catch { setError("限選數量需為 0 或正整數；留空或 0 代表不限。"); return; }
    if (!editing.options.length) { setError("請至少新增一個備註選項。"); return; }
    const { maxSelect: _previousLimit, ...groupWithoutLimit } = editing;
    const saved: OrderNoteGroup = { ...groupWithoutLimit, name: cleanName, multi, ...(multi && limit !== undefined ? { maxSelect: limit } : {}) };
    const duplicate = groups.some((group) => group.id !== editing.id && group.name.trim().toLocaleLowerCase() === cleanName.toLocaleLowerCase());
    if (duplicate) { setError("已有相同名稱的備註群組。"); return; }
    const savedOk = await persistGroups(groups.some((group) => group.id === saved.id) ? groups.map((group) => group.id === saved.id ? saved : group) : [...groups, saved]);
    if (savedOk) setEditing(null);
  };

  const changeGroupOrder = (index: number, direction: -1 | 1) => {
    const next = moveOrderNoteItem(groups, index, index + direction);
    if (next !== groups) void persistGroups(next);
  };

  const deleteGroup = (group: OrderNoteGroup) => Alert.alert("刪除備註群組", `確定刪除「${group.name}」及其所有選項？`, [
    { text: "取消", style: "cancel" },
    { text: "刪除", style: "destructive", onPress: () => void persistGroups(groups.filter((item) => item.id !== group.id)) },
  ]);

  const updateOptions = (updater: (options: OrderNoteOption[]) => OrderNoteOption[]) => {
    setEditing((current) => current ? { ...current, options: updater(current.options) } : current);
  };

  const addOption = () => {
    const name = newOptionName.trim();
    if (!name) return;
    const price = Number(newOptionPrice);
    if (!Number.isSafeInteger(price) || price < 0) { setError("選項金額需為 0 或正整數。"); return; }
    updateOptions((items) => [...items, { id: createId(), name, price }]);
    setNewOptionName("");
    setNewOptionPrice("0");
    setError("");
  };

  const saveOption = (optionId: string) => {
    const name = optionDraft.trim();
    const price = Number(optionPriceDraft);
    if (!name) { setError("請輸入選項名稱。"); return; }
    if (!Number.isSafeInteger(price) || price < 0) { setError("選項金額需為 0 或正整數。"); return; }
    updateOptions((items) => items.map((item) => item.id === optionId ? { ...item, name, price } : item));
    setEditingOptionId(null);
    setError("");
  };

  if (editing) return <View style={{ paddingHorizontal: 16, paddingVertical: 12, gap: 12 }}>
    <FeedbackPressable accessibilityRole="button" onPress={() => setEditing(null)} style={{ alignSelf: "flex-start", paddingVertical: 5 }}><Text style={{ color: C.orangeDark, fontWeight: "900" }}>‹ 返回備註群組</Text></FeedbackPressable>
    <Text style={{ color: C.ink, fontSize: 17, fontWeight: "900" }}>{groups.some((group) => group.id === editing.id) ? "編輯備註群組" : "新增備註群組"}</Text>
    <View style={{ gap: 5 }}><Text style={label}>群組名稱</Text><TextInput value={groupName} onChangeText={(value) => { setGroupName(value); setError(""); }} placeholder="例如：餐具份數" style={input} maxLength={80}/></View>
    <View style={switchCard}><View style={{ flex: 1 }}><Text style={label}>選擇方式</Text><Text style={hint}>{multi ? "多選；可設定本組最多選幾項" : "單選；每組只能選一項"}</Text></View><Text style={{ color: C.ink, fontWeight: "800", fontSize: 12 }}>{multi ? "多選" : "單選"}</Text><Switch value={multi} onValueChange={setMulti} trackColor={{ false: C.line, true: "#F7B69E" }} thumbColor={multi ? C.orange : "#FFFFFF"}/></View>
    {multi && <View style={{ gap: 5 }}><Text style={label}>限選數量上限</Text><AppNumericInput value={maxSelect} onChangeText={(text) => setMaxSelect(text.replace(/[^0-9]/g, ""))} keyboardType="number-pad" placeholder="留空或 0 代表不限數量" style={input}/></View>}
    <View style={{ gap: 7 }}><Text style={label}>備註選項（可設定額外收費）</Text><View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}><TextInput value={newOptionName} onChangeText={setNewOptionName} onSubmitEditing={addOption} placeholder="輸入選項，例如：加辣" style={[input, { flex: 1 }]} maxLength={120}/><View style={priceEntry}><Text style={pricePrefix}>$</Text><AppNumericInput accessibilityLabel="新增選項金額" value={newOptionPrice} onChangeText={(value) => setNewOptionPrice(value.replace(/[^0-9]/g, ""))} keyboardType="number-pad" placeholder="0" maxLength={16} style={[input, priceInput]}/></View><FeedbackPressable accessibilityRole="button" onPress={addOption} style={smallPrimary}><Text style={{ color: "white", fontWeight: "900" }}>新增</Text></FeedbackPressable></View>
      {editing.options.map((option, index) => <View key={option.id} style={optionCard}>
        <View style={optionInfoRow}>{editingOptionId === option.id ? <><TextInput autoFocus value={optionDraft} onChangeText={setOptionDraft} style={[input, { flex: 1 }]} maxLength={120}/><View style={priceEntry}><Text style={pricePrefix}>$</Text><AppNumericInput accessibilityLabel={`${option.name}選項金額`} value={optionPriceDraft} onChangeText={(value) => setOptionPriceDraft(value.replace(/[^0-9]/g, ""))} keyboardType="number-pad" placeholder="0" maxLength={16} style={[input, priceInput]}/></View></> : <><Text style={{ flex: 1, color: C.ink, fontSize: 13, fontWeight: "700" }}>{option.name}</Text><Text style={optionPriceLabel}>{(option.price ?? 0) > 0 ? `+$${(option.price ?? 0).toLocaleString("zh-TW")}` : "免費"}</Text></>}</View>
        <View style={optionActions}><FeedbackPressable accessibilityRole="button" accessibilityLabel="向上排序" disabled={index === 0} onPress={() => updateOptions((items) => moveOrderNoteItem(items, index, index - 1))} style={miniButton}><Text style={miniText}>↑</Text></FeedbackPressable>
        <FeedbackPressable accessibilityRole="button" accessibilityLabel="向下排序" disabled={index === editing.options.length - 1} onPress={() => updateOptions((items) => moveOrderNoteItem(items, index, index + 1))} style={miniButton}><Text style={miniText}>↓</Text></FeedbackPressable>
        {editingOptionId === option.id ? <><FeedbackPressable onPress={() => saveOption(option.id)} style={miniButton}><Text style={miniText}>存</Text></FeedbackPressable><FeedbackPressable onPress={() => { setEditingOptionId(null); setError(""); }} style={miniButton}><Text style={miniText}>取消</Text></FeedbackPressable></> : <FeedbackPressable onPress={() => { setEditingOptionId(option.id); setOptionDraft(option.name); setOptionPriceDraft(String(option.price ?? 0)); setError(""); }} style={miniButton}><Text style={miniText}>編輯</Text></FeedbackPressable>}
        <FeedbackPressable onPress={() => updateOptions((items) => items.filter((item) => item.id !== option.id))} style={[miniButton, { backgroundColor: "#FFF0ED" }]}><Text style={[miniText, { color: C.red }]}>刪除</Text></FeedbackPressable></View>
      </View>)}
    </View>
    {!!error && <Text accessibilityLiveRegion="polite" style={{ color: C.red, fontSize: 12, fontWeight: "700" }}>{error}</Text>}
    <View style={{ flexDirection: "row", gap: 8 }}><FeedbackPressable disabled={busy} onPress={() => setEditing(null)} style={secondaryButton}><Text style={secondaryText}>取消</Text></FeedbackPressable><FeedbackPressable disabled={busy} onPress={() => void saveGroup()} style={[primaryButton, busy && { opacity: 0.55 }]}><Text style={primaryText}>{busy ? "保存中…" : "保存群組"}</Text></FeedbackPressable></View>
  </View>;

  return <View style={{ paddingHorizontal: 16, paddingVertical: 12, gap: 10 }}>
    <View style={switchCard}><View style={{ flex: 1 }}><Text style={{ color: C.ink, fontSize: 14, fontWeight: "900" }}>結帳前彈出整單備註視窗</Text><Text style={hint}>{enabled ? "收銀時先選備註；可略過後直接結帳。" : "關閉後，收銀會直接進入原付款畫面。"}</Text></View><Text style={{ color: enabled ? C.green : C.muted, fontWeight: "900", fontSize: 12 }}>{enabled ? "ON" : "OFF"}</Text><Switch accessibilityRole="switch" accessibilityLabel="結帳前彈出整單備註視窗" value={enabled} disabled={busy} onValueChange={(value) => { setBusy(true); void onEnabledChange(value).catch((saveError) => Alert.alert("保存失敗", saveError instanceof Error ? saveError.message : "開關未能保存。" )).finally(() => setBusy(false)); }} trackColor={{ false: C.line, true: "#F7B69E" }} thumbColor={enabled ? C.orange : "#FFFFFF"}/></View>
    <Text style={hint}>群組與選項依此處順序顯示。每組可設為單選或多選並限制選取數量。</Text>
    <FeedbackPressable disabled={busy} onPress={() => beginEdit()} style={primaryButton}><Text style={primaryText}>＋ 新增備註群組</Text></FeedbackPressable>
    {groups.length === 0 && <Text style={[hint, { paddingVertical: 14 }]}>目前沒有備註群組。新增群組後，可設定餐具、出餐順序或其他常用文字。</Text>}
    {groups.map((group, index) => <View key={group.id} style={groupCard}><View style={{ flex: 1 }}><Text style={{ color: C.ink, fontSize: 14, fontWeight: "900" }}>{group.name}</Text><Text style={hint}>{group.multi ? "多選" : "單選"}・{group.multi && group.maxSelect ? `限選 ${group.maxSelect} 項・` : ""}{group.options.length} 個選項</Text><Text style={[hint, { color: C.ink, marginTop: 5 }]}>{group.options.map((option) => `${option.name} ${(option.price ?? 0) > 0 ? `+$${(option.price ?? 0).toLocaleString("zh-TW")}` : "免費"}`).join("、")}</Text></View>
      <View style={{ gap: 5 }}><FeedbackPressable accessibilityLabel="備註群組向上排序" disabled={index === 0 || busy} onPress={() => changeGroupOrder(index, -1)} style={miniButton}><Text style={miniText}>↑</Text></FeedbackPressable><FeedbackPressable accessibilityLabel="備註群組向下排序" disabled={index === groups.length - 1 || busy} onPress={() => changeGroupOrder(index, 1)} style={miniButton}><Text style={miniText}>↓</Text></FeedbackPressable><FeedbackPressable onPress={() => beginEdit(group)} style={miniButton}><Text style={miniText}>編輯</Text></FeedbackPressable><FeedbackPressable disabled={busy} onPress={() => deleteGroup(group)} style={[miniButton, { backgroundColor: "#FFF0ED" }]}><Text style={[miniText, { color: C.red }]}>刪除</Text></FeedbackPressable></View>
    </View>)}
  </View>;
}

const label = { color: C.ink, fontSize: 12, fontWeight: "900" as const };
const hint = { color: C.muted, fontSize: 11, lineHeight: 17 };
const input = { minHeight: 40, borderWidth: 1, borderColor: C.line, borderRadius: 9, paddingHorizontal: 10, color: C.ink, backgroundColor: "white" };
const switchCard = { flexDirection: "row" as const, alignItems: "center" as const, gap: 8, padding: 12, borderWidth: 1, borderColor: C.line, borderRadius: 11, backgroundColor: "#FFFCFA" };
const groupCard = { flexDirection: "row" as const, alignItems: "center" as const, gap: 8, padding: 11, borderWidth: 1, borderColor: C.line, borderRadius: 11, backgroundColor: "white" };
const optionCard = { gap: 7, padding: 7, borderWidth: 1, borderColor: C.line, borderRadius: 9, backgroundColor: "white" };
const optionInfoRow = { flexDirection: "row" as const, alignItems: "center" as const, gap: 7 };
const optionActions = { flexDirection: "row" as const, justifyContent: "flex-end" as const, gap: 5 };
const optionPriceLabel = { color: C.orangeDark, fontSize: 12, fontWeight: "900" as const };
const priceEntry = { flexDirection: "row" as const, alignItems: "center" as const, gap: 3 };
const pricePrefix = { color: C.muted, fontWeight: "900" as const };
const priceInput = { width: 78, minHeight: 40, textAlign: "right" as const, paddingHorizontal: 6 };
const miniButton = { minWidth: 36, minHeight: 32, paddingHorizontal: 6, borderRadius: 7, alignItems: "center" as const, justifyContent: "center" as const, backgroundColor: "#F4F1ED" };
const miniText = { color: C.ink, fontSize: 11, fontWeight: "900" as const };
const primaryButton = { minHeight: 42, alignItems: "center" as const, justifyContent: "center" as const, borderRadius: 9, backgroundColor: C.orange, paddingHorizontal: 13 };
const primaryText = { color: "white", fontSize: 13, fontWeight: "900" as const };
const secondaryButton = { minHeight: 42, flex: 1, alignItems: "center" as const, justifyContent: "center" as const, borderRadius: 9, borderWidth: 1, borderColor: C.line, backgroundColor: "white" };
const secondaryText = { color: C.ink, fontSize: 13, fontWeight: "800" as const };
const smallPrimary = { minWidth: 56, alignItems: "center" as const, justifyContent: "center" as const, borderRadius: 9, backgroundColor: C.orange, paddingHorizontal: 10 };
