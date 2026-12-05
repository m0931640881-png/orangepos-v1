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

export type PeerEditableMenu = {
  protocolVersion: number;
  categories: PosState["categories"];
  products: Array<Omit<PosState["products"][number], "imageUri" | "kitchenPrinterIds"> & { imageUri?: string }>;
  groups: PosState["groups"];
};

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
  | { type: "HEARTBEAT" }
  | { type: "HELLO"; protocolVersion: number }
  | { type: "PING_STATUS"; protocolVersion: number; branchId: string; hqKey: string }
  | { type: "UPDATE_AUTH"; protocolVersion: number; branchId: string; hqKey: string; authorized: boolean }
  | { type: "ORDER_STATUS_QUERY"; clientRequestId: string }
  | { type: "ORDER_STATUS"; clientRequestId: string; orderId: string; number: string; pickupNumber?: string; fulfillmentStatus: import("./types").PeerFulfillmentStatus }
  | { type: "HQ_HELLO"; protocolVersion: number; branchId: string; hqKey: string }
  | { type: "GET_MENU"; protocolVersion: number; branchId: string; hqKey: string; requestId: string }
  | { type: "MENU_DATA"; protocolVersion: number; branchId: string; requestId: string; menu: PeerEditableMenu }
  | { type: "UPDATE_MENU"; protocolVersion: number; branchId: string; hqKey: string; requestId: string; menu: PeerEditableMenu }
  | { type: "MENU_UPDATE_ACK"; protocolVersion: number; branchId: string; requestId: string; ok: true }
  | { type: "MENU_ERROR"; protocolVersion: number; branchId: string; requestId: string; code: string; message: string }
  | { type: "BRANCH_STATUS"; status: PeerBranchStatus }
  | { type: "MENU"; menu: PeerMenuSnapshot }
  | { type: "PAYMENT_QR_IMAGE"; image: string }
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

const MENU_LIMITS = { categories: 300, products: 500, groups: 200, optionsPerGroup: 200 } as const;
const boundedText = (value: unknown, label: string, maximum: number, allowEmpty = false): string => {
  if (typeof value !== "string" || value.length > maximum || (!allowEmpty && !value.trim())) {
    throw new Error(`${label}欄位格式無效。`);
  }
  return value.trim();
};
const validId = (value: unknown, label: string): string => boundedText(value, label, 200);
const validMenuPrice = (value: unknown, label: string): number => {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1_000_000_000) {
    throw new Error(`${label}必須是 0 至 1,000,000,000 之間的有限非負金額。`);
  }
  return value;
};
const uniqueIds = (items: Array<{ id: string }>, label: string) => {
  const ids = new Set<string>();
  for (const item of items) {
    if (ids.has(item.id)) throw new Error(`${label} ID 重複：${item.id}`);
    ids.add(item.id);
  }
  return ids;
};

/** Build a bounded editable payload; local image paths and printer-routing fields stay branch-local. */
export function createPeerEditableMenu(state: PosState): PeerEditableMenu {
  return validatePeerEditableMenu({
    protocolVersion: PEER_PROTOCOL_VERSION,
    categories: state.categories,
    products: state.products.map(({ imageUri, kitchenPrinterIds: _kitchenPrinterIds, ...product }) => ({
      ...product,
      ...(typeof imageUri === "string" && imageUri.startsWith("data:image/") && imageUri.length <= 200_000 ? { imageUri } : {}),
    })),
    groups: state.groups,
  });
}

