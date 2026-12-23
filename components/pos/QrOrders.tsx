import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import { useEffect, useRef, useState } from "react";
import { AdaptiveText as Text } from "@/components/pos/AdaptiveTypography";
import { StyleSheet, Switch, View } from "react-native";
import { getOrderStatus } from "@/lib/pos/orders";
import { lineTotal, money } from "@/lib/pos/types";
import type { Order, ScanOrderMode } from "@/lib/pos/types";
import { formatRemotePickupLabel } from "@/lib/pos/remote-order-sync";

type Props = {
  orders: Order[];
  scanOrderMode: ScanOrderMode;
  onAccept: (orderId: string) => Promise<void>;
  onUpdateFulfillment?: (orderId: string, status: import("@/lib/pos/types").PeerFulfillmentStatus) => Promise<void>;
  cloudScanPermission: boolean;
  cloudScanEnabled: boolean;
  storeOpen: boolean;
  onToggleCloudScan: (enabled: boolean) => Promise<void>;
};

function orderTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("zh-TW", { hour12: true });
}

function orderPlace(order: Order) {
  const kind = order.sourceType === "remote" || order.remoteOrderId
    ? "遠端掃碼"
    : order.mode === "內用" ? `內用${order.tableName ? `（${order.tableName}）` : "（未指定桌號）"}`
      : order.mode === "外帶" ? "外帶" : "電話訂購";
  const pickupLabel = order.sourceType === "remote" || order.remoteOrderId
    ? formatRemotePickupLabel(order.pickupNumber)
    : order.pickupNumber ? `牌號 ${order.pickupNumber}` : undefined;
  return [kind, pickupLabel]
    .filter(Boolean)
    .join(" · ");
}

