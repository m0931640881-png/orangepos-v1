import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, StyleSheet, Switch, Text, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import QRCode from "react-native-qrcode-svg";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import { buildPeerCustomerUrl, createBranchBindingCode, createMerchantPeerIdentity, type BranchIdentity } from "@/lib/pos/branch-identity";
import {
  createPeerBranchStatus,
  createPeerEditableMenu,
  createPeerMenuSnapshot,
  normalizePeerPaymentSettings,
  PEER_PROTOCOL_VERSION,
  validatePeerEditableMenu,
  type PeerCustomerOrderSubmission,
  type PeerEditableMenu,
} from "@/lib/pos/peer-ordering";
import type { Order, PeerFulfillmentStatus, PeerOrderingSettings, PosState } from "@/lib/pos/types";
import {
  getActiveBranchIdentityAsync,
} from "@/lib/pos/branch-identity-store";
import {
  createNativePeerInjectionScript,
  isAuthorizedNativePeerHqMessage,
  parseNativePeerBridgeMessage,
} from "@/lib/pos/peerjs-native-bridge";
import { NATIVE_PEER_ENGINE_HTML } from "@/lib/pos/peerjs-native-engine";

export type PeerOrderingPanelProps = {
  state: PosState;
  merchantIdentity: { storeId: string; storeName: string };
  scanAuthorized: boolean;
  visible?: boolean;
  onSaveSettings(settings: PeerOrderingSettings): Promise<void>;
  onSubmitOrder(submission: PeerCustomerOrderSubmission): Promise<Order>;
  onConfirmPayment(orderId: string): Promise<void>;
  onUpdateFulfillment(orderId: string, status: PeerFulfillmentStatus): Promise<void>;
  onExportBackup(): Promise<string>;
  onImportBackup(): Promise<string>;
  onApplyRemoteMenu?(menu: PeerEditableMenu): Promise<void>;
};

type HostStatus = { state: "loading" | "connecting" | "online" | "disconnected" | "error"; peerId?: string; message?: string };

