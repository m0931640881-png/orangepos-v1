import {
  createDefaultPeerOrderingSettings,
  lineTotal,
  type Order,
  type PeerOrderPayment,
  type PeerOrderingSettings,
  type PeerPaymentMethod,
  type PosState,
} from "./types";
import { prepareQrOrder } from "./qr-order";
import type { BranchIdentity } from "./branch-identity";

export const PEER_PROTOCOL_VERSION = 1;
export const MAX_PEER_MESSAGE_CHARACTERS = 1_000_000;

export type PeerMenuSnapshot = {
  protocolVersion: number;
  storeName: string;
  acceptingOrders: boolean;
  categories: Array<{ id: string; name: string; color: string; sort: number }>;
  products: Array<{
    id: string;
    name: string;
    subtitle: string;
    price: number;
    categoryId: string;
    imageUri?: string;
    groupIds: string[];
  }>;
  groups: Array<{
    id: string;
    name: string;
    required: boolean;
    multi: boolean;
    options: Array<{ id: string; name: string; price: number }>;
  }>;
  tables: string[];
  payments: PeerOrderingSettings;
};

export type PeerBranchStatus = {
  branchId: string;
  storeName: string;
  acceptingOrders: boolean;
  activeProductCount: number;
  pendingP2pOrderCount: number;
  awaitingVerificationCount: number;
  awaitingCollectionCount: number;
  todayOrderCount: number;
  businessOpen: boolean;
  checkedAt: string;
};

export type PeerPaymentSubmission = {
  method: PeerPaymentMethod;
  transferLastFive?: string;
  linePayPaid?: boolean;
  linePayNote?: string;
};

export type PeerCustomerOrderSubmission = {
  clientRequestId: string;
  mode: "內用" | "外帶";
  tableName?: string;
  note?: string;
  lines: Array<{
    productId: string;
    quantity: number;
    choices: Array<{ groupId: string; optionId: string; quantity: number }>;
  }>;
  customerName?: string;
  phoneNumber?: string;
  pickupTime?: string;
  payment: PeerPaymentSubmission;
};

export type PeerProtocolMessage =
  | { type: "HELLO"; protocolVersion: number }
  | { type: "PING_STATUS"; protocolVersion: number; branchId: string; hqKey: string }
  | { type: "ORDER_STATUS_QUERY"; clientRequestId: string }
  | { type: "ORDER_STATUS"; clientRequestId: string; orderId: string; number: string; pickupNumber?: string; fulfillmentStatus: import("./types").PeerFulfillmentStatus }
  | { type: "HQ_HELLO"; protocolVersion: number; branchId: string; hqKey: string }
  | { type: "BRANCH_STATUS"; status: PeerBranchStatus }
  | { type: "MENU"; menu: PeerMenuSnapshot }
  | { type: "ORDER"; order: PeerCustomerOrderSubmission }
  | { type: "ORDER_ACCEPTED"; clientRequestId: string; orderId: string; number: string; pickupNumber?: string; subtotal: number; fulfillmentStatus: import("./types").PeerFulfillmentStatus }
  | { type: "ORDER_REJECTED"; clientRequestId: string; reason: string }
  | { type: "HOST_STATUS"; message: string };

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;

export function normalizePeerPaymentSettings(value: unknown): PeerOrderingSettings {
  const source = asRecord(value);
  if (!source) return createDefaultPeerOrderingSettings();
  const cashHiddenAtAmount = source.cashHiddenAtAmount;
  const image = typeof source.linePayQrImage === "string" && source.linePayQrImage.length <= 500_000 && source.linePayQrImage.startsWith("data:image/")
    ? source.linePayQrImage
    : undefined;
  return {
    enabled: source.enabled === true,
    businessOpen: source.businessOpen !== false,
    autoPrintOnAccept: source.autoPrintOnAccept === true,
    remoteOrderPaperWidth: source.remoteOrderPaperWidth === 58 ? 58 : 80,
    remoteOrderEncoding: source.remoteOrderEncoding === "UTF-8" ? "UTF-8" : "Big5",
    cashEnabled: source.cashEnabled !== false,
    ...(typeof cashHiddenAtAmount === "number" && Number.isFinite(cashHiddenAtAmount) && cashHiddenAtAmount > 0
      ? { cashHiddenAtAmount: Math.round(cashHiddenAtAmount) }
      : {}),
    bankTransferEnabled: source.bankTransferEnabled === true,
    bankCode: typeof source.bankCode === "string" ? source.bankCode.trim().slice(0, 30) : "",
    bankAccount: typeof source.bankAccount === "string" ? source.bankAccount.trim().slice(0, 100) : "",
    bankHolder: typeof source.bankHolder === "string" ? source.bankHolder.trim().slice(0, 100) : "",
    linePayEnabled: source.linePayEnabled === true,
    ...(image ? { linePayQrImage: image } : {}),
  };
}

