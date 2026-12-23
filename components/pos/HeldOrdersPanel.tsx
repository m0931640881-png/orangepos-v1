import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import { Fragment, useMemo, useState } from "react";
import { AdaptiveText as Text } from "@/components/pos/AdaptiveTypography";
import { StyleSheet, View } from "react-native";
import type { HeldOrder } from "@/lib/pos/types";
import type { PrinterReprintKind } from "@/lib/pos/printer-routing";
import { cartTotal, money } from "@/lib/pos/types";
import { formatRemotePickupLabel, isRemoteScanHeldOrder } from "@/lib/pos/remote-order-sync";

type ReprintKind = Extract<PrinterReprintKind, "receipt" | "kitchen">;
type Props = {
  orders: HeldOrder[];
  canResume: boolean;
  busy: boolean;
  lockedOrderId?: string | null;
  onResume: (id: string) => void;
  onDelete: (id: string) => void;
  onPrint: (id: string, kind: ReprintKind) => Promise<void>;
  onNotifyReady: (id: string) => Promise<void>;
  onMerge: (ids: string[]) => Promise<void>;
  onSplit: (id: string, quantitiesToMove: Record<string, number>) => Promise<void>;
};

function heldAtLabel(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "時間未知";
  return new Intl.DateTimeFormat("zh-TW", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(date);
}

function contextLabel(order: HeldOrder): string {
  if (order.mode === "內用") return `內用${order.tableName ? ` · ${order.tableName}` : " · 未指定桌號"}`;
  if (order.mode === "電話") return `電話訂單 · ${order.phoneNumber || "未留電話"}`;
  return "外帶";
}

export function HeldOrdersPanel({ orders, canResume, busy, lockedOrderId, onResume, onDelete, onPrint, onNotifyReady, onMerge, onSplit }: Props) {
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [splitOrderId, setSplitOrderId] = useState<string | null>(null);
  const [splitQuantities, setSplitQuantities] = useState<Record<string, number>>({});
  const [notice, setNotice] = useState("");
  const [notifyingOrderId, setNotifyingOrderId] = useState<string | null>(null);
  const remoteOrders = useMemo(() => orders.filter(isRemoteScanHeldOrder), [orders]);
  const localOrders = useMemo(() => orders.filter((order) => !isRemoteScanHeldOrder(order)), [orders]);
  const displayOrders = [...localOrders, ...remoteOrders];
  const activeSelectedIds = useMemo(() => {
    const current = new Set(orders.map((order) => order.id));
    return selectedOrderIds.filter((id) => current.has(id));
  }, [orders, selectedOrderIds]);

  const print = async (id: string, kind: ReprintKind) => {
    setNotice("");
    try {
      await onPrint(id, kind);
      setNotice(kind === "receipt" ? "掛單收據列印任務已送出；此單尚未結帳。" : "掛單廚房單列印任務已送出，請確認實際出紙。");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "列印任務建立失敗，請檢查出單機設定。");
    }
  };

  const mergeSelected = async () => {
    setNotice("");
    try {
      if (orders.some((order) => activeSelectedIds.includes(order.id) && order.remoteOrderId)) throw new Error("遠端訂單須保留原始通知對應，請勿與其他掛單並單。");
      await onMerge(activeSelectedIds);
      setSelectedOrderIds([]);
      setSplitOrderId(null);
      setSplitQuantities({});
      setNotice("所選掛單已合併保存。");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "並單失敗，原掛單皆已保留。");
    }
  };

  const commitSplit = async (order: HeldOrder) => {
    setNotice("");
    try {
      await onSplit(order.id, splitQuantities);
      setSplitOrderId(null);
      setSplitQuantities({});
      setSelectedOrderIds((current) => current.filter((id) => id !== order.id));
      setNotice("已建立分單，原掛單及新掛單均已保存。");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "分單失敗，原掛單已保留。");
    }
  };

  const notifyReady = async (order: HeldOrder) => {
    if (!order.remoteOrderId || notifyingOrderId) return;
    setNotifyingOrderId(order.id);
    setNotice("");
    try {
      await onNotifyReady(order.id);
      setNotice(`遠端訂單 ${order.remoteOrderId} 已寫入通知取餐狀態。`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "通知取餐檔案寫入失敗，請確認共享資料夾授權。");
    } finally { setNotifyingOrderId(null); }
  };

  if (!orders.length) {
    return (
      <View style={styles.empty}>
        <Text style={styles.emptyTitle}>目前沒有掛單</Text>
        <Text style={styles.note}>先在購物車點選「掛單」，客人用餐後再從這裡取回結帳。</Text>
      </View>
    );
  }

  return (
    <View style={styles.list}>
      {!canResume && <Text style={styles.warning}>請先掛起或清空目前購物車，再取回掛單，避免覆蓋尚未保存的餐點。</Text>}
      <View style={styles.mergeBar}>
        <View style={styles.mergeCopy}>
          <Text style={styles.mergeTitle}>並單　已選 {activeSelectedIds.length} 筆</Text>
          <Text style={styles.note}>限相同用餐方式；電話單須為相同電話。不同桌號會合併顯示。</Text>
        </View>
        <FeedbackPressable accessibilityRole="button" disabled={busy || activeSelectedIds.length < 2} onPress={() => void mergeSelected()} style={[styles.mergeButton, (busy || activeSelectedIds.length < 2) && styles.disabled]}>
          <Text style={styles.mergeButtonText}>合併所選</Text>
        </FeedbackPressable>
      </View>
      {!!notice && <Text accessibilityLiveRegion="polite" style={styles.notice}>{notice}</Text>}
      {displayOrders.map((order, index) => {
        const isRemoteScan = isRemoteScanHeldOrder(order);
        const isSectionStart = index === 0 || isRemoteScan !== isRemoteScanHeldOrder(displayOrders[index - 1]!);
        const quantity = order.lines.reduce((sum, line) => sum + line.quantity, 0);
        const context = contextLabel(order);
        const selected = activeSelectedIds.includes(order.id);
        const locked = order.id === lockedOrderId;
        const totalUnits = order.lines.reduce((sum, line) => sum + line.quantity, 0);
        const movedUnits = order.lines.reduce((sum, line) => sum + Math.max(0, splitQuantities[line.id] ?? 0), 0);
        const splitActive = splitOrderId === order.id;
        const canCommitSplit = movedUnits > 0 && movedUnits < totalUnits;

        return (
          <Fragment key={order.id}>
          {isSectionStart && <View style={[styles.sectionHeading, isRemoteScan && styles.sectionHeadingRemote]}><Text style={[styles.sectionHeadingText, isRemoteScan && styles.sectionHeadingRemoteText]}>{isRemoteScan ? `遠端掃碼單（${remoteOrders.length}）` : `現場／桌號掛單（${localOrders.length}）`}</Text></View>}
          <View style={styles.orderBlock}>
            <View style={styles.card}>
              <FeedbackPressable accessibilityRole="checkbox" accessibilityState={{ checked: selected, disabled: busy || locked || Boolean(order.remoteOrderId) }} accessibilityLabel={`選取${context}以並單`} disabled={busy || locked || Boolean(order.remoteOrderId)} onPress={() => { setNotice(""); setSelectedOrderIds((current) => current.includes(order.id) ? current.filter((id) => id !== order.id) : [...current, order.id]); }} style={[styles.select, selected && styles.selectSelected, (busy || locked || order.remoteOrderId) && styles.disabled]}>
                <Text style={[styles.selectText, selected && styles.selectTextSelected]}>{selected ? "✓" : "＋"}</Text>
              </FeedbackPressable>
              <View style={styles.details}>
                <Text style={styles.title}>{context}</Text>
                {locked && <Text style={styles.lockedNote}>此掛單已取回編輯；請先結帳或清空購物車後再管理。</Text>}
                <Text style={styles.meta}>{heldAtLabel(order.heldAt)}　·　{quantity} 件　·　{money(cartTotal(order.lines))}</Text>
                {order.remoteOrderId ? <Text style={styles.remoteBadge}>{isRemoteScan ? "遠端掃碼單" : "共享資料夾訂單"} · {order.remoteOrderId}</Text> : null}
                {isRemoteScan && order.pickupNumber ? <Text style={styles.remotePickupNumber}>{formatRemotePickupLabel(order.pickupNumber)}</Text> : null}
                {order.customerName ? <Text style={styles.note}>顧客：{order.customerName}</Text> : null}
                {isRemoteScan && <View style={styles.remoteDetails}><Text style={styles.remoteContact}>聯絡電話：{order.phoneNumber || "未提供"}</Text><Text style={styles.remoteContact}>預計取餐時間：{order.pickupTime || "未提供"}</Text></View>}
                {order.carrierId ? <Text style={styles.carrierNotice}>發票載具：{order.carrierId}</Text> : null}
                <Text numberOfLines={2} style={styles.items}>{order.lines.map((line) => `${line.name} ×${line.quantity}`).join("、")}</Text>
                {!!order.note.trim() && <Text numberOfLines={1} style={styles.note}>備註：{order.note.trim()}</Text>}
                <View style={styles.actions}>
                  <ActionButton label="取回結帳" primary disabled={!canResume || busy} onPress={() => onResume(order.id)} />
                  <ActionButton label="補印收據" disabled={busy || locked} onPress={() => void print(order.id, "receipt")} />
                  <ActionButton label="補印廚房單" disabled={busy || locked} onPress={() => void print(order.id, "kitchen")} />
                  {isRemoteScan && order.remoteOrderId ? <ActionButton label={order.readyNotifiedAt ? "已通知取餐" : notifyingOrderId === order.id ? "通知中…" : "通知取餐（餐點已準備好）"} success disabled={busy || locked || Boolean(order.readyNotifiedAt) || Boolean(notifyingOrderId)} onPress={() => void notifyReady(order)} /> : null}
                  <ActionButton label={splitActive ? "取消分單" : "分單"} disabled={busy || locked || Boolean(order.remoteOrderId)} onPress={() => { setNotice(""); setSplitOrderId((current) => current === order.id ? null : order.id); setSplitQuantities({}); }} />
                  <ActionButton label="刪除" danger disabled={busy || locked} onPress={() => onDelete(order.id)} />
                </View>
              </View>
            </View>
            {splitActive && (
              <View style={styles.splitEditor}>
                <Text style={styles.splitTitle}>選擇要移至新掛單的數量</Text>
                <Text style={styles.note}>客製內容會跟隨品項保留；原掛單至少需留一件。</Text>
                {order.lines.map((line) => {
                  const moved = splitQuantities[line.id] ?? 0;
                  return (
                    <View key={line.id} style={styles.splitLine}>
                      <View style={styles.splitLineDetails}>
                        <Text numberOfLines={1} style={styles.splitLineName}>{line.name}　原數量 {line.quantity}</Text>
                        {!!line.choices.length && <Text numberOfLines={2} style={styles.note}>{line.choices.map((choice) => `${choice.displayText ?? choice.optionName}${choice.quantity > 1 ? ` ×${choice.quantity}` : ""}`).join("、")}</Text>}
                        <Text style={styles.splitCount}>移出 {moved}　·　留在原單 {line.quantity - moved}</Text>
                      </View>
                      <View style={styles.quantityControl}>
                        <FeedbackPressable accessibilityRole="button" accessibilityLabel={`減少${line.name}分單數量`} disabled={busy || moved === 0} onPress={() => setSplitQuantities((current) => ({ ...current, [line.id]: Math.max(0, (current[line.id] ?? 0) - 1) }))} style={[styles.stepButton, (busy || moved === 0) && styles.disabled]}><Text style={styles.stepText}>−</Text></FeedbackPressable>
                        <FeedbackPressable accessibilityRole="button" accessibilityLabel={`增加${line.name}分單數量`} disabled={busy || moved >= line.quantity} onPress={() => setSplitQuantities((current) => ({ ...current, [line.id]: Math.min(line.quantity, (current[line.id] ?? 0) + 1) }))} style={[styles.stepButton, (busy || moved >= line.quantity) && styles.disabled]}><Text style={styles.stepText}>＋</Text></FeedbackPressable>
                      </View>
                    </View>
                  );
                })}
                <FeedbackPressable accessibilityRole="button" disabled={busy || !canCommitSplit} onPress={() => void commitSplit(order)} style={[styles.splitConfirm, (busy || !canCommitSplit) && styles.disabled]}>
                  <Text style={styles.splitConfirmText}>{busy ? "保存中…" : `建立分單（${movedUnits} 件）`}</Text>
                </FeedbackPressable>
              </View>
            )}
          </View>
          </Fragment>
        );
      })}
    </View>
  );
}

