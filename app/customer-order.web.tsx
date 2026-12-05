import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import Peer from "peerjs";
import type { DataConnection } from "peerjs";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Image, Modal, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import {
  calculatePeerLineTotal,
  getPeerPaymentOptions,
  MAX_PEER_MESSAGE_CHARACTERS,
  PEER_PROTOCOL_VERSION,
  type PeerCustomerOrderSubmission,
  type PeerMenuSnapshot,
  type PeerPaymentSubmission,
  type PeerProtocolMessage,
} from "@/lib/pos/peer-ordering";
import type { PeerPaymentMethod } from "@/lib/pos/types";
import { createPeerRtcConfig, PEER_BRANCH_LOOKUP_TIMEOUT_MS } from "@/lib/pos/peer-network";

type CartEntry = {
  key: string;
  productId: string;
  quantity: number;
  choices: Array<{ groupId: string; optionId: string; quantity: number }>;
};

type PeerMessage = PeerProtocolMessage;

const currency = (value: number) => `NT$ ${Math.round(value).toLocaleString("zh-TW")}`;
const safeImage = (uri?: string) =>
  typeof uri === "string" && uri.length <= 500_000 && /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,/i.test(uri)
    ? uri
    : undefined;
const paymentLabel = (method: PeerPaymentMethod) =>
  method === "cash" ? "現場付款" : method === "bank-transfer" ? "銀行轉帳" : "LINE Pay";

function isMenuSnapshot(value: unknown): value is PeerMenuSnapshot {
  if (!value || typeof value !== "object") return false;
  const menu = value as Record<string, unknown>;
  if (typeof menu.protocolVersion !== "number" || typeof menu.storeName !== "string") return false;
  if (!Array.isArray(menu.categories) || !Array.isArray(menu.products) || !Array.isArray(menu.groups) || !Array.isArray(menu.tables)) return false;
  if (!menu.tables.every((table) => typeof table === "string") || !menu.payments || typeof menu.payments !== "object") return false;
  const categoriesValid = menu.categories.every((item) => {
    if (!item || typeof item !== "object") return false;
    const category = item as Record<string, unknown>;
    return typeof category.id === "string" && typeof category.name === "string" && typeof category.color === "string" && typeof category.sort === "number";
  });
  const productsValid = menu.products.every((item) => {
    if (!item || typeof item !== "object") return false;
    const product = item as Record<string, unknown>;
    return typeof product.id === "string" && typeof product.name === "string" && typeof product.subtitle === "string"
      && typeof product.price === "number" && Number.isFinite(product.price) && product.price >= 0
      && typeof product.categoryId === "string" && Array.isArray(product.groupIds)
      && product.groupIds.every((id) => typeof id === "string");
  });
  const groupsValid = menu.groups.every((item) => {
    if (!item || typeof item !== "object") return false;
    const group = item as Record<string, unknown>;
    return typeof group.id === "string" && typeof group.name === "string" && typeof group.required === "boolean"
      && typeof group.multi === "boolean" && Array.isArray(group.options)
      && group.options.every((option) => !!option && typeof option === "object"
        && typeof (option as Record<string, unknown>).id === "string"
        && typeof (option as Record<string, unknown>).name === "string"
        && typeof (option as Record<string, unknown>).price === "number"
        && Number.isFinite((option as Record<string, unknown>).price));
  });
  return categoriesValid && productsValid && groupsValid;
}

function newClientRequestId() {
  const random = typeof globalThis.crypto?.getRandomValues === "function"
    ? Array.from(globalThis.crypto.getRandomValues(new Uint32Array(2)), (part) => part.toString(36)).join("")
    : Math.random().toString(36).slice(2, 14);
  return `guest-${Date.now().toString(36)}-${random}`.slice(0, 120);
}

function sendBounded(connection: DataConnection, message: PeerMessage) {
  const serialized = JSON.stringify(message);
  if (serialized.length > MAX_PEER_MESSAGE_CHARACTERS) throw new Error("訊息超過安全傳送大小，請縮短備註後重試。");
  connection.send(serialized);
}

