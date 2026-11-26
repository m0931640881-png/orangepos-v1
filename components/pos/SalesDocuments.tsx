import { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { getOrderStatus, ORDER_FILTERS, remainingReturnQuantity, returnedQuantity } from "@/lib/pos/orders";
import { lineTotal, money } from "@/lib/pos/types";
import type { Order, OrderStatus } from "@/lib/pos/types";

type Filter = (typeof ORDER_FILTERS)[number];
type ReversalStatus = "已反結帳";
type SalesDocumentsProps = {
  orders: Order[];
  onStatusChange: (orderId: string) => Promise<void>;
  onItemReturn: (orderId: string, lineId: string) => Promise<void>;
};

const statusColors: Record<OrderStatus, { background: string; text: string }> = {
  待接單: { background: "#F1F1F1", text: "#555555" },
  已接單: { background: "#EAF2FF", text: "#315E9E" },
  已結帳: { background: "#E9F6F0", text: "#238060" },
  已反結帳: { background: "#FFF3E5", text: "#A35B17" },
  已退貨: { background: "#FCEDEE", text: "#B14E55" },
};

function orderTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("zh-TW", { hour12: true });
}

function quantityCount(order: Order) {
  return order.lines.reduce((sum, line) => sum + line.quantity, 0);
}

function orderContext(order: Order) {
  return [order.mode, order.tableName, order.phoneNumber ? `電話 ${order.phoneNumber}` : undefined, order.pickupNumber ? `牌號 ${order.pickupNumber}` : undefined]
    .filter(Boolean)
    .join(" · ");
}

function StatusBadge({ status }: { status: OrderStatus }) {
  const color = statusColors[status];
  return <View style={[styles.statusBadge, { backgroundColor: color.background }]}><Text style={[styles.statusText, { color: color.text }]}>{status}</Text></View>;
}

function ActionButton({ label, onPress, tone = "normal" }: { label: string; onPress: () => void; tone?: "normal" | "danger" }) {
  return <Pressable onPress={onPress} style={[styles.actionButton, tone === "danger" && styles.actionDanger]}><Text style={[styles.actionText, tone === "danger" && styles.actionDangerText]}>{label}</Text></Pressable>;
}