export function getPeerPaymentOptions(settingsValue: unknown, total: number): PeerPaymentMethod[] {
  const settings = normalizePeerPaymentSettings(settingsValue);
  const options: PeerPaymentMethod[] = [];
  if (settings.cashEnabled && !(settings.cashHiddenAtAmount && total >= settings.cashHiddenAtAmount)) options.push("cash");
  if (settings.bankTransferEnabled && settings.bankCode && settings.bankAccount && settings.bankHolder) options.push("bank-transfer");
  if (settings.linePayEnabled && settings.linePayQrImage) options.push("line-pay");
  return options;
}

function usableCustomerText(value: unknown, maximum: number): string {
  return typeof value === "string" ? value.trim().slice(0, maximum) : "";
}

export type ValidatedPeerOrderDetails = {
  customerName?: string;
  phoneNumber?: string;
  pickupTime?: string;
  payment: PeerOrderPayment;
};

/** Validate guest-provided contact/payment fields against host settings; never accept guest-sent prices or paid status. */
export function validatePeerOrderDetails(
  payloadValue: unknown,
  settingsValue: unknown,
  serverSubtotal: number,
): ValidatedPeerOrderDetails {
  const payload = asRecord(payloadValue);
  if (!payload) throw new Error("訂單資料格式無效，請重新送出。 ");
  const mode = payload.mode;
  if (mode !== "內用" && mode !== "外帶") throw new Error("僅支援內用或外帶訂單。");
  const paymentValue = asRecord(payload.payment);
  if (!paymentValue || (paymentValue.method !== "cash" && paymentValue.method !== "bank-transfer" && paymentValue.method !== "line-pay")) {
    throw new Error("請選擇有效付款方式。");
  }
  const method = paymentValue.method as PeerPaymentMethod;
  if (!getPeerPaymentOptions(settingsValue, serverSubtotal).includes(method)) {
    throw new Error("此付款方式目前不可用，請重新整理點餐頁並選擇其他方式。");
  }

  const customerName = usableCustomerText(payload.customerName, 100);
  const phoneNumber = usableCustomerText(payload.phoneNumber, 100);
  const pickupTime = usableCustomerText(payload.pickupTime, 100);
  if (mode === "外帶") {
    if (!customerName) throw new Error("外帶訂單請填寫取餐人稱呼。");
    if (!phoneNumber) throw new Error("外帶訂單請填寫聯絡電話。");
    if (!pickupTime || !Number.isFinite(Date.parse(pickupTime))) throw new Error("外帶訂單請填寫有效的預計取餐時間。");
  }

  const transferLastFive = typeof paymentValue.transferLastFive === "string" ? paymentValue.transferLastFive.trim() : "";
  if (method === "bank-transfer" && !/^\d{5}$/.test(transferLastFive)) {
    throw new Error("銀行轉帳需填寫 5 位數帳號末五碼。");
  }
  const payment: PeerOrderPayment = method === "cash"
    ? { method, status: "awaiting-collection" }
    : method === "bank-transfer"
      ? {
        method,
        status: "awaiting-verification",
        transferLastFive,
      }
      : {
        method,
        status: "awaiting-verification",
        linePayNote: usableCustomerText(paymentValue.linePayNote, 300),
      };
  if (method === "line-pay" && paymentValue.linePayPaid !== true) {
    throw new Error("請先勾選「已完成掃碼付款」。");
  }

  return {
    ...(customerName ? { customerName } : {}),
    ...(phoneNumber ? { phoneNumber } : {}),
    ...(pickupTime ? { pickupTime } : {}),
    payment,
  };
}

