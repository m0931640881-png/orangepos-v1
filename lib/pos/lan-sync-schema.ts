import type { Addon, PosState } from "./types";
import { getPrinterRole } from "./printer-role";
import { getMenuInputUpdatedAt, parseIncomingRemoteOrder, parseHelperMenuSnapshot, reconcileHelperMenuSnapshot, type IncomingRemoteOrder, type RemoteMenuSnapshot } from "./remote-order-sync";

export type LanMenuSyncSnapshot = {
  updatedAt: number;
  updatedBy: "pos" | "hq";
  tables: string[];
  kitchenPrinters: string[];
  categories: Array<{ id: string; name: string; color: string; sortOrder: number }>;
  items: Array<{
    id: string;
    categoryId: string;
    name: string;
    price: number;
    isMarketPrice: boolean;
    kitchenPrinter: string;
    printLabel: boolean;
    available: boolean;
    modifierGroupIds: string[];
  }>;
  modifierGroups: Array<{
    id: string;
    name: string;
    required: boolean;
    maxSelect: number | null;
    options: Array<{ id: string; name: string; price: number }>;
  }>;
  addons: Addon[];
};

export type ParsedLanMenu = { snapshot: RemoteMenuSnapshot; addons?: Addon[]; kitchenPrinters?: string[]; kitchenPrinterByProductId: Map<string, string>; printLabelByProductId: Map<string, boolean> };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0 && value.length <= 200;
const isMoney = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= 100_000_000;
const isModifierPrice = (value: unknown): value is number => Number.isSafeInteger(value) && Math.abs(value as number) <= 100_000_000;

function resolveKitchenPrinterIds(value: string, availablePrinters: readonly string[], profileIdsByIdentifier: ReadonlyMap<string, string>): string[] {
  const available = new Set(availablePrinters);
  return value.split("、").map((identifier) => identifier.trim())
    .filter((identifier) => available.has(identifier))
    .map((identifier) => profileIdsByIdentifier.get(identifier))
    .filter((id): id is string => Boolean(id));
}

export function buildLanMenuSyncSnapshot(state: Pick<PosState, "categories" | "products" | "groups" | "tables" | "printerProfiles" | "addons">, updatedAt = Date.now()): LanMenuSyncSnapshot {
  const kitchenProfiles = (state.printerProfiles ?? []).filter((profile) => profile.enabled !== false && getPrinterRole(profile) === "kitchen");
  const printerById = new Map(kitchenProfiles.map((profile) => [profile.id, profile]));
  return {
    updatedAt,
    updatedBy: "pos",
    tables: [...state.tables],
    kitchenPrinters: kitchenProfiles.map((profile) => profile.name),
    categories: [...state.categories].sort((a, b) => a.sort - b.sort).map(({ id, name, color, sort }) => ({ id, name, color, sortOrder: sort })),
    items: state.products.map((product) => ({
      id: product.id,
      categoryId: product.categoryId,
      name: product.name,
      price: product.price,
      isMarketPrice: product.isVariablePrice === true,
      kitchenPrinter: (product.kitchenPrinterIds ?? []).map((id) => printerById.get(id)?.name).filter((name): name is string => Boolean(name)).join("、"),
      printLabel: product.printLabel === true,
      available: product.active,
      modifierGroupIds: [...product.groupIds],
    })),
    modifierGroups: state.groups.map((group) => ({
      id: group.id,
      name: group.name,
      required: group.required,
      maxSelect: group.maxSelect ?? (group.multi ? null : 1),
      options: group.options.map(({ id, name, price }) => ({ id, name, price })),
    })),
    addons: (state.addons ?? []).map((addon) => ({ id: addon.id, name: addon.name, price: addon.price })),
  };
}

