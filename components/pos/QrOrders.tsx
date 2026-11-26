import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { getOrderStatus } from "@/lib/pos/orders";
import { lineTotal, money } from "@/lib/pos/types";
import type { Order } from "@/lib/pos/types";

type Props = {
  orders: Order[];
  onAccept: (orderId: string) => Promise<void>;
};

function orderTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("zh-TW", { hour12: true });
}

function orderPlace(order: Order) {
  return [order.mode, order.tableName, order.pickupNumber ? `牌號 ${order.pickupNumber}` : undefined]
    .filter(Boolean)
    .join(" · ");
}

export function QrOrders({ orders, onAccept }: Props) {
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const loadOrder = async (orderId: string) => {
    if (busyOrderId) return;
    setBusyOrderId(orderId);
    setError("");
    try {
      await onAccept(orderId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "掃碼訂單未載入；原購物車未變更。");
    } finally {
      setBusyOrderId(null);
    }
  };

  return <View style={styles.container}>
    <View style={styles.intro}>
      <Text style={styles.title}>掃碼訂單作業區</Text>
      <Text style={styles.copy}>同 Wi‑Fi 顧客送出的未收款訂單集中在這裡。接單只會把原訂單載入既有收銀車，不會視為已付款；完成人工收款後，原單才會出現在銷售單據。</Text>
      {!!orders.length && <Text style={styles.count}>{orders.length} 筆未收款掃碼訂單</Text>}
    </View>

    {orders.length ? orders.map((order) => {
      const status = getOrderStatus(order);
      const accepted = status === "已接單";
      const isBusy = busyOrderId === order.id;
      return <View key={order.id} style={styles.card}>
        <View style={styles.cardHeader}>
          <View style={styles.orderIdentity}>
            <Text style={styles.orderNumber}>#{order.number}</Text>
            <Text style={styles.meta}>{orderTime(order.createdAt)}</Text>
          </View>
          <View style={[styles.statusBadge, accepted ? styles.acceptedBadge : styles.pendingBadge]}>
            <Text style={[styles.statusText, accepted ? styles.acceptedText : styles.pendingText]}>{status}</Text>
          </View>
        </View>
        <Text style={styles.place}>{orderPlace(order)}</Text>
        {order.lines.map((line, index) => <View key={`${line.id}-${index}`} style={styles.line}>
          <View style={styles.lineInfo}>
            <Text style={styles.product}>{line.name} × {line.quantity}</Text>
            {line.choices.map((choice, choiceIndex) => <Text key={`${choice.optionId}-${choiceIndex}`} style={styles.choice}>
              {choice.groupName}：{choice.optionName}{choice.quantity > 1 ? ` × ${choice.quantity}` : ""}
            </Text>)}
          </View>
          <Text style={styles.amount}>{money(lineTotal(line))}</Text>
        </View>)}
        {order.note ? <Text style={styles.note}>備註：{order.note}</Text> : null}
        <View style={styles.totalRow}>
          <Text style={styles.totalLabel}>待人工收款</Text>
          <Text style={styles.totalAmount}>{money(order.subtotal)}</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          disabled={busyOrderId !== null}
          onPress={() => void loadOrder(order.id)}
          style={[styles.action, busyOrderId !== null && styles.disabled]}
        >
          <Text style={styles.actionText}>{isBusy ? "載入中…" : accepted ? "↻　恢復收銀車" : "✓　接單並載入收銀"}</Text>
        </Pressable>
      </View>;
    }) : <View style={styles.empty}>
      <Text style={styles.emptyTitle}>目前沒有待處理掃碼訂單</Text>
      <Text style={styles.emptyCopy}>顧客下單後，待接單及已接單未收款訂單都會集中顯示在這裡。</Text>
    </View>}
    {!!error && <Text accessibilityLiveRegion="assertive" style={styles.error}>{error}</Text>}
  </View>;
}

const styles = StyleSheet.create({
  container: { paddingVertical: 12, gap: 12 },
  intro: { padding: 14, gap: 7, borderRadius: 14, borderWidth: 1, borderColor: "#F5D5C4", backgroundColor: "#FFF5EE" },
  title: { color: "#302A26", fontSize: 17, fontWeight: "900" },
  copy: { color: "#716A64", fontSize: 12, lineHeight: 19 },
  count: { color: "#963B17", fontSize: 12, fontWeight: "900" },
  card: { padding: 14, gap: 10, borderRadius: 14, borderWidth: 1, borderColor: "#E7E1D9", backgroundColor: "white" },
  cardHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
  orderIdentity: { flex: 1, minWidth: 0, gap: 3 },
  orderNumber: { color: "#302A26", fontSize: 18, fontWeight: "900" },
  meta: { color: "#81766E", fontSize: 11 },
  statusBadge: { borderRadius: 18, paddingHorizontal: 12, paddingVertical: 7 },
  pendingBadge: { backgroundColor: "#FFF0E4" },
  acceptedBadge: { backgroundColor: "#EAF2FF" },
  statusText: { fontSize: 12, fontWeight: "900" },
  pendingText: { color: "#963B17" },
  acceptedText: { color: "#315E9E" },
  place: { color: "#5E5852", fontSize: 12, fontWeight: "800" },
  line: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 10, paddingVertical: 5, borderBottomWidth: 1, borderColor: "#F0ECE7" },
  lineInfo: { flex: 1, gap: 3 },
  product: { color: "#393633", fontSize: 13, fontWeight: "800" },
  choice: { color: "#86817D", fontSize: 11 },
  amount: { color: "#77716C", fontSize: 12, fontWeight: "700" },
  note: { color: "#716A64", fontSize: 11, lineHeight: 17 },
  totalRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingTop: 4 },
  totalLabel: { color: "#77716C", fontSize: 12, fontWeight: "800" },
  totalAmount: { color: "#CE4B1D", fontSize: 20, fontWeight: "900" },
  action: { minHeight: 46, paddingHorizontal: 14, borderRadius: 11, backgroundColor: "#F15A24", alignItems: "center", justifyContent: "center" },
  actionText: { color: "white", fontSize: 14, fontWeight: "900" },
  disabled: { opacity: 0.55 },
  empty: { minHeight: 170, padding: 22, alignItems: "center", justifyContent: "center", gap: 8 },
  emptyTitle: { color: "#302A26", fontSize: 16, fontWeight: "900", textAlign: "center" },
  emptyCopy: { color: "#81766E", fontSize: 12, lineHeight: 18, textAlign: "center" },
  error: { color: "#B14E55", fontSize: 12, fontWeight: "800", lineHeight: 18 },
});
