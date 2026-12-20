import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import { useState } from "react";
import QRCode from "react-native-qrcode-svg";
import { AdaptiveText as Text } from "@/components/pos/AdaptiveTypography";
import { StyleSheet, Switch, View } from "react-native";
import { LAN_ORDER_PORT } from "@/lib/pos/lan-order-server.types";
import { exportQrLabels } from "@/lib/pos/qr-label-export";

export type QrOrderingStatus = "stopped" | "starting" | "running" | "background-stopped" | "error";

type Props = {
  supported: boolean;
  status: QrOrderingStatus;
  ipAddress: string;
  error: string;
  tables: string[];
  pendingCount: number;
  scanOrderVisualReminderEnabled: boolean;
  onRefreshIp: () => void;
  onStart: () => void;
  onStop: () => void;
  onToggleScanOrderVisualReminder: (enabled: boolean) => Promise<void>;
};

function qrUrl(ipAddress: string) {
  return `http://${ipAddress}:${LAN_ORDER_PORT}/order`;
}

function QrCard({ title, subtitle, url }: { title: string; subtitle: string; url: string }) {
  return <View style={styles.qrCard}>
    <View style={styles.qrArt}><QRCode value={url} size={136} quietZone={6} ecl="M"/></View>
    <View style={styles.qrInfo}><Text style={styles.qrTitle}>{title}</Text><Text style={styles.qrSubtitle}>{subtitle}</Text><Text selectable style={styles.qrUrl}>{url}</Text></View>
  </View>;
}

