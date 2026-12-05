import { cartTotal, type CartLine, type Choice, type DiningMode, type Order, type PosState } from "./types";
import { getOrderStatus } from "./orders";

export type CustomerQrOrderPayload = {
  clientRequestId: string;
  mode: "內用" | "外帶";
  tableName?: string;
  note?: string;
  lines: Array<{
    productId: string;
    quantity: number;
    choices: Array<{ groupId: string; optionId: string; quantity: number }>;
  }>;
};

export type ValidatedQrOrder = Omit<CustomerQrOrderPayload, "lines"> & { lines: CartLine[]; subtotal: number };
export type PreparedQrOrder = { order: Order; duplicate: boolean };
export type AcceptedQrOrder = { state: PosState; order: Order; cart: CartLine[]; alreadyLoaded: boolean };
export type SettledQrOrder = { state: PosState; order: Order };

export class QrOrderValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "QrOrderValidationError";
  }
}

type RecordValue = Record<string, unknown>;
const asRecord = (value: unknown): RecordValue | null => value !== null && typeof value === "object" && !Array.isArray(value) ? value as RecordValue : null;
const isNonEmptyText = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;

function orderError(message: string): never {
  throw new Error(message);
}

export function validateCustomerQrOrder(
  value: unknown,
  state: PosState,
  createLineId: () => string,
  options: { allowDineInWithoutTable?: boolean } = {},
): ValidatedQrOrder {
  const input = asRecord(value);
  if (!input) return orderError("訂單內容格式不正確。");
  const clientRequestId = input.clientRequestId;
  if (typeof clientRequestId !== "string" || !/^[A-Za-z0-9_-]{8,120}$/.test(clientRequestId)) {
    return orderError("送單識別碼無效，請重新整理點餐頁後再試。");
  }
  if (input.mode !== "內用" && input.mode !== "外帶") return orderError("此掃碼點餐只支援桌邊內用或外帶。");
  const mode = input.mode as "內用" | "外帶";
  const tableName = typeof input.tableName === "string" ? input.tableName.trim() : "";
  if (mode === "內用") {
    if (!tableName && !options.allowDineInWithoutTable) return orderError("桌邊內用掃碼缺少桌號，請重新掃描桌邊 QR 標籤。");
    if (tableName && !state.tables.includes(tableName)) return orderError("桌號已不存在或已停用，請重新掃描最新的桌邊 QR 標籤。");
  }
  const note = typeof input.note === "string" ? input.note.trim().slice(0, 300) : "";
  if (!Array.isArray(input.lines) || input.lines.length < 1 || input.lines.length > 50) {
    return orderError("訂單必須包含 1 至 50 個商品項目。");
  }

  const lines: CartLine[] = [];
  for (const rawLine of input.lines) {
    const line = asRecord(rawLine);
    if (!line || !isNonEmptyText(line.productId)) return orderError("商品項目格式不正確。");
    const product = state.products.find((item) => item.id === line.productId && item.active);
    if (!product) return orderError("部分商品已停售或更新，請返回菜單重新點選。");
    if (!Number.isInteger(line.quantity) || Number(line.quantity) < 1 || Number(line.quantity) > 99) {
      return orderError(`「${product.name}」數量須為 1 至 99。`);
    }
    if (!Array.isArray(line.choices) || line.choices.length > 40) return orderError(`「${product.name}」客製選項格式不正確。`);

    const choices: Choice[] = [];
    const seenOptions = new Set<string>();
    for (const rawChoice of line.choices) {
      const selected = asRecord(rawChoice);
      if (!selected || !isNonEmptyText(selected.groupId) || !isNonEmptyText(selected.optionId)) {
        return orderError(`「${product.name}」客製選項格式不正確。`);
      }
      if (!Number.isInteger(selected.quantity) || Number(selected.quantity) < 1 || Number(selected.quantity) > 20) {
        return orderError("客製選項份數須為 1 至 20。");
      }
      const groupId = selected.groupId;
      const optionId = selected.optionId;
      const key = `${groupId}\u0000${optionId}`;
      if (seenOptions.has(key)) return orderError("客製選項不可重複。");
      seenOptions.add(key);
      if (!product.groupIds.includes(groupId)) return orderError(`「${product.name}」含有未套用的客製選項，請重新點選。`);
      const group = state.groups.find((item) => item.id === groupId);
      if (!group) return orderError("客製選項已更新，請返回菜單重新點選。");
      const option = group.options.find((item) => item.id === optionId);
      if (!option) return orderError("客製選項已更新，請返回菜單重新點選。");
      if (!group.multi && Number(selected.quantity) !== 1) return orderError(`「${group.name}」為單選項目，份數必須為 1。`);
      if (!group.multi && choices.some((choice) => choice.groupId === groupId)) return orderError(`「${group.name}」只能選擇一個選項。`);
      choices.push({
        groupId,
        groupName: group.name,
        optionId,
        optionName: option.name,
        unitPrice: option.price,
        quantity: Number(selected.quantity),
      });
    }

    for (const groupId of product.groupIds) {
      const group = state.groups.find((item) => item.id === groupId);
      if (group?.required && !choices.some((choice) => choice.groupId === groupId)) {
        return orderError(`「${product.name}」尚未完成必選客製「${group.name}」。`);
      }
    }

    const sortedChoices = [...choices].sort((a, b) => `${a.groupId}:${a.optionId}`.localeCompare(`${b.groupId}:${b.optionId}`));
    const existing = lines.find((item) => item.productId === product.id
      && JSON.stringify([...item.choices].sort((a, b) => `${a.groupId}:${a.optionId}`.localeCompare(`${b.groupId}:${b.optionId}`))) === JSON.stringify(sortedChoices));
    if (existing) {
      if (existing.quantity + Number(line.quantity) > 99) return orderError(`「${product.name}」同一客製品項數量不可超過 99。`);
      existing.quantity += Number(line.quantity);
    } else {
      lines.push({ id: createLineId(), productId: product.id, name: product.name, unitPrice: product.price, quantity: Number(line.quantity), choices: sortedChoices });
    }
  }

  return {
    clientRequestId,
    mode,
    ...(mode === "內用" && tableName ? { tableName } : {}),
    note,
    lines,
    subtotal: cartTotal(lines),
  };
}