export function CustomerOrderWebView({ peerIdOverride }: { peerIdOverride?: string }) {
  const params = useLocalSearchParams<{ peer?: string | string[]; host?: string | string[]; name?: string | string[] }>();
  const peer = Array.isArray(params.peer) ? params.peer[0] : params.peer;
  const host = Array.isArray(params.host) ? params.host[0] : params.host;
  const urlNameValue = Array.isArray(params.name) ? params.name[0] : params.name;
  const urlStoreName = typeof urlNameValue === "string" ? urlNameValue.trim().slice(0, 120) : "";
  const peerId = peerIdOverride ?? host ?? peer;
  const [retryKey, setRetryKey] = useState(0);
  const [connectionLabel, setConnectionLabel] = useState("正在連線到店家…");
  const [connectionError, setConnectionError] = useState("");
  const [menu, setMenu] = useState<PeerMenuSnapshot | null>(null);
  const [displayStoreName, setDisplayStoreName] = useState(urlStoreName);
  const [hostMessage, setHostMessage] = useState("");
  const [categoryId, setCategoryId] = useState("all");
  const [cart, setCart] = useState<CartEntry[]>([]);
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [draftChoices, setDraftChoices] = useState<Record<string, Record<string, number>>>({});
  const [mode, setMode] = useState<"內用" | "外帶">("內用");
  const [tableName, setTableName] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [pickupTime, setPickupTime] = useState("");
  const [note, setNote] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PeerPaymentMethod | null>(null);
  const [transferLastFive, setTransferLastFive] = useState("");
  const [linePayConfirmed, setLinePayConfirmed] = useState(false);
  const [linePayNote, setLinePayNote] = useState("");
  const [orderPending, setOrderPending] = useState(false);
  const [notice, setNotice] = useState("");
  const [notificationInfo, setNotificationInfo] = useState("");
  const [paymentWarning, setPaymentWarning] = useState("");
  const connectionRef = useRef<DataConnection | null>(null);
  const requestIdRef = useRef("");
  const requestTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectAttemptRef = useRef(0);
  const fulfillmentRef = useRef<{ clientRequestId: string; orderId?: string; number?: string } | null>(null);
  const displayStoreNameRef = useRef(displayStoreName);
  displayStoreNameRef.current = displayStoreName;

  useEffect(() => {
    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) void navigator.serviceWorker.register("/peer-order-notifications-sw.js", { scope: "/" }).catch(() => setNotificationInfo("系統通知背景元件無法啟用；頁面內仍會顯示訂單狀態。"));
    if (typeof Notification === "undefined") setNotificationInfo("此瀏覽器不支援系統通知；請保持訂單頁開啟查看取餐狀態。");
    else if (Notification.permission === "denied") setNotificationInfo("系統通知權限目前已拒絕；請保持訂單頁開啟查看取餐狀態。");
    else if (Notification.permission === "default") setNotificationInfo("送出訂單後會詢問是否允許取餐系統通知。");
    else setNotificationInfo("系統通知已允許；仍建議保持訂單頁開啟以接收即時更新。");
  }, []);

  useEffect(() => {
    setDisplayStoreName(urlStoreName);
    if (!peerId || typeof localStorage === "undefined") return;
    const key = `orangepos-peer-store-name:${peerId}`;
    if (urlStoreName) { try { localStorage.setItem(key, urlStoreName); } catch { /* private mode */ } return; }
    try { const saved = localStorage.getItem(key); if (saved) setDisplayStoreName(saved.slice(0, 120)); } catch { /* local cache unavailable */ }
  }, [peerId, urlStoreName]);

  useEffect(() => {
    if (!peerId || typeof localStorage === "undefined") return;
    try {
      const saved = localStorage.getItem(`orangepos-peer-order:${peerId}`);
      if (saved) { const parsed = JSON.parse(saved) as { clientRequestId?: string; orderId?: string; number?: string }; if (typeof parsed.clientRequestId === "string") { requestIdRef.current = parsed.clientRequestId; fulfillmentRef.current = { clientRequestId: parsed.clientRequestId, orderId: parsed.orderId, number: parsed.number }; } }
    } catch { /* malformed tracking data is ignored, never used as an order payload */ }
  }, [peerId]);

  useEffect(() => {
    let disposed = false;
    let peer: Peer | null = null;
    let connection: DataConnection | null = null;
    let lookupTimer: ReturnType<typeof setTimeout> | null = null;
    let menuReceived = false;
    let lookupTimedOut = false;
    const initialStoreName = displayStoreNameRef.current;
    setMenu(null);
    setConnectionError("");
    setHostMessage("");
    setConnectionLabel(peerId ? `正在連線到${initialStoreName || "店家"}…` : "缺少店家連線資訊");
    connectionRef.current = null;

    if (peerId) {
      try {
        const armTimeout = (stage: "lookup" | "menu") => {
          if (lookupTimer) clearTimeout(lookupTimer);
          lookupTimer = setTimeout(() => {
            if (disposed || menuReceived) return;
            lookupTimedOut = true;
            setConnectionLabel(`🔴 找不到【${initialStoreName || "店家"}】`);
            setConnectionError(stage === "lookup"
              ? `找不到【${initialStoreName || "店家"}】，請確認店家是否已開啟營業並連上網路`
              : `已連線到【${initialStoreName || "店家"}】，但菜單尚未送達；請確認主機在線後重試。`);
            try { connection?.close(); } catch { /* Connection may already be closed. */ }
          }, PEER_BRANCH_LOOKUP_TIMEOUT_MS);
        };
        armTimeout("lookup");
        peer = new Peer({ config: createPeerRtcConfig(), pingInterval: 10_000 } as never);
        peer.on("error", (error) => {
          if (!disposed && !lookupTimedOut) {
            setConnectionError(`連線發生問題：${error.message || "無法連線"}`);
            setConnectionLabel("目前未連線");
          }
        });
        connection = peer.connect(peerId, { reliable: true });
        connectionRef.current = connection;
        connection.on("open", () => {
          if (disposed || lookupTimedOut) { connection?.close(); return; }
          setConnectionError("");
          setConnectionLabel("已連線，正在取得店家菜單…");
          armTimeout("menu");
          try {
            sendBounded(connection!, { type: "HELLO", protocolVersion: PEER_PROTOCOL_VERSION });
            if (fulfillmentRef.current) sendBounded(connection!, { type: "ORDER_STATUS_QUERY", clientRequestId: fulfillmentRef.current.clientRequestId });
            reconnectAttemptRef.current = 0;
          } catch (error) {
            setConnectionError(error instanceof Error ? error.message : "無法送出連線訊息。");
          }
        });
        connection.on("data", (rawData) => {
          if (disposed) return;
          let serialized: string;
          try {
            serialized = typeof rawData === "string" ? rawData : JSON.stringify(rawData);
            if (serialized.length > MAX_PEER_MESSAGE_CHARACTERS) throw new Error("店家訊息超過安全大小。");
            const message = (typeof rawData === "string" ? JSON.parse(rawData) : rawData) as Partial<PeerMessage>;
            if (!message || typeof message !== "object" || typeof message.type !== "string") return;
            if (message.type === "MENU") {
              const nextMenu = (message as Extract<PeerMessage, { type: "MENU" }>).menu;
              if (!isMenuSnapshot(nextMenu) || nextMenu.protocolVersion !== PEER_PROTOCOL_VERSION) {
                setHostMessage("店家菜單格式或版本不相容，請請店家重新開啟客人點餐。");
                return;
              }
              menuReceived = true;
              if (lookupTimer) { clearTimeout(lookupTimer); lookupTimer = null; }
              setMenu(nextMenu);
              if (nextMenu.storeName?.trim()) {
                const name = nextMenu.storeName.trim().slice(0, 120);
                setDisplayStoreName(name);
                try { localStorage.setItem(`orangepos-peer-store-name:${peerId}`, name); } catch { /* cache is optional */ }
              }
              setConnectionLabel("已連線");
              setHostMessage("");
              return;
            }
            if (message.type === "PAYMENT_QR_IMAGE") {
              const image = safeImage((message as Extract<PeerMessage, { type: "PAYMENT_QR_IMAGE" }>).image);
              if (image) setMenu((current) => current ? { ...current, payments: { ...current.payments, linePayQrImage: image } } : current);
              return;
            }
            if (message.type === "ORDER_STATUS") {
              const tracked = message as Extract<PeerMessage, { type: "ORDER_STATUS" }>;
              if (tracked.clientRequestId !== fulfillmentRef.current?.clientRequestId) return;
              fulfillmentRef.current = { ...fulfillmentRef.current, orderId: tracked.orderId, number: tracked.number };
              if (tracked.fulfillmentStatus === "已完成") {
                setNotice(`取餐提醒：訂單 ${tracked.pickupNumber || tracked.number} 已完成，請至櫃檯取餐。`);
                try { navigator.vibrate?.([180, 80, 180]); } catch { /* vibration is optional */ }
                try {
                  const AudioContextConstructor = window.AudioContext;
                  if (AudioContextConstructor) {
                    const audio = new AudioContextConstructor();
                    const oscillator = audio.createOscillator(); const gain = audio.createGain();
                    oscillator.frequency.value = 880; gain.gain.value = 0.045;
                    oscillator.connect(gain); gain.connect(audio.destination);
                    if (audio.state === "suspended") void audio.resume();
                    oscillator.start(); oscillator.stop(audio.currentTime + 0.18);
                    oscillator.onended = () => { void audio.close().catch(() => undefined); };
                  }
                } catch { /* browser autoplay policy may block sound */ }
                try { if (Notification.permission === "granted" && "serviceWorker" in navigator) void navigator.serviceWorker.ready.then((registration) => registration.showNotification("橘點 POS｜請取餐", { body: `取餐號 #${tracked.pickupNumber || tracked.number} 已完成。`, tag: `peer-order-${tracked.orderId}` })); } catch { /* permission/service worker may be unavailable */ }
              }
              else setNotice(`訂單 ${tracked.number} 目前狀態：${tracked.fulfillmentStatus}。`);
              return;
            }
            if (message.type === "HOST_STATUS") {
              setHostMessage((message as Extract<PeerMessage, { type: "HOST_STATUS" }>).message || "店家更新了連線狀態。");
              return;
            }
            if (message.type === "ORDER_ACCEPTED") {
              const accepted = message as Extract<PeerMessage, { type: "ORDER_ACCEPTED" }>;
              if (accepted.clientRequestId !== requestIdRef.current) return;
              if (requestTimeoutRef.current) clearTimeout(requestTimeoutRef.current);
              requestTimeoutRef.current = null;
              setOrderPending(false);
              fulfillmentRef.current = { clientRequestId: accepted.clientRequestId, orderId: accepted.orderId, number: accepted.number };
              try { localStorage.setItem(`orangepos-peer-order:${peerId}`, JSON.stringify(fulfillmentRef.current)); } catch { /* tracking remains in memory */ }
              setNotice(`店家已收到訂單 ${accepted.number}${accepted.pickupNumber ? `，取餐號 #${accepted.pickupNumber}` : ""}，金額 ${currency(accepted.subtotal)}。付款仍以店家核實為準。`);
              setCart([]);
              return;
            }
            if (message.type === "ORDER_REJECTED") {
              const rejected = message as Extract<PeerMessage, { type: "ORDER_REJECTED" }>;
              if (rejected.clientRequestId !== requestIdRef.current) return;
              if (requestTimeoutRef.current) clearTimeout(requestTimeoutRef.current);
              requestTimeoutRef.current = null;
              setOrderPending(false);
              setNotice(`店家未接受訂單：${rejected.reason || "請稍後重試。"} 訂單內容已保留，可安全重試。`);
            }
          } catch (error) {
            setHostMessage(error instanceof Error ? error.message : "無法讀取店家訊息。");
          }
        });
        connection.on("close", () => {
          if (!disposed) {
            connectionRef.current = null;
            if (lookupTimedOut && !menuReceived) return;
            setConnectionLabel("與店家的連線已中斷");
            setConnectionError("連線中斷，正在自動重連…");
            setConnectionLabel("🟡 正在自動重連");
            if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
            const delay = Math.min(30_000, 1_000 * (2 ** reconnectAttemptRef.current++));
            reconnectTimerRef.current = setTimeout(() => { if (!disposed) setRetryKey((value) => value + 1); }, delay);
          }
        });
        connection.on("error", (error) => {
          if (!disposed && !lookupTimedOut) {
            setConnectionError(`資料連線錯誤：${error.message || "請重新連線"}`);
            setConnectionLabel("目前未連線");
          }
        });
      } catch (error) {
        setConnectionError(error instanceof Error ? error.message : "無法建立連線。");
        setConnectionLabel("目前未連線");
      }
    }

    return () => {
      disposed = true;
      if (lookupTimer) clearTimeout(lookupTimer);
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      if (connectionRef.current === connection) connectionRef.current = null;
      try { connection?.close(); } catch { /* Connection may already be closed. */ }
      try { peer?.destroy(); } catch { /* Peer may already be closed. */ }
    };
  }, [peerId, retryKey]);

  useEffect(() => () => {
    if (requestTimeoutRef.current) clearTimeout(requestTimeoutRef.current);
  }, []);

  const groupsForProduct = (productId: string) => {
    const product = menu?.products.find((item) => item.id === productId);
    if (!product || !menu) return [];
    return product.groupIds.map((id) => menu.groups.find((group) => group.id === id)).filter((group): group is PeerMenuSnapshot["groups"][number] => !!group);
  };
  const editingProduct = menu?.products.find((product) => product.id === editingProductId) ?? null;
  const editingGroups = editingProduct ? groupsForProduct(editingProduct.id) : [];

  const lineSubtotal = (line: CartEntry) => {
    const product = menu?.products.find((item) => item.id === line.productId);
    if (!product) return 0;
    const choices = line.choices.flatMap((choice) => {
      const group = menu?.groups.find((item) => item.id === choice.groupId);
      const option = group?.options.find((item) => item.id === choice.optionId);
      return option ? [{ unitPrice: option.price, quantity: choice.quantity }] : [];
    });
    return calculatePeerLineTotal({ unitPrice: product.price, quantity: line.quantity, choices });
  };
  const cartTotal = cart.reduce((sum, line) => sum + lineSubtotal(line), 0);
  const paymentOptions = menu ? getPeerPaymentOptions(menu.payments, cartTotal) : [];
  const visibleProducts = (menu?.products ?? []).filter((product) => categoryId === "all" || product.categoryId === categoryId);

  useEffect(() => {
    if (paymentMethod && menu && !getPeerPaymentOptions(menu.payments, cartTotal).includes(paymentMethod)) {
      setPaymentWarning("店家付款設定或訂單金額已更新，原付款方式目前不可用。請重新選擇可用方式。");
    } else if (paymentMethod && menu) {
      setPaymentWarning("");
    }
  }, [menu, paymentMethod, cartTotal]);

  const openProduct = (productId: string) => {
    const product = menu?.products.find((item) => item.id === productId);
    if (!product) return;
    const initial: Record<string, Record<string, number>> = {};
    for (const group of groupsForProduct(productId)) initial[group.id] = {};
    setDraftChoices(initial);
    setEditingProductId(productId);
  };

  const setOptionQuantity = (groupId: string, optionId: string, quantity: number, multi: boolean) => {
    setDraftChoices((current) => {
      const groupChoices = { ...(current[groupId] ?? {}) };
      if (multi) {
        if (quantity <= 0) delete groupChoices[optionId];
        else groupChoices[optionId] = Math.max(1, Math.min(20, Math.floor(quantity)));
      } else {
        if (quantity <= 0) delete groupChoices[optionId];
        else {
          for (const id of Object.keys(groupChoices)) delete groupChoices[id];
          groupChoices[optionId] = 1;
        }
      }
      return { ...current, [groupId]: groupChoices };
    });
  };

  const addCustomizedProduct = () => {
    if (!editingProduct) return;
    const invalidRequired = editingGroups.find((group) => group.required && !Object.values(draftChoices[group.id] ?? {}).some((quantity) => quantity > 0));
    if (invalidRequired) {
      setNotice(`請先選擇「${invalidRequired.name}」。`);
      return;
    }
    const choices = editingGroups.flatMap((group) => Object.entries(draftChoices[group.id] ?? {})
      .filter(([, quantity]) => quantity > 0)
      .map(([optionId, quantity]) => ({ groupId: group.id, optionId, quantity: group.multi ? quantity : 1 })));
    setCart((current) => [...current, { key: `${Date.now()}-${Math.random().toString(36).slice(2)}`, productId: editingProduct.id, quantity: 1, choices }]);
    setEditingProductId(null);
    setNotice("");
  };

  const setCartQuantity = (key: string, quantity: number) => {
    if (quantity < 1) {
      setCart((current) => current.filter((line) => line.key !== key));
      return;
    }
    setCart((current) => current.map((line) => line.key === key ? { ...line, quantity: Math.min(99, quantity) } : line));
  };

  const submitOrder = () => {
    setNotice("");
    const connection = connectionRef.current;
    if (!connection?.open) {
      setNotice("尚未連上店家，請重新連線後再送出。");
      return;
    }
    if (menu && menu.acceptingOrders === false) { setNotice("目前暫停外帶接單，暫時無法送單。"); return; }
    if (!menu || cart.length === 0) {
      setNotice("請先從店家菜單選擇餐點。");
      return;
    }
    if (mode === "外帶") {
      if (!customerName.trim()) { setNotice("外帶請填寫取餐人稱呼。"); return; }
      if (!phoneNumber.trim()) { setNotice("外帶請填寫聯絡電話。"); return; }
      if (!pickupTime.trim() || !Number.isFinite(Date.parse(pickupTime))) { setNotice("請填寫有效的預計取餐日期與時間。"); return; }
    }
    if (!paymentMethod || !paymentOptions.includes(paymentMethod)) {
      setNotice("請選擇目前可用的付款方式。");
      return;
    }
    if (paymentMethod === "bank-transfer" && !/^\d{5}$/.test(transferLastFive)) {
      setNotice("銀行轉帳請填寫剛好 5 位數的帳號末五碼。");
      return;
    }
    if (paymentMethod === "line-pay" && !linePayConfirmed) {
      setNotice("請在完成掃碼付款後勾選確認；店家仍須核實付款。");
      return;
    }
    if (cart.some((line) => !menu.products.some((product) => product.id === line.productId))) {
      setNotice("菜單已更新，購物車有下架餐點；請先移除後再送出。");
      return;
    }
    if (!requestIdRef.current) requestIdRef.current = newClientRequestId();
    if (typeof Notification === "undefined") setNotificationInfo("此瀏覽器不支援系統通知；訂單仍可送出，請保持頁面開啟。");
    else if (Notification.permission === "default") void Notification.requestPermission().then((permission) => setNotificationInfo(permission === "granted" ? "已允許系統通知；完成取餐時會嘗試發出提醒。" : "未允許系統通知；訂單仍可送出，請保持頁面開啟查看取餐狀態。")).catch(() => setNotificationInfo("無法取得系統通知權限；訂單仍可送出，請保持頁面開啟。"));
    else if (Notification.permission === "denied") setNotificationInfo("系統通知權限已拒絕；訂單仍可送出，請保持頁面開啟查看取餐狀態。");
    try { localStorage.setItem(`orangepos-peer-order:${peerId}`, JSON.stringify({ clientRequestId: requestIdRef.current })); } catch { /* order sending still works without storage */ }
    const payment: PeerPaymentSubmission = paymentMethod === "cash"
      ? { method: "cash" }
      : paymentMethod === "bank-transfer"
        ? { method: "bank-transfer", transferLastFive }
        : { method: "line-pay", linePayPaid: true, ...(linePayNote.trim() ? { linePayNote: linePayNote.trim().slice(0, 300) } : {}) };
    const order: PeerCustomerOrderSubmission = {
      clientRequestId: requestIdRef.current,
      mode,
      ...(mode === "內用" && tableName ? { tableName } : {}),
      ...(note.trim() ? { note: note.trim().slice(0, 1000) } : {}),
      lines: cart.map(({ productId, quantity, choices }) => ({
        productId,
        quantity,
        choices: choices.map(({ groupId, optionId, quantity: choiceQuantity }) => ({ groupId, optionId, quantity: choiceQuantity })),
      })),
      ...(mode === "外帶" ? { customerName: customerName.trim(), phoneNumber: phoneNumber.trim(), pickupTime: pickupTime.trim() } : {}),
      payment,
    };
    try {
      sendBounded(connection, { type: "ORDER", order });
      setOrderPending(true);
      setNotice("訂單已送出，等待店家回覆…");
      if (requestTimeoutRef.current) clearTimeout(requestTimeoutRef.current);
      requestTimeoutRef.current = setTimeout(() => {
        requestTimeoutRef.current = null;
        setOrderPending(false);
        setNotice("等候店家回覆逾時。訂單與編號已保留，重新連線後可用同一編號安全重試；請勿重複建立新訂單。");
      }, 30_000);
    } catch (error) {
      setOrderPending(false);
      setNotice(error instanceof Error ? error.message : "訂單未能傳送，內容已保留，請重試。");
    }
  };

  const optionGroup = (group: PeerMenuSnapshot["groups"][number]) => {
    const current = draftChoices[group.id] ?? {};
    return (
      <View key={group.id} style={styles.groupBlock}>
        <View style={styles.groupHeading}>
          <Text style={styles.groupTitle}>{group.name}</Text>
          <Text style={styles.groupHint}>{group.required ? "必選" : "可選"} · {group.multi ? "可複選" : "單選"}</Text>
        </View>
        {group.options.map((option) => {
          const count = current[option.id] ?? 0;
          return (
            <View key={option.id} style={styles.optionRow}>
              <FeedbackPressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: count > 0 }}
                onPress={() => setOptionQuantity(group.id, option.id, group.multi ? (count > 0 ? 0 : 1) : (count > 0 ? 0 : 1), group.multi)}
                style={styles.optionSelect}
              >
                <Text style={[styles.checkMark, count > 0 && styles.checkMarkSelected]}>{count > 0 ? "✓" : ""}</Text>
                <Text style={styles.optionName}>{option.name}</Text>
              </FeedbackPressable>
              <Text style={styles.optionPrice}>{option.price >= 0 ? "+" : ""}{currency(option.price)}</Text>
              {group.multi && count > 0 && (
                <View style={styles.miniStepper}>
                  <FeedbackPressable accessibilityLabel={`減少${option.name}數量`} onPress={() => setOptionQuantity(group.id, option.id, count - 1, true)} style={styles.miniStepButton}><Text style={styles.miniStepText}>−</Text></FeedbackPressable>
                  <Text style={styles.miniCount}>{count}</Text>
                  <FeedbackPressable accessibilityLabel={`增加${option.name}數量`} onPress={() => setOptionQuantity(group.id, option.id, count + 1, true)} style={styles.miniStepButton}><Text style={styles.miniStepText}>＋</Text></FeedbackPressable>
                </View>
              )}
            </View>
          );
        })}
      </View>
    );
  };

  return (
    <View style={styles.page}>
      <ScrollView contentContainerStyle={styles.pageContent}>
        <View style={styles.header}>
          <View style={styles.headerTitleBlock}>
            <Text style={styles.eyebrow}>線上點餐</Text>
            <Text style={styles.storeName}>{displayStoreName || menu?.storeName || "店家菜單"}</Text>
            <Text style={styles.connectionLabel}>{connectionLabel}</Text>
          </View>
          <FeedbackPressable accessibilityRole="button" onPress={() => { setMenu(null); setRetryKey((value) => value + 1); }} style={styles.outlineButton}>
            <Text style={styles.outlineButtonText}>重新連線</Text>
          </FeedbackPressable>
        </View>
        {connectionError ? <Text accessibilityRole="alert" style={styles.errorBox}>{connectionError}</Text> : null}
        {hostMessage ? <Text accessibilityRole="alert" style={styles.warningBox}>{hostMessage}</Text> : null}
        {notificationInfo ? <Text style={styles.notificationHint}>{notificationInfo}</Text> : null}

        {!menu ? (
          <View style={styles.stateCard}>
            {!connectionError ? <ActivityIndicator color="#c14c29" size="large" /> : null}
            <Text style={styles.stateTitle}>{connectionError ? "連線逾時或失敗" : peerId ? "等待店家菜單" : "無法連線"}</Text>
            <Text style={styles.stateText}>{connectionError || (peerId ? "連線成功後會自動載入店家目前提供的餐點與付款設定。" : "請使用店家提供的點餐連結或 QR Code 開啟此頁。")}</Text>
            {connectionError ? <FeedbackPressable onPress={() => { setMenu(null); setConnectionError(""); setRetryKey((value) => value + 1); }} style={styles.primaryButton}><Text style={styles.primaryButtonText}>一鍵重試</Text></FeedbackPressable> : null}
          </View>
        ) : menu.products.length === 0 ? (
          <View style={styles.stateCard}><Text style={styles.stateTitle}>目前沒有可點餐的品項</Text><Text style={styles.stateText}>請稍後再回來，或向店家確認菜單狀態。</Text></View>
        ) : (
          <>
            <View style={styles.modeBar}>
              <Text style={styles.sectionTitle}>用餐方式</Text>
              {(["內用", "外帶"] as const).map((choice) => (
                <FeedbackPressable key={choice} accessibilityRole="radio" accessibilityState={{ selected: mode === choice }} onPress={() => setMode(choice)} style={[styles.modeChoice, mode === choice && styles.modeChoiceActive]}>
                  <Text style={[styles.modeChoiceText, mode === choice && styles.modeChoiceTextActive]}>{choice === "內用" ? "內用 / 內用座位" : "外帶 / 自取"}</Text>
                </FeedbackPressable>
              ))}
              {mode === "內用" && menu.tables.length > 0 ? (
                <View style={styles.tablePicker}>
                  <Text style={styles.fieldLabel}>桌號（選填）</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tableOptions}>
                    <FeedbackPressable onPress={() => setTableName("")} style={[styles.tableChip, !tableName && styles.tableChipActive]}><Text style={[styles.tableChipText, !tableName && styles.tableChipTextActive]}>不指定</Text></FeedbackPressable>
                    {menu.tables.map((table) => <FeedbackPressable key={table} onPress={() => setTableName(table)} style={[styles.tableChip, tableName === table && styles.tableChipActive]}><Text style={[styles.tableChipText, tableName === table && styles.tableChipTextActive]}>{table}</Text></FeedbackPressable>)}
                  </ScrollView>
                </View>
              ) : null}
            </View>

            <View style={styles.contentColumns}>
              <View style={styles.menuColumn}>
                <Text style={styles.sectionTitle}>店家菜單</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.categoryBar}>
                  <FeedbackPressable onPress={() => setCategoryId("all")} style={[styles.categoryChip, categoryId === "all" && styles.categoryChipActive]}><Text style={[styles.categoryText, categoryId === "all" && styles.categoryTextActive]}>全部</Text></FeedbackPressable>
                  {menu.categories.map((category) => <FeedbackPressable key={category.id} onPress={() => setCategoryId(category.id)} style={[styles.categoryChip, categoryId === category.id && styles.categoryChipActive]}><Text style={[styles.categoryText, categoryId === category.id && styles.categoryTextActive]}>{category.name}</Text></FeedbackPressable>)}
                </ScrollView>
                {visibleProducts.length ? (
                  <View style={styles.productGrid}>
                    {visibleProducts.map((product) => (
                      <FeedbackPressable key={product.id} accessibilityRole="button" onPress={() => openProduct(product.id)} style={styles.productCard}>
                        {safeImage(product.imageUri) ? <Image source={{ uri: safeImage(product.imageUri) }} resizeMode="cover" style={styles.productImage} /> : <View style={styles.productImagePlaceholder}><Text style={styles.placeholderGlyph}>餐</Text></View>}
                        <Text style={styles.productName}>{product.name}</Text>
                        {product.subtitle ? <Text style={styles.productSubtitle} numberOfLines={2}>{product.subtitle}</Text> : null}
                        <View style={styles.productFooter}><Text style={styles.productPrice}>{currency(product.price)}</Text><Text style={styles.addHint}>選擇餐點　＋</Text></View>
                      </FeedbackPressable>
                    ))}
                  </View>
                ) : <View style={styles.emptyCard}><Text style={styles.bodyText}>此分類目前沒有餐點。</Text></View>}
              </View>

              <View style={styles.orderColumn}>
                <View style={styles.cartCard}>
                  <View style={styles.cardHeading}><Text style={styles.sectionTitle}>你的購物車</Text><Text style={styles.muted}>{cart.reduce((sum, line) => sum + line.quantity, 0)} 件</Text></View>
                  {cart.length === 0 ? <Text style={styles.emptyCart}>選擇喜愛的餐點，開始點餐吧。</Text> : cart.map((line) => {
                    const product = menu.products.find((item) => item.id === line.productId);
                    if (!product) return <View key={line.key} style={styles.cartLine}><Text style={styles.productName}>餐點已下架</Text><FeedbackPressable onPress={() => setCart((current) => current.filter((item) => item.key !== line.key))}><Text style={styles.removeText}>移除</Text></FeedbackPressable></View>;
                    return (
                      <View key={line.key} style={styles.cartLine}>
                        <View style={styles.cartLineTop}><Text style={styles.cartProductName}>{product.name}</Text><Text style={styles.lineAmount}>{currency(lineSubtotal(line))}</Text></View>
                        {line.choices.map((choice) => {
                          const group = menu.groups.find((item) => item.id === choice.groupId);
                          const option = group?.options.find((item) => item.id === choice.optionId);
                          return option ? <Text key={`${choice.groupId}-${choice.optionId}`} style={styles.choiceDetail}>{group?.name}：{option.name}{choice.quantity > 1 ? ` × ${choice.quantity}` : ""}（${currency(option.price * choice.quantity)}）</Text> : null;
                        })}
                        <View style={styles.cartLineBottom}>
                          <View style={styles.stepper}>
                            <FeedbackPressable accessibilityLabel={`減少${product.name}數量`} onPress={() => setCartQuantity(line.key, line.quantity - 1)} style={styles.stepButton}><Text style={styles.stepButtonText}>−</Text></FeedbackPressable>
                            <Text style={styles.quantityText}>{line.quantity}</Text>
                            <FeedbackPressable accessibilityLabel={`增加${product.name}數量`} onPress={() => setCartQuantity(line.key, line.quantity + 1)} style={styles.stepButton}><Text style={styles.stepButtonText}>＋</Text></FeedbackPressable>
                          </View>
                          <FeedbackPressable onPress={() => setCart((current) => current.filter((item) => item.key !== line.key))}><Text style={styles.removeText}>移除</Text></FeedbackPressable>
                        </View>
                      </View>
                    );
                  })}
                  <View style={styles.totalRow}><Text style={styles.totalLabel}>餐點金額</Text><Text style={styles.totalAmount}>{currency(cartTotal)}</Text></View>
                </View>

                <View style={styles.formCard}>
                  <Text style={styles.sectionTitle}>聯絡與備註</Text>
                  {mode === "外帶" ? <>
                    <Text style={styles.fieldLabel}>取餐人稱呼 <Text style={styles.required}>*</Text></Text>
                    <TextInput value={customerName} onChangeText={setCustomerName} placeholder="請輸入稱呼" style={styles.input} maxLength={100} />
                    <Text style={styles.fieldLabel}>聯絡電話 <Text style={styles.required}>*</Text></Text>
                    <TextInput value={phoneNumber} onChangeText={setPhoneNumber} placeholder="請輸入電話" keyboardType="phone-pad" style={styles.input} maxLength={100} />
                    <Text style={styles.fieldLabel}>預計取餐日期與時間 <Text style={styles.required}>*</Text></Text>
                    <TextInput value={pickupTime} onChangeText={setPickupTime} placeholder="例如 2026-12-05T18:30" style={styles.input} maxLength={100} />
                    <Text style={styles.helperText}>請使用 YYYY-MM-DDTHH:mm 格式。</Text>
                  </> : null}
                  <Text style={styles.fieldLabel}>訂單備註（選填）</Text>
                  <TextInput value={note} onChangeText={setNote} placeholder="例如：少冰、不要香菜" style={[styles.input, styles.multilineInput]} multiline maxLength={1000} />
                </View>

                <View style={styles.formCard}>
                  <Text style={styles.sectionTitle}>付款方式</Text>
                  {paymentOptions.length === 0 ? <Text style={styles.emptyCart}>店家目前未提供此金額可用的付款方式。</Text> : paymentOptions.map((method) => (
                    <FeedbackPressable key={method} accessibilityRole="radio" accessibilityState={{ selected: paymentMethod === method }} onPress={() => { setPaymentMethod(method); setPaymentWarning(""); }} style={[styles.paymentChoice, paymentMethod === method && styles.paymentChoiceActive]}>
                      <Text style={[styles.radio, paymentMethod === method && styles.radioActive]}>{paymentMethod === method ? "●" : "○"}</Text><Text style={styles.paymentChoiceText}>{paymentLabel(method)}</Text>
                    </FeedbackPressable>
                  ))}
                  {paymentWarning ? <Text accessibilityRole="alert" style={styles.warningBox}>{paymentWarning}</Text> : null}
                  {paymentMethod === "bank-transfer" && paymentOptions.includes("bank-transfer") ? <View style={styles.paymentDetails}>
                    <Text style={styles.bankDetail}>銀行代碼：{menu.payments.bankCode}</Text>
                    <Text style={styles.bankDetail}>帳號：{menu.payments.bankAccount}</Text>
                    <Text style={styles.bankDetail}>戶名：{menu.payments.bankHolder}</Text>
                    <Text style={styles.fieldLabel}>轉帳帳號末五碼 <Text style={styles.required}>*</Text></Text>
                    <TextInput value={transferLastFive} onChangeText={(value) => setTransferLastFive(value.replace(/\D/g, "").slice(0, 5))} placeholder="剛好 5 位數" keyboardType="number-pad" maxLength={5} style={styles.input} />
                    <Text style={styles.helperText}>付款將由店家核實，不會因送出訂單而自動確認。</Text>
                  </View> : null}
                  {paymentMethod === "line-pay" && paymentOptions.includes("line-pay") ? <View style={styles.paymentDetails}>
                    {safeImage(menu.payments.linePayQrImage) ? <Image source={{ uri: safeImage(menu.payments.linePayQrImage) }} resizeMode="contain" style={styles.qrImage} /> : <Text style={styles.warningBox}>店家 QR 圖無法安全顯示，請聯絡店家。</Text>}
                    <FeedbackPressable accessibilityRole="checkbox" accessibilityState={{ checked: linePayConfirmed }} onPress={() => setLinePayConfirmed((value) => !value)} style={styles.confirmRow}>
                      <Text style={[styles.checkMark, linePayConfirmed && styles.checkMarkSelected]}>{linePayConfirmed ? "✓" : ""}</Text>
                      <Text style={styles.confirmLabel}>我已完成掃碼付款（由店家核實）</Text>
                    </FeedbackPressable>
                    <Text style={styles.helperText}>此勾選僅表示你的付款回報，並不代表款項已驗證。</Text>
                    <Text style={styles.fieldLabel}>付款備註（選填）</Text>
                    <TextInput value={linePayNote} onChangeText={setLinePayNote} placeholder="選填" style={styles.input} maxLength={300} />
                  </View> : null}
                </View>

                {notice ? <Text accessibilityRole="alert" style={(notice.startsWith("店家已收到") || notice.startsWith("取餐提醒")) ? styles.successBox : styles.warningBox}>{notice}</Text> : null}
                <FeedbackPressable accessibilityRole="button" disabled={orderPending || cart.length === 0 || !menu || !connectionRef.current?.open} onPress={submitOrder} style={[styles.primaryButton, (orderPending || cart.length === 0 || !connectionRef.current?.open) && styles.buttonDisabled]}>
                  <Text style={styles.primaryButtonText}>{orderPending ? "等待店家回覆…" : requestIdRef.current ? "安全重試送出訂單" : "送出訂單"}</Text>
                </FeedbackPressable>
                <Text style={styles.helperText}>金額由店家系統最終核算；付款狀態須由店家確認。</Text>
              </View>
            </View>
          </>
        )}
        <Text style={styles.footer}>此頁面僅使用店家即時提供的菜單與付款資訊。</Text>
      </ScrollView>

      <Modal visible={!!editingProduct} transparent animationType="slide" onRequestClose={() => setEditingProductId(null)}>
        <View style={styles.modalBackdrop}>
          <FeedbackPressable accessibilityLabel="關閉餐點設定" onPress={() => setEditingProductId(null)} style={StyleSheet.absoluteFill} />
          <View style={styles.sheet}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <View><Text style={styles.sheetTitle}>{editingProduct?.name ?? "餐點設定"}</Text><Text style={styles.sheetSubtitle}>基礎價格 {currency(editingProduct?.price ?? 0)}</Text></View>
              <FeedbackPressable onPress={() => setEditingProductId(null)} style={styles.closeButton}><Text style={styles.closeButtonText}>關閉</Text></FeedbackPressable>
            </View>
            {editingGroups.length > 0 ? <ScrollView style={styles.sheetScroll} contentContainerStyle={styles.sheetScrollContent}>{editingGroups.map(optionGroup)}</ScrollView> : <Text style={styles.bodyText}>此餐點沒有加料選項。</Text>}
            <View style={styles.sheetFooter}>
              <Text style={styles.sheetTotal}>單份合計　{currency(editingProduct ? calculatePeerLineTotal({
                unitPrice: editingProduct.price,
                quantity: 1,
                choices: editingGroups.flatMap((group) => Object.entries(draftChoices[group.id] ?? {}).flatMap(([optionId, quantity]) => {
                  const option = group.options.find((item) => item.id === optionId);
                  return option ? [{ unitPrice: option.price, quantity }] : [];
                })),
              }) : 0)}</Text>
              <FeedbackPressable onPress={addCustomizedProduct} style={styles.primaryButton}><Text style={styles.primaryButtonText}>加入購物車</Text></FeedbackPressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