export function SalesDocuments({ orders, onStatusChange, onItemReturn }: SalesDocumentsProps) {
  const [filter, setFilter] = useState<Filter>("全部");
  const [view, setView] = useState<"list" | "details" | "receipt" | "confirm">("list");
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [pendingStatus, setPendingStatus] = useState<ReversalStatus | null>(null);
  const [pendingItemReturnId, setPendingItemReturnId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const selectedOrder = orders.find((order) => order.id === selectedOrderId) ?? null;
  const filteredOrders = useMemo(
    () => filter === "全部" ? orders : orders.filter((order) => getOrderStatus(order) === filter),
    [filter, orders],
  );

  const openOrder = (order: Order, nextView: "details" | "receipt") => {
    setSelectedOrderId(order.id);
    setError("");
    setView(nextView);
  };

  const askForStatusChange = (status: ReversalStatus) => {
    setPendingStatus(status);
    setPendingItemReturnId(null);
    setError("");
    setView("confirm");
  };

  const askForItemReturn = (lineId: string) => {
    setPendingStatus(null);
    setPendingItemReturnId(lineId);
    setError("");
    setView("confirm");
  };

  const confirmStatusChange = async () => {
    if (!selectedOrder || busy || (!pendingStatus && !pendingItemReturnId)) return;
    setBusy(true);
    setError("");
    try {
      if (pendingItemReturnId) await onItemReturn(selectedOrder.id, pendingItemReturnId);
      else await onStatusChange(selectedOrder.id);
      setPendingStatus(null);
      setPendingItemReturnId(null);
      setView("details");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "本機單據更新失敗；原訂單與付款資料未變更。");
    } finally {
      setBusy(false);
    }
  };

  const backToList = () => {
    setView("list");
    setSelectedOrderId(null);
    setPendingStatus(null);
    setPendingItemReturnId(null);
    setError("");
  };

  if (view !== "list" && selectedOrder) {
    const status = getOrderStatus(selectedOrder);
    const history = selectedOrder.statusHistory?.length
      ? selectedOrder.statusHistory
      : [{ status, changedAt: selectedOrder.createdAt }];

    if (view === "confirm" && (pendingStatus || pendingItemReturnId)) {
      const returningItem = pendingItemReturnId !== null;
      const returnLine = returningItem ? selectedOrder.lines.find((line) => line.id === pendingItemReturnId) : undefined;
      const returnQuantity = returnLine ? remainingReturnQuantity(selectedOrder, returnLine.id) : 0;
      const returnAmount = returnLine ? lineTotal({ ...returnLine, quantity: returnQuantity }) : 0;
      return <View style={styles.subPage}>
        <Pressable onPress={() => { setPendingStatus(null); setPendingItemReturnId(null); setView("details"); }} style={styles.backButton}><Text style={styles.backText}>‹　返回訂單詳情</Text></Pressable>
        <View style={styles.confirmCard}>
          <Text style={styles.confirmTitle}>{returningItem ? "確認單品項退貨" : "確認反結帳"}</Text>
          <Text style={styles.confirmOrder}>訂單 #{selectedOrder.number}</Text>
          <Text style={styles.confirmCopy}>{returningItem && returnLine ? `僅退回「${returnLine.name}」× ${returnQuantity}，金額 ${money(returnAmount)}；其他商品與訂單付款紀錄不變。` : "此操作會將單據標記為「已反結帳」。"}</Text>
          <Text style={styles.confirmNote}>確認後只更新此裝置的退貨／單據紀錄，原訂單及付款資料會保留；不會呼叫外部金流或發起退款。</Text>
          {error ? <Text style={styles.errorText}>{error}</Text> : null}
          <View style={styles.confirmActions}>
            <ActionButton label="取消" onPress={() => { setPendingStatus(null); setPendingItemReturnId(null); setView("details"); }} />
            <Pressable disabled={busy || (returningItem && (!returnLine || returnQuantity <= 0))} onPress={() => void confirmStatusChange()} style={[styles.confirmButton, busy && styles.disabled]}><Text style={styles.confirmButtonText}>{busy ? "儲存中…" : returningItem ? "確認退貨此品項" : "確認反結帳"}</Text></Pressable>
          </View>
        </View>
      </View>;
    }

    if (view === "receipt") {
      return <View style={styles.subPage}>
        <View style={styles.subPageHeader}><Pressable onPress={() => setView("list")} style={styles.backButton}><Text style={styles.backText}>‹　返回單據</Text></Pressable><Text style={styles.previewOnly}>預覽模式 · 不會列印</Text></View>
        <View style={styles.receiptPaper}>
          <Text style={styles.receiptBrand}>橘點 POS</Text>
          <Text style={styles.receiptTitle}>銷售單據</Text>
          <View style={styles.receiptDivider} />
          <Text style={styles.receiptMeta}>訂單 #{selectedOrder.number}</Text>
          <Text style={styles.receiptMeta}>{orderTime(selectedOrder.createdAt)}</Text>
          <Text style={styles.receiptMeta}>{orderContext(selectedOrder)}</Text>
          <Text style={styles.receiptMeta}>狀態：{status}</Text>
          <View style={styles.receiptDivider} />
          {selectedOrder.lines.map((line, index) => <View key={`${line.id}-${index}`} style={styles.receiptLine}>
            <View style={styles.receiptLineInfo}>
              <Text style={styles.receiptProduct}>{line.name} × {line.quantity}{returnedQuantity(selectedOrder, line.id) > 0 ? ` · 已退 ${returnedQuantity(selectedOrder, line.id)}` : ""}</Text>
              {line.choices.map((choice, choiceIndex) => <Text key={`${choice.optionId}-${choiceIndex}`} style={styles.receiptChoice}>{choice.groupName}：{choice.optionName}{choice.quantity > 1 ? ` × ${choice.quantity}` : ""}</Text>)}
            </View>
            <Text style={styles.receiptAmount}>{money(lineTotal(line))}</Text>
          </View>)}
          <View style={styles.receiptDivider} />
          <View style={styles.receiptTotalRow}><Text style={styles.receiptTotalLabel}>訂單金額</Text><Text style={styles.receiptTotal}>{money(selectedOrder.subtotal)}</Text></View>
          <Text style={styles.receiptMeta}>付款：{selectedOrder.payments.map((payment) => `${payment.method} ${money(payment.amount)}`).join("／") || "無付款紀錄"}</Text>
          <Text style={styles.receiptMeta}>實收 {money(selectedOrder.received)}　找零 {money(selectedOrder.change)}</Text>
          {selectedOrder.note ? <Text style={styles.receiptNote}>備註：{selectedOrder.note}</Text> : null}
        </View>
      </View>;
    }

    return <View style={styles.subPage}>
      <Pressable onPress={backToList} style={styles.backButton}><Text style={styles.backText}>‹　返回銷售單據</Text></Pressable>
      <View style={styles.detailCard}>
        <View style={styles.cardHeader}>
          <View style={styles.orderIcon}><Text style={styles.orderIconText}>▤</Text></View>
          <View style={styles.headerText}><Text style={styles.orderNumber}>#{selectedOrder.number}</Text><Text style={styles.metaText}>{orderTime(selectedOrder.createdAt)} · {orderContext(selectedOrder)}</Text></View>
          <StatusBadge status={status}/>
        </View>
        <Text style={styles.sectionTitle}>商品明細</Text>
        {selectedOrder.lines.map((line, index) => {
          const returned = returnedQuantity(selectedOrder, line.id);
          const remaining = remainingReturnQuantity(selectedOrder, line.id);
          return <View key={`${line.id}-${index}`} style={styles.itemDetailBlock}>
            <View style={styles.detailLine}>
              <View style={styles.lineInfo}><Text style={styles.productName}>{line.name} × {line.quantity}</Text>{line.choices.map((choice, choiceIndex) => <Text key={`${choice.optionId}-${choiceIndex}`} style={styles.choiceText}>{choice.groupName}：{choice.optionName}{choice.quantity > 1 ? ` × ${choice.quantity}` : ""}</Text>)}</View>
              <Text style={styles.lineAmount}>{money(lineTotal(line))}</Text>
            </View>
            {returned > 0 ? <Text style={styles.returnedText}>已退回 {returned}／{line.quantity}</Text> : null}
            {status === "已結帳" && remaining > 0 ? <Pressable style={styles.itemReturnButton} onPress={() => askForItemReturn(line.id)}><Text style={styles.itemReturnText}>↩　退貨此品項{remaining > 1 ? `（${remaining} 件）` : ""}</Text></Pressable> : null}
          </View>;
        })}
        <View style={styles.totalRow}><Text style={styles.totalLabel}>訂單金額</Text><Text style={styles.totalAmount}>{money(selectedOrder.subtotal)}</Text></View>
        <Text style={styles.sectionTitle}>付款紀錄</Text>
        {selectedOrder.payments.length ? selectedOrder.payments.map((payment, index) => <View key={`${payment.method}-${index}`} style={styles.paymentRow}><Text style={styles.metaText}>{payment.method}</Text><Text style={styles.paymentAmount}>{money(payment.amount)}</Text></View>) : <Text style={styles.metaText}>無付款紀錄</Text>}
        <View style={styles.paymentRow}><Text style={styles.metaText}>實收／找零</Text><Text style={styles.paymentAmount}>{money(selectedOrder.received)} ／ {money(selectedOrder.change)}</Text></View>
        {selectedOrder.note ? <Text style={styles.noteText}>備註：{selectedOrder.note}</Text> : null}
        {selectedOrder.itemReturns?.length ? <>
          <Text style={styles.sectionTitle}>品項退貨紀錄</Text>
          {selectedOrder.itemReturns.map((event, index) => <View key={`${event.lineId}-${event.returnedAt}-${index}`} style={styles.historyRow}><View style={[styles.historyDot, styles.returnHistoryDot]}/><Text style={styles.metaText}>{selectedOrder.lines.find((line) => line.id === event.lineId)?.name ?? "商品"} × {event.quantity}　{orderTime(event.returnedAt)}</Text></View>)}
        </> : null}
        <Text style={styles.sectionTitle}>狀態歷程</Text>
        {history.map((event, index) => <View key={`${event.status}-${event.changedAt}-${index}`} style={styles.historyRow}><View style={styles.historyDot}/><Text style={styles.metaText}>{event.status}　{orderTime(event.changedAt)}</Text></View>)}
        <View style={styles.detailActions}>
          {status === "已結帳" ? <ActionButton label="↶　反結帳" tone="danger" onPress={() => askForStatusChange("已反結帳")}/> : null}
          <ActionButton label="▣　單據預覽" onPress={() => setView("receipt")}/>
        </View>
      </View>
    </View>;
  }

  return <View style={styles.listPage}>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterScroller} contentContainerStyle={styles.filterRow}>
      {ORDER_FILTERS.map((item) => <Pressable key={item} onPress={() => setFilter(item)} style={[styles.filterChip, filter === item && styles.filterChipActive]}><Text style={[styles.filterText, filter === item && styles.filterTextActive]}>{item}</Text></Pressable>)}
    </ScrollView>
    {filteredOrders.length ? filteredOrders.map((order) => {
      const status = getOrderStatus(order);
      const canChangeStatus = status === "已結帳";
      return <View key={order.id} style={styles.salesCard}>
        <View style={styles.cardHeader}>
          <View style={styles.orderIcon}><Text style={styles.orderIconText}>▤</Text></View>
          <View style={styles.headerText}><Text style={styles.orderNumber}>#{order.number}</Text><Text style={styles.metaText}>{orderTime(order.createdAt)} · {orderContext(order)}</Text></View>
          <StatusBadge status={status}/>
        </View>
        <View style={styles.summaryRow}><View style={styles.modeBadge}><Text style={styles.modeText}>{order.mode}</Text></View><Text style={styles.metaText}>{quantityCount(order)} 件商品</Text></View>
        {order.lines.map((line, index) => { const returned = returnedQuantity(order, line.id); return <View key={`${line.id}-${index}`} style={styles.itemRow}><Text style={styles.itemName}>{line.name} × {line.quantity}{returned ? ` · 已退 ${returned}` : ""}</Text><Text style={styles.itemAmount}>{money(lineTotal(line))}</Text></View>; })}
        <View style={styles.listTotalRow}><Text style={styles.totalLabel}>訂單金額</Text><Text style={styles.totalAmount}>{money(order.subtotal)}</Text></View>
        <View style={styles.actionRow}>
          <ActionButton label="◎　查看詳情" onPress={() => openOrder(order, "details")}/>
          {canChangeStatus ? <>
            <ActionButton label="↶　反結帳" tone="danger" onPress={() => { setSelectedOrderId(order.id); askForStatusChange("已反結帳"); }}/>
          </> : null}
          <ActionButton label="▣　單據預覽" onPress={() => openOrder(order, "receipt")}/>
        </View>
      </View>;
    }) : <View style={styles.emptyState}><Text style={styles.emptyTitle}>此狀態沒有本機單據</Text><Text style={styles.emptyCopy}>{filter === "全部" ? "完成付款後，銷售單據會顯示在這裡。" : `目前沒有「${filter}」的銷售單據。`}</Text></View>}
  </View>;
}

