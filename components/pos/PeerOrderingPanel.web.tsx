import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Image, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import Peer, { type DataConnection } from "peerjs";
import * as QRCode from "qrcode";
import {
  createDefaultPeerOrderingSettings,
  money,
  type Order,
  type PeerOrderingSettings,
  type PeerFulfillmentStatus,
  type PosState,
  type PrinterBatchJob,
  type PrinterProfile,
} from "@/lib/pos/types";
import {
  compressPeerQrImage,
  createPeerMenuSnapshot,
  createPeerEditableMenu,
  MAX_PEER_MESSAGE_CHARACTERS,
  normalizePeerPaymentSettings,
  PEER_PROTOCOL_VERSION,
  assertPeerMessageSize,
  type PeerEditableMenu,
  type PeerCustomerOrderSubmission,
  type PeerProtocolMessage,
} from "@/lib/pos/peer-ordering";
import {
  buildPeerDailyCsv,
  buildPeerDailyReport,
  formatPeerPaymentMethod,
  type PeerOrder,
} from "@/lib/pos/peer-ordering-report";
import { formatPrinterJobBytes } from "@/lib/pos/printer-formatter";
import { getWebPrinterSupport, requestWebSerialPrinter, requestWebUsbPrinter, type WebPrinterSession } from "@/lib/pos/web-printer";
import { buildPeerCustomerUrl, createBranchBindingCode, createMerchantPeerIdentity, formatPeerRegistrationError, type BranchIdentity } from "@/lib/pos/branch-identity";
import { getActiveBranchIdentity } from "@/lib/pos/branch-identity-store";
import { createPeerBranchStatus } from "@/lib/pos/peer-ordering";
import { createPeerRtcConfig, splitPeerMenuSnapshot } from "@/lib/pos/peer-network";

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
  onApplyRemoteMenu(menu: PeerEditableMenu): Promise<void>;
};

const C = {
  ink: "#292724",
  muted: "#7C756E",
  line: "#E5DFD8",
  orange: "#F15A24",
  pale: "#FFF2EB",
  green: "#278052",
  red: "#B83D38",
  yellow: "#9A6A0A",
};

type HostState = "disabled" | "starting" | "online" | "disconnected" | "error";
const errorText = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);
const localDateString = (date = new Date()) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const asRecord = (value: unknown): Record<string, unknown> | null => value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;

function sendCustomerMenu(connection: DataConnection, state: PosState, displayName?: string, allowOrders = true) {
  const menu = createPeerMenuSnapshot(state, displayName);
  menu.acceptingOrders = menu.acceptingOrders && allowOrders;
  const transfer = splitPeerMenuSnapshot(menu);
  const message: PeerProtocolMessage = { type: "MENU", menu: transfer.menu };
  assertPeerMessageSize(message);
  connection.send(message);
  if (transfer.linePayQrImage) {
    window.setTimeout(() => {
      if (!connection.open) return;
      const qrMessage: PeerProtocolMessage = { type: "PAYMENT_QR_IMAGE", image: transfer.linePayQrImage! };
      try { assertPeerMessageSize(qrMessage); connection.send(qrMessage); }
      catch { /* QR is optional; the text menu remains usable. */ }
    }, 250);
  }
}