/** Strict parser for the POS/HQ shared dictionary. Converts it to the validated internal menu representation. */
export function parseLanMenuSyncSnapshot(input: unknown, requireHq = true): ParsedLanMenu | null {
  if (!isRecord(input)) return null;
  let raw = input;
  for (let depth = 0; depth < 6; depth += 1) {
    const nested = [raw.menuData, raw.menu, raw.payload, raw.data].find(isRecord);
    if (!nested) break;
    raw = nested;
    if (Array.isArray(raw.categories)) break;
  }
  const rawItems = Array.isArray(raw.items) ? raw.items : raw.products;
  const rawGroups = Array.isArray(raw.groups) ? raw.groups : raw.modifierGroups;
  const rawAddons = raw.addons;
  const updatedAt = getMenuInputUpdatedAt(input);
  if (updatedAt === null
    || (raw.updatedBy !== "pos" && raw.updatedBy !== "hq") || (requireHq && raw.updatedBy !== "hq")
    || (raw.tables !== undefined && (!Array.isArray(raw.tables) || raw.tables.some((table) => !isText(table))))
    || (raw.kitchenPrinters !== undefined && (!Array.isArray(raw.kitchenPrinters) || raw.kitchenPrinters.some((name) => !isText(name))))
    || !Array.isArray(raw.categories) || !Array.isArray(rawItems)
    || !Array.isArray(rawGroups) || (rawAddons !== undefined && !Array.isArray(rawAddons))) return null;

  const categories = raw.categories.map((entry, index) => {
    if (!isRecord(entry) || !isText(entry.id) || !isText(entry.name)
      || !Number.isSafeInteger(entry.sortOrder) || (entry.sortOrder as number) < 0) return null;
    const color = entry.color === undefined ? "#F15A24" : isText(entry.color) ? entry.color : null;
    if (color === null) return null;
    if ((entry.kitchenKeywords !== undefined && (!Array.isArray(entry.kitchenKeywords) || entry.kitchenKeywords.some((word) => typeof word !== "string")))
      || (entry.kitchenPrinterProfileId !== undefined && typeof entry.kitchenPrinterProfileId !== "string")) return null;
    return { id: entry.id, name: entry.name, sort: entry.sortOrder, color, index,
      ...(Array.isArray(entry.kitchenKeywords) ? { kitchenKeywords: entry.kitchenKeywords } : {}),
      ...(typeof entry.kitchenPrinterProfileId === "string" ? { kitchenPrinterProfileId: entry.kitchenPrinterProfileId } : {}) };
  });
  if (categories.some((entry) => entry === null) || new Set(categories.map((entry) => entry!.id)).size !== categories.length) return null;
  const categoryIds = new Set(categories.map((entry) => entry!.id));
  const groups = rawGroups.map((entry) => {
    if (!isRecord(entry) || !isText(entry.id) || !isText(entry.name) || typeof entry.required !== "boolean"
      || !(entry.maxSelect === null || (Number.isSafeInteger(entry.maxSelect) && (entry.maxSelect as number) >= 1))
      || !Array.isArray(entry.options)) return null;
    const options = entry.options.map((option) => isRecord(option) && isText(option.id) && isText(option.name) && isModifierPrice(option.price)
      ? { id: option.id, name: option.name, price: option.price } : null);
    if (options.some((option) => option === null) || new Set(options.map((option) => option!.id)).size !== options.length) return null;
    const maxSelect = entry.maxSelect as number | null;
    return { id: entry.id, name: entry.name, required: entry.required, multi: maxSelect === null || maxSelect > 1, maxSelect, options };
  });
  if (groups.some((group) => group === null) || new Set(groups.map((group) => group!.id)).size !== groups.length) return null;
  const groupIds = new Set(groups.map((group) => group!.id));
  const items = rawItems.map((entry) => {
    if (!isRecord(entry)) return null;
    const id = entry.id ?? entry.productId ?? entry.itemId;
    const rawCategory = entry.categoryId ?? entry.categoryID ?? entry.category;
    const categoryId = typeof rawCategory === "string" && categoryIds.has(rawCategory)
      ? rawCategory
      : categories.find((category) => category!.name === rawCategory)?.id;
    const name = entry.name ?? entry.productName ?? entry.itemName;
    const price = entry.price ?? entry.unitPrice ?? entry.basePrice;
    const marketPrice = entry.isMarketPrice ?? entry.isVariablePrice ?? entry.variablePrice;
    const active = entry.active ?? entry.isActive;
    const available = entry.available ?? entry.isAvailable;
    const soldOut = entry.soldOut;
    const kitchenPrinter = entry.kitchenPrinter ?? "";
    const printLabel = entry.printLabel ?? false;
    const modifierGroupIds = entry.modifierGroupIds ?? entry.groupIds ?? [];
    if (!isText(id) || !isText(categoryId) || !categoryIds.has(categoryId)
      || !isText(name) || !isMoney(price) || (marketPrice !== undefined && typeof marketPrice !== "boolean")
      || (active !== undefined && typeof active !== "boolean")
      || (available !== undefined && typeof available !== "boolean")
      || (soldOut !== undefined && typeof soldOut !== "boolean")
      || (entry.kitchenKeywords !== undefined && (!Array.isArray(entry.kitchenKeywords) || entry.kitchenKeywords.some((word) => typeof word !== "string")))
      || (entry.kitchenPrinterProfileId !== undefined && typeof entry.kitchenPrinterProfileId !== "string")
      || typeof kitchenPrinter !== "string" || kitchenPrinter.length > 1000
      || typeof printLabel !== "boolean"
      || !Array.isArray(modifierGroupIds) || modifierGroupIds.some((groupId) => !isText(groupId) || !groupIds.has(groupId))) return null;
    return {
      id, categoryId, name, price,
      isVariablePrice: marketPrice === true,
      isVariablePriceProvided: marketPrice !== undefined,
      active: active !== false && available !== false && soldOut !== true,
      modifierGroupIds: [...new Set(modifierGroupIds as string[])],
      kitchenPrinter, printLabel,
      ...(Array.isArray(entry.kitchenKeywords) ? { kitchenKeywords: entry.kitchenKeywords } : {}),
      ...(typeof entry.kitchenPrinterProfileId === "string" ? { kitchenPrinterProfileId: entry.kitchenPrinterProfileId } : {}),
    };
  });
  if (items.some((item) => item === null) || new Set(items.map((item) => item!.id)).size !== items.length) return null;
  const addons = rawAddons?.map((entry) => isRecord(entry) && isText(entry.id) && isText(entry.name) && isMoney(entry.price)
    ? { id: entry.id, name: entry.name, price: entry.price } : null);
  if (addons?.some((addon) => addon === null) || (addons && new Set(addons.map((addon) => addon!.id)).size !== addons.length)) return null;

  const normalized = parseHelperMenuSnapshot({
    format: "orangepos.remote-menu", schemaVersion: 1, updatedBy: "helper",
    updatedAt,
    generatedAt: new Date(updatedAt).toISOString(),
    categories: categories.map((entry) => ({ id: entry!.id, name: entry!.name, color: entry!.color, sort: entry!.sort,
      ...(Array.isArray(entry!.kitchenKeywords) ? { kitchenKeywords: entry!.kitchenKeywords } : {}),
      ...(typeof entry!.kitchenPrinterProfileId === "string" ? { kitchenPrinterProfileId: entry!.kitchenPrinterProfileId } : {}) })),
    products: items.map((entry) => {
      const product = entry!;
      const modifierGroups = product.modifierGroupIds.map((id) => groups.find((group) => group!.id === id)!).map((group) => ({
        id: group.id, name: group.name, required: group.required, multi: group.multi, maxSelect: group.maxSelect,
        options: group.options,
      }));
      return { id: product.id, name: product.name, subtitle: "", categoryId: product.categoryId, price: product.price,
        isVariablePrice: product.isVariablePrice, isVariablePriceProvided: product.isVariablePriceProvided,
        active: product.active, modifierGroupIds: product.modifierGroupIds, modifierGroups,
        ...(product.kitchenKeywords === undefined ? {} : { kitchenKeywords: product.kitchenKeywords }),
        ...(product.kitchenPrinterProfileId === undefined ? {} : { kitchenPrinterProfileId: product.kitchenPrinterProfileId }) };
    }),
    modifierGroups: groups.map((entry) => entry!),
    ...(raw.tables === undefined ? {} : { tables: raw.tables }),
    ...(Array.isArray(raw.orderNoteGroups) ? { orderNoteGroups: raw.orderNoteGroups } : {}),
    ...(Array.isArray(raw.orderNotes) ? { orderNotes: raw.orderNotes } : {}),
    ...(Array.isArray(raw.kitchenPrinters) ? { kitchenPrinters: raw.kitchenPrinters } : {}),
    ...(raw.printTemplates === undefined ? {} : { printTemplates: raw.printTemplates }),
  });
  if (!normalized) return null;
  return {
    snapshot: normalized,
    ...(addons === undefined ? {} : { addons: addons.map((addon) => addon!) }),
    ...(Array.isArray(raw.kitchenPrinters) ? { kitchenPrinters: [...raw.kitchenPrinters] } : {}),
    kitchenPrinterByProductId: new Map(items.map((entry) => [entry!.id, entry!.kitchenPrinter])),
    printLabelByProductId: new Map(items.map((entry) => [entry!.id, entry!.printLabel])),
  };
}