export function QrOrders({ orders, scanOrderMode, onAccept, onUpdateFulfillment, cloudScanPermission, cloudScanEnabled, storeOpen, onToggleCloudScan }: Props) {
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [toggleBusy, setToggleBusy] = useState(false);
  const [error, setError] = useState("");
  const [flash, setFlash] = useState(false);
  const notifiedRef = useRef(new Set<string>());

  useEffect(() => {
    const pending = orders.filter((order) => getOrderStatus(order) === "待接單");
    const fresh = pending.filter((order) => !notifiedRef.current.has(order.id));
    fresh.forEach((order) => notifiedRef.current.add(order.id));
    if (!pending.length) return;
    let audio: AudioContext | null = null;
    const beep = () => { try { const Ctx = window.AudioContext; if (!Ctx) return; audio ??= new Ctx(); if (audio.state === "suspended") void audio.resume(); const oscillator = audio.createOscillator(); const gain = audio.createGain(); oscillator.frequency.value = 880; gain.gain.value = 0.04; oscillator.connect(gain); gain.connect(audio.destination); oscillator.start(); oscillator.stop(audio.currentTime + 0.12); } catch { /* autoplay policy may block; visual alert remains */ } };
    beep(); setFlash(true);
    const timer = setInterval(() => { setFlash((value) => !value); beep(); }, 1100);
    return () => { clearInterval(timer); if (audio) void audio.close().catch(() => undefined); setFlash(false); };
  }, [orders]);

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
      <Text style={styles.copy}>{scanOrderMode === "automatic" ? "自動模式：收到同 Wi‑Fi、SAF 或客人 QR 新單後會直接保存至掛單區，並依打印機設定列印廚房單／叫號單及語音提醒。" : "手動模式：同 Wi‑Fi、SAF 與客人 QR 新單集中於此；標示來源並提醒店員，確認接單後直接載入主購物車，可結帳或掛單。"} 結帳與報表留存在店家本機。</Text>
      <View style={styles.cloudToggle}>
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={styles.cloudToggleTitle}>開放掃碼點餐</Text>
          <Text style={styles.cloudToggleHint}>{!cloudScanPermission ? "總部尚未開通掃碼點餐權限" : !storeOpen ? "已打烊；遠端訂單輪詢暫停" : cloudScanEnabled ? "雲端接單已開啟；每 8 秒檢查一次" : "關閉時停止雲端輪詢與顧客送單"}</Text>
        </View>
        <Switch value={cloudScanEnabled} disabled={!cloudScanPermission || toggleBusy} onValueChange={(enabled) => {
          setToggleBusy(true); setError("");
          void onToggleCloudScan(enabled).catch((cause) => setError(cause instanceof Error ? cause.message : "掃碼點餐設定更新失敗。")).finally(() => setToggleBusy(false));
        }}/>
      </View>
      {!!orders.length && <Text style={styles.count}>{orders.length} 筆未收款掃碼訂單</Text>}
    </View>

    {orders.length ? orders.map((order) => {
      const status = getOrderStatus(order);
      const accepted = status === "已接單";
      const isBusy = busyOrderId === order.id;
      return <View key={order.id} style={[styles.card, getOrderStatus(order) === "待接單" && flash && styles.alertCard]}>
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
        <Text style={styles.source}>{order.sourceType === "remote" || order.remoteOrderId ? "遠端掃碼／小助手傳入" : order.firebaseOnlineOrderId ? "遠端掃碼點餐" : order.p2pPayment ? "舊版遠端點餐" : "客人同 Wi‑Fi QR 點餐"}</Text>
        {order.p2pPayment && <View style={styles.peerDetails}>
          {!!order.customerName && <Text style={styles.peerDetail}>取餐人：{order.customerName}</Text>}
          {!!order.phoneNumber && <Text style={styles.peerDetail}>電話：{order.phoneNumber}</Text>}
          {!!order.pickupTime && <Text style={styles.peerDetail}>預計取餐：{order.pickupTime}</Text>}
          <Text style={styles.peerPayment}>{order.p2pPayment.status === "awaiting-verification"
            ? `待核帳：${order.p2pPayment.method === "bank-transfer" ? `轉帳末五碼 ${order.p2pPayment.transferLastFive ?? "未提供"}` : "LINE Pay"}`
            : order.p2pPayment.status === "awaiting-collection" ? "現場付款待收款" : "已收款"}</Text>
        </View>}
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
        <FeedbackPressable
          accessibilityRole="button"
          disabled={busyOrderId !== null}
          onPress={() => void loadOrder(order.id)}
          style={[styles.action, busyOrderId !== null && styles.disabled]}
        >
          <Text style={styles.actionText}>{isBusy ? "處理中…" : accepted ? "↻　恢復收銀車" : scanOrderMode === "automatic" ? "✓　接單並轉入掛單" : "✓　確認接單並載入購物車"}</Text>
        </FeedbackPressable>
        {order.p2pPayment && onUpdateFulfillment ? <View style={styles.fulfillmentBox}>
          <Text style={styles.fulfillmentStatus}>履約：{order.fulfillmentStatus ?? "待接單"}</Text>
          {order.fulfillmentStatus !== "已結案" ? <FeedbackPressable accessibilityRole="button" disabled={busyOrderId !== null} onPress={() => {
            const next = order.fulfillmentStatus === "待接單" || !order.fulfillmentStatus ? "製作中" : order.fulfillmentStatus === "製作中" ? "已完成" : "已結案";
            setBusyOrderId(order.id);
            void onUpdateFulfillment(order.id, next).catch((cause) => setError(cause instanceof Error ? cause.message : "履約狀態更新失敗。" )).finally(() => setBusyOrderId(null));
          }} style={[styles.fulfillmentAction, busyOrderId !== null && styles.disabled]}><Text style={styles.fulfillmentActionText}>{order.fulfillmentStatus === "待接單" || !order.fulfillmentStatus ? "開始製作" : order.fulfillmentStatus === "製作中" ? "已完成・通知取餐" : "已結案"}</Text></FeedbackPressable> : null}
        </View> : null}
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
  cloudToggle: { minHeight: 54, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 11, borderRadius: 10, backgroundColor: "white", borderWidth: 1, borderColor: "#E7E1D9" },
  cloudToggleTitle: { color: "#302A26", fontSize: 12, fontWeight: "900" },
  cloudToggleHint: { color: "#716A64", fontSize: 10, lineHeight: 14 },
  title: { color: "#302A26", fontSize: 17, fontWeight: "900" },
  copy: { color: "#716A64", fontSize: 12, lineHeight: 19 },
  count: { color: "#963B17", fontSize: 12, fontWeight: "900" },
  card: { padding: 14, gap: 10, borderRadius: 14, borderWidth: 1, borderColor: "#E7E1D9", backgroundColor: "white" },
  alertCard: { borderColor: "#D83B32", borderWidth: 3, backgroundColor: "#FFF0EC" },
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
  fulfillmentBox: { gap: 7, padding: 10, borderRadius: 9, backgroundColor: "#F1F7F2" },
  fulfillmentStatus: { color: "#345C40", fontSize: 12, fontWeight: "900" },
  fulfillmentAction: { minHeight: 40, alignItems: "center", justifyContent: "center", borderRadius: 8, paddingHorizontal: 10, backgroundColor: "#278052" },
  fulfillmentActionText: { color: "white", fontSize: 12, fontWeight: "900" },
  source: { color: "#8B4D2D", fontSize: 11, fontWeight: "900" },
  peerDetails: { padding: 9, gap: 4, borderRadius: 9, backgroundColor: "#F8F5F0" },
  peerDetail: { color: "#5E5852", fontSize: 11, fontWeight: "700" },
  peerPayment: { color: "#965016", fontSize: 11, fontWeight: "900", marginTop: 2 },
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