export default function CustomerOrderWebRoute() {
  return <CustomerOrderWebView />;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: "#f6f4f0" },
  pageContent: { width: "100%", maxWidth: 1240, alignSelf: "center", paddingHorizontal: 18, paddingTop: 18, paddingBottom: 36, gap: 16 },
  header: { backgroundColor: "#fff", borderRadius: 20, padding: 20, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, borderWidth: 1, borderColor: "#eee8df" },
  headerTitleBlock: { flex: 1, gap: 3 },
  eyebrow: { fontSize: 12, color: "#bd4c2a", fontWeight: "800", letterSpacing: 1 },
  storeName: { fontSize: 29, lineHeight: 38, fontWeight: "900", color: "#28231f" },
  connectionLabel: { color: "#6e6962", fontSize: 13 },
  notificationHint: { color: "#77716a", fontSize: 11, lineHeight: 16 },
  outlineButton: { borderWidth: 1, borderColor: "#dfd7cc", borderRadius: 12, minHeight: 44, justifyContent: "center", paddingHorizontal: 14 },
  outlineButtonText: { color: "#534b44", fontWeight: "700" },
  errorBox: { backgroundColor: "#fff0ed", color: "#a33220", borderColor: "#f0c2b8", borderWidth: 1, padding: 13, borderRadius: 12, lineHeight: 21 },
  warningBox: { backgroundColor: "#fff8e9", color: "#79531c", borderColor: "#ead8ad", borderWidth: 1, padding: 12, borderRadius: 12, lineHeight: 21 },
  successBox: { backgroundColor: "#edf8ef", color: "#286136", borderColor: "#c4e5cb", borderWidth: 1, padding: 12, borderRadius: 12, lineHeight: 21 },
  stateCard: { backgroundColor: "#fff", borderRadius: 20, padding: 28, alignItems: "center", gap: 12, borderWidth: 1, borderColor: "#eee8df" },
  stateTitle: { color: "#28231f", fontSize: 20, fontWeight: "800", textAlign: "center" },
  stateText: { color: "#706a63", textAlign: "center", lineHeight: 22, maxWidth: 460 },
  modeBar: { backgroundColor: "#fff", padding: 16, borderRadius: 18, borderWidth: 1, borderColor: "#eee8df", flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 },
  sectionTitle: { color: "#302a25", fontSize: 18, fontWeight: "800" },
  modeChoice: { minHeight: 44, paddingHorizontal: 14, justifyContent: "center", borderRadius: 12, borderWidth: 1, borderColor: "#e6dfd5", backgroundColor: "#fff" },
  modeChoiceActive: { borderColor: "#c44f2b", backgroundColor: "#fff2ec" },
  modeChoiceText: { color: "#615b54", fontWeight: "700" },
  modeChoiceTextActive: { color: "#a73d20" },
  tablePicker: { flexBasis: "100%", gap: 6, marginTop: 4 },
  fieldLabel: { color: "#524b45", fontSize: 13, fontWeight: "700", marginTop: 8 },
  tableOptions: { gap: 8 },
  tableChip: { minHeight: 38, paddingHorizontal: 13, borderRadius: 20, borderWidth: 1, borderColor: "#e2dbd1", justifyContent: "center" },
  tableChipActive: { backgroundColor: "#fff2ec", borderColor: "#c44f2b" },
  tableChipText: { color: "#5d5650", fontWeight: "600" },
  tableChipTextActive: { color: "#a73d20" },
  contentColumns: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", gap: 16 },
  menuColumn: { flex: 2, minWidth: 300, gap: 12 },
  orderColumn: { flex: 1, minWidth: 300, gap: 12 },
  categoryBar: { gap: 8, paddingVertical: 2 },
  categoryChip: { paddingHorizontal: 15, minHeight: 40, justifyContent: "center", backgroundColor: "#fff", borderRadius: 20, borderWidth: 1, borderColor: "#e8e0d7" },
  categoryChipActive: { backgroundColor: "#c44f2b", borderColor: "#c44f2b" },
  categoryText: { color: "#5d5650", fontWeight: "700" },
  categoryTextActive: { color: "#fff" },
  productGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  productCard: { flexGrow: 1, flexBasis: "47%", minWidth: 145, padding: 12, borderRadius: 17, backgroundColor: "#fff", borderWidth: 1, borderColor: "#eee8df", gap: 5 },
  productImage: { width: "100%", height: 125, borderRadius: 11, backgroundColor: "#f0ece6" },
  productImagePlaceholder: { height: 125, borderRadius: 11, backgroundColor: "#f5ece2", alignItems: "center", justifyContent: "center" },
  placeholderGlyph: { color: "#c17a52", fontSize: 36, fontWeight: "800" },
  productName: { color: "#2e2823", fontSize: 16, fontWeight: "800", marginTop: 4 },
  productSubtitle: { color: "#777067", fontSize: 12, lineHeight: 17, minHeight: 17 },
  productFooter: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 4, marginTop: 5 },
  productPrice: { color: "#a73d20", fontSize: 16, fontWeight: "800" },
  addHint: { color: "#a73d20", fontSize: 12, fontWeight: "700" },
  emptyCard: { padding: 18, backgroundColor: "#fff", borderRadius: 14 },
  bodyText: { color: "#655e57", lineHeight: 22 },
  cartCard: { backgroundColor: "#fff", borderRadius: 18, padding: 16, borderWidth: 1, borderColor: "#eee8df" },
  cardHeading: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 },
  muted: { color: "#877e74", fontSize: 12 },
  emptyCart: { color: "#8b8379", lineHeight: 21, paddingVertical: 12 },
  cartLine: { borderTopWidth: 1, borderTopColor: "#f0ebe5", paddingVertical: 12, gap: 6 },
  cartLineTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 8 },
  cartProductName: { flex: 1, color: "#332d27", fontSize: 15, fontWeight: "700" },
  lineAmount: { color: "#332d27", fontWeight: "800" },
  choiceDetail: { color: "#777067", fontSize: 12, lineHeight: 17 },
  cartLineBottom: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 3 },
  stepper: { flexDirection: "row", alignItems: "center", gap: 10 },
  stepButton: { width: 34, height: 34, borderRadius: 10, backgroundColor: "#f4f0eb", alignItems: "center", justifyContent: "center" },
  stepButtonText: { color: "#443c35", fontSize: 18, fontWeight: "700" },
  quantityText: { color: "#352f29", minWidth: 18, textAlign: "center", fontWeight: "800" },
  removeText: { color: "#ad4027", fontSize: 13, fontWeight: "700", padding: 6 },
  totalRow: { borderTopWidth: 1, borderTopColor: "#e8e0d7", paddingTop: 12, marginTop: 4, flexDirection: "row", justifyContent: "space-between" },
  totalLabel: { color: "#514a43", fontWeight: "700" },
  totalAmount: { color: "#a73d20", fontSize: 18, fontWeight: "900" },
  formCard: { backgroundColor: "#fff", borderRadius: 18, padding: 16, gap: 7, borderWidth: 1, borderColor: "#eee8df" },
  input: { minHeight: 46, borderRadius: 11, borderWidth: 1, borderColor: "#e2dbd1", paddingHorizontal: 12, color: "#302a25", backgroundColor: "#fff", fontSize: 15 },
  multilineInput: { minHeight: 82, textAlignVertical: "top", paddingTop: 11 },
  required: { color: "#ad4027" },
  helperText: { color: "#81796f", fontSize: 12, lineHeight: 18 },
  paymentChoice: { flexDirection: "row", gap: 10, minHeight: 48, borderWidth: 1, borderColor: "#e8e0d7", borderRadius: 12, alignItems: "center", paddingHorizontal: 12 },
  paymentChoiceActive: { borderColor: "#c44f2b", backgroundColor: "#fff7f3" },
  radio: { color: "#90877d", fontSize: 18 },
  radioActive: { color: "#bc4928" },
  paymentChoiceText: { color: "#3f3832", fontWeight: "700" },
  paymentDetails: { gap: 7, paddingTop: 8 },
  bankDetail: { color: "#514a43", lineHeight: 20 },
  qrImage: { width: 210, height: 210, alignSelf: "center", backgroundColor: "#fff", borderRadius: 12 },
  confirmRow: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 46 },
  confirmLabel: { flex: 1, color: "#433c35", fontWeight: "700", lineHeight: 21 },
  checkMark: { width: 22, height: 22, textAlign: "center", textAlignVertical: "center", color: "#fff", borderColor: "#c8bfb4", borderWidth: 1, borderRadius: 5, overflow: "hidden" },
  checkMarkSelected: { color: "#fff", backgroundColor: "#bb4827", borderColor: "#bb4827" },
  primaryButton: { minHeight: 50, backgroundColor: "#bd4a29", borderRadius: 13, justifyContent: "center", alignItems: "center", paddingHorizontal: 16, marginTop: 5 },
  primaryButtonText: { color: "#fff", fontSize: 16, fontWeight: "800" },
  buttonDisabled: { backgroundColor: "#bdb6ae" },
  footer: { textAlign: "center", color: "#938b81", fontSize: 12, paddingVertical: 6 },
  modalBackdrop: { flex: 1, backgroundColor: "rgba(34, 28, 23, 0.52)", justifyContent: "flex-end", alignItems: "center" },
  sheet: { width: "100%", maxWidth: 700, maxHeight: "90%", borderTopLeftRadius: 24, borderTopRightRadius: 24, backgroundColor: "#fff", padding: 18, paddingBottom: 22, gap: 12 },
  sheetHandle: { width: 44, height: 5, borderRadius: 5, backgroundColor: "#ded7ce", alignSelf: "center" },
  sheetHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 10 },
  sheetTitle: { color: "#2f2924", fontSize: 21, fontWeight: "800" },
  sheetSubtitle: { color: "#777067", marginTop: 3 },
  closeButton: { paddingHorizontal: 12, paddingVertical: 9, borderRadius: 10, backgroundColor: "#f4f0eb" },
  closeButtonText: { color: "#514a43", fontWeight: "700" },
  sheetScroll: { flexShrink: 1 },
  sheetScrollContent: { gap: 16, paddingBottom: 8 },
  groupBlock: { gap: 3 },
  groupHeading: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", marginBottom: 4 },
  groupTitle: { color: "#332d27", fontSize: 16, fontWeight: "800" },
  groupHint: { color: "#857d74", fontSize: 12 },
  optionRow: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 8, borderBottomWidth: 1, borderBottomColor: "#f1ede8" },
  optionSelect: { flex: 1, flexDirection: "row", alignItems: "center", gap: 9, minHeight: 44 },
  optionName: { color: "#48413a", flexShrink: 1 },
  optionPrice: { color: "#6e665d", fontSize: 12 },
  miniStepper: { flexDirection: "row", alignItems: "center", gap: 7 },
  miniStepButton: { width: 32, height: 32, alignItems: "center", justifyContent: "center", backgroundColor: "#f4f0eb", borderRadius: 9 },
  miniStepText: { color: "#433c35", fontWeight: "800", fontSize: 16 },
  miniCount: { minWidth: 18, textAlign: "center", color: "#352f29", fontWeight: "800" },
  sheetFooter: { borderTopWidth: 1, borderTopColor: "#eee8df", paddingTop: 12, gap: 8 },
  sheetTotal: { color: "#a73d20", fontSize: 16, fontWeight: "800" },
});