export function reconcileLanMenu(state: PosState, remote: ParsedLanMenu): PosState {
  const updated = reconcileHelperMenuSnapshot(state, remote.snapshot);
  const localProducts = new Map(state.products.map((product) => [product.id, product]));
  const kitchenByIdentifier = new Map<string, string>();
  for (const profile of state.printerProfiles ?? []) {
    if (profile.enabled === false || getPrinterRole(profile) !== "kitchen") continue;
    kitchenByIdentifier.set(profile.id, profile.id);
    kitchenByIdentifier.set(profile.name, profile.id);
  }
  const remoteProducts = new Map(remote.snapshot.products.map((product) => [product.id, product]));
  return {
    ...updated,
    tables: remote.snapshot.tables ? [...remote.snapshot.tables] : state.tables,
    ...(remote.addons === undefined ? {} : { addons: remote.addons.map((addon) => ({ ...addon })) }),
    products: updated.products.map((product) => {
      const remoteProduct = remoteProducts.get(product.id);
      return {
        ...product,
        active: remoteProduct?.active ?? product.active,
        isVariablePrice: remoteProduct?.isVariablePriceProvided === true ? remoteProduct.isVariablePrice : product.isVariablePrice,
        kitchenPrinterIds: localProducts.get(product.id)?.kitchenPrinterIds
          ?? resolveKitchenPrinterIds(remote.kitchenPrinterByProductId.get(product.id) ?? "", remote.kitchenPrinters ?? [], kitchenByIdentifier),
        printLabel: localProducts.get(product.id)?.printLabel ?? (remote.printLabelByProductId.get(product.id) ?? false),
      };
    }),
  };
}

