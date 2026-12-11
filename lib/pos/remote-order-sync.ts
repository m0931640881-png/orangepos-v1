import type { CartLine, Category, Choice, HeldOrder, ModifierGroup, PosState, Product } from "./types";
import { normalizeModifierMaxSelect } from "./modifier-selection";

export type RemoteOrderType = "DINE_IN" | "TAKEOUT" | "REMOTE";
export type IncomingOrderChoice = { groupId: string; optionId: string; quantity: number };
export type IncomingOrderItem = { productId: string; quantity: number; unitPrice?: number; choices: IncomingOrderChoice[] };
export type IncomingRemoteOrder = {
  orderId: string;
  orderType: RemoteOrderType;
  tableNumber?: string;
  customerName?: string;
  phoneNumber?: string;
  pickupTime?: string;
  note: string;
  items: IncomingOrderItem[];
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const safeText = (value: unknown, label: string, maximum: number, optional = false): string | undefined => {
  if (value === undefined || value === null || value === "") {
    if (optional) return undefined;
    if (label === "整單備註") return "";
    throw new Error(`${label}缺少或格式錯誤。`);
  }
  if (typeof value !== "string" && typeof value !== "number") throw new Error(`${label}格式錯誤。`);
  const text = String(value).trim();
  if (text.length > maximum) throw new Error(`${label}過長。`);
  return text;
};

export function buildRemoteMenuSnapshot(state: Pick<PosState, "categories" | "products" | "groups" | "tables">, generatedAt = new Date().toISOString()) {
  const categories = [...state.categories].sort((a, b) => a.sort - b.sort).map((category: Category) => ({
    id: category.id,
    name: category.name,
    sort: category.sort,
    color: category.color,
  }));
  const groupsById = new Map(state.groups.map((group) => [group.id, group]));
  const products = state.products.map((product: Product) => ({
    id: product.id,
    name: product.name,
    subtitle: product.subtitle,
    categoryId: product.categoryId,
    price: product.price,
    isVariablePrice: product.isVariablePrice === true,
    active: product.active,
    modifierGroupIds: [...product.groupIds],
    modifierGroups: product.groupIds.map((id) => groupsById.get(id)).filter((group): group is ModifierGroup => Boolean(group)).map((group) => ({
      id: group.id,
      name: group.name,
      required: group.required,
      multi: group.multi,
      maxSelect: normalizeModifierMaxSelect(group.maxSelect) ?? null,
      options: group.options.map((option) => ({ id: option.id, name: option.name, price: option.price })),
    })),
  }));
  const modifierGroups = state.groups.map((group) => ({
    id: group.id,
    name: group.name,
    required: group.required,
    multi: group.multi,
    maxSelect: normalizeModifierMaxSelect(group.maxSelect) ?? null,
    options: group.options.map((option) => ({ id: option.id, name: option.name, price: option.price })),
  }));
  return { format: "orangepos.remote-menu", schemaVersion: 1, generatedAt, categories, products, modifierGroups, tables: [...state.tables] };
}

export function parseIncomingRemoteOrder(input: unknown): IncomingRemoteOrder {
  if (!isRecord(input)) throw new Error("訂單內容必須是 JSON 物件。");
  const orderId = safeText(input.orderId, "orderId", 120);
  if (!orderId || !/^[A-Za-z0-9._:-]{1,120}$/.test(orderId)) throw new Error("orderId 僅可包含英數字、點、底線、冒號或連字號。 ");
  if (input.orderType !== "DINE_IN" && input.orderType !== "TAKEOUT" && input.orderType !== "REMOTE") throw new Error("orderType 僅接受 DINE_IN、TAKEOUT 或 REMOTE。");
  const sourceItems = Array.isArray(input.items) ? input.items : Array.isArray(input.lines) ? input.lines : null;
  if (!sourceItems?.length || sourceItems.length > 200) throw new Error("訂單至少需要一筆商品，且商品行數不得超過 200。 ");
  const items = sourceItems.map((value, index): IncomingOrderItem => {
    if (!isRecord(value)) throw new Error(`第 ${index + 1} 項商品格式錯誤。`);
    const productId = safeText(value.productId, `第 ${index + 1} 項商品 productId`, 120);
    const quantity = Number(value.quantity);
    if (!productId || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 1000) throw new Error(`第 ${index + 1} 項商品數量或 ID 無效。`);
    const unitPrice = value.unitPrice === undefined ? undefined : Number(value.unitPrice);
    if (unitPrice !== undefined && (!Number.isSafeInteger(unitPrice) || unitPrice < 0 || unitPrice > 100_000_000)) throw new Error(`第 ${index + 1} 項商品時價無效。`);
    const rawChoices = Array.isArray(value.choices) ? value.choices : Array.isArray(value.customizations) ? value.customizations : [];
    if (rawChoices.length > 100) throw new Error(`第 ${index + 1} 項商品客製化數量過多。`);
    const choices = rawChoices.map((choice, choiceIndex): IncomingOrderChoice => {
      if (!isRecord(choice)) throw new Error(`第 ${index + 1} 項商品第 ${choiceIndex + 1} 個客製化格式錯誤。`);
      const groupId = safeText(choice.groupId, "客製化 groupId", 120);
      const optionId = safeText(choice.optionId, "客製化 optionId", 120);
      const choiceQuantity = choice.quantity === undefined ? 1 : Number(choice.quantity);
      if (!groupId || !optionId || !Number.isSafeInteger(choiceQuantity) || choiceQuantity < 1 || choiceQuantity > 99) throw new Error(`第 ${index + 1} 項商品客製化數量或 ID 無效。`);
      return { groupId, optionId, quantity: choiceQuantity };
    });
    return { productId, quantity, ...(unitPrice === undefined ? {} : { unitPrice }), choices };
  });
  const phoneNumber = safeText(input.phoneNumber ?? input.customerPhone ?? input.phone, "顧客電話", 100, true);
  const pickupTime = safeText(input.estimatedPickupTime ?? input.pickupTime, "預計取餐時間", 100, true);
  const customerName = safeText(input.customerName, "顧客姓名", 100, true);
  const tableNumber = safeText(input.tableNumber, "內用桌號", 100, true);
  const note = safeText(input.note ?? input.orderNote, "整單備註", 2000) ?? "";
  if (input.orderType === "DINE_IN" && !tableNumber) throw new Error("內用訂單缺少 tableNumber。 ");
  return {
    orderId,
    orderType: input.orderType,
    ...(tableNumber ? { tableNumber } : {}),
    ...(customerName ? { customerName } : {}),
    ...(phoneNumber ? { phoneNumber } : {}),
    ...(pickupTime ? { pickupTime } : {}),
    note,
    items,
  };
}

export function remoteOrderToHeldOrder(
  order: IncomingRemoteOrder,
  state: Pick<PosState, "products" | "groups">,
  id: string,
  heldAt = new Date().toISOString(),
): HeldOrder {
  const products = new Map(state.products.map((product) => [product.id, product]));
  const groups = new Map(state.groups.map((group) => [group.id, group]));
  const lines: CartLine[] = order.items.map((item, index) => {
    const product = products.get(item.productId);
    if (!product) throw new Error(`商品 ${item.productId} 不存在於本機菜單，訂單未匯入。`);
    const applicableGroups = new Set(product.groupIds);
    const selectedByGroup = new Map<string, IncomingOrderChoice[]>();
    for (const choice of item.choices) {
      if (!applicableGroups.has(choice.groupId)) throw new Error(`商品「${product.name}」沒有客製化群組 ${choice.groupId}。`);
      const group = groups.get(choice.groupId);
      if (!group) throw new Error(`找不到客製化群組 ${choice.groupId}。`);
      if (!group.options.some((option) => option.id === choice.optionId)) throw new Error(`客製化選項 ${choice.optionId} 已不存在。`);
      selectedByGroup.set(choice.groupId, [...(selectedByGroup.get(choice.groupId) ?? []), choice]);
    }
    for (const groupId of applicableGroups) {
      const group = groups.get(groupId);
      if (!group) continue;
      const selected = selectedByGroup.get(groupId) ?? [];
      const selectedQuantity = selected.reduce((sum, choice) => sum + choice.quantity, 0);
      if (group.required && selectedQuantity === 0) throw new Error(`商品「${product.name}」缺少必選客製項目「${group.name}」。`);
      if (!group.multi && selectedQuantity > 1) throw new Error(`客製化「${group.name}」不允許多選。`);
      const maximum = normalizeModifierMaxSelect(group.maxSelect);
      if (group.multi && maximum !== undefined && selectedQuantity > maximum) throw new Error(`客製化「${group.name}」超過限選 ${maximum} 項。`);
    }
    const choices: Choice[] = item.choices.map((choice) => {
      const group = groups.get(choice.groupId)!;
      const option = group.options.find((candidate) => candidate.id === choice.optionId)!;
      return { groupId: group.id, groupName: group.name, optionId: option.id, optionName: option.name, unitPrice: option.price, quantity: choice.quantity };
    });
    const baseUnitPrice = product.isVariablePrice ? item.unitPrice : product.price;
    if (baseUnitPrice === undefined) throw new Error(`商品「${product.name}」為時價商品，但外部訂單未提供 unitPrice。`);
    return {
      id: `${id}-${index + 1}`,
      productId: product.id,
      name: product.name,
      unitPrice: baseUnitPrice,
      baseUnitPrice,
      quantity: item.quantity,
      choices,
    };
  });
  return {
    id,
    heldAt,
    mode: order.orderType === "DINE_IN" ? "內用" : "外帶",
    ...(order.orderType === "DINE_IN" && order.tableNumber ? { tableName: order.tableNumber } : {}),
    ...(order.phoneNumber ? { phoneNumber: order.phoneNumber } : {}),
    ...(order.customerName ? { customerName: order.customerName } : {}),
    ...(order.pickupTime ? { pickupTime: order.pickupTime } : {}),
    note: order.note,
    lines,
    remoteOrderId: order.orderId,
  };
}