function ActionButton({ label, primary, danger, success, disabled, onPress }: { label: string; primary?: boolean; danger?: boolean; success?: boolean; disabled?: boolean; onPress: () => void }) {
  return <FeedbackPressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={[styles.actionButton, primary && styles.actionPrimary, danger && styles.actionDanger, success && styles.actionSuccess, disabled && styles.disabled]}><Text style={[styles.actionText, primary && styles.actionPrimaryText, danger && styles.actionDangerText, success && styles.actionSuccessText]}>{label}</Text></FeedbackPressable>;
}

const styles = StyleSheet.create({
  list: { gap: 10, paddingBottom: 14 },
  empty: { minHeight: 180, alignItems: "center", justifyContent: "center", gap: 8, padding: 22 },
  emptyTitle: { color: "#292724", fontSize: 17, fontWeight: "900" },
  warning: { padding: 10, borderRadius: 9, backgroundColor: "#FFF0E8", color: "#963B17", fontSize: 12, lineHeight: 18, fontWeight: "700" },
  mergeBar: { flexDirection: "row", alignItems: "center", gap: 10, padding: 12, borderRadius: 11, borderWidth: 1, borderColor: "#E2DED7", backgroundColor: "#F8F4EE" },
  mergeCopy: { flex: 1, minWidth: 0, gap: 3 },
  mergeTitle: { color: "#292724", fontSize: 14, fontWeight: "900" },
  mergeButton: { minHeight: 42, paddingHorizontal: 14, borderRadius: 9, alignItems: "center", justifyContent: "center", backgroundColor: "#F15A24" },
  mergeButtonText: { color: "white", fontSize: 12, fontWeight: "900" },
  notice: { padding: 10, borderRadius: 9, backgroundColor: "#FFF0E8", color: "#963B17", fontSize: 12, lineHeight: 18, fontWeight: "700" },
  sectionHeading: { marginTop: 5, paddingHorizontal: 11, paddingVertical: 9, borderRadius: 9, backgroundColor: "#F0EFED", borderLeftWidth: 5, borderLeftColor: "#AFA49C" },
  sectionHeadingRemote: { backgroundColor: "#FFF0E8", borderLeftColor: "#F15A24" },
  sectionHeadingText: { color: "#51463D", fontSize: 14, fontWeight: "900" },
  sectionHeadingRemoteText: { color: "#963B17" },
  orderBlock: { gap: 8 },
  card: { flexDirection: "row", alignItems: "flex-start", gap: 10, padding: 12, borderWidth: 1, borderColor: "#E2DED7", borderRadius: 12, backgroundColor: "#FFFEFC" },
  select: { width: 38, height: 38, marginTop: 2, borderRadius: 10, borderWidth: 1, borderColor: "#D7CFC5", backgroundColor: "white", alignItems: "center", justifyContent: "center" },
  selectSelected: { borderColor: "#F15A24", backgroundColor: "#FFF0E8" },
  selectText: { color: "#8A8580", fontSize: 20, lineHeight: 22, fontWeight: "800" },
  selectTextSelected: { color: "#CE4B1D" },
  details: { flex: 1, minWidth: 0, gap: 4 },
  title: { color: "#292724", fontSize: 14, fontWeight: "900" },
  lockedNote: { color: "#963B17", fontSize: 11, fontWeight: "700" },
  meta: { color: "#8A8580", fontSize: 11, fontWeight: "700" },
  items: { color: "#51463D", fontSize: 12, lineHeight: 18 },
  note: { color: "#8A8580", fontSize: 11, lineHeight: 16 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 6, paddingTop: 5 },
  actionButton: { minHeight: 40, paddingHorizontal: 9, borderRadius: 8, borderWidth: 1, borderColor: "#E2DED7", backgroundColor: "white", alignItems: "center", justifyContent: "center" },
  actionPrimary: { borderColor: "#F15A24", backgroundColor: "#F15A24" },
  actionDanger: { borderColor: "#F2C7C7", backgroundColor: "#FFF3F3" },
  actionSuccess: { borderColor: "#4CA579", backgroundColor: "#2F9B68" },
  actionSuccessText: { color: "white" },
  remoteDetails: { padding: 9, borderRadius: 9, backgroundColor: "#FFF4EC", borderWidth: 1, borderColor: "#F2C7AA", gap: 4 },
  remoteContact: { color: "#8B3011", fontSize: 13, lineHeight: 18, fontWeight: "900" },
  carrierNotice: { paddingHorizontal: 8, paddingVertical: 5, borderRadius: 7, backgroundColor: "#EAF2FF", color: "#174A8B", fontSize: 12, fontWeight: "900" },
  remoteBadge: { alignSelf: "flex-start", color: "#21875A", backgroundColor: "#EAF6EF", borderRadius: 8, paddingHorizontal: 7, paddingVertical: 3, fontSize: 10, fontWeight: "900" },
  remotePickupNumber: { alignSelf: "flex-start", color: "#963B17", backgroundColor: "#FFF0E8", borderRadius: 8, paddingHorizontal: 9, paddingVertical: 5, fontSize: 14, fontWeight: "900" },
  actionText: { color: "#51463D", fontSize: 11, fontWeight: "800" },
  actionPrimaryText: { color: "white" },
  actionDangerText: { color: "#963B17" },
  splitEditor: { padding: 13, gap: 10, borderWidth: 1, borderColor: "#E8C6B3", borderRadius: 12, backgroundColor: "#FFF9F5" },
  splitTitle: { color: "#292724", fontSize: 14, fontWeight: "900" },
  splitLine: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 8, borderTopWidth: 1, borderColor: "#F0E3D9" },
  splitLineDetails: { flex: 1, minWidth: 0, gap: 2 },
  splitLineName: { color: "#292724", fontSize: 12, fontWeight: "800" },
  splitCount: { color: "#CE4B1D", fontSize: 11, fontWeight: "800" },
  quantityControl: { flexDirection: "row", gap: 6 },
  stepButton: { width: 40, height: 40, borderRadius: 9, borderWidth: 1, borderColor: "#E2DED7", backgroundColor: "white", alignItems: "center", justifyContent: "center" },
  stepText: { color: "#CE4B1D", fontSize: 22, fontWeight: "900" },
  splitConfirm: { minHeight: 44, borderRadius: 9, backgroundColor: "#F15A24", alignItems: "center", justifyContent: "center" },
  splitConfirmText: { color: "white", fontSize: 13, fontWeight: "900" },
  disabled: { opacity: 0.42 },
});