/** Auto-applies an incoming HQ menu while retaining device-only image paths and applying HQ printer routing. */
export function reconcileIncomingHqMenu(
  state: PosState,
  snapshot: RemoteMenuSnapshot,
  lanDetails?: Pick<ParsedLanMenu, "addons" | "kitchenPrinters" | "kitchenPrinterByProductId" | "printLabelByProductId">,
): PosState {
  const updated = reconcileHelperMenuSnapshot(state, snapshot);
  const localProducts = new Map(state.products.map((product) => [product.id, product]));
  const kitchenByIdentifier = new Map<string, string>();
  for (const profile of state.printerProfiles ?? []) {
    if (profile.enabled === false || getPrinterRole(profile) !== "kitchen") continue;
    kitchenByIdentifier.set(profile.id, profile.id);
    kitchenByIdentifier.set(profile.name, profile.id);
  }
  const remoteProducts = new Map(snapshot.products.map((product) => [product.id, product]));

  return {
    ...updated,
    tables: snapshot.tables ? [...snapshot.tables] : state.tables,
    ...(lanDetails?.addons === undefined ? {} : { addons: lanDetails.addons.map((addon) => ({ ...addon })) }),
    products: updated.products.map((product) => {
      const remoteProduct = remoteProducts.get(product.id);
      const kitchenPrinterIds = localProducts.get(product.id)?.kitchenPrinterIds
        ?? (lanDetails
          ? resolveKitchenPrinterIds(lanDetails.kitchenPrinterByProductId.get(product.id) ?? "", lanDetails.kitchenPrinters ?? [], kitchenByIdentifier)
          : []);
      return {
        ...product,
        active: remoteProduct?.active ?? product.active,
        isVariablePrice: remoteProduct?.isVariablePriceProvided === true ? remoteProduct.isVariablePrice : product.isVariablePrice,
        ...(lanDetails ? {
          kitchenPrinterIds,
          printLabel: localProducts.get(product.id)?.printLabel ?? (lanDetails.printLabelByProductId.get(product.id) ?? false),
        } : {}),
      };
    }),
  };
}