export function PeerOrderingPanel({ state, merchantIdentity, scanAuthorized, onSaveSettings, onSubmitOrder, onConfirmPayment, onUpdateFulfillment, onExportBackup, onImportBackup, onApplyRemoteMenu }: PeerOrderingPanelProps) {
  const [settings, setSettings] = useState<PeerOrderingSettings>(() => normalizePeerPaymentSettings(state.peerOrderingSettings ?? createDefaultPeerOrderingSettings()));
  const [cachedPairingIdentity] = useState<BranchIdentity | null>(() => getActiveBranchIdentity());
  const identityResult = useMemo(() => {
    try { return { identity: createMerchantPeerIdentity(merchantIdentity.storeId, merchantIdentity.storeName, cachedPairingIdentity), error: "" }; }
    catch (cause) { return { identity: null, error: errorText(cause) }; }
  }, [cachedPairingIdentity, merchantIdentity.storeId, merchantIdentity.storeName]);
  const identity = identityResult.identity;
  const [thresholdText, setThresholdText] = useState(() => String(state.peerOrderingSettings?.cashHiddenAtAmount ?? ""));
  const [hostState, setHostState] = useState<HostState>("disabled");
  const [watchdogGeneration, setWatchdogGeneration] = useState(0);
  const [peerId, setPeerId] = useState("");
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [bindingQrDataUrl, setBindingQrDataUrl] = useState("");
  const [hostError, setHostError] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [busyAction, setBusyAction] = useState("");
  const [reportDate, setReportDate] = useState(localDateString());
  const [printerSession, setPrinterSession] = useState<WebPrinterSession | null>(null);
  const [wakeLockLabel, setWakeLockLabel] = useState("尚未啟用");
  const stateRef = useRef(state);
  const submitRef = useRef(onSubmitOrder);
  const applyMenuRef = useRef(onApplyRemoteMenu);
  const settingsRef = useRef(settings);
  const scanAuthorizedRef = useRef(scanAuthorized);
  const orderConnectionsRef = useRef(new Map<string, Set<DataConnection>>());
  const lastBroadcastStatusRef = useRef(new Map<string, string>());
  const autoPrintedOrderIdsRef = useRef(new Set<string>());
  const peerRef = useRef<Peer | null>(null);
  const identityRef = useRef(identity);
  identityRef.current = identity;
  scanAuthorizedRef.current = scanAuthorized;
  const connectionsRef = useRef(new Set<DataConnection>());
  const authorizedHqConnectionsRef = useRef(new Set<DataConnection>());
  const printerRef = useRef<WebPrinterSession | null>(null);
  const printerSupport = useMemo(() => getWebPrinterSupport(), []);

  useEffect(() => {
    const style = document.createElement("style");
    style.dataset.peerDailyPrint = "true";
    style.textContent = `@media print {
      body * { visibility: hidden !important; }
      #peer-daily-report-print, #peer-daily-report-print * { visibility: visible !important; }
      #peer-daily-report-print { position: fixed !important; inset: 0 auto auto 0 !important; width: 100% !important; padding: 12mm !important; background: #fff !important; color: #111 !important; }
    }`;
    document.head.appendChild(style);
    return () => { style.remove(); };
  }, []);

  useEffect(() => { stateRef.current = state; }, [state]);
  useEffect(() => { settingsRef.current = settings; }, [settings]);
  useEffect(() => {
    for (const order of state.orders) {
      if (!order.p2pPayment || !order.clientRequestId) continue;
      const status = order.fulfillmentStatus ?? "待接單";
      const previous = lastBroadcastStatusRef.current.get(order.clientRequestId);
      if (previous === status) continue;
      const connections = orderConnectionsRef.current.get(order.clientRequestId);
      if (!connections?.size) continue;
      const message: PeerProtocolMessage = { type: "ORDER_STATUS", clientRequestId: order.clientRequestId, orderId: order.id, number: order.number, pickupNumber: order.pickupNumber, fulfillmentStatus: status };
      for (const connection of connections) {
        if (connection.open) { try { connection.send(message); } catch { /* disconnected customer */ } }
      }
      lastBroadcastStatusRef.current.set(order.clientRequestId, status);
    }
  }, [state.orders]);
  useEffect(() => { submitRef.current = onSubmitOrder; }, [onSubmitOrder]);
  useEffect(() => { applyMenuRef.current = onApplyRemoteMenu; }, [onApplyRemoteMenu]);

  const transmitPeerOrder = async (order: Order): Promise<void> => {
    const session = printerRef.current;
    if (!session) throw new Error("請先連接 Web Serial（SPP）或 WebUSB 印表機；自動列印不會自行彈出裝置配對視窗。");
    const current = stateRef.current;
    if (!current) throw new Error("POS 本機資料尚未就緒。");
    const payment = order.p2pPayment;
    const paymentInfo = `${payment ? formatPeerPaymentMethod(payment.method) : "線上付款"}${payment?.method === "bank-transfer" && payment.transferLastFive ? ` 末五碼 ${payment.transferLastFive}` : ""}`;
    const job: PrinterBatchJob = {
      id: `peer-order-${order.id}`,
      profile: { id: "peer-remote-order", name: "遠端訂單收據", mode: "escpos", connection: session.kind === "usb" ? "usb" : "bluetooth-spp", paperWidth: settingsRef.current.remoteOrderPaperWidth ?? 80, fontMode: settingsRef.current.remoteOrderEncoding === "UTF-8" ? "utf8" : "traditional-big5" },
      order: { id: order.id, number: order.number, createdAt: order.createdAt, mode: order.mode, tableName: order.tableName, pickupNumber: order.pickupNumber, phoneNumber: order.phoneNumber, customerName: order.customerName, pickupTime: order.pickupTime, note: order.note, received: order.received, change: order.change, totalAmount: order.subtotal, storeName: identityRef.current?.displayName || current.merchantProfile?.businessName || "橘點 POS", sourceLabel: "線上點餐", p2pOrder: true, paymentInfo },
      lines: order.lines.map((line) => ({ ...line, choices: line.choices.map((choice) => ({ ...choice })) })),
      printFullOrder: true,
    };
    const bytes = formatPrinterJobBytes(job);
    const sent = await session.send(bytes);
    if (sent !== bytes.byteLength) throw new Error(`列印資料未完整交給傳輸 API（${sent}/${bytes.byteLength} bytes）。`);
    setNotice(`訂單 ${order.number} 的 ${sent} bytes 已交給 ${session.kind === "serial" ? "Web Serial" : "WebUSB"} 傳輸 API；不代表印表機已實際出紙。`);
    setError("");
  };

  const requestManualReprint = async (order: Order) => {
    setBusyAction(`reprint:${order.id}`); setError(""); setNotice("");
    try { await transmitPeerOrder(order); }
    catch (cause) { setError(`訂單 ${order.number} 補印未完成：${errorText(cause)}`); }
    finally { setBusyAction(""); }
  };

  const shareMenu = useCallback(() => {
    for (const connection of connectionsRef.current) {
      if (connection.open) {
        try { sendCustomerMenu(connection, stateRef.current, identityRef.current?.displayName, scanAuthorizedRef.current && settingsRef.current.enabled); }
        catch (cause) { setHostError(`更新顧客菜單失敗：${errorText(cause)}`); }
      }
    }
  }, []);

  useEffect(() => {
    if (!settings.enabled || !scanAuthorized) { setWakeLockLabel(scanAuthorized ? "主機未啟用" : "總部尚未開通掃碼點餐權限"); return; }
    let disposed = false;
    let lock: { release(): Promise<void>; addEventListener?(name: string, handler: () => void): void } | null = null;
    const wake = (navigator as Navigator & { wakeLock?: { request(type: "screen"): Promise<typeof lock> } }).wakeLock;
    const acquire = async () => {
      if (document.visibilityState !== "visible") { setWakeLockLabel("頁面背景中，等待回到前景重取"); return; }
      if (!wake) { setWakeLockLabel("瀏覽器不支援 Wake Lock"); return; }
      try { lock = await wake.request("screen"); if (disposed || !lock) return; setWakeLockLabel("螢幕喚醒鎖定中"); lock.addEventListener?.("release", () => { if (!disposed) { setWakeLockLabel("系統已釋放，嘗試重取"); void acquire(); } }); }
      catch { setWakeLockLabel("無法取得 Wake Lock（HTTPS／可見頁面限制）"); }
    };
    const visibility = () => { if (document.visibilityState === "visible") void acquire(); };
    void acquire(); document.addEventListener("visibilitychange", visibility);
    return () => { disposed = true; document.removeEventListener("visibilitychange", visibility); if (lock) void lock.release().catch(() => undefined); };
  }, [settings.enabled, scanAuthorized]);


  useEffect(() => {
    if (!settings.enabled || !scanAuthorized) {
      setHostState("disabled");
      setPeerId("");
      setQrDataUrl("");
      setHostError("");
      return;
    }

    const branch = identityRef.current;
    if (!branch) {
      setHostState("error");
      setHostError(identityResult.error ? `目前登入商家 ID 無法作為 PeerJS 固定 ID：${identityResult.error}` : "登入商家 POS 後會自動帶入商家帳號。");
      return;
    }

    setHostState("starting");
    setHostError("");
    let disposed = false;
    const peer = new Peer(branch.branchId, { config: createPeerRtcConfig(), pingInterval: 10_000 } as never); // Keep the fixed ID; never fall back to random.
    peerRef.current = peer;
    let reconnectAttempts = 0;
    let awaitingReconnect = false;
    let restarting = false;
    const watchdog = window.setInterval(() => {
      if (disposed || restarting) return;
      if (peer.destroyed) { restarting = true; setWatchdogGeneration((value) => value + 1); return; }
      if (!peer.disconnected) return;
      if (awaitingReconnect) { awaitingReconnect = false; reconnectAttempts += 1; }
      if (reconnectAttempts >= 3) {
        restarting = true;
        try { peer.destroy(); } catch { /* force a fresh fixed-ID registration */ }
        setWatchdogGeneration((value) => value + 1);
        return;
      }
      try { peer.reconnect(); awaitingReconnect = true; } catch { reconnectAttempts += 1; }
    }, 5_000);

    peer.on("open", (id) => {
      reconnectAttempts = 0;
      awaitingReconnect = false;
      if (disposed) return;
      if (id !== branch.branchId) {
        setHostState("error");
        setHostError(`PeerJS 回報的 ID 與固定分店 ID 不符（${id}）；主機已停止，未改用隨機 ID。`);
        try { peer.destroy(); } catch { /* best-effort shutdown */ }
        return;
      }
      setPeerId(id);
      setHostState("online");
      setHostError("");
    });
    peer.on("connection", (connection) => {
      if (disposed) { connection.close(); return; }
      connectionsRef.current.add(connection);
      let heartbeatTimer: number | undefined;
      connection.on("open", () => {
        heartbeatTimer = window.setInterval(() => {
          if (connection.open) { try { connection.send({ type: "HEARTBEAT" } satisfies PeerProtocolMessage); } catch { /* closed channel */ } }
        }, 15_000);
      });
      connection.on("data", (raw) => {
        let record: Record<string, unknown> | null = null;
        try {
          if (typeof raw === "string") {
            if (raw.length > MAX_PEER_MESSAGE_CHARACTERS) throw new Error("訊息超過大小限制。");
            record = asRecord(JSON.parse(raw) as unknown);
          } else if (raw !== null && typeof raw === "object" && !(raw instanceof ArrayBuffer) && !(raw instanceof Blob)) {
            const encoded = JSON.stringify(raw);
            if (typeof encoded !== "string" || encoded.length > MAX_PEER_MESSAGE_CHARACTERS) throw new Error("訊息超過大小限制或格式不支援。");
            record = asRecord(raw);
          } else throw new Error("只接受 JSON 文字或 JSON 物件訊息。");
        } catch (cause) {
          try { connection.send({ type: "HOST_STATUS", message: `訊息已忽略：${errorText(cause)}` } satisfies PeerProtocolMessage); } catch { /* disconnected guest */ }
          return;
        }
        if (!record || typeof record.type !== "string") {
          try { connection.send({ type: "HOST_STATUS", message: "訊息格式無效；請重新整理顧客點餐頁。" } satisfies PeerProtocolMessage); } catch { /* disconnected guest */ }
          return;
        }
        if (record.type === "HEARTBEAT") return;
        if (record.type === "HQ_HELLO" || record.type === "PING_STATUS") {
          const currentIdentity = identityRef.current;
          if (!currentIdentity || record.protocolVersion !== PEER_PROTOCOL_VERSION || record.branchId !== currentIdentity.branchId || record.hqKey !== currentIdentity.hqKey) {
            try { connection.send({ type: "HOST_STATUS", message: "HQ 綁定驗證失敗；請由分店主機重新匯入有效的總部綁定碼。" } satisfies PeerProtocolMessage); } catch { /* disconnected HQ */ }
            return;
          }
          if (record.type === "HQ_HELLO") authorizedHqConnectionsRef.current.add(connection);
          const status = createPeerBranchStatus(stateRef.current, currentIdentity);
          status.acceptingOrders = status.acceptingOrders && scanAuthorizedRef.current && settingsRef.current.enabled;
          const response: PeerProtocolMessage = { type: "BRANCH_STATUS", status };
          try { connection.send(response); } catch (cause) { setHostError(`無法回覆 HQ 巡店狀態：${errorText(cause)}`); }
          return;
        }
        if (record.type === "GET_MENU" || record.type === "UPDATE_MENU") {
          const currentIdentity = identityRef.current;
          const requestId = typeof record.requestId === "string" && record.requestId.length <= 200 ? record.requestId : "";
          const sendMenuError = (code: string, message: string) => {
            if (!currentIdentity || !connection.open) return;
            try {
              const response: PeerProtocolMessage = { type: "MENU_ERROR", protocolVersion: PEER_PROTOCOL_VERSION, branchId: currentIdentity.branchId, requestId, code, message: message.slice(0, 300) };
              assertPeerMessageSize(response);
              connection.send(response);
            } catch { /* connection has already closed */ }
          };
          if (!currentIdentity || !requestId || !authorizedHqConnectionsRef.current.has(connection)
            || record.protocolVersion !== PEER_PROTOCOL_VERSION || record.branchId !== currentIdentity.branchId || record.hqKey !== currentIdentity.hqKey) {
            sendMenuError("unauthorized", "HQ 配對驗證失敗，請重新連線並驗證綁定碼。");
            return;
          }
          if (record.type === "GET_MENU") {
            try {
              const response: PeerProtocolMessage = {
                type: "MENU_DATA", protocolVersion: PEER_PROTOCOL_VERSION, branchId: currentIdentity.branchId,
                requestId, menu: createPeerEditableMenu(stateRef.current),
              };
              assertPeerMessageSize(response);
              connection.send(response);
            } catch (cause) { sendMenuError("menu-read-failed", errorText(cause)); }
            return;
          }
          void (async () => {
            try {
              await applyMenuRef.current(record.menu as PeerEditableMenu);
              if (!connection.open) return;
              const response: PeerProtocolMessage = { type: "MENU_UPDATE_ACK", protocolVersion: PEER_PROTOCOL_VERSION, branchId: currentIdentity.branchId, requestId, ok: true };
              assertPeerMessageSize(response);
              connection.send(response);
              setNotice("總部已更新本店菜單");
              setError("");
            } catch (cause) { sendMenuError("menu-update-failed", errorText(cause)); }
          })();
          return;
        }
        if (record.type === "HELLO") {
          if (record.protocolVersion !== PEER_PROTOCOL_VERSION) {
            try { connection.send({ type: "HOST_STATUS", message: "顧客點餐頁版本不相容，請重新掃描最新 QR。" } satisfies PeerProtocolMessage); } catch { /* disconnected guest */ }
            return;
          }
          try { sendCustomerMenu(connection, stateRef.current, identityRef.current?.displayName, scanAuthorizedRef.current && settingsRef.current.enabled); }
          catch (cause) { setHostError(`更新顧客菜單失敗：${errorText(cause)}`); }
          return;
        }
        if (record.type === "ORDER_STATUS_QUERY") {
          const requestId = typeof record.clientRequestId === "string" ? record.clientRequestId : "";
          const order = stateRef.current.orders.find((item) => item.clientRequestId === requestId && item.p2pPayment);
          if (order) {
            const clients = orderConnectionsRef.current.get(requestId) ?? new Set<DataConnection>();
            clients.add(connection); orderConnectionsRef.current.set(requestId, clients);
            try { connection.send({ type: "ORDER_STATUS", clientRequestId: requestId, orderId: order.id, number: order.number, pickupNumber: order.pickupNumber, fulfillmentStatus: order.fulfillmentStatus ?? "待接單" } satisfies PeerProtocolMessage); } catch { /* connection closed */ }
          }
          return;
        }
        if (record.type !== "ORDER") {
          try { connection.send({ type: "HOST_STATUS", message: "主機僅接受版本握手與訂單送出訊息。" } satisfies PeerProtocolMessage); } catch { /* disconnected guest */ }
          return;
        }
        const order = asRecord(record.order);
        const clientRequestId = order?.clientRequestId;
        if (!order || typeof clientRequestId !== "string" || !clientRequestId.trim() || clientRequestId.length > 160) {
          try { connection.send({ type: "ORDER_REJECTED", clientRequestId: typeof clientRequestId === "string" ? clientRequestId.slice(0, 160) : "", reason: "訂單識別資料無效，請重新送出。" } satisfies PeerProtocolMessage); } catch { /* disconnected guest */ }
          return;
        }
        if (!scanAuthorizedRef.current || !settingsRef.current.enabled) {
          const reason = !scanAuthorizedRef.current ? "總部尚未開通掃碼點餐權限。" : "本店尚未啟用顧客菜單與線上送單。";
          try { connection.send({ type: "ORDER_REJECTED", clientRequestId, reason } satisfies PeerProtocolMessage); } catch { /* disconnected guest */ }
          return;
        }
        void (async () => {
          try {
            // The POS callback is the authority for product/choice validation, prices and payment state.
            const accepted = await submitRef.current(record.order as PeerCustomerOrderSubmission);
            const clients = orderConnectionsRef.current.get(clientRequestId) ?? new Set<DataConnection>();
            clients.add(connection); orderConnectionsRef.current.set(clientRequestId, clients);
            if (connection.open) connection.send({ type: "ORDER_ACCEPTED", clientRequestId, orderId: accepted.id, number: accepted.number, pickupNumber: accepted.pickupNumber, subtotal: accepted.subtotal, fulfillmentStatus: accepted.fulfillmentStatus ?? "待接單" } satisfies PeerProtocolMessage);
            if (settingsRef.current.autoPrintOnAccept && !autoPrintedOrderIdsRef.current.has(accepted.id)) {
              autoPrintedOrderIdsRef.current.add(accepted.id);
              void transmitPeerOrder(accepted).catch((printError) => setError(`遠端訂單已受理，但自動列印失敗：${errorText(printError)}。請檢查印表機連線並逐單補印。`));
            }
          } catch (cause) {
            if (connection.open) {
              const reason = errorText(cause).slice(0, 500) || "店家目前無法接單，請稍後再試。";
              try { connection.send({ type: "ORDER_REJECTED", clientRequestId, reason } satisfies PeerProtocolMessage); } catch { /* disconnected guest */ }
            }
            setHostError(`顧客訂單未能受理：${errorText(cause)}`);
          }
        })();
      });
      const removeConnection = () => {
        if (heartbeatTimer !== undefined) window.clearInterval(heartbeatTimer);
        connectionsRef.current.delete(connection);
        authorizedHqConnectionsRef.current.delete(connection);
        for (const [requestId, clients] of orderConnectionsRef.current) {
          clients.delete(connection);
          if (!clients.size) orderConnectionsRef.current.delete(requestId);
        }
      };
      connection.on("close", removeConnection);
      connection.on("error", (cause) => { setHostError(`顧客連線發生錯誤：${errorText(cause)}`); removeConnection(); });
    });
    peer.on("disconnected", () => {
      if (disposed) return;
      setHostState("disconnected");
      setHostError("PeerJS 訊號服務中斷；看門狗正在嘗試自動重連。");
    });
    peer.on("error", (cause) => {
      if (disposed) return;
      setHostState("error");
      setHostError(formatPeerRegistrationError(cause, branch.branchId));
    });
    peer.on("close", () => {
      if (!disposed) setHostState("disconnected");
    });

    return () => {
      disposed = true;
      window.clearInterval(watchdog);
      for (const connection of connectionsRef.current) {
        try { connection.close(); } catch { /* best effort cleanup */ }
      }
      connectionsRef.current.clear();
      peer.removeAllListeners();
      try { peer.destroy(); } catch { /* already destroyed */ }
      if (peerRef.current === peer) peerRef.current = null;
    };
  }, [settings.enabled, scanAuthorized, identity?.branchId, identityResult.error, watchdogGeneration]);

  useEffect(() => { if (settings.enabled && scanAuthorized && hostState === "online") shareMenu(); }, [state, identity?.displayName, settings.enabled, scanAuthorized, hostState, shareMenu]);

  const link = peerId && identity
    ? buildPeerCustomerUrl(identity.branchId, identity.displayName)
    : "";
  useEffect(() => {
    let cancelled = false;
    setQrDataUrl("");
    if (!link) return () => { cancelled = true; };
    void QRCode.toDataURL(link, { width: 220, margin: 2, errorCorrectionLevel: "M" })
      .then((url) => { if (!cancelled) setQrDataUrl(url); })
      .catch((cause: unknown) => { if (!cancelled) setHostError(`點餐 QR 產生失敗：${errorText(cause)}`); });
    return () => { cancelled = true; };
  }, [link]);

  const bindingCode = useMemo(() => {
    if (!identity) return "";
    try { return JSON.stringify(createBranchBindingCode(identity)); }
    catch { return ""; }
  }, [identity]);
  useEffect(() => {
    let cancelled = false;
    setBindingQrDataUrl("");
    if (!bindingCode) return () => { cancelled = true; };
    void QRCode.toDataURL(bindingCode, { width: 260, margin: 2, errorCorrectionLevel: "M" })
      .then((url) => { if (!cancelled) setBindingQrDataUrl(url); })
      .catch((cause: unknown) => { if (!cancelled) setHostError(`HQ 綁定 QR 產生失敗：${errorText(cause)}`); });
    return () => { cancelled = true; };
  }, [bindingCode]);

  useEffect(() => {
    const normalized = normalizePeerPaymentSettings(state.peerOrderingSettings ?? createDefaultPeerOrderingSettings());
    setSettings(normalized);
    setThresholdText(String(normalized.cashHiddenAtAmount ?? ""));
  }, [state.peerOrderingSettings]);

  useEffect(() => () => {
    for (const connection of connectionsRef.current) {
      try { connection.close(); } catch { /* best effort cleanup */ }
    }
    connectionsRef.current.clear();
    const current = printerRef.current;
    printerRef.current = null;
    if (current) void current.close().catch(() => undefined);
  }, []);

  const persistSettings = useCallback(async (next: PeerOrderingSettings) => {
    settingsRef.current = next;
    setSettings(next);
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await onSaveSettings(next);
      setNotice("點餐與付款設定已保存。");
    } catch (cause) {
      setError(`設定保存失敗：${errorText(cause)}`);
    } finally {
      setSaving(false);
    }
  }, [onSaveSettings]);

  const copyText = async (text: string, label: string) => {
    if (!text) return;
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
      else {
        const input = document.createElement("textarea");
        input.value = text;
        input.style.position = "fixed";
        input.style.opacity = "0";
        document.body.appendChild(input);
        input.select();
        const copied = document.execCommand("copy");
        input.remove();
        if (!copied) throw new Error("瀏覽器未允許複製剪貼簿。");
      }
      setNotice(`${label}已複製。`);
      setError("");
    } catch (cause) { setError(`${label}複製失敗：${errorText(cause)}`); }
  };

  const patchSettings = (patch: Partial<PeerOrderingSettings>) => {
    if (patch.enabled === true && !scanAuthorizedRef.current) {
      setError("總部尚未開通掃碼點餐權限");
      return;
    }
    const next = { ...settings, ...patch };
    void persistSettings(next);
  };

  const chooseQrImage = () => {
    const picker = document.createElement("input");
    picker.type = "file";
    picker.accept = "image/*";
    picker.onchange = () => {
      const file = picker.files?.[0];
      if (!file) return;
      setBusyAction("image");
      void compressPeerQrImage(file).then((image) => persistSettings({ ...settings, linePayQrImage: image }))
        .catch((cause: unknown) => setError(errorText(cause)))
        .finally(() => setBusyAction(""));
    };
    picker.click();
  };

  const peerOrders = useMemo<PeerOrder[]>(() => state.orders
    .filter((order) => Boolean(order.p2pPayment))
    .map((order) => ({ ...order, status: order.status ?? "待接單" })), [state.orders]);
  const reconciliations = useMemo(() => [...state.orders]
    .filter((order) => Boolean(order.p2pPayment))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [state.orders]);
  const report = useMemo(() => buildPeerDailyReport(peerOrders, reportDate), [peerOrders, reportDate]);

  const downloadCsv = () => {
    try {
      const csv = buildPeerDailyCsv(peerOrders, reportDate);
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `peer-daily-report-${reportDate}.csv`;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice(`已下載 ${reportDate} 日結 CSV。`);
    } catch (cause) { setError(`CSV 匯出失敗：${errorText(cause)}`); }
  };

  const runBackup = async (kind: "export" | "import") => {
    if (kind === "import" && !window.confirm("匯入完整備份將取代目前本機資料。建議先匯出目前備份；確定繼續匯入並取代？")) return;
    setBusyAction(kind);
    setError("");
    setNotice("");
    try {
      const result = kind === "export" ? await onExportBackup() : await onImportBackup();
      setNotice(result || (kind === "export" ? "完整備份匯出完成。" : "完整備份匯入完成，本機資料已依備份取代。"));
    } catch (cause) { setError(`${kind === "export" ? "完整備份匯出" : "完整備份匯入"}失敗：${errorText(cause)}`); }
    finally { setBusyAction(""); }
  };

  const confirmPayment = async (order: Order) => {
    setBusyAction(`confirm:${order.id}`);
    setError("");
    setNotice("");
    try {
      await onConfirmPayment(order.id);
      setNotice(`訂單 ${order.number} 已完成收款確認。`);
    } catch (cause) { setError(`訂單 ${order.number} 確認失敗：${errorText(cause)}`); }
    finally { setBusyAction(""); }
  };

  const connectPrinter = async (kind: "serial" | "usb") => {
    setBusyAction(`printer:${kind}`);
    setError("");
    try {
      const session = kind === "serial" ? await requestWebSerialPrinter() : await requestWebUsbPrinter();
      if (printerRef.current) await printerRef.current.close().catch(() => undefined);
      printerRef.current = session;
      setPrinterSession(session);
      setNotice(`已開啟 ${session.name} 傳輸連線；此狀態不代表印表機已實際出紙。`);
    } catch (cause) { setError(`無法連接印表機：${errorText(cause)}`); }
    finally { setBusyAction(""); }
  };

  const disconnectPrinter = async () => {
    const session = printerRef.current;
    printerRef.current = null;
    setPrinterSession(null);
    if (session) {
      try { await session.close(); setNotice("印表機傳輸連線已關閉。"); }
      catch (cause) { setError(`關閉印表機連線失敗：${errorText(cause)}`); }
    }
  };

  const printReportViaPrinter = async () => {
    const session = printerRef.current;
    if (!session) { setError("請先連接 Web Serial 或 WebUSB 印表機。"); return; }
    setBusyAction("print-report");
    setError("");
    try {
      const profile: PrinterProfile = {
        id: "peer-daily-report", name: "PeerJS 日結報表", mode: "escpos",
        connection: session.kind === "usb" ? "usb" : "bluetooth-spp", paperWidth: 80,
      };
      const lines = report.topProducts.map((product, index) => ({
        id: `report-product-${index}`, productId: product.productId, name: product.productName,
        unitPrice: product.quantity > 0 ? product.totalAmount / product.quantity : product.totalAmount,
        quantity: Math.max(1, product.quantity), choices: [] as PrinterBatchJob["lines"][number]["choices"],
      }));
      if (!lines.length) lines.push({ id: "report-empty", productId: "report-empty", name: "本日尚無已收款品項", unitPrice: 0, quantity: 1, choices: [] });
      const note = `已收款 ${report.paidOrderCount} 筆\n現金 ${Math.round(report.paidAmountByMethod.cash)}\n轉帳 ${Math.round(report.paidAmountByMethod.bankTransfer)}\nLINE Pay ${Math.round(report.paidAmountByMethod.linePay)}\n現場待收 ${report.pending.awaitingCollection.orderCount} 筆 / ${Math.round(report.pending.awaitingCollection.totalAmount)}\n待核帳 ${report.pending.awaitingVerification.orderCount} 筆 / ${Math.round(report.pending.awaitingVerification.totalAmount)}`;
      const job: PrinterBatchJob = {
        id: `peer-daily-${reportDate}`, profile,
        order: {
          id: `peer-daily-${reportDate}`, number: reportDate, createdAt: new Date().toISOString(), mode: "內用",
          note, received: report.paidTotalAmount, change: 0, totalAmount: report.paidTotalAmount,
          storeName: state.merchantProfile?.businessName || "橘點 POS", sourceLabel: "PeerJS 日結報表",
        },
        lines, printFullOrder: true,
      };
      const bytes = formatPrinterJobBytes(job);
      const written = await session.send(bytes);
      setNotice(`日結報表資料已交給 ${session.name} 傳輸 API（${written} bytes）；不代表印表機已實際出紙。`);
    } catch (cause) { setError(`日結報表傳輸失敗：${errorText(cause)}`); }
    finally { setBusyAction(""); }
  };

  const printBrowserReport = () => {
    setError("");
    window.print();
    setNotice("已開啟瀏覽器列印對話框；可選擇實體印表機或另存為 PDF。");
  };

  const action = (label: string, onPress: () => void, primary = false, disabled = false) => (
    <FeedbackPressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={[styles.button, primary && styles.primaryButton, disabled && styles.disabled]}>
      <Text style={[styles.buttonText, primary && styles.primaryButtonText]}>{label}</Text>
    </FeedbackPressable>
  );
  const settingSwitch = (label: string, value: boolean, onValueChange: (next: boolean) => void, disabled = false) => (
    <View style={styles.switchRow} key={label}>
      <Text style={styles.switchLabel}>{label}</Text>
      <Switch disabled={disabled} value={value} onValueChange={onValueChange} trackColor={{ false: C.line, true: "#F7B69E" }} thumbColor={value ? C.orange : "#F4F3F1"} />
    </View>
  );
  const field = (label: string, value: string, onChangeText: (value: string) => void, keyboardType: "default" | "numeric" = "default") => (
    <View style={styles.field} key={label}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput value={value} onChangeText={onChangeText} keyboardType={keyboardType} style={styles.input} />
    </View>
  );
  const hostLabel = hostState === "online" ? `🟢 接單服務已上線（ID: ${identity?.branchId ?? peerId}）` : hostState === "starting" || hostState === "disconnected" ? "🔴 配對伺服器連線中…" : hostState === "error" ? "🔴 接單服務未上線" : "⚪ 接單服務已停用";

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <View style={styles.warningCard}>
        <Text style={styles.title}>PeerJS 顧客自助點餐</Text>
        <Text style={styles.copy}>本功能使用 PeerJS 公開訊號服務協助兩端建立連線；沒有自建點餐後端，但並非完全無伺服器。部分 NAT／網路環境需要 TURN 中繼，連線可用性受網路條件影響。請在 Android Chrome 或桌面 Chrome 網頁使用，原生 App 不提供 PeerJS 點餐。</Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>商家本機帳號</Text>
        {identity ? <>
          <Text style={styles.hint}>登入後自動使用目前商家帳號作為固定 PeerJS ID，不需另外設定本機分店帳號。</Text>
          <Text selectable style={styles.fixedPeerId}>已綁定：{identity.displayName} ({identity.branchId})</Text>
        </> : <Text style={styles.errorText}>{identityResult.error ? `目前登入商家 ID 無法作為 PeerJS 固定 ID：${identityResult.error}` : "登入商家 POS 後會自動帶入商家帳號。"}</Text>}
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>店家與付款設定</Text>
        {!scanAuthorized && <Text accessibilityLiveRegion="polite" style={styles.errorText}>總部尚未開通掃碼點餐權限</Text>}
        {settingSwitch("啟用顧客菜單與線上送單", settings.enabled && scanAuthorized, (enabled) => patchSettings({ enabled }), !scanAuthorized || !identity)}
        {settingSwitch("提供現場現金收款", settings.cashEnabled, (cashEnabled) => patchSettings({ cashEnabled }))}
        <Text style={styles.hint}>可選擇在訂單金額達門檻時隱藏現金選項（門檻為正整數，含門檻金額即隱藏）。</Text>
        {field("現金隱藏門檻（留空代表不設門檻）", thresholdText, (value) => {
          setThresholdText(value);
          if (!value.trim()) patchSettings({ cashHiddenAtAmount: undefined });
          else {
            const amount = Number(value);
            if (Number.isSafeInteger(amount) && amount > 0) patchSettings({ cashHiddenAtAmount: amount });
            else setError("現金門檻需為正整數；未保存無效輸入。");
          }
        }, "numeric")}
        {settingSwitch("提供銀行轉帳", settings.bankTransferEnabled, (bankTransferEnabled) => patchSettings({ bankTransferEnabled }))}
        <View style={styles.fieldGrid}>
          {field("銀行代碼", settings.bankCode, (bankCode) => patchSettings({ bankCode }))}
          {field("銀行帳號", settings.bankAccount, (bankAccount) => patchSettings({ bankAccount }), "numeric")}
          {field("戶名", settings.bankHolder, (bankHolder) => patchSettings({ bankHolder }))}
        </View>
        {settingSwitch("提供 LINE Pay", settings.linePayEnabled, (linePayEnabled) => patchSettings({ linePayEnabled }))}
        <View style={styles.actionRow}>
          {action(busyAction === "image" ? "壓縮並保存 QR 圖…" : "上傳 LINE Pay QR 圖", chooseQrImage, false, busyAction === "image")}
          {!!settings.linePayQrImage && action("移除 QR 圖", () => patchSettings({ linePayQrImage: undefined }))}
        </View>
        {settings.linePayQrImage ? <Image source={{ uri: settings.linePayQrImage }} resizeMode="contain" style={styles.paymentQr} /> : <Text style={styles.hint}>LINE Pay 付款選項需啟用並上傳 QR 圖才會提供給顧客。</Text>}
        {saving && <Text style={styles.hint}>正在保存設定…</Text>}
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>顧客連線主機</Text>
        <Text accessibilityLiveRegion="polite" style={[styles.hostStatus, hostState === "online" && styles.hostOnline]}>{hostLabel}</Text>
        <Text style={styles.hint}>主機只在本面板開啟且「啟用顧客菜單」時啟動；離開此面板即關閉連線。若相同固定 ID 已被另一個主機占用，會明確報錯，不會回退至隨機 ID。</Text>
        {link ? <View style={styles.qrCard}>
          {qrDataUrl ? <Image source={{ uri: qrDataUrl }} resizeMode="contain" style={styles.hostQr} /> : <View style={styles.qrPlaceholder}><Text style={styles.hint}>正在產生 QR…</Text></View>}
          <View style={styles.qrInfo}>
            <Text style={styles.fieldLabel}>顧客點餐連結</Text>
            <Text selectable style={styles.link}>{link}</Text>
            <Text style={styles.hint}>網址固定為 /?host=分店ID；PeerJS signaling 連線需保持此 POS 面板開啟。</Text>
            {action("複製客人點餐網址", () => void copyText(link, "點餐網址"), true)}
          </View>
        </View> : <Text style={styles.empty}>啟用設定並等待主機取得 Peer ID 後，這裡會顯示掃描 QR 與分享連結。</Text>}
        {identity ? <View style={styles.qrCard}>
          {bindingQrDataUrl ? <Image source={{ uri: bindingQrDataUrl }} resizeMode="contain" style={styles.hostQr} /> : <View style={styles.qrPlaceholder}><Text style={styles.hint}>正在產生 HQ QR…</Text></View>}
          <View style={styles.qrInfo}>
            <Text style={styles.fieldLabel}>總部巡店綁定碼</Text>
            <Text style={styles.hint}>包含分店 ID、顯示名稱及本機配對金鑰。只分享給授權 HQ 裝置；此配對金鑰不是登入密碼，亦不會傳送顧客個資。</Text>
            {action("複製總部綁定碼", () => void copyText(bindingCode, "總部綁定碼"), false, !bindingCode)}
          </View>
        </View> : null}
        {!!hostError && <Text accessibilityLiveRegion="assertive" style={styles.errorText}>{hostError}</Text>}
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>顧客訂單與收款核帳（{reconciliations.length}）</Text>
        {!reconciliations.length ? <Text style={styles.empty}>尚無顧客線上訂單。</Text> : reconciliations.map((order) => {
          const payment = order.p2pPayment!;
          const badge = payment.status === "awaiting-collection"
            ? { label: "現場收款", style: styles.badgeRed }
            : payment.status === "paid"
              ? { label: "已收款", style: styles.badgeGreen }
              : { label: payment.method === "bank-transfer" ? `待核帳：後五碼${payment.transferLastFive || "未填"}` : "待核帳：LINE Pay", style: styles.badgeYellow };
          const time = new Date(order.createdAt);
          return <View key={order.id} style={styles.orderCard}>
            <View style={styles.orderHeading}>
              <Text style={styles.orderTitle}>訂單 {order.number} · {order.mode}{order.tableName ? `／${order.tableName}` : ""}</Text>
              <View style={[styles.badge, badge.style]}><Text style={styles.badgeText}>{badge.label}</Text></View>
            </View>
            <Text style={styles.orderMeta}>{Number.isNaN(time.getTime()) ? order.createdAt : time.toLocaleString("zh-TW", { hour12: false })}　·　{money(order.subtotal)}　·　{formatPeerPaymentMethod(payment.method)}</Text>
            {(order.customerName || order.phoneNumber || order.pickupTime || order.pickupNumber) ? <Text style={styles.orderMeta}>取餐：{[order.customerName, order.phoneNumber, order.pickupNumber ? `取餐號 ${order.pickupNumber}` : "", order.pickupTime].filter(Boolean).join("／") || "—"}</Text> : null}
            <View style={styles.itemList}>{order.lines.map((line) => <View key={line.id} style={styles.itemRow}>
              <Text style={styles.itemName}>{line.name} × {line.quantity}</Text>
              <Text style={styles.itemAmount}>{money(line.unitPrice * line.quantity + line.choices.reduce((sum, choice) => sum + choice.unitPrice * choice.quantity * line.quantity, 0))}</Text>
              {line.choices.length > 0 && <Text style={styles.choiceText}>{line.choices.map((choice) => `${choice.groupName}：${choice.optionName}${choice.quantity > 1 ? ` ×${choice.quantity}` : ""}`).join("、")}</Text>}
            </View>)}</View>
            {!!order.note && <Text style={styles.orderMeta}>備註：{order.note}</Text>}
            <Text style={styles.orderMeta}>履約狀態：{order.fulfillmentStatus ?? "待接單"}</Text>
            <View style={styles.actionRow}>
              {order.fulfillmentStatus !== "已結案" ? action(order.fulfillmentStatus === "待接單" || !order.fulfillmentStatus ? "開始製作" : order.fulfillmentStatus === "製作中" ? "已完成・通知取餐" : "已結案", () => {
                const nextStatus: PeerFulfillmentStatus = order.fulfillmentStatus === "待接單" || !order.fulfillmentStatus ? "製作中" : order.fulfillmentStatus === "製作中" ? "已完成" : "已結案";
                setBusyAction(`fulfillment:${order.id}`);
                void onUpdateFulfillment(order.id, nextStatus).catch((cause) => setError(`履約狀態更新失敗：${errorText(cause)}`)).finally(() => setBusyAction(""));
              }, order.fulfillmentStatus === "製作中", busyAction === `fulfillment:${order.id}`) : null}
              {action(busyAction === `reprint:${order.id}` ? "傳輸中…" : "補印此單", () => void requestManualReprint(order), false, busyAction === `reprint:${order.id}`)}
              {payment.status !== "paid" && action(busyAction === `confirm:${order.id}` ? "確認中…" : "確認已收款", () => void confirmPayment(order), true, busyAction === `confirm:${order.id}`)}
            </View>
          </View>;
        })}
      </View>

      <View style={styles.card}>
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>PeerJS 每日日結報表</Text>
          <TextInput value={reportDate} onChangeText={setReportDate} placeholder="YYYY-MM-DD" style={[styles.input, styles.dateInput]} />
        </View>
        <View nativeID="peer-daily-report-print" style={styles.printReport}>
          <Text style={styles.reportTitle}>PeerJS 顧客點餐日結 · {reportDate}</Text>
          <Text style={styles.reportLine}>已收款訂單：{report.paidOrderCount} 筆　合計：{money(report.paidTotalAmount)}</Text>
          <Text style={styles.reportLine}>現金：{money(report.paidAmountByMethod.cash)}　銀行轉帳：{money(report.paidAmountByMethod.bankTransfer)}　LINE Pay：{money(report.paidAmountByMethod.linePay)}</Text>
          <Text style={styles.reportLine}>現場待收：{report.pending.awaitingCollection.orderCount} 筆 / {money(report.pending.awaitingCollection.totalAmount)}</Text>
          <Text style={styles.reportLine}>待核帳：{report.pending.awaitingVerification.orderCount} 筆 / {money(report.pending.awaitingVerification.totalAmount)}</Text>
          <Text style={styles.reportSubTitle}>已收款熱銷品項</Text>
          {report.topProducts.length ? report.topProducts.slice(0, 20).map((product) => <Text key={product.productId} style={styles.reportLine}>{product.productName} × {product.quantity}　{money(product.totalAmount)}</Text>) : <Text style={styles.reportLine}>尚無已收款品項</Text>}
        </View>
        <View style={styles.actionRow}>
          {action("下載日結 CSV", downloadCsv, true)}
          {action("瀏覽器列印／另存 PDF", printBrowserReport)}
          {action(busyAction === "print-report" ? "傳輸中…" : "列印所選日結報表", () => void printReportViaPrinter(), false, busyAction === "print-report")}
        </View>
        <Text style={styles.hint}>日結依本機日期及訂單建立時間統計；作廢／退貨訂單不納入。印表機傳輸僅表示資料交給瀏覽器傳輸 API，不能確認實際出紙。</Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Android Chrome Web 印表機</Text>
        <Text style={styles.hint}>能力偵測：安全環境（HTTPS）{printerSupport.secureContext ? "可用" : "不足"} · Web Serial {printerSupport.serialAvailable ? "可用" : "未提供"} · WebUSB {printerSupport.usbAvailable ? "可用" : "未提供"}。</Text>
        <Text style={styles.hint}>{printerSupport.limitations}</Text>
        {settingSwitch("遠端訂單接單後自動列印（預設關閉）", settings.autoPrintOnAccept ?? false, (autoPrintOnAccept) => patchSettings({ autoPrintOnAccept }))}
        <Text style={styles.fieldLabel}>遠端收據紙寬</Text><View style={styles.actionRow}>{action(`58 mm${(settings.remoteOrderPaperWidth ?? 80) === 58 ? " ✓" : ""}`, () => patchSettings({ remoteOrderPaperWidth: 58 }), (settings.remoteOrderPaperWidth ?? 80) === 58)}{action(`80 mm${(settings.remoteOrderPaperWidth ?? 80) === 80 ? " ✓" : ""}`, () => patchSettings({ remoteOrderPaperWidth: 80 }), (settings.remoteOrderPaperWidth ?? 80) === 80)}</View>
        <Text style={styles.fieldLabel}>收據編碼</Text><View style={styles.actionRow}>{action(`Big5${(settings.remoteOrderEncoding ?? "Big5") === "Big5" ? " ✓" : ""}`, () => patchSettings({ remoteOrderEncoding: "Big5" }), (settings.remoteOrderEncoding ?? "Big5") === "Big5")}{action(`UTF-8${settings.remoteOrderEncoding === "UTF-8" ? " ✓" : ""}`, () => patchSettings({ remoteOrderEncoding: "UTF-8" }), settings.remoteOrderEncoding === "UTF-8")}</View>
        <View style={styles.actionRow}>
          {action("連接 Web Serial（SPP）", () => void connectPrinter("serial"), true, busyAction === "printer:serial")}
          {action("連接 WebUSB", () => void connectPrinter("usb"), false, busyAction === "printer:usb")}
          {printerSession ? action("中斷印表機", () => void disconnectPrinter()) : null}
        </View>
        {printerSession && <Text style={styles.orderMeta}>目前傳輸連線：{printerSession.name} · {printerSession.kind === "serial" ? "Web Serial" : "WebUSB"}</Text>}
        <Text style={styles.hint}>連接按鈕會直接呼叫瀏覽器授權流程。Android Chrome Web Serial SPP 受 Chrome／裝置版本及印表機 SPP 相容性限制；WebUSB 可能封鎖特定介面或需 USB Host OTG。傳輸完成不等於紙張已列印。</Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>完整資料備份</Text>
        <Text style={styles.hint}>完整備份包含本機 POS 資料。匯入會取代本機狀態，請先確認目前資料已妥善備份。</Text>
        <View style={styles.actionRow}>
          {action(busyAction === "export" ? "正在匯出…" : "匯出完整備份", () => void runBackup("export"), true, Boolean(busyAction))}
          {action(busyAction === "import" ? "正在匯入…" : "匯入完整備份並取代", () => void runBackup("import"), false, Boolean(busyAction))}
        </View>
      </View>

      {!!notice && <Text accessibilityLiveRegion="polite" style={styles.noticeText}>{notice}</Text>}
      {!!error && <Text accessibilityLiveRegion="assertive" style={styles.errorText}>{error}</Text>}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { width: "100%", maxWidth: "100%", backgroundColor: "#F7F5F1" },
  content: { gap: 12, padding: 12, paddingBottom: 28, width: "100%", maxWidth: 1000, alignSelf: "center" },
  warningCard: { padding: 14, borderRadius: 14, backgroundColor: "#FFF5EE", borderWidth: 1, borderColor: "#F5D5C4", gap: 7 },
  card: { padding: 14, borderRadius: 14, borderWidth: 1, borderColor: C.line, backgroundColor: "white", gap: 10 },
  title: { color: C.ink, fontSize: 17, fontWeight: "900" },
  sectionTitle: { color: C.ink, fontSize: 14, fontWeight: "900" },
  sectionHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 },
  copy: { color: "#716A64", fontSize: 12, lineHeight: 18 },
  hint: { color: C.muted, fontSize: 11, lineHeight: 17 },
  switchRow: { minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, borderBottomWidth: 1, borderBottomColor: "#F0ECE7" },
  switchLabel: { flex: 1, color: C.ink, fontSize: 12, fontWeight: "700" },
  fieldGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  field: { flex: 1, minWidth: 150, gap: 5 },
  fieldLabel: { color: C.ink, fontSize: 11, fontWeight: "800" },
  input: { minHeight: 42, borderWidth: 1, borderColor: C.line, borderRadius: 9, backgroundColor: "#FFFEFC", paddingHorizontal: 10, color: C.ink, fontSize: 13 },
  dateInput: { width: 140, flex: 0, minWidth: 140 },
  actionRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  button: { minHeight: 44, paddingHorizontal: 13, borderRadius: 10, borderWidth: 1, borderColor: C.line, backgroundColor: "white", justifyContent: "center", alignItems: "center" },
  primaryButton: { backgroundColor: C.orange, borderColor: C.orange },
  buttonText: { color: C.ink, fontSize: 12, fontWeight: "800", textAlign: "center" },
  primaryButtonText: { color: "white" },
  disabled: { opacity: 0.5 },
  paymentQr: { width: 150, height: 150, alignSelf: "flex-start", backgroundColor: "white" },
  hostStatus: { color: C.muted, fontSize: 13, fontWeight: "800" },
  hostOnline: { color: C.green },
  fixedPeerId: { color: C.ink, fontSize: 14, fontWeight: "900", paddingVertical: 6 },
  qrCard: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12, padding: 10, borderWidth: 1, borderColor: C.line, borderRadius: 12 },
  hostQr: { width: 180, height: 180, backgroundColor: "white" },
  qrPlaceholder: { width: 180, height: 180, justifyContent: "center", alignItems: "center", backgroundColor: "#FAF8F4" },
  qrInfo: { flex: 1, minWidth: 180, gap: 6 },
  link: { color: "#4D4944", fontSize: 11, lineHeight: 17 },
  empty: { color: C.muted, fontSize: 12, textAlign: "center", padding: 14 },
  orderCard: { padding: 11, borderRadius: 11, borderWidth: 1, borderColor: C.line, backgroundColor: "#FFFEFC", gap: 7 },
  orderHeading: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 7 },
  orderTitle: { color: C.ink, fontSize: 13, fontWeight: "900" },
  orderMeta: { color: C.muted, fontSize: 11, lineHeight: 17 },
  badge: { minHeight: 28, alignSelf: "flex-start", justifyContent: "center", paddingHorizontal: 9, borderRadius: 99 },
  badgeRed: { backgroundColor: "#FBE8E6" },
  badgeYellow: { backgroundColor: "#FFF2D5" },
  badgeGreen: { backgroundColor: "#E6F4EA" },
  badgeText: { color: C.ink, fontSize: 10, fontWeight: "900" },
  itemList: { gap: 5, paddingVertical: 3 },
  itemRow: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 4 },
  itemName: { flex: 1, minWidth: 150, color: C.ink, fontSize: 12, fontWeight: "700" },
  itemAmount: { color: C.ink, fontSize: 12, fontWeight: "800" },
  choiceText: { width: "100%", color: C.muted, fontSize: 10, lineHeight: 15 },
  printReport: { gap: 6, padding: 10, borderRadius: 8, backgroundColor: "#FFFEFC" },
  reportTitle: { color: C.ink, fontSize: 15, fontWeight: "900" },
  reportSubTitle: { color: C.ink, fontSize: 12, fontWeight: "900", marginTop: 4 },
  reportLine: { color: "#514C46", fontSize: 11, lineHeight: 17 },
  noticeText: { color: C.green, fontSize: 12, fontWeight: "800", padding: 10, borderRadius: 9, backgroundColor: "#EAF6ED" },
  errorText: { color: C.red, fontSize: 12, fontWeight: "800", lineHeight: 18, padding: 10, borderRadius: 9, backgroundColor: "#FFF0EF" },
});