export function preparePeerCustomerOrder(
  state: PosState,
  payloadValue: unknown,
  createId: () => string,
  createdAt = new Date().toISOString(),
): { order: Order; duplicate: boolean } {
  const payload = asRecord(payloadValue);
  if (!payload) throw new Error("訂單資料格式無效，請重新送出。");
  const requestId = typeof payload.clientRequestId === "string" ? payload.clientRequestId : "";
  const existing = requestId
    ? state.orders.find((order) => order.source === "qr" && order.clientRequestId === requestId)
    : undefined;
  if (existing) {
    if (!existing.p2pPayment) throw new Error("送單識別碼已由其他點餐來源使用，請重新開啟客人點餐連結。");
    return { order: existing, duplicate: true };
  }

  const settings = normalizePeerPaymentSettings(state.peerOrderingSettings);
  if (!settings.enabled) throw new Error("店家目前未開放 P2P 客人點餐。");
  if (!settings.businessOpen) throw new Error("目前暫停外帶接單。");
  const prepared = prepareQrOrder(state, payloadValue, createId, createdAt, { allowDineInWithoutTable: true });
  if (prepared.duplicate) {
    if (!prepared.order.p2pPayment) throw new Error("送單識別碼已由其他點餐來源使用，請重新開啟客人點餐連結。");
    return prepared;
  }

  const details = validatePeerOrderDetails(payloadValue, settings, prepared.order.subtotal);
  return {
    duplicate: false,
    order: {
      ...prepared.order,
      ...(details.customerName ? { customerName: details.customerName } : {}),
      ...(details.phoneNumber ? { phoneNumber: details.phoneNumber } : {}),
      ...(details.pickupTime ? { pickupTime: details.pickupTime } : {}),
      p2pPayment: details.payment,
    },
  };
}

export function createPeerMenuSnapshot(state: PosState, displayName?: string): PeerMenuSnapshot {
  const activeProducts = state.products.filter((product) => product.active);
  const productGroupIds = new Set(activeProducts.flatMap((product) => product.groupIds));
  const settings = normalizePeerPaymentSettings(state.peerOrderingSettings);
  return {
    protocolVersion: PEER_PROTOCOL_VERSION,
    storeName: displayName?.trim() || state.merchantProfile?.businessName?.trim() || "橘點 POS",
    categories: [...state.categories].sort((a, b) => a.sort - b.sort).map(({ id, name, color, sort }) => ({ id, name, color, sort })),
    products: activeProducts.map((product) => {
      const imageUri = typeof product.imageUri === "string"
        && product.imageUri.startsWith("data:image/")
        && product.imageUri.length <= 200_000
        ? product.imageUri
        : undefined;
      return {
        id: product.id,
        name: product.name,
        subtitle: product.subtitle,
        price: product.price,
        categoryId: product.categoryId,
        ...(imageUri ? { imageUri } : {}),
        groupIds: [...product.groupIds],
      };
    }),
    groups: state.groups.filter((group) => productGroupIds.has(group.id)).map((group) => ({
      id: group.id,
      name: group.name,
      required: group.required,
      multi: group.multi,
      options: group.options.map(({ id, name, price }) => ({ id, name, price })),
    })),
    tables: [...state.tables],
    payments: settings,
    acceptingOrders: settings.enabled && settings.businessOpen !== false,
  };
}

/** A read-only HQ summary. It deliberately excludes customer identities, contact details and order lines. */
export function createPeerBranchStatus(state: PosState, identity: BranchIdentity, checkedAt = new Date().toISOString()): PeerBranchStatus {
  const settings = normalizePeerPaymentSettings(state.peerOrderingSettings);
  const today = new Date(checkedAt).toDateString();
  const todayOrderCount = state.orders.filter((order) => order.p2pPayment && order.status !== "已反結帳" && order.status !== "已退貨" && new Date(order.createdAt).toDateString() === today).length;
  const pending = state.orders.filter((order) => order.p2pPayment && order.p2pPayment.status !== "paid"
    && order.status !== "已反結帳" && order.status !== "已退貨");
  return {
    branchId: identity.branchId,
    storeName: identity.displayName,
    acceptingOrders: settings.enabled && settings.businessOpen !== false,
    businessOpen: settings.businessOpen !== false,
    todayOrderCount,
    activeProductCount: state.products.filter((product) => product.active).length,
    pendingP2pOrderCount: pending.length,
    awaitingVerificationCount: pending.filter((order) => order.p2pPayment?.status === "awaiting-verification").length,
    awaitingCollectionCount: pending.filter((order) => order.p2pPayment?.status === "awaiting-collection").length,
    checkedAt,
  };
}