/** Strictly validate and clone an entire remote menu before persistence or UI mutation. */
export function validatePeerEditableMenu(value: unknown): PeerEditableMenu {
  const source = asRecord(value);
  if (!source || source.protocolVersion !== PEER_PROTOCOL_VERSION) throw new Error("菜單協定版本不相容。");
  const categoriesRaw = source.categories;
  const productsRaw = source.products;
  const groupsRaw = source.groups;
  if (!Array.isArray(categoriesRaw) || categoriesRaw.length > MENU_LIMITS.categories
    || !Array.isArray(productsRaw) || productsRaw.length > MENU_LIMITS.products
    || !Array.isArray(groupsRaw) || groupsRaw.length > MENU_LIMITS.groups) {
    throw new Error("菜單資料格式無效或項目數量超過限制。");
  }

  const categories = categoriesRaw.map((candidate) => {
    const item = asRecord(candidate);
    if (!item) throw new Error("分類資料格式無效。");
    if (typeof item.sort !== "number" || !Number.isSafeInteger(item.sort) || Math.abs(item.sort) > 1_000_000) {
      throw new Error("分類排序值格式無效。");
    }
    return {
      id: validId(item.id, "分類 ID"),
      name: boundedText(item.name, "分類名稱", 120),
      color: boundedText(item.color, "分類顏色", 40),
      sort: item.sort,
    };
  });
  const categoryIds = uniqueIds(categories, "分類");

  const groups = groupsRaw.map((candidate) => {
    const item = asRecord(candidate);
    if (!item || typeof item.required !== "boolean" || typeof item.multi !== "boolean" || !Array.isArray(item.options)
      || item.options.length < 1 || item.options.length > MENU_LIMITS.optionsPerGroup) {
      throw new Error("客製群組資料格式無效，群組必須至少包含一個選項。");
    }
    const options = item.options.map((optionValue) => {
      const option = asRecord(optionValue);
      if (!option) throw new Error("客製選項資料格式無效。");
      return {
        id: validId(option.id, "客製選項 ID"),
        name: boundedText(option.name, "客製選項名稱", 120),
        price: validMenuPrice(option.price, "客製選項價格"),
      };
    });
    uniqueIds(options, "客製選項");
    return {
      id: validId(item.id, "客製群組 ID"),
      name: boundedText(item.name, "客製群組名稱", 120),
      required: item.required,
      multi: item.multi,
      options,
    };
  });
  const groupIds = uniqueIds(groups, "客製群組");

  const products = productsRaw.map((candidate) => {
    const item = asRecord(candidate);
    if (!item || !Array.isArray(item.groupIds) || item.groupIds.length > 100 || typeof item.active !== "boolean") {
      throw new Error("商品資料格式無效。");
    }
    const categoryId = validId(item.categoryId, "商品分類 ID");
    if (!categoryIds.has(categoryId)) throw new Error(`商品「${String(item.name ?? "未命名").slice(0, 80)}」的分類不存在。`);
    const productGroupIds = item.groupIds.map((groupId) => validId(groupId, "商品客製群組 ID"));
    if (new Set(productGroupIds).size !== productGroupIds.length || productGroupIds.some((id) => !groupIds.has(id))) {
      throw new Error("商品客製群組關聯重複或指向不存在的群組。");
    }
    const imageUri = item.imageUri;
    if (imageUri !== undefined && (typeof imageUri !== "string" || imageUri.length > 200_000 || !imageUri.startsWith("data:image/"))) {
      throw new Error("商品圖片只接受不超過 200 KB 的內嵌圖片資料；本機圖片路徑不可透過 HQ 傳送。");
    }
    return {
      id: validId(item.id, "商品 ID"),
      name: boundedText(item.name, "商品名稱", 120),
      subtitle: boundedText(item.subtitle, "商品副標", 200, true),
      price: validMenuPrice(item.price, "商品價格"),
      categoryId,
      groupIds: productGroupIds,
      active: item.active,
      ...(typeof imageUri === "string" ? { imageUri } : {}),
    };
  });
  uniqueIds(products, "商品");

  const menu: PeerEditableMenu = { protocolVersion: PEER_PROTOCOL_VERSION, categories, products, groups };
  if (JSON.stringify(menu).length > MAX_PEER_MESSAGE_CHARACTERS - 2_000) throw new Error("完整菜單超過 PeerJS 1 MB 訊息上限。");
  return menu;
}

export function assertPeerMessageSize(value: unknown): void {
  let encoded: string;
  try { encoded = typeof value === "string" ? value : JSON.stringify(value); }
  catch { throw new Error("PeerJS 訊息無法序列化。"); }
  if (typeof encoded !== "string" || encoded.length > MAX_PEER_MESSAGE_CHARACTERS) {
    throw new Error("PeerJS 訊息超過 1 MB 大小限制。");
  }
}

export function applyPeerEditableMenuToState(state: PosState, value: unknown): PosState {
  const menu = validatePeerEditableMenu(value);
  const existingProducts = new Map(state.products.map((product) => [product.id, product]));
  const products = menu.products.map((product) => {
    const existing = existingProducts.get(product.id);
    return {
      ...product,
      ...(!product.imageUri && existing?.imageUri ? { imageUri: existing.imageUri } : {}),
      ...(existing?.kitchenPrinterIds ? { kitchenPrinterIds: [...existing.kitchenPrinterIds] } : {}),
    };
  });
  return { ...state, categories: menu.categories, products, groups: menu.groups };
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