export function PeerOrderingPanel({ state, merchantIdentity, scanAuthorized, visible = true, onSaveSettings, onSubmitOrder, onApplyRemoteMenu }: PeerOrderingPanelProps) {
  const webViewRef = useRef<WebView>(null);
  const stateRef = useRef(state);
  const identityRef = useRef<BranchIdentity | null>(null);
  const engineReadyRef = useRef(false);
  const [storedPairingIdentity, setStoredPairingIdentity] = useState<BranchIdentity | null>(null);
  const authorized = scanAuthorized;
  const [identityLoaded, setIdentityLoaded] = useState(false);
  const [hostStatus, setHostStatus] = useState<HostStatus>({ state: "loading" });
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  stateRef.current = state;
  const identity = useMemo<BranchIdentity | null>(() => {
    try {
      return createMerchantPeerIdentity(merchantIdentity.storeId, merchantIdentity.storeName, storedPairingIdentity);
    } catch {
      return null;
    }
  }, [merchantIdentity.storeId, merchantIdentity.storeName, storedPairingIdentity]);
  identityRef.current = identity;

  const settings = useMemo(() => normalizePeerPaymentSettings(state.peerOrderingSettings), [state.peerOrderingSettings]);
  const model = useMemo(() => {
    if (!identity) return null;
    const menu = createPeerMenuSnapshot(state, identity.displayName);
    menu.acceptingOrders = menu.acceptingOrders && authorized;
    menu.payments = { ...menu.payments, enabled: menu.payments.enabled && authorized };
    const status = createPeerBranchStatus(state, identity);
    status.acceptingOrders = status.acceptingOrders && authorized;
    const orders: Record<string, { orderId: string; number: string; pickupNumber?: string; fulfillmentStatus: PeerFulfillmentStatus }> = {};
    for (const order of state.orders.slice(0, 300)) {
      if (!order.p2pPayment || !order.clientRequestId) continue;
      orders[order.clientRequestId] = {
        orderId: order.id,
        number: order.number,
        ...(order.pickupNumber ? { pickupNumber: order.pickupNumber } : {}),
        fulfillmentStatus: order.fulfillmentStatus ?? "待接單",
      };
    }
    return {
      identity,
      authorized,
      localEnabled: settings.enabled && authorized,
      businessOpen: settings.businessOpen !== false,
      menu,
      editableMenu: createPeerEditableMenu(state),
      status,
      orders,
    };
  }, [authorized, identity, settings.businessOpen, settings.enabled, state]);

  const inject = useCallback((command: unknown) => {
    try {
      webViewRef.current?.injectJavaScript(createNativePeerInjectionScript(command));
    } catch (error) {
      setHostStatus({ state: "error", message: error instanceof Error ? error.message : "無法傳送 PeerJS bridge 訊息。" });
    }
  }, []);

  useEffect(() => {
    let active = true;
    void getActiveBranchIdentityAsync().then((savedIdentity) => {
      if (!active) return;
      setStoredPairingIdentity(savedIdentity);
      setIdentityLoaded(true);
    }).catch((error) => {
      if (!active) return;
      setStoredPairingIdentity(null);
      setHostStatus({ state: "error", message: error instanceof Error ? error.message : "無法讀取目前商家身份。" });
      setIdentityLoaded(true);
    });
    return () => { active = false; };
  }, [merchantIdentity.storeId, merchantIdentity.storeName]);

  useEffect(() => {
    if (!engineReadyRef.current || !model) return;
    inject({ type: "SYNC_STATE", model });
  }, [inject, model]);

  const handleMessage = useCallback(async (event: WebViewMessageEvent) => {
    let message: ReturnType<typeof parseNativePeerBridgeMessage>;
    try { message = parseNativePeerBridgeMessage(event.nativeEvent.data); }
    catch (error) {
      setHostStatus({ state: "error", message: error instanceof Error ? error.message : "收到無效的 PeerJS bridge 訊息。" });
      return;
    }
    const connectionId = typeof message.connectionId === "string" ? message.connectionId : "";

    if (message.type === "ENGINE_READY") {
      engineReadyRef.current = true;
      if (model) inject({ type: "INIT", model });
      return;
    }
    if (message.type === "STATUS") {
      const value = message.state;
      const nextState: HostStatus["state"] = value === "online" || value === "disconnected" || value === "error" ? value : "connecting";
      setHostStatus({ state: nextState, peerId: typeof message.peerId === "string" ? message.peerId : undefined, message: typeof message.message === "string" ? message.message : undefined });
      return;
    }
    if (message.type === "UPDATE_AUTH") {
      const currentIdentity = identityRef.current;
      const nextAuthorized = message.authorized;
      if (!currentIdentity || typeof nextAuthorized !== "boolean" || !isAuthorizedNativePeerHqMessage({ ...message, type: "UPDATE_AUTH" }, currentIdentity)) {
        inject({ type: "AUTH_RESULT", connectionId, authorized: false });
        return;
      }
      inject({ type: "AUTH_RESULT", connectionId, authorized: scanAuthorized });
      return;
    }
    if (message.type === "PING_STATUS") {
      const currentIdentity = identityRef.current;
      if (!currentIdentity || !isAuthorizedNativePeerHqMessage(message, currentIdentity)) return;
      const current = stateRef.current;
      const status = createPeerBranchStatus(current, currentIdentity);
      status.acceptingOrders = status.acceptingOrders && authorized;
      inject({ type: "PING_STATUS_REPLY", connectionId, status });
      return;
    }
    if (message.type === "GET_MENU") {
      if (!identityRef.current || !isAuthorizedNativePeerHqMessage(message, identityRef.current)) return;
      try {
        inject({ type: "MENU_DATA", connectionId, requestId: message.requestId, menu: createPeerEditableMenu(stateRef.current) });
      } catch (error) {
        inject({ type: "MENU_UPDATE_RESULT", connectionId, requestId: message.requestId, ok: false, message: error instanceof Error ? error.message : "無法讀取分店菜單。" });
      }
      return;
    }
    if (message.type === "UPDATE_MENU") {
      if (!identityRef.current || !isAuthorizedNativePeerHqMessage(message, identityRef.current)) return;
      const requestId = typeof message.requestId === "string" ? message.requestId : "";
      try {
        if (!onApplyRemoteMenu) throw new Error("目前 POS 未提供遠端菜單儲存功能。");
        const validMenu = validatePeerEditableMenu(message.menu);
        await onApplyRemoteMenu(validMenu);
        inject({ type: "MENU_UPDATE_RESULT", connectionId, requestId, ok: true });
        Alert.alert("菜單已更新", "總部已更新本店菜單");
      } catch (error) {
        inject({ type: "MENU_UPDATE_RESULT", connectionId, requestId, ok: false, message: error instanceof Error ? error.message : "總部菜單套用失敗。" });
      }
      return;
    }
    if (message.type === "NEW_ORDER") {
      const requestId = typeof message.clientRequestId === "string" ? message.clientRequestId : "";
      if (!authorized || !settings.enabled || settings.businessOpen === false) {
        inject({ type: "ORDER_RESULT", connectionId, clientRequestId: requestId, ok: false, message: !authorized ? "總部尚未開啟本店線上掃碼點餐授權。" : "目前暫停外帶接單。" });
        return;
      }
      try {
        const savedOrder = await onSubmitOrder(message.order as PeerCustomerOrderSubmission);
        inject({ type: "ORDER_RESULT", connectionId, clientRequestId: requestId, ok: true, order: savedOrder });
      } catch (error) {
        inject({ type: "ORDER_RESULT", connectionId, clientRequestId: requestId, ok: false, message: error instanceof Error ? error.message : "訂單驗證或本機儲存失敗。" });
      }
      return;
    }
    if (message.type === "CONNECTION_ERROR" || message.type === "UNKNOWN_MESSAGE") {
      setNotice(typeof message.message === "string" ? message.message : `已忽略未支援的訊息：${String(message.messageType ?? "").slice(0, 80)}`);
    }
  }, [authorized, inject, model, onApplyRemoteMenu, onSubmitOrder, scanAuthorized]);

  const copyText = useCallback(async (value: string, label: string) => {
    try {
      await Clipboard.setStringAsync(value);
      setNotice(`${label}已複製。`);
    } catch {
      Alert.alert("複製失敗", "此裝置未能寫入剪貼簿，請稍後再試。");
    }
  }, []);

  const toggleSetting = useCallback(async (key: "enabled" | "businessOpen", value: boolean) => {
    if (key === "enabled" && value && !authorized) {
      setNotice("總部尚未開通掃碼點餐權限");
      return;
    }
    setBusy(true);
    try { await onSaveSettings({ ...settings, [key]: value }); }
    catch (error) { Alert.alert("設定未保存", error instanceof Error ? error.message : "請重試。" ); }
    finally { setBusy(false); }
  }, [authorized, onSaveSettings, settings]);

  const customerUrl = identity ? buildPeerCustomerUrl(identity.branchId, identity.displayName) : "";
  const bindingCode = useMemo(() => {
    if (!identity?.hqKey) return "";
    try { return JSON.stringify(createBranchBindingCode(identity)); }
    catch { return ""; }
  }, [identity]);
  const online = hostStatus.state === "online";
  const statusLabel = online
    ? "接單服務已上線"
    : hostStatus.state === "error"
      ? (hostStatus.message ?? "PeerJS 主機錯誤")
      : hostStatus.state === "disconnected"
        ? "配對伺服器連線中…"
        : "正在連線 PeerJS 配對伺服器…";

  return (
    <View style={visible ? styles.container : styles.hiddenContainer}>
      {visible && (
        <>
          <View style={styles.headingRow}>
            <View style={[styles.statusDot, { backgroundColor: online ? "#218A50" : hostStatus.state === "error" ? "#C43D36" : "#D89B22" }]} />
            <View style={styles.headingCopy}>
              <Text style={styles.title}>PeerJS 客人點餐</Text>
              <Text accessibilityLiveRegion="polite" style={[styles.statusText, online && styles.onlineText]}>{online ? `🟢 ${statusLabel}` : `🔴 ${statusLabel}`}</Text>
              {!!identity && <Text style={styles.meta}>商家本機帳號：已綁定：{identity.displayName} ({identity.branchId})</Text>}
              {!!hostStatus.peerId && <Text style={styles.meta}>Peer ID: {hostStatus.peerId}</Text>}
            </View>
            {hostStatus.state === "connecting" && <ActivityIndicator color="#F15A24" />}
          </View>

          <View style={styles.switchCard}>
            <View style={styles.switchCopy}>
              <Text style={styles.switchTitle}>啟用顧客菜單與線上送單</Text>
              <Text style={styles.meta}>{authorized ? "主機需在線且本機開放，客人才能送單" : "總部尚未開通掃碼點餐權限"}</Text>
            </View>
            <Switch disabled={busy || !identity || !authorized} value={settings.enabled && authorized} onValueChange={(value) => void toggleSetting("enabled", value)} trackColor={{ false: "#D6D1CA", true: "#E9A183" }} thumbColor={settings.enabled && authorized ? "#F15A24" : "#F4F3F0"} />
          </View>
          <View style={styles.switchCard}>
            <View style={styles.switchCopy}>
              <Text style={styles.switchTitle}>營業接單</Text>
              <Text style={styles.meta}>{authorized ? "總部掃碼點餐授權：已開啟" : "總部尚未開通掃碼點餐權限"}</Text>
            </View>
            <Switch disabled={busy || !identity} value={settings.businessOpen !== false} onValueChange={(value) => void toggleSetting("businessOpen", value)} trackColor={{ false: "#D6D1CA", true: "#E9A183" }} thumbColor={settings.businessOpen !== false ? "#F15A24" : "#F4F3F0"} />
          </View>

          <View style={styles.qrCard}>
            <Text style={styles.sectionTitle}>客人掃碼點餐</Text>
            {customerUrl ? <QRCode value={customerUrl} size={190} /> : <Text style={styles.errorText}>請先完成分店系統開通。</Text>}
            {!!customerUrl && <Text selectable style={styles.url}>{customerUrl}</Text>}
            <View style={styles.buttonRow}>
              <FeedbackPressable disabled={!customerUrl} onPress={() => void copyText(customerUrl, "點餐連結")} style={[styles.button, !customerUrl && styles.disabled]}><Text style={styles.buttonText}>複製點餐連結</Text></FeedbackPressable>
              <FeedbackPressable disabled={!bindingCode} onPress={() => void copyText(bindingCode, "總部綁定碼")} style={[styles.button, !bindingCode && styles.disabled]}><Text style={styles.buttonText}>複製總部綁定碼</Text></FeedbackPressable>
            </View>
            {!bindingCode && <Text style={styles.hint}>總部配對資料尚未建立；點餐 QR 已使用目前登入的商家 ID。</Text>}
          </View>
          {!!notice && <Text accessibilityLiveRegion="polite" style={styles.notice}>{notice}</Text>}
          {!identityLoaded && <Text style={styles.hint}>正在讀取商家點餐設定…</Text>}
          {!!hostStatus.message && hostStatus.state !== "online" && hostStatus.state !== "error" && <Text style={styles.hint}>{hostStatus.message}</Text>}
        </>
      )}

      <WebView<{}>
        ref={webViewRef}
        source={{ html: NATIVE_PEER_ENGINE_HTML, baseUrl: "https://orangepos.m0931640881.workers.dev/" }}
        originWhitelist={["https://orangepos.m0931640881.workers.dev", "about:blank"]}
        javaScriptEnabled
        domStorageEnabled
        sharedCookiesEnabled={false}
        thirdPartyCookiesEnabled={false}
        allowFileAccess={false}
        allowFileAccessFromFileURLs={false}
        allowUniversalAccessFromFileURLs={false}
        setSupportMultipleWindows={false}
        javaScriptCanOpenWindowsAutomatically={false}
        mixedContentMode="never"
        onMessage={(event) => void handleMessage(event)}
        onError={(event) => setHostStatus({ state: "error", message: `WebView 引擎載入失敗：${event.nativeEvent.description}` })}
        onShouldStartLoadWithRequest={(request) => request.url === "about:blank" || request.url.startsWith("https://orangepos.m0931640881.workers.dev/")}
        style={styles.hiddenWebView}
      />
    </View>
  );
}