export function transitionPeerFulfillment(status: import("./types").PeerFulfillmentStatus, next: import("./types").PeerFulfillmentStatus): import("./types").PeerFulfillmentStatus {
  const allowed: Record<import("./types").PeerFulfillmentStatus, import("./types").PeerFulfillmentStatus | undefined> = { "待接單": "製作中", "製作中": "已完成", "已完成": "已結案", "已結案": undefined };
  if (allowed[status] !== next) throw new Error(`履約狀態不可由「${status}」變更為「${next}」。`);
  return next;
}

export function calculatePeerLineTotal(line: { unitPrice: number; quantity: number; choices: Array<{ unitPrice: number; quantity: number }> }): number {
  return lineTotal({
    id: "peer-preview",
    productId: "peer-preview",
    name: "",
    unitPrice: line.unitPrice,
    quantity: line.quantity,
    choices: line.choices.map((choice) => ({
      groupId: "peer-preview",
      groupName: "",
      optionId: "peer-preview",
      optionName: "",
      unitPrice: choice.unitPrice,
      quantity: choice.quantity,
    })),
  });
}

export function confirmPeerOrderPayment(order: Order, changedAt = new Date().toISOString()): Order {
  if (!order.p2pPayment) throw new Error("這不是 PeerJS 客人訂單，無法核帳。");
  if (order.status === "已反結帳" || order.status === "已退貨") throw new Error("已作廢或退貨的訂單不可核帳。");
  if (order.p2pPayment.status === "paid") return order;
  const methodLabel = order.p2pPayment.method === "cash" ? "現金" : order.p2pPayment.method === "bank-transfer" ? "銀行轉帳" : "LINE Pay";
  const history = order.statusHistory?.length
    ? [...order.statusHistory]
    : [{ status: "待接單" as const, changedAt: order.createdAt }];
  return {
    ...order,
    p2pPayment: { ...order.p2pPayment, status: "paid" },
    payments: [{ method: methodLabel, amount: order.subtotal }],
    received: order.subtotal,
    change: 0,
    status: "已結帳",
    statusHistory: [...history, { status: "已結帳", changedAt }],
  };
}

export function getAllowedPaymentMethodsLabel(methods: PeerPaymentMethod[]): string {
  return methods.map((method) => method === "cash" ? "現場付款" : method === "bank-transfer" ? "銀行轉帳" : "LINE Pay").join("、");
}

export function calculateCompressedImageSize(width: number, height: number, maximum = 300): { width: number; height: number } {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0 || maximum < 1) {
    throw new Error("QR 圖尺寸無效。");
  }
  const ratio = Math.min(1, maximum / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)) };
}

export async function compressPeerQrImage(file: File): Promise<string> {
  if (typeof document === "undefined" || typeof URL === "undefined" || typeof URL.createObjectURL !== "function") {
    throw new Error("此裝置瀏覽器不支援前端圖片壓縮。");
  }
  if (!file.type.startsWith("image/")) throw new Error("請選擇 PNG、JPEG 或 WebP 圖片。");
  if (file.size > 15 * 1024 * 1024) throw new Error("圖片不可超過 15 MB。");
  const sourceUrl = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = sourceUrl;
    await image.decode();
    const size = calculateCompressedImageSize(image.naturalWidth, image.naturalHeight, 300);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("瀏覽器無法建立圖片畫布。");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, size.width, size.height);
    context.drawImage(image, 0, 0, size.width, size.height);
    return canvas.toDataURL("image/png");
  } catch (error) {
    throw new Error(`LINE Pay QR 圖壓縮失敗：${error instanceof Error ? error.message : "未知錯誤"}`);
  } finally {
    URL.revokeObjectURL(sourceUrl);
  }
}