export function QrOrderingPanel({ supported, status, ipAddress, error, tables, pendingCount, scanOrderVisualReminderEnabled, onRefreshIp, onStart, onStop, onToggleScanOrderVisualReminder }: Props) {
  const [exportingLabels, setExportingLabels] = useState(false);
  const [exportMessage, setExportMessage] = useState("");
  const [exportError, setExportError] = useState("");
  const [reminderBusy, setReminderBusy] = useState(false);
  const [reminderError, setReminderError] = useState("");
  const running = status === "running";
  const qrLabels = ipAddress ? [{
    title: "內用／外帶點餐",
    subtitle: tables.length ? "掃描後選內用或外帶；內用需先選桌號，送單後至櫃檯結帳" : "目前尚未設定桌號；顧客可選外帶，內用需先在 POS 建立桌號",
    url: qrUrl(ipAddress),
  }] : [];
  const handleExportLabels = async () => {
    if (qrLabels.length === 0 || exportingLabels) return;
    setExportingLabels(true);
    setExportMessage("");
    setExportError("");
    try {
      const method = await exportQrLabels(qrLabels);
      setExportMessage(method === "shared-pdf"
        ? "已開啟系統分享；可選擇儲存 PDF 或交由印表機列印。"
        : "已開啟列印視窗；可選擇印表機或另存為 PDF。");
    } catch (cause) {
      setExportError(cause instanceof Error ? cause.message : "無法輸出 QR 標籤，請稍後再試。");
    } finally {
      setExportingLabels(false);
    }
  };
  const statusText = status === "running" ? "運作中 · 背景接單通知已啟動"
    : status === "starting" ? "正在啟動本機服務…"
      : status === "background-stopped" ? "背景服務已停止，請回到前景確認並重新啟動"
        : status === "error" ? "服務尚未啟動"
          : "服務已停止";
  return <View style={styles.container}>
    <View style={styles.noticeCard}>
      <Text style={styles.title}>同 Wi‑Fi 自助掃碼點餐</Text>
      <Text style={styles.copy}>顧客手機必須連接同一店內 Wi‑Fi。訂單只送至這台平板本機 POS，不經付費雲端、不支援遠端下單，也不會自動傳 LINE 通知。</Text>
      <Text style={styles.copy}>Android 自訂建置啟動服務後會顯示持續通知，切換到其他 App 時仍可接單。不要在系統設定中強制停止 App；Wi‑Fi 中斷、裝置重啟或白牌平板省電策略仍可能中止服務，請回到 POS 確認狀態並重新啟動。</Text>
    </View>
    <View style={styles.reminderCard}>
      <View style={styles.reminderCopy}>
        <Text style={styles.cardTitle}>掃碼新單視覺提醒</Text>
        <Text style={styles.copy}>開啟後，新待接單以紅燈提醒；新菜單同步與加點更新以綠燈提醒。此設定不影響提示音。</Text>
        {!!reminderError && <Text accessibilityLiveRegion="assertive" style={styles.error}>{reminderError}</Text>}
      </View>
      <Switch accessibilityRole="switch" accessibilityLabel="掃碼新單視覺提醒（新訂單紅燈／新菜單綠燈）" value={scanOrderVisualReminderEnabled} disabled={reminderBusy} onValueChange={(enabled) => {
        setReminderBusy(true);
        setReminderError("");
        void onToggleScanOrderVisualReminder(enabled).catch((cause) => setReminderError(cause instanceof Error ? cause.message : "視覺提醒設定保存失敗。")).finally(() => setReminderBusy(false));
      }}/>
    </View>
    {!supported && <View style={styles.warning}><Text style={styles.warningText}>只有含原生 TCP 與 Android 前景服務模組的 Android 自訂建置支援背景接單；Web Preview、Expo Go 與 iOS 不支援，也不會向第三方查詢 IP。</Text></View>}
    <View style={styles.serviceCard}>
      <View style={{ flex: 1 }}><Text style={styles.cardTitle}>本機服務</Text><Text style={[styles.status, running && styles.statusRunning]}>{statusText}</Text><Text style={styles.ipText}>平板區網 IP：{ipAddress || "尚未讀取"}　·　連接埠 {LAN_ORDER_PORT}</Text></View>
      <View style={styles.actionRow}>
        <FeedbackPressable disabled={!supported || status === "starting"} onPress={onRefreshIp} style={[styles.secondaryButton, (!supported || status === "starting") && styles.disabled]}><Text style={styles.secondaryText}>重新讀取 IP</Text></FeedbackPressable>
        {running
          ? <FeedbackPressable onPress={onStop} style={styles.stopButton}><Text style={styles.stopText}>停止服務</Text></FeedbackPressable>
          : <FeedbackPressable disabled={!supported || status === "starting"} onPress={onStart} style={[styles.startButton, (!supported || status === "starting") && styles.disabled]}><Text style={styles.startText}>{status === "starting" ? "啟動中…" : "啟動服務並顯示通知"}</Text></FeedbackPressable>}
      </View>
      {!!error && <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
      {pendingCount > 0 && <Text style={styles.pending}>POS 目前有 {pendingCount} 筆掃碼訂單等待接單；請至獨立「掃碼訂單」區處理。已接單但尚未人工收款的訂單也會留在該區。</Text>}
    </View>
    <View style={styles.warning}><Text style={styles.warningText}>建議在路由器為收銀平板設定 DHCP 保留，避免 IP 改變後舊 QR 失效；店內 Wi‑Fi 需允許裝置彼此連線，訪客隔離／AP Isolation 可能阻擋送單。更換 IP 後請重新讀取並更新 QR 標籤。</Text></View>
    {ipAddress ? <>
      {!running && <Text style={styles.offlineNotice}>目前服務已停止，掃描下方標籤暫時無法送單。</Text>}
      <Text style={styles.sectionTitle}>通用點餐 QR 標籤</Text>
      <FeedbackPressable disabled={exportingLabels || qrLabels.length === 0} onPress={handleExportLabels} style={[styles.exportButton, exportingLabels && styles.disabled]}>
        <Text style={styles.exportButtonText}>{exportingLabels ? "正在準備標籤…" : "輸出／列印 QR 標籤"}</Text>
      </FeedbackPressable>
      <Text style={styles.exportHint}>只需張貼這一張通用標籤。顧客掃描後先選內用或外帶；選內用時會從 POS 桌號清單選擇桌號。Android／iOS 會產生 PDF 並開啟系統分享；Web 可列印或另存 PDF。</Text>
      {!!exportMessage && <Text accessibilityLiveRegion="polite" style={styles.exportMessage}>{exportMessage}</Text>}
      {!!exportError && <Text accessibilityLiveRegion="assertive" style={styles.error}>{exportError}</Text>}
      <QrCard title="內用／外帶點餐" subtitle={tables.length ? "內用先選桌號，外帶直接點餐" : "尚未建立桌號；請先到 POS 桌號管理新增"} url={qrUrl(ipAddress)}/>
    </> : <Text style={styles.empty}>讀取到有效的店內 Wi‑Fi IPv4 後，這裡會產生可列印或截圖保存的 QR 標籤。</Text>}
  </View>;
}

const styles = StyleSheet.create({
  container: { gap: 12, paddingVertical: 12 },
  noticeCard: { padding: 14, borderRadius: 14, backgroundColor: "#FFF5EE", borderWidth: 1, borderColor: "#F5D5C4", gap: 7 },
  title: { fontSize: 17, fontWeight: "900", color: "#302A26" },
  copy: { fontSize: 12, color: "#716A64", lineHeight: 18 },
  serviceCard: { padding: 14, borderRadius: 14, borderWidth: 1, borderColor: "#E7E1D9", backgroundColor: "white", gap: 9 },
  cardTitle: { color: "#302A26", fontSize: 14, fontWeight: "900" },
  status: { fontSize: 12, fontWeight: "800", color: "#887F77", marginTop: 4 },
  statusRunning: { color: "#278052" },
  ipText: { color: "#5E5852", fontSize: 12, marginTop: 4 },
  actionRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4 },
  secondaryButton: { minHeight: 42, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: "#E7E1D9", alignItems: "center", justifyContent: "center" },
  secondaryText: { color: "#5E5852", fontSize: 12, fontWeight: "800" },
  startButton: { minHeight: 42, paddingHorizontal: 14, borderRadius: 10, backgroundColor: "#F15A24", alignItems: "center", justifyContent: "center" },
  startText: { color: "white", fontSize: 12, fontWeight: "900" },
  stopButton: { minHeight: 42, paddingHorizontal: 14, borderRadius: 10, borderWidth: 1, borderColor: "#E7B6A4", backgroundColor: "#FFF4EF", alignItems: "center", justifyContent: "center" },
  stopText: { color: "#B7431C", fontSize: 12, fontWeight: "900" },
  disabled: { opacity: 0.5 },
  error: { color: "#B14E55", fontSize: 12, fontWeight: "800", lineHeight: 18 },
  pending: { color: "#9B401C", fontSize: 12, fontWeight: "900", padding: 9, backgroundColor: "#FFF0E4", borderRadius: 9 },
  warning: { padding: 12, borderRadius: 11, backgroundColor: "#FFF8E8", borderWidth: 1, borderColor: "#F3E0AD" },
  warningText: { color: "#765A22", fontSize: 11, lineHeight: 17, fontWeight: "600" },
  offlineNotice: { color: "#B7431C", fontSize: 12, fontWeight: "800" },
  sectionTitle: { fontSize: 15, fontWeight: "900", color: "#302A26", marginTop: 3 },
  exportButton: { minHeight: 46, paddingHorizontal: 16, borderRadius: 11, backgroundColor: "#F15A24", alignItems: "center", justifyContent: "center" },
  exportButtonText: { color: "white", fontSize: 13, fontWeight: "900" },
  exportHint: { color: "#716A64", fontSize: 11, lineHeight: 16 },
  exportMessage: { color: "#278052", fontSize: 12, fontWeight: "800", lineHeight: 18 },
  qrCard: { flexDirection: "row", alignItems: "center", gap: 12, padding: 10, borderRadius: 13, backgroundColor: "white", borderWidth: 1, borderColor: "#E7E1D9" },
  reminderCard: { minHeight: 72, flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: "#E7E1D9", backgroundColor: "white" },
  reminderCopy: { flex: 1, minWidth: 0, gap: 4 },
  qrArt: { width: 154, height: 154, flexShrink: 0, alignItems: "center", justifyContent: "center", backgroundColor: "white", overflow: "visible" },
  qrInfo: { flex: 1, minWidth: 0, gap: 5 },
  qrTitle: { color: "#302A26", fontSize: 14, fontWeight: "900" },
  qrSubtitle: { color: "#716A64", fontSize: 11, lineHeight: 16 },
  qrUrl: { color: "#8A8178", fontSize: 9, lineHeight: 13 },
  empty: { color: "#81766E", fontSize: 12, lineHeight: 18, textAlign: "center", padding: 20 },
});