export function createQrOrder(state: PosState, input: ValidatedQrOrder, createId: () => string, createdAt = new Date().toISOString()): Order {
  const mode: DiningMode = input.mode;
  const serial = state.orders.filter((order) => order.mode === mode).length + 1;
  const serialText = String(serial).padStart(3, "0");
  return {
    id: createId(),
    number: `${mode === "內用" ? "D" : "T"}${serialText}`,
    createdAt,
    mode,
    tableName: input.mode === "內用" ? input.tableName : undefined,
    pickupNumber: serialText,
    status: "待接單",
    statusHistory: [{ status: "待接單", changedAt: createdAt }],
    source: "qr",
    clientRequestId: input.clientRequestId,
    lines: input.lines,
    subtotal: input.subtotal,
    payments: [],
    received: 0,
    change: 0,
    note: input.note ?? "",
  };
}

export function prepareQrOrder(
  state: PosState,
  payload: unknown,
  createId: () => string,
  createdAt = new Date().toISOString(),
  options: { allowDineInWithoutTable?: boolean } = {},
): PreparedQrOrder {
  const input = asRecord(payload);
  const requestId = typeof input?.clientRequestId === "string" ? input.clientRequestId : "";
  const duplicate = requestId
    ? state.orders.find((order) => order.source === "qr" && order.clientRequestId === requestId)
    : undefined;
  if (duplicate) return { order: duplicate, duplicate: true };
  const validated = validateCustomerQrOrder(payload, state, createId, options);
  return { order: createQrOrder(state, validated, createId, createdAt), duplicate: false };
}

export function acceptQrOrderInState(
  state: PosState,
  orderId: string,
  cart: CartLine[],
  loadedQrOrderId: string | null,
  changedAt = new Date().toISOString(),
): AcceptedQrOrder {
  const order = state.orders.find((item) => item.id === orderId);
  if (!order || order.source !== "qr") throw new Error("找不到這筆掃碼訂單。");
  const currentStatus = getOrderStatus(order);
  if (currentStatus !== "待接單" && currentStatus !== "已接單") throw new Error("此掃碼訂單已完成或狀態已變更。");
  if (state.activeQrOrderId && state.activeQrOrderId !== orderId) throw new Error("目前已有一筆已接單但尚未收款的掃碼訂單，請先恢復該筆收銀車並完成結帳。");
  if (cart.length > 0 && loadedQrOrderId !== orderId) throw new Error("目前購物車已有商品，為避免覆蓋，請先完成這筆人工收銀或清空購物車後再接單。");
  if (loadedQrOrderId === orderId && cart.length > 0) return { state, order, cart, alreadyLoaded: true };

  const acceptedOrder: Order = currentStatus === "待接單"
    ? {
      ...order,
      status: "已接單",
      acceptedAt: changedAt,
      ...(order.p2pPayment ? { fulfillmentStatus: "製作中" as const } : {}),
      statusHistory: [...(order.statusHistory?.length ? order.statusHistory : [{ status: "待接單" as const, changedAt: order.createdAt }]), { status: "已接單", changedAt }],
    }
    : order;
  const nextState: PosState = {
    ...state,
    activeQrOrderId: orderId,
    orders: state.orders.map((item) => item.id === orderId ? acceptedOrder : item),
  };
  const restoredCart = acceptedOrder.lines.map((line) => ({ ...line, choices: [...line.choices] }));
  return { state: nextState, order: acceptedOrder, cart: restoredCart, alreadyLoaded: false };
}

export function settleQrOrderInState(
  state: PosState,
  orderId: string,
  lines: CartLine[],
  payments: Order["payments"],
  received: number,
  change: number,
  note: string,
  changedAt = new Date().toISOString(),
): SettledQrOrder {
  const qrOrder = state.orders.find((item) => item.id === orderId);
  if (!qrOrder || qrOrder.source !== "qr" || getOrderStatus(qrOrder) !== "已接單" || state.activeQrOrderId !== qrOrder.id) {
    throw new Error("掃碼訂單狀態已變更；請重新整理訂單並確認目前收銀車，本次未完成付款。");
  }
  const history = qrOrder.statusHistory?.length ? [...qrOrder.statusHistory] : [{ status: "已接單" as const, changedAt: qrOrder.acceptedAt ?? qrOrder.createdAt }];
  const order: Order = {
    ...qrOrder,
    lines: lines.map((line) => ({ ...line, choices: [...line.choices] })),
    subtotal: cartTotal(lines),
    payments: [...payments],
    received,
    change,
    note,
    status: "已結帳",
    statusHistory: [...history, { status: "已結帳", changedAt }],
  };
  const nextState: PosState = {
    ...state,
    activeQrOrderId: undefined,
    orders: state.orders.map((item) => item.id === order.id ? order : item),
  };
  return { state: nextState, order };
}