/** Parse the exact incoming-order dictionary and adapt it to the existing SAF/QR held-order flow. */
export function parseLanIncomingOrder(input: unknown, state: Pick<PosState, "products" | "groups">): IncomingRemoteOrder {
  if (!isRecord(input) || !isText(input.id) || !/^[A-Za-z0-9._:-]{1,120}$/.test(input.id)
    || (input.orderType !== "dine_in" && input.orderType !== "takeout")
    || !Number.isSafeInteger(input.createdAt) || (input.createdAt as number) < 0
    || !isMoney(input.totalAmount) || typeof input.note !== "string" || input.note.length > 2000
    || !Array.isArray(input.items) || !input.items.length || input.items.length > 200) throw new Error("區網訂單不符合指定 JSON 欄位格式。");
  const products = new Map(state.products.map((product) => [product.id, product]));
  const internalItems = input.items.map((entry, index) => {
    if (!isRecord(entry) || !isText(entry.itemId) || !isText(entry.name)
      || !Number.isSafeInteger(entry.quantity) || (entry.quantity as number) < 1 || (entry.quantity as number) > 1000
      || !isMoney(entry.unitPrice) || !isMoney(entry.subtotal) || !Array.isArray(entry.modifiers)
      || entry.modifiers.some((modifier) => typeof modifier !== "string" || modifier.length > 200)) {
      throw new Error(`區網訂單第 ${index + 1} 項商品欄位無效。`);
    }
    const product = products.get(entry.itemId);
    if (!product) throw new Error(`商品 ${entry.itemId} 不存在於本機菜單，訂單未匯入。`);
    const choices = (entry.modifiers as string[]).map((modifier) => {
      const separator = /[:：]/.exec(modifier)?.index ?? -1;
      const maybeGroupId = separator >= 0 ? modifier.slice(0, separator).trim() : undefined;
      const maybeOptionId = separator >= 0 ? modifier.slice(separator + 1).trim() : modifier.trim();
      const matches = product.groupIds.flatMap((groupId) => {
        const group = state.groups.find((candidate) => candidate.id === groupId);
        if (!group) return [];
        const option = group.options.find((candidate) => candidate.id === maybeOptionId || candidate.name === maybeOptionId);
        return option && (!maybeGroupId || maybeGroupId === groupId || maybeGroupId === group.name)
          ? [{ groupId, optionId: option.id, quantity: 1, externalText: modifier }]
          : [];
      });
      // Keep unrecognized external modifiers as display-only text instead of rejecting the order.
      return matches.length === 1 ? matches[0]! : modifier;
    });
    return { productId: entry.itemId, quantity: entry.quantity, unitPrice: entry.unitPrice, choices };
  });
  return parseIncomingRemoteOrder({
    id: input.id,
    orderId: input.id,
    orderType: input.orderType === "dine_in" ? "DINE_IN" : "TAKEOUT",
    sourceType: input.orderType,
    ...(typeof input.tableNumber === "string" ? { tableNumber: input.tableNumber } : {}),
    createdAt: input.createdAt,
    totalAmount: input.totalAmount,
    note: input.note,
    items: internalItems,
  });
}