export default PeerOrderingPanel;

const styles = StyleSheet.create({
  container: { position: "relative", padding: 14, borderRadius: 16, borderWidth: 1, borderColor: "#EBD8CC", backgroundColor: "#FBF7F1", gap: 12 },
  hiddenContainer: { position: "absolute", width: 1, height: 1, opacity: 0, overflow: "hidden", left: -2, top: 0 },
  hiddenWebView: { position: "absolute", width: 1, height: 1, opacity: 0, left: 0, top: 0, backgroundColor: "transparent" },
  headingRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  headingCopy: { flex: 1, gap: 3 },
  statusDot: { width: 13, height: 13, borderRadius: 7 },
  title: { color: "#302A26", fontSize: 17, fontWeight: "900" },
  statusText: { color: "#A74432", fontSize: 13, fontWeight: "900" },
  onlineText: { color: "#197543" },
  meta: { color: "#716A64", fontSize: 11, lineHeight: 16 },
  switchCard: { minHeight: 54, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 11, backgroundColor: "#FFFFFF", flexDirection: "row", alignItems: "center", gap: 12 },
  switchCopy: { flex: 1, gap: 2 },
  switchTitle: { color: "#302A26", fontSize: 13, fontWeight: "800" },
  qrCard: { alignItems: "center", gap: 10, padding: 14, borderRadius: 12, backgroundColor: "#FFFFFF" },
  sectionTitle: { alignSelf: "stretch", color: "#302A26", fontSize: 14, fontWeight: "900" },
  url: { color: "#716A64", fontSize: 10, textAlign: "center" },
  buttonRow: { flexDirection: "row", width: "100%", gap: 8 },
  button: { minHeight: 42, flex: 1, paddingHorizontal: 10, justifyContent: "center", alignItems: "center", borderRadius: 9, backgroundColor: "#F15A24" },
  buttonText: { color: "#FFFFFF", fontSize: 12, fontWeight: "800", textAlign: "center" },
  disabled: { opacity: 0.45 },
  hint: { color: "#786F67", fontSize: 11, lineHeight: 16 },
  errorText: { color: "#B83D38", fontSize: 12, fontWeight: "700" },
  notice: { color: "#526B52", fontSize: 11, fontWeight: "700" },
});