const styles = StyleSheet.create({
  listPage: { paddingVertical: 12, gap: 10 },
  filterScroller: { flexGrow: 0 },
  filterRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingBottom: 4 },
  filterChip: { minHeight: 42, paddingHorizontal: 16, borderRadius: 22, backgroundColor: "white", borderWidth: 1, borderColor: "#E9E5DF", alignItems: "center", justifyContent: "center" },
  filterChipActive: { backgroundColor: "#29272A", borderColor: "#29272A" },
  filterText: { color: "#77716C", fontWeight: "800", fontSize: 13 },
  filterTextActive: { color: "white" },
  salesCard: { backgroundColor: "white", borderWidth: 1, borderColor: "#EAE6E0", borderRadius: 18, padding: 16, marginBottom: 12, gap: 12 },
  cardHeader: { flexDirection: "row", alignItems: "center", gap: 12 },
  orderIcon: { width: 54, height: 54, borderRadius: 16, backgroundColor: "#FFF0E9", alignItems: "center", justifyContent: "center" },
  orderIconText: { color: "#CE4B1D", fontSize: 26, fontWeight: "700" },
  headerText: { flex: 1, minWidth: 0, gap: 3 },
  orderNumber: { color: "#29272A", fontSize: 19, fontWeight: "900" },
  metaText: { color: "#86817D", fontSize: 12, lineHeight: 18 },
  statusBadge: { borderRadius: 22, paddingHorizontal: 14, paddingVertical: 9, alignItems: "center", justifyContent: "center" },
  statusText: { fontSize: 13, fontWeight: "900" },
  summaryRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingTop: 2 },
  modeBadge: { minHeight: 34, paddingHorizontal: 15, borderRadius: 18, backgroundColor: "#F1F1F1", alignItems: "center", justifyContent: "center" },
  modeText: { color: "#45413E", fontSize: 13, fontWeight: "900" },
  itemRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  itemName: { flex: 1, color: "#393633", fontSize: 14 },
  itemAmount: { color: "#77716C", fontSize: 14 },
  listTotalRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderTopWidth: 1, borderColor: "#EAE6E0", paddingTop: 12 },
  totalLabel: { color: "#86817D", fontSize: 13 },
  totalAmount: { color: "#CE4B1D", fontSize: 21, fontWeight: "900" },
  actionRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingTop: 2 },
  actionButton: { flexGrow: 1, flexBasis: 145, minHeight: 46, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: "#E7E3DD", backgroundColor: "white", alignItems: "center", justifyContent: "center" },
  actionText: { color: "#29272A", fontSize: 13, fontWeight: "900", textAlign: "center" },
  actionDanger: { backgroundColor: "#FFF1F1", borderColor: "#FBE2E2" },
  actionDangerText: { color: "#AD5252" },
  emptyState: { minHeight: 180, alignItems: "center", justifyContent: "center", padding: 22 },
  emptyTitle: { color: "#29272A", fontSize: 18, fontWeight: "900", marginBottom: 8 },
  emptyCopy: { color: "#86817D", fontSize: 13, textAlign: "center", lineHeight: 20 },
  subPage: { paddingVertical: 10, gap: 12 },
  backButton: { alignSelf: "flex-start", paddingVertical: 6, paddingHorizontal: 2 },
  backText: { color: "#CE4B1D", fontSize: 14, fontWeight: "900" },
  detailCard: { backgroundColor: "white", borderWidth: 1, borderColor: "#EAE6E0", borderRadius: 18, padding: 16, gap: 10 },
  sectionTitle: { color: "#29272A", fontSize: 14, fontWeight: "900", marginTop: 8 },
  itemDetailBlock: { gap: 5 },
  returnedText: { color: "#AD5252", fontSize: 11, fontWeight: "800" },
  itemReturnButton: { alignSelf: "flex-start", minHeight: 34, paddingHorizontal: 12, borderRadius: 10, backgroundColor: "#FFF1F1", justifyContent: "center" },
  itemReturnText: { color: "#AD5252", fontSize: 12, fontWeight: "900" },
  detailLine: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 10, borderBottomWidth: 1, borderColor: "#F0ECE7", paddingBottom: 8 },
  lineInfo: { flex: 1, gap: 3 },
  productName: { color: "#393633", fontSize: 14, fontWeight: "700" },
  choiceText: { color: "#86817D", fontSize: 12 },
  lineAmount: { color: "#77716C", fontSize: 14 },
  totalRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 8 },
  paymentRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 5 },
  paymentAmount: { color: "#393633", fontSize: 13, fontWeight: "800" },
  noteText: { color: "#77716C", fontSize: 12, marginTop: 4 },
  historyRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 3 },
  historyDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: "#268365" },
  returnHistoryDot: { backgroundColor: "#AD5252" },
  detailActions: { flexDirection: "row", flexWrap: "wrap", gap: 8, borderTopWidth: 1, borderColor: "#EAE6E0", paddingTop: 12, marginTop: 6 },
  subPageHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  previewOnly: { color: "#238060", fontSize: 11, fontWeight: "800" },
  receiptPaper: { backgroundColor: "white", borderWidth: 1, borderColor: "#EAE6E0", borderRadius: 12, padding: 22, maxWidth: 560, width: "100%", alignSelf: "center", gap: 7 },
  receiptBrand: { color: "#CE4B1D", fontSize: 17, fontWeight: "900", textAlign: "center" },
  receiptTitle: { color: "#29272A", fontSize: 19, fontWeight: "900", textAlign: "center", marginBottom: 6 },
  receiptDivider: { height: 1, backgroundColor: "#EAE6E0", marginVertical: 6 },
  receiptMeta: { color: "#55514D", fontSize: 12 },
  receiptLine: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 10, paddingVertical: 4 },
  receiptLineInfo: { flex: 1, gap: 3 },
  receiptProduct: { color: "#393633", fontSize: 13, fontWeight: "800" },
  receiptChoice: { color: "#86817D", fontSize: 11 },
  receiptAmount: { color: "#55514D", fontSize: 12 },
  receiptTotalRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  receiptTotalLabel: { color: "#77716C", fontSize: 13 },
  receiptTotal: { color: "#CE4B1D", fontSize: 20, fontWeight: "900" },
  receiptNote: { color: "#55514D", fontSize: 12, marginTop: 6 },
  confirmCard: { backgroundColor: "white", borderWidth: 1, borderColor: "#EAE6E0", borderRadius: 18, padding: 20, gap: 12 },
  confirmTitle: { color: "#29272A", fontSize: 20, fontWeight: "900" },
  confirmOrder: { color: "#CE4B1D", fontSize: 16, fontWeight: "800" },
  confirmCopy: { color: "#393633", fontSize: 14, lineHeight: 21 },
  confirmNote: { color: "#77716C", fontSize: 12, lineHeight: 19, backgroundColor: "#FFF8EF", padding: 12, borderRadius: 10 },
  errorText: { color: "#B14E55", fontSize: 12, fontWeight: "700" },
  confirmActions: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4 },
  confirmButton: { flexGrow: 1, minHeight: 46, minWidth: 170, paddingHorizontal: 16, backgroundColor: "#CE4B1D", borderRadius: 12, alignItems: "center", justifyContent: "center" },
  confirmButtonText: { color: "white", fontSize: 14, fontWeight: "900" },
  disabled: { opacity: 0.55 },
});
