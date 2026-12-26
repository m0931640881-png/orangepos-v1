import type { Addon, CartLine, Category, Choice, HeldOrder, ModifierGroup, OrderNoteGroup, PosState, Product } from "./types";
import { normalizeModifierMaxSelect } from "./modifier-selection";
import { sanitizeMobileCarrierInput, validateMobileCarrierCode } from "./einvoice-ui";
import { getPrinterRole } from "./printer-role";

export type RemoteOrderType = "DINE_IN" | "TAKEOUT" | "REMOTE";
export type IncomingSourceType = "dine_in" | "takeout" | "remote";
export const EXTERNAL_TEXT_MODIFIER_GROUP_ID = "__external_text_modifier__";
export type IncomingOrderChoice = { groupId: string; optionId: string; quantity: number; externalText?: string };
export type IncomingOrderItem = { productId: string; name?: string; quantity: number; unitPrice?: number; choices: IncomingOrderChoice[] };
export type IncomingRemoteOrder = {
  orderId: string;
  orderType: RemoteOrderType;
  sourceType: IncomingSourceType;
  tableNumber?: string;
  pickupNumber?: string;
  customerName?: string;
  phoneNumber?: string;
  pickupTime?: string;
  carrierId?: string;
  note: string;
  items: IncomingOrderItem[];
};

export type RemoteMenuOption = { id: string; name: string; price: number };
export type RemoteMenuModifierGroup = {
  id: string;
  name: string;
  required: boolean;
  multi: boolean;
  maxSelect: number | null;
  options: RemoteMenuOption[];
};
export type HelperMenuSnapshot = {
  format: "orangepos.remote-menu";
  schemaVersion: 1;
  updatedBy: "helper";
  generatedAt: string;
  updatedAt?: number;
  categories: Category[];
  products: Array<{
    id: string;
    name: string;
    subtitle: string;
    categoryId: string;
    price: number;
    isVariablePrice: boolean;
    active: boolean;
    isVariablePriceProvided?: boolean;
    modifierGroupIds: string[];
    modifierGroups: RemoteMenuModifierGroup[];
    kitchenPrinter?: string | string[];
    kitchenKeywords?: string[];
    kitchenPrinterProfileId?: string;
    printLabel?: boolean;
  }>;
  modifierGroups: RemoteMenuModifierGroup[];
  tables?: string[];
  addons?: Addon[];
  orderNoteGroups?: OrderNoteGroup[];
  orderNotes?: unknown[];
  kitchenPrinters?: string[];
  printTemplates?: unknown;
};
export type RemoteMenuSnapshot = HelperMenuSnapshot;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isNonEmptyId = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0 && value.length <= 200;
const isNonEmptyText = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const isNonNegativeSafeInteger = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;
const isValidModifierPrice = (value: unknown): value is number => Number.isSafeInteger(value) && Math.abs(value as number) <= 100_000_000;

function parseRemoteMenuModifierGroup(value: unknown): RemoteMenuModifierGroup | null {
  if (!isRecord(value) || !isNonEmptyId(value.id) || !isNonEmptyText(value.name)
    || typeof value.required !== "boolean" || typeof value.multi !== "boolean"
    || !(value.maxSelect === null || (Number.isSafeInteger(value.maxSelect) && (value.maxSelect as number) > 0))
    || !Array.isArray(value.options)) return null;
  const optionIds = new Set<string>();
  const options: RemoteMenuOption[] = [];
  for (const option of value.options) {
    if (!isRecord(option) || !isNonEmptyId(option.id) || optionIds.has(option.id)
      || !isNonEmptyText(option.name) || !isValidModifierPrice(option.price)) return null;
    optionIds.add(option.id);
    options.push({ id: option.id, name: option.name, price: option.price });
  }
  return {
    id: value.id,
    name: value.name,
    required: value.required,
    multi: value.multi,
    maxSelect: value.maxSelect as number | null,
    options,
  };
}

function sameRemoteMenuGroup(left: RemoteMenuModifierGroup, right: RemoteMenuModifierGroup): boolean {
  return left.id === right.id && left.name === right.name && left.required === right.required
    && left.multi === right.multi && left.maxSelect === right.maxSelect
    && left.options.length === right.options.length
    && left.options.every((option, index) => {
      const other = right.options[index];
      return option.id === other?.id && option.name === other.name && option.price === other.price;
  });
}

function firstPresent(record: Record<string, unknown>, keys: readonly string[]): unknown {
  for (const key of keys) if (record[key] !== undefined && record[key] !== null) return record[key];
  return undefined;
}

const MENU_WRAPPER_KEYS = ["menuData", "menu", "payload", "data"] as const;
const CATEGORY_KEYS = ["categories", "menuCategories", "categoryList"] as const;
const PRODUCT_KEYS = ["items", "products", "menuItems", "dishes"] as const;
const GROUP_KEYS = ["groups", "modifierGroups", "customizationGroups", "customGroups", "optionGroups"] as const;

export function normalizeMenuUpdatedAt(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) return value;
  if (typeof value !== "string" || !value.trim()) return null;
  const text = value.trim();
  if (/^\d{1,16}$/.test(text)) {
    const numeric = Number(text);
    return Number.isSafeInteger(numeric) && numeric >= 0 ? numeric : null;
  }
  const parsed = Date.parse(text);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export function getMenuInputUpdatedAt(input: unknown): number | null {
  const chain = menuInputChain(input);
  for (const record of [...chain].reverse()) {
    const updatedAt = normalizeMenuUpdatedAt(record.updatedAt);
    if (updatedAt !== null) return updatedAt;
  }
  for (const record of [...chain].reverse()) {
    const generatedAt = normalizeMenuUpdatedAt(record.generatedAt ?? record.timestamp);
    if (generatedAt !== null) return generatedAt;
  }
  return null;
}

function firstArray(record: Record<string, unknown>, keys: readonly string[]): unknown[] | undefined {
  for (const key of keys) if (Array.isArray(record[key])) return record[key] as unknown[];
  return undefined;
}

function menuInputChain(input: unknown): Record<string, unknown>[] {
  if (!isRecord(input)) return [];
  const chain = [input];
  const seen = new Set<Record<string, unknown>>([input]);
  let current = input;
  for (let depth = 0; depth < 6; depth += 1) {
    const next = MENU_WRAPPER_KEYS.map((key) => current[key]).find(isRecord);
    if (!next || seen.has(next)) break;
    chain.push(next);
    seen.add(next);
    current = next;
    if (firstArray(current, CATEGORY_KEYS) && firstArray(current, PRODUCT_KEYS)) break;
  }
  return chain;
}

function menuCollections(record: Record<string, unknown>): { categories: unknown[]; products: unknown[] } | null {
  const categories = firstArray(record, CATEGORY_KEYS);
  const products = firstArray(record, PRODUCT_KEYS);
  return categories && products ? { categories, products } : null;
}

function isExplicitPosMenu(chain: readonly Record<string, unknown>[]): boolean {
  return chain.some((record) => record.updatedBy === "pos" || record.updatedBy === "host" || record.source === "pos" || record.source === "host");
}

/** Normalize the shared menu schema used by the independent helper app into the POS snapshot contract. */
function normalizeHelperMenuInput(input: unknown): unknown | null {
  const chain = menuInputChain(input);
  if (!chain.length || isExplicitPosMenu(chain)) return null;
  const menu = [...chain].reverse().find((record) => menuCollections(record) !== null);
  if (!menu) return null;
  const collections = menuCollections(menu)!;
  const rawCategories = collections.categories;
  const rawProducts = collections.products;
  const hasExplicitGroups = chain.some((record) => ["modifierGroups", "customizationGroups", "customGroups", "optionGroups", "groups"]
    .some((key) => Array.isArray(record[key])));
  if (rawCategories.length === 0 && rawProducts.length === 0 && !hasExplicitGroups) return null;
  const rawGroups = chain.flatMap((record) => firstArray(record, GROUP_KEYS) ?? []);
  const embeddedGroupValues = rawProducts.flatMap((product) => {
    if (!isRecord(product)) return [];
    const embedded = firstArray(product, ["modifierGroups", "groups", "customizationGroups", "customGroups"]);
    return (embedded ?? []).filter(isRecord);
  });
  const groupValues = [...rawGroups, ...embeddedGroupValues];

  const categories: Array<{ id: string; name: string; sort: number; color: string }> = [];
  const categoryIds = new Set<string>();
  const categoryNames = new Map<string, string>();
  for (let index = 0; index < rawCategories.length; index += 1) {
    const value = rawCategories[index];
    if (!isRecord(value)) return null;
    const id = firstPresent(value, ["id", "categoryId", "categoryID"]);
    const name = firstPresent(value, ["name", "categoryName", "title"]);
    const sortValue = firstPresent(value, ["sort", "sortOrder", "order", "index"]);
    const color = firstPresent(value, ["color", "colour"]);
    const kitchenKeywords = value.kitchenKeywords;
    const kitchenPrinterProfileId = value.kitchenPrinterProfileId;
    const sort = sortValue === undefined ? index : Number(sortValue);
    if (!isNonEmptyId(id) || categoryIds.has(id) || !isNonEmptyText(name) || !Number.isSafeInteger(sort)
      || (kitchenKeywords !== undefined && (!Array.isArray(kitchenKeywords) || kitchenKeywords.some((word) => typeof word !== "string")))
      || (kitchenPrinterProfileId !== undefined && typeof kitchenPrinterProfileId !== "string")) return null;
    categories.push({ id, name: name.trim(), sort, color: typeof color === "string" && color.trim() ? color : "#F15A24",
      ...(Array.isArray(kitchenKeywords) ? { kitchenKeywords: [...kitchenKeywords] as string[] } : {}),
      ...(typeof kitchenPrinterProfileId === "string" ? { kitchenPrinterProfileId } : {}) });
    categoryIds.add(id);
    categoryNames.set(name.trim(), id);
  }

  const groups: RemoteMenuModifierGroup[] = [];
  const groupsById = new Map<string, RemoteMenuModifierGroup>();
  for (const value of groupValues) {
    if (!isRecord(value)) return null;
    const id = firstPresent(value, ["id", "groupId", "modifierGroupId", "customizationGroupId"]);
    const name = firstPresent(value, ["name", "groupName", "title", "label"]);
    const rawOptions = firstPresent(value, ["options", "items", "choices", "values"]);
    if (!isNonEmptyId(id) || !isNonEmptyText(name) || !Array.isArray(rawOptions)) return null;
    const options: RemoteMenuOption[] = [];
    const optionIds = new Set<string>();
    for (const optionValue of rawOptions) {
      if (!isRecord(optionValue)) return null;
      const optionId = firstPresent(optionValue, ["id", "optionId", "valueId"]);
      const optionName = firstPresent(optionValue, ["name", "optionName", "label", "title"]);
      const priceValue = firstPresent(optionValue, ["price", "additionalPrice", "extraPrice"]);
      const price = priceValue === undefined ? 0 : Number(priceValue);
      if (!isNonEmptyId(optionId) || optionIds.has(optionId) || !isNonEmptyText(optionName)
        || !isValidModifierPrice(price)) return null;
      optionIds.add(optionId);
      options.push({ id: optionId, name: optionName.trim(), price });
    }
    const maxValue = firstPresent(value, ["maxSelect", "maxSelection", "selectionLimit", "maxChoices"]);
    const maxSelect = maxValue === undefined || maxValue === null || maxValue === "" ? null : Number(maxValue);
    if (maxSelect !== null && (!Number.isSafeInteger(maxSelect) || maxSelect < 1)) return null;
    const required = firstPresent(value, ["required", "isRequired", "mandatory"]);
    const multi = firstPresent(value, ["multi", "multiple", "isMulti", "allowMultiple"]);
    const group: RemoteMenuModifierGroup = {
      id,
      name: name.trim(),
      required: typeof required === "boolean" ? required : false,
      multi: typeof multi === "boolean" ? multi : maxSelect === null || maxSelect > 1,
      maxSelect,
      options,
    };
    const old = groupsById.get(group.id);
    if (old) {
      if (!sameRemoteMenuGroup(old, group)) return null;
      continue;
    }
    groupsById.set(group.id, group);
    groups.push(group);
  }

  const products: Array<Record<string, unknown>> = [];
  const productIds = new Set<string>();
  for (const value of rawProducts) {
    if (!isRecord(value)) return null;
    const id = firstPresent(value, ["id", "productId", "itemId", "dishId"]);
    const name = firstPresent(value, ["name", "productName", "itemName", "dishName", "title"]);
    const subtitle = firstPresent(value, ["subtitle", "description", "detail"]);
    const rawCategory = firstPresent(value, ["categoryId", "categoryID", "category", "categoryName"]);
    const categoryId = typeof rawCategory === "string"
      ? (categoryIds.has(rawCategory) ? rawCategory : categoryNames.get(rawCategory)) : undefined;
    const price = Number(firstPresent(value, ["price", "unitPrice", "basePrice"]));
    const variable = firstPresent(value, ["isVariablePrice", "variablePrice", "isMarketPrice", "priceIsVariable"]);
    const active = firstPresent(value, ["active", "isActive", "sellable"]);
    const available = firstPresent(value, ["available", "isAvailable"]);
    const soldOut = firstPresent(value, ["soldOut"]);
    const rawRefs = firstPresent(value, ["modifierGroupIds", "groupIds", "customGroupIds", "customizationGroupIds"]);
    const embedded = firstArray(value, ["modifierGroups", "groups", "customizationGroups", "customGroups"]);
    const embeddedIds = embedded ? embedded.flatMap((group) => typeof group === "string"
      ? [group]
      : isRecord(group)
        ? [firstPresent(group, ["id", "groupId", "modifierGroupId", "customizationGroupId"])].filter((entry): entry is string => typeof entry === "string")
        : []) : [];
    const groupIds: unknown[] = Array.isArray(rawRefs)
      ? rawRefs.map((group) => isRecord(group) ? firstPresent(group, ["id", "groupId", "modifierGroupId"]) : group)
      : embeddedIds;
    const rawKitchenPrinter = firstPresent(value, ["kitchenPrinter", "kitchenPrinterName", "kitchenPrinterId", "kitchenPrinterIds"]);
    const kitchenKeywords = value.kitchenKeywords;
    const kitchenPrinterProfileId = value.kitchenPrinterProfileId;
    const kitchenPrinter = typeof rawKitchenPrinter === "string"
      ? rawKitchenPrinter
      : Array.isArray(rawKitchenPrinter) && rawKitchenPrinter.every((entry) => typeof entry === "string")
        ? [...new Set(rawKitchenPrinter.map((entry) => entry.trim()).filter(Boolean))] : undefined;
    const printLabel = firstPresent(value, ["printLabel"]);
    if (!isNonEmptyId(id) || productIds.has(id) || !isNonEmptyText(name) || !categoryId
      || !Number.isSafeInteger(price) || price < 0 || (subtitle !== undefined && typeof subtitle !== "string")
      || (variable !== undefined && typeof variable !== "boolean") || (active !== undefined && typeof active !== "boolean")
      || (available !== undefined && typeof available !== "boolean") || (soldOut !== undefined && typeof soldOut !== "boolean")
      || (rawKitchenPrinter !== undefined && kitchenPrinter === undefined)
      || (typeof kitchenPrinter === "string" && kitchenPrinter.length > 1000)
      || (Array.isArray(kitchenPrinter) && kitchenPrinter.some((entry) => entry.length > 200))
      || (printLabel !== undefined && typeof printLabel !== "boolean")
      || (kitchenKeywords !== undefined && (!Array.isArray(kitchenKeywords) || kitchenKeywords.some((word) => typeof word !== "string")))
      || (kitchenPrinterProfileId !== undefined && typeof kitchenPrinterProfileId !== "string")
      || groupIds.some((groupId) => !isNonEmptyId(groupId) || !groupsById.has(groupId))) return null;
    const normalizedRefs = [...new Set(groupIds as string[])];
    products.push({
      id,
      name: name.trim(),
      subtitle: typeof subtitle === "string" ? subtitle : "",
      categoryId,
      price,
      isVariablePrice: variable === true,
      ...(value.isVariablePriceProvided === false ? { isVariablePriceProvided: false } : variable !== undefined ? { isVariablePriceProvided: true } : {}),
      active: active !== false && available !== false && soldOut !== true,
      modifierGroupIds: normalizedRefs,
      modifierGroups: normalizedRefs.map((groupId) => groupsById.get(groupId)),
      ...(kitchenPrinter === undefined ? {} : { kitchenPrinter }),
      ...(Array.isArray(kitchenKeywords) ? { kitchenKeywords: [...kitchenKeywords] } : {}),
      ...(typeof kitchenPrinterProfileId === "string" ? { kitchenPrinterProfileId } : {}),
      ...(printLabel === undefined ? {} : { printLabel }),
    });
    productIds.add(id);
  }

  const updatedAt = getMenuInputUpdatedAt(input) ?? undefined;
  const generatedAtValue = [...chain].reverse().map((record) => firstPresent(record, ["generatedAt", "updatedAt", "timestamp"]))
    .find((value) => value !== undefined);
  const generatedAt = typeof generatedAtValue === "string" && !Number.isNaN(Date.parse(generatedAtValue))
    ? generatedAtValue : updatedAt !== undefined ? new Date(updatedAt).toISOString() : "1970-01-01T00:00:00.000Z";
  const tables = [...chain].reverse().map((record) => firstPresent(record, ["tables", "tableNames"])).find((value) => value !== undefined);
  if (tables !== undefined && (!Array.isArray(tables) || tables.some((table) => !isNonEmptyText(table)))) return null;
  const addonsValue = [...chain].reverse().map((record) => record.addons).find((value) => value !== undefined);
  const addons = addonsValue === undefined ? undefined : Array.isArray(addonsValue) ? addonsValue.flatMap((value) => {
    if (!isRecord(value) || !isNonEmptyId(value.id) || !isNonEmptyText(value.name) || !isNonNegativeSafeInteger(value.price)) return [];
    return [{ id: value.id, name: value.name, price: value.price }];
  }) : null;
  if (addons === null || (Array.isArray(addonsValue) && (addons?.length ?? -1) !== addonsValue.length)) return null;
  const noteGroupsValue = [...chain].reverse().map((record) => record.orderNoteGroups).find((value) => value !== undefined);
  const orderNoteGroups = noteGroupsValue === undefined ? undefined : Array.isArray(noteGroupsValue) ? noteGroupsValue.flatMap((value): OrderNoteGroup[] => {
    if (!isRecord(value) || !isNonEmptyId(value.id) || !isNonEmptyText(value.name) || !Array.isArray(value.options)) return [];
    const options = value.options.flatMap((option) => isRecord(option) && isNonEmptyId(option.id) && isNonEmptyText(option.name)
      && (option.price === undefined || isNonNegativeSafeInteger(option.price))
      ? [{ id: option.id, name: option.name, ...(option.price === undefined ? {} : { price: option.price as number }) }] : []);
    if (options.length !== value.options.length) return [];
    const maxSelect = Number.isSafeInteger(value.maxSelect) && Number(value.maxSelect) > 0 ? Number(value.maxSelect) : undefined;
    return [{ id: value.id, name: value.name, multi: value.multi === true, ...(maxSelect ? { maxSelect } : {}), options }];
  }) : null;
  if (orderNoteGroups === null || (Array.isArray(noteGroupsValue) && (orderNoteGroups?.length ?? -1) !== noteGroupsValue.length)) return null;
  const orderNotes = [...chain].reverse().map((record) => record.orderNotes).find((value) => value !== undefined);
  const kitchenPrintersValue = [...chain].reverse().map((record) => record.kitchenPrinters).find((value) => value !== undefined);
  const kitchenPrinters = kitchenPrintersValue === undefined ? undefined
    : Array.isArray(kitchenPrintersValue) && kitchenPrintersValue.every((name) => typeof name === "string") ? [...kitchenPrintersValue] : null;
  if (kitchenPrinters === null) return null;
  const printTemplates = [...chain].reverse().map((record) => record.printTemplates).find((value) => value !== undefined && value !== null);
  const version = [...chain].reverse().map((record) => firstPresent(record, ["schemaVersion", "version"])).find((value) => value !== undefined);
  const format = [...chain].reverse().map((record) => firstPresent(record, ["format", "schema"])).find((value) => value !== undefined);
  if (version !== undefined && typeof version !== "string" && typeof version !== "number") return null;
  if (format !== undefined && typeof format !== "string") return null;
  return {
    format: "orangepos.remote-menu", schemaVersion: 1, updatedBy: "helper", generatedAt,
    categories, products, modifierGroups: groups,
    ...(updatedAt === undefined ? {} : { updatedAt }),
    ...(tables === undefined ? {} : { tables }),
    ...(addons === undefined ? {} : { addons }),
    ...(orderNoteGroups === undefined ? {} : { orderNoteGroups }),
    ...(orderNotes === undefined ? {} : { orderNotes }),
    ...(kitchenPrinters === undefined ? {} : { kitchenPrinters }),
    ...(printTemplates === undefined ? {} : { printTemplates }),
  };
}

/** Returns null for any incomplete, unsupported, inconsistent, or non-helper snapshot. */
export function parseHelperMenuSnapshot(input: unknown): RemoteMenuSnapshot | null {
  input = normalizeHelperMenuInput(input);
  if (!isRecord(input) || input.updatedBy !== "helper" || input.format !== "orangepos.remote-menu"
    || input.schemaVersion !== 1 || typeof input.generatedAt !== "string"
    || !input.generatedAt.trim() || Number.isNaN(Date.parse(input.generatedAt))
    || (input.updatedAt !== undefined && normalizeMenuUpdatedAt(input.updatedAt) === null)
    || !Array.isArray(input.categories) || !Array.isArray(input.products) || !Array.isArray(input.modifierGroups)) return null;

  const categories: Category[] = [];
  const categoryIds = new Set<string>();
  for (const value of input.categories) {
    if (!isRecord(value) || !isNonEmptyId(value.id) || categoryIds.has(value.id)
      || !isNonEmptyText(value.name) || !isNonEmptyText(value.color) || !Number.isSafeInteger(value.sort)) return null;
    categoryIds.add(value.id);
    categories.push({ id: value.id, name: value.name, color: value.color, sort: value.sort as number,
      ...(Array.isArray(value.kitchenKeywords) ? { kitchenKeywords: value.kitchenKeywords.filter((word): word is string => typeof word === "string") } : {}),
      ...(typeof value.kitchenPrinterProfileId === "string" ? { kitchenPrinterProfileId: value.kitchenPrinterProfileId } : {}) });
  }

  const modifierGroups: RemoteMenuModifierGroup[] = [];
  const groupById = new Map<string, RemoteMenuModifierGroup>();
  for (const value of input.modifierGroups) {
    const group = parseRemoteMenuModifierGroup(value);
    if (!group || groupById.has(group.id)) return null;
    groupById.set(group.id, group);
    modifierGroups.push(group);
  }

  const products: HelperMenuSnapshot["products"] = [];
  const productIds = new Set<string>();
  for (const value of input.products) {
    if (!isRecord(value) || !isNonEmptyId(value.id) || productIds.has(value.id)
      || !isNonEmptyText(value.name) || typeof value.subtitle !== "string"
      || !isNonEmptyId(value.categoryId) || !categoryIds.has(value.categoryId)
      || !isNonNegativeSafeInteger(value.price) || typeof value.isVariablePrice !== "boolean"
      || typeof value.active !== "boolean" || !Array.isArray(value.modifierGroupIds)
      || !Array.isArray(value.modifierGroups)) return null;

    const remoteGroupIds = value.modifierGroupIds as unknown[];
    const groupIds = new Set<string>();
    for (const id of remoteGroupIds) {
      if (!isNonEmptyId(id) || groupIds.has(id) || !groupById.has(id)) return null;
      groupIds.add(id);
    }
    const embeddedGroups: RemoteMenuModifierGroup[] = [];
    for (const embeddedValue of value.modifierGroups) {
      const embedded = parseRemoteMenuModifierGroup(embeddedValue);
      const canonical = embedded ? groupById.get(embedded.id) : undefined;
      if (!embedded || !canonical || !sameRemoteMenuGroup(embedded, canonical)) return null;
      embeddedGroups.push(embedded);
    }
    if (embeddedGroups.length !== remoteGroupIds.length
      || embeddedGroups.some((group, index) => group.id !== remoteGroupIds[index])) return null;

    productIds.add(value.id);
    products.push({
      id: value.id,
      name: value.name,
      subtitle: value.subtitle,
      categoryId: value.categoryId,
      price: value.price,
      isVariablePrice: value.isVariablePrice,
      active: value.active,
      ...(typeof value.isVariablePriceProvided === "boolean" ? { isVariablePriceProvided: value.isVariablePriceProvided } : {}),
      modifierGroupIds: [...remoteGroupIds] as string[],
      modifierGroups: embeddedGroups,
      ...(typeof value.kitchenPrinter === "string" || (Array.isArray(value.kitchenPrinter) && value.kitchenPrinter.every((entry) => typeof entry === "string"))
        ? { kitchenPrinter: value.kitchenPrinter as string | string[] } : {}),
      ...(Array.isArray(value.kitchenKeywords) ? { kitchenKeywords: value.kitchenKeywords.filter((word): word is string => typeof word === "string") } : {}),
      ...(typeof value.kitchenPrinterProfileId === "string" ? { kitchenPrinterProfileId: value.kitchenPrinterProfileId } : {}),
      ...(typeof value.printLabel === "boolean" ? { printLabel: value.printLabel } : {}),
    });
  }

  let tables: string[] | undefined;
  if (input.tables !== undefined) {
    if (!Array.isArray(input.tables) || input.tables.some((table) => !isNonEmptyText(table))) return null;
    tables = [...input.tables] as string[];
  }
  return {
    format: "orangepos.remote-menu",
    schemaVersion: 1,
    updatedBy: "helper",
    generatedAt: input.generatedAt,
    ...(input.updatedAt === undefined ? {} : { updatedAt: normalizeMenuUpdatedAt(input.updatedAt)! }),
    categories,
    products,
    modifierGroups,
    ...(tables === undefined ? {} : { tables }),
    ...(Array.isArray(input.addons) ? { addons: input.addons as Addon[] } : {}),
    ...(Array.isArray(input.orderNoteGroups) ? { orderNoteGroups: input.orderNoteGroups as OrderNoteGroup[] } : {}),
    ...(Array.isArray(input.orderNotes) ? { orderNotes: input.orderNotes } : {}),
    ...(Array.isArray(input.kitchenPrinters) ? { kitchenPrinters: input.kitchenPrinters.filter((name): name is string => typeof name === "string") } : {}),
    ...(input.printTemplates === undefined ? {} : { printTemplates: input.printTemplates }),
  };
}

export function isHelperMenuSnapshotCandidate(input: unknown): boolean {
  const chain = menuInputChain(input);
  if (!chain.length || isExplicitPosMenu(chain)) return false;
  if (chain.some((record) => record.updatedBy === "helper" || record.source === "helper" || record.type === "MENU_UPDATE")) return true;
  return chain.some((record) => menuCollections(record) !== null);
}

/** Replaces the remotely-owned menu collections while retaining local-only product fields and all other POS state. */
export function reconcileHelperMenuSnapshot(state: PosState, snapshot: RemoteMenuSnapshot): PosState {
  const localProducts = new Map(state.products.map((product) => [product.id, product]));
  const localCategories = new Map(state.categories.map((category) => [category.id, category]));
  return {
    ...state,
    categories: snapshot.categories.map((category) => ({
      ...category,
      ...(localCategories.has(category.id) ? { sort: localCategories.get(category.id)!.sort } : {}),
      ...(category.kitchenKeywords === undefined && localCategories.get(category.id)?.kitchenKeywords !== undefined
        ? { kitchenKeywords: localCategories.get(category.id)!.kitchenKeywords } : {}),
      ...(category.kitchenPrinterProfileId === undefined && localCategories.get(category.id)?.kitchenPrinterProfileId !== undefined
        ? { kitchenPrinterProfileId: localCategories.get(category.id)!.kitchenPrinterProfileId } : {}),
    })),
    products: snapshot.products.map((remoteProduct) => {
      const local = localProducts.get(remoteProduct.id);
      return {
        ...(local ?? {}),
        id: remoteProduct.id,
        name: remoteProduct.name,
        subtitle: remoteProduct.subtitle,
        price: remoteProduct.price,
        categoryId: remoteProduct.categoryId,
        groupIds: [...remoteProduct.modifierGroupIds],
        active: remoteProduct.active,
        isVariablePrice: remoteProduct.isVariablePriceProvided !== true ? (local?.isVariablePrice ?? remoteProduct.isVariablePrice) : remoteProduct.isVariablePrice,
        ...(remoteProduct.kitchenKeywords === undefined && local?.kitchenKeywords !== undefined ? { kitchenKeywords: local.kitchenKeywords } : {}),
        ...(remoteProduct.kitchenPrinterProfileId === undefined && local?.kitchenPrinterProfileId !== undefined ? { kitchenPrinterProfileId: local.kitchenPrinterProfileId } : {}),
        ...(remoteProduct.printLabel === undefined ? {} : { printLabel: remoteProduct.printLabel }),
        ...(local?.kitchenPrinterIds !== undefined || remoteProduct.kitchenPrinter === undefined ? {} : {
          kitchenPrinterIds: (Array.isArray(remoteProduct.kitchenPrinter) ? remoteProduct.kitchenPrinter : [remoteProduct.kitchenPrinter])
            .flatMap((reference) => state.printerProfiles?.find((profile) => profile.id === reference || profile.name === reference)?.id ?? [])
            .filter((id, index, all) => all.indexOf(id) === index),
        }),
      };
    }),
    groups: snapshot.modifierGroups.map((group) => ({
      id: group.id,
      name: group.name,
      required: group.required,
      multi: group.multi,
      ...(group.maxSelect === null ? {} : { maxSelect: group.maxSelect }),
      options: group.options.map((option) => ({ ...option })),
    })),
    ...(snapshot.addons === undefined ? {} : { addons: snapshot.addons.map((addon) => ({ ...addon })) }),
    ...(snapshot.orderNoteGroups === undefined ? {} : { orderNoteGroups: snapshot.orderNoteGroups.map((group) => ({ ...group, options: group.options.map((option) => ({ ...option })) })) }),
    ...(snapshot.updatedAt === undefined ? {} : { menuUpdatedAt: snapshot.updatedAt }),
  };
}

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

export function formatRemotePickupLabel(pickupNumber?: string): string | undefined {
  const number = pickupNumber?.trim().replace(/^線上點餐\s*/u, "").replace(/\s*[號号]$/u, "").trim();
  return number ? `線上點餐 ${number}號` : undefined;
}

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

/** Full host-owned shared-folder document; legacy LAN snapshots remain on their existing serializer. */
export function buildHostMenuSyncSnapshot(
  state: Pick<PosState, "categories" | "products" | "groups" | "tables" | "addons" | "orderNoteGroups" | "printerProfiles">,
  printTemplates?: unknown,
  updatedAt = Date.now(),
) {
  const generatedAt = new Date(updatedAt).toISOString();
  const categories = [...state.categories].sort((left, right) => left.sort - right.sort).map((category) => ({ ...category }));
  const kitchenProfiles = (state.printerProfiles ?? []).filter((profile) => profile.enabled !== false && getPrinterRole(profile) === "kitchen");
  const printerById = new Map(kitchenProfiles.map((profile) => [profile.id, profile]));
  const groups = state.groups.map((group) => ({
    id: group.id,
    name: group.name,
    required: group.required,
    multi: group.multi,
    maxSelect: normalizeModifierMaxSelect(group.maxSelect) ?? null,
    options: group.options.map((option) => ({ ...option })),
  }));
  const items = state.products.map((product) => {
    const kitchenPrinter = (product.kitchenPrinterIds ?? []).map((id) => printerById.get(id)?.name).filter((name): name is string => Boolean(name));
    return {
      id: product.id,
      name: product.name,
      subtitle: product.subtitle,
      categoryId: product.categoryId,
      price: product.price,
      active: product.active,
      available: product.active,
      soldOut: !product.active,
      isMarketPrice: product.isVariablePrice === true,
      isVariablePrice: product.isVariablePrice === true,
      modifierGroupIds: [...product.groupIds],
      modifierGroups: product.groupIds.flatMap((id) => groups.filter((group) => group.id === id)),
      kitchenPrinter,
      ...(product.kitchenKeywords === undefined ? {} : { kitchenKeywords: [...product.kitchenKeywords] }),
      ...(product.kitchenPrinterProfileId === undefined ? {} : { kitchenPrinterProfileId: product.kitchenPrinterProfileId }),
      printLabel: product.printLabel === true,
    };
  });
  const orderNoteGroups = (state.orderNoteGroups ?? []).map((group) => ({ ...group, options: group.options.map((option) => ({ ...option })) }));
  const orderNotes = orderNoteGroups.flatMap((group) => group.options.map((option) => ({ groupId: group.id, id: option.id, name: option.name, ...(option.price === undefined ? {} : { price: option.price }) })));
  return {
    format: "orangepos_menu_sync" as const,
    schemaVersion: 1 as const,
    updatedBy: "host" as const,
    updatedAt,
    generatedAt,
    categories,
    items,
    products: items,
    groups,
    modifierGroups: groups,
    tables: [...state.tables],
    orderNoteGroups,
    orderNotes,
    addons: (state.addons ?? []).map((addon) => ({ ...addon })),
    kitchenPrinters: kitchenProfiles.map((profile) => profile.name),
    ...(printTemplates === undefined ? {} : { printTemplates }),
  };
}

export function getHostMenuSyncSignature(snapshot: ReturnType<typeof buildHostMenuSyncSnapshot>): string {
  const { updatedAt: _updatedAt, generatedAt: _generatedAt, ...content } = snapshot;
  return JSON.stringify(content);
}

export function parseIncomingRemoteOrder(input: unknown): IncomingRemoteOrder {
  if (!isRecord(input)) throw new Error("訂單內容必須是 JSON 物件。");
  const nestedOrder = input.type === "ORDER" ? firstPresent(input, ["order", "orderData", "payload", "data"]) : undefined;
  const order = isRecord(nestedOrder) ? { ...input, ...nestedOrder } : input;
  const orderId = safeText(order.orderId ?? order.orderID ?? order.id, "orderId", 120);
  if (!orderId || !/^[A-Za-z0-9._:-]{1,120}$/.test(orderId)) throw new Error("orderId 僅可包含英數字、點、底線、冒號或連字號。 ");
  const sourceTypeText = safeText(order.sourceType, "sourceType", 20, true)?.toLowerCase();
  const sourceTypeMap: Record<IncomingSourceType, RemoteOrderType> = { dine_in: "DINE_IN", takeout: "TAKEOUT", remote: "REMOTE" };
  const sourceType = sourceTypeText ? (sourceTypeMap[sourceTypeText as IncomingSourceType] ? sourceTypeText as IncomingSourceType : undefined) : undefined;
  if (sourceTypeText && !sourceType) throw new Error("sourceType 僅接受 dine_in、takeout 或 remote。");
  const legacyOrderType = order.orderType === "DINE_IN" || order.orderType === "TAKEOUT" || order.orderType === "REMOTE" ? order.orderType : undefined;
  if (!sourceType && !legacyOrderType) throw new Error("訂單需提供有效的 sourceType，或舊版 orderType（DINE_IN、TAKEOUT、REMOTE）。");
  const orderType: RemoteOrderType = sourceType ? sourceTypeMap[sourceType] : legacyOrderType!;
  const normalizedSourceType: IncomingSourceType = sourceType ?? (orderType === "DINE_IN" ? "dine_in" : orderType === "TAKEOUT" ? "takeout" : "remote");
  const sourceItems = Array.isArray(order.items) ? order.items : Array.isArray(order.lines) ? order.lines : null;
  if (!sourceItems?.length || sourceItems.length > 200) throw new Error("訂單至少需要一筆商品，且商品行數不得超過 200。 ");
  const items = sourceItems.map((value, index): IncomingOrderItem => {
    if (!isRecord(value)) throw new Error(`第 ${index + 1} 項商品格式錯誤。`);
    const itemName = safeText(firstPresent(value, ["name", "productName", "itemName", "title"]), `第 ${index + 1} 項商品名稱`, 200, true);
    const suppliedProductId = safeText(firstPresent(value, ["productId", "itemId", "dishId"]), `第 ${index + 1} 項商品 productId`, 120, true);
    const productId = suppliedProductId ?? (normalizedSourceType === "remote" && itemName ? `__delivery__${index + 1}` : undefined);
    const quantity = Number(value.quantity);
    if (!productId || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 1000) throw new Error(`第 ${index + 1} 項商品數量或 ID 無效。`);
    const rawUnitPrice = firstPresent(value, ["unitPrice", "price", "subtotal", "amount"]);
    const unitPrice = rawUnitPrice === undefined ? undefined : Number(rawUnitPrice);
    if (unitPrice !== undefined && (!Number.isSafeInteger(unitPrice) || unitPrice < 0 || unitPrice > 100_000_000)) throw new Error(`第 ${index + 1} 項商品時價無效。`);
    const rawChoices = Array.isArray(value.choices) && value.choices.length > 0 ? value.choices
      : Array.isArray(value.customizations) && value.customizations.length > 0 ? value.customizations
        : Array.isArray(value.modifiers) ? value.modifiers : [];
    if (rawChoices.length > 100) throw new Error(`第 ${index + 1} 項商品客製化數量過多。`);
    const choices = rawChoices.map((choice, choiceIndex): IncomingOrderChoice => {
      if (typeof choice === "string") {
        const externalText = safeText(choice, `第 ${index + 1} 項商品第 ${choiceIndex + 1} 個客製化`, 200);
        if (!externalText) throw new Error(`第 ${index + 1} 項商品第 ${choiceIndex + 1} 個客製化不可為空。`);
        return { groupId: EXTERNAL_TEXT_MODIFIER_GROUP_ID, optionId: `external-text-${choiceIndex + 1}`, quantity: 1, externalText };
      }
      if (!isRecord(choice)) throw new Error(`第 ${index + 1} 項商品第 ${choiceIndex + 1} 個客製化格式錯誤。`);
      const groupId = safeText(choice.groupId, "客製化 groupId", 120);
      const optionId = safeText(choice.optionId, "客製化 optionId", 120);
      const choiceQuantity = choice.quantity === undefined ? 1 : Number(choice.quantity);
      if (!groupId || !optionId || !Number.isSafeInteger(choiceQuantity) || choiceQuantity < 1 || choiceQuantity > 99) throw new Error(`第 ${index + 1} 項商品客製化數量或 ID 無效。`);
      const externalText = choice.externalText === undefined ? undefined : safeText(choice.externalText, "外部客製文字", 200);
      if (choice.externalText !== undefined && !externalText) throw new Error("外部客製文字不可為空。");
      return { groupId, optionId, quantity: choiceQuantity, ...(externalText ? { externalText } : {}) };
    });
    return { productId, ...(itemName ? { name: itemName } : {}), quantity, ...(unitPrice === undefined ? {} : { unitPrice }), choices };
  });
  const phoneNumber = safeText(order.phoneNumber ?? order.customerPhone ?? order.phone, "顧客電話", 100, true);
  const pickupTime = safeText(order.estimatedPickupTime ?? order.pickupTime, "預計取餐時間", 100, true);
  const rawCarrierId = safeText(order.carrierId, "發票載具", 8, true);
  let carrierId = rawCarrierId ? sanitizeMobileCarrierInput(rawCarrierId) : undefined;
  if (carrierId && !carrierId.startsWith("/") && carrierId.length === 7) carrierId = `/${carrierId}`;
  if (carrierId && validateMobileCarrierCode(carrierId)) throw new Error("外部訂單 carrierId 必須是斜線開頭共 8 碼的有效手機條碼。");
  const customerName = safeText(order.customerName, "顧客姓名", 100, true);
  const tableNumber = safeText(order.tableNumber, "內用桌號", 100, true);
  const pickupNumberText = safeText(firstPresent(order, ["pickupNumber", "pickupNo", "pickup_number", "plateNumber", "ticketNumber", "queueNumber"]), "取餐牌號", 100, true);
  const pickupNumber = pickupNumberText?.replace(/^線上點餐\s*/u, "").replace(/\s*[號号]$/u, "").trim();
  const note = safeText(order.note ?? order.orderNote, "整單備註", 2000) ?? "";
  if (orderType === "DINE_IN" && !tableNumber) throw new Error("內用訂單缺少 tableNumber。 ");
  return {
    orderId,
    orderType,
    sourceType: normalizedSourceType,
    ...(tableNumber ? { tableNumber } : {}),
    ...(pickupNumber ? { pickupNumber } : {}),
    ...(customerName ? { customerName } : {}),
    ...(phoneNumber ? { phoneNumber } : {}),
    ...(pickupTime ? { pickupTime } : {}),
    ...(carrierId ? { carrierId } : {}),
    note,
    items,
  };
}

export function isIncomingMenuUpdateEnvelope(input: unknown): input is Record<string, unknown> {
  return isRecord(input) && input.type === "MENU_UPDATE";
}

export function parseIncomingMenuUpdate(input: unknown): { snapshot: RemoteMenuSnapshot; updateId?: string } | null {
  if (!isIncomingMenuUpdateEnvelope(input)) return null;
  const payload = isRecord(input.payload) ? input.payload : undefined;
  const data = payload && isRecord(payload.data) ? payload.data : undefined;
  if (data?.updatedBy === "host" || payload?.updatedBy === "host" || input.updatedBy === "host") return null;
  const snapshot = parseHelperMenuSnapshot(input);
  if (!snapshot) return null;
  const updateIdValue = firstPresent(input, ["updateId", "menuUpdateId", "id"])
    ?? (payload ? firstPresent(payload, ["updateId", "menuUpdateId", "id"]) : undefined);
  return { snapshot, ...(typeof updateIdValue === "string" && updateIdValue.trim() ? { updateId: updateIdValue.trim() } : {}) };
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
    const product = products.get(item.productId)
      ?? (order.sourceType === "remote" && item.name
        ? state.products.find((candidate) => candidate.name.trim() === item.name!.trim())
        : undefined);
    if (!product) {
      if (order.sourceType !== "remote" || !item.name) throw new Error(`商品 ${item.productId} 不存在於本機菜單，訂單未匯入。`);
      if (item.unitPrice === undefined) throw new Error(`外送商品「${item.name}」沒有價格資料，訂單未匯入以避免金額錯誤。`);
      return {
        id: `${id}-${index + 1}`,
        productId: item.productId,
        name: item.name,
        unitPrice: item.unitPrice,
        baseUnitPrice: item.unitPrice,
        quantity: item.quantity,
        choices: item.choices.map((choice) => {
          const text = choice.externalText ?? choice.optionId;
          return { groupId: EXTERNAL_TEXT_MODIFIER_GROUP_ID, groupName: "", optionId: choice.optionId, optionName: text, unitPrice: 0, quantity: choice.quantity, displayText: text };
        }),
      };
    }
    const applicableGroups = new Set(product.groupIds);
    const selectedByGroup = new Map<string, IncomingOrderChoice[]>();
    for (const choice of item.choices) {
      if (choice.externalText !== undefined) continue;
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
      if (!group.multi && selectedQuantity > 1) throw new Error(`客製化「${group.name}」不允許多選。`);
      const maximum = normalizeModifierMaxSelect(group.maxSelect);
      if (group.multi && maximum !== undefined && selectedQuantity > maximum) throw new Error(`客製化「${group.name}」超過限選 ${maximum} 項。`);
    }
    const choices: Choice[] = item.choices.map((choice) => {
      if (choice.externalText !== undefined) {
        return {
          groupId: EXTERNAL_TEXT_MODIFIER_GROUP_ID,
          groupName: "",
          optionId: choice.optionId,
          optionName: choice.externalText,
          unitPrice: 0,
          quantity: choice.quantity,
          displayText: choice.externalText,
        };
      }
      const group = groups.get(choice.groupId)!;
      const option = group.options.find((candidate) => candidate.id === choice.optionId)!;
      return { groupId: group.id, groupName: group.name, optionId: option.id, optionName: option.name, unitPrice: option.price, quantity: choice.quantity,
        ...(choice.externalText ? { displayText: choice.externalText } : {}) };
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
    ...(order.pickupNumber ? { pickupNumber: order.pickupNumber } : {}),
    ...(order.phoneNumber ? { phoneNumber: order.phoneNumber } : {}),
    ...(order.customerName ? { customerName: order.customerName } : {}),
    ...(order.pickupTime ? { pickupTime: order.pickupTime } : {}),
    sourceType: order.sourceType,
    ...(order.carrierId ? { carrierId: order.carrierId } : {}),
    note: order.note,
    lines,
    remoteOrderId: order.orderId,
  };
}


/** Older persisted remote orders have no sourceType; their remoteOrderId marks them as remote. */
export function isRemoteScanHeldOrder(order: Pick<HeldOrder, "sourceType" | "remoteOrderId">): boolean {
  return order.sourceType === "remote" || (!order.sourceType && Boolean(order.remoteOrderId));
}

export function getRemoteOrderIds(order: { remoteOrderId?: string; mergedOrderIds?: readonly string[] }): string[] {
  return [...new Set([order.remoteOrderId, ...(order.mergedOrderIds ?? [])].filter((id): id is string => Boolean(id)))];
}

function normalizedCarrierId(value?: string): string {
  return value?.trim().toUpperCase() ?? "";
}

/** Merge an incoming shared-folder order into the first eligible, unnotified held order. */
export function mergeIncomingHeldOrder(
  heldOrders: readonly HeldOrder[],
  incoming: HeldOrder,
  mergedAt: string,
  createLineId: () => string,
): HeldOrder | null {
  if (!incoming.remoteOrderId || !incoming.sourceType) return null;
  const incomingPhone = incoming.phoneNumber?.trim() ?? "";
  const incomingTable = incoming.tableName?.trim() ?? "";

  for (const existing of heldOrders) {
    if (!existing.remoteOrderId || existing.readyNotifiedAt) continue;
    const sameRemotePhone = incoming.sourceType === "remote"
      && isRemoteScanHeldOrder(existing)
      && Boolean(incomingPhone)
      && incomingPhone === (existing.phoneNumber?.trim() ?? "");
    const sameDineInTable = incoming.sourceType === "dine_in"
      && existing.sourceType === "dine_in"
      && incoming.mode === "內用"
      && existing.mode === "內用"
      && Boolean(incomingTable)
      && incomingTable === (existing.tableName?.trim() ?? "");
    if (!sameRemotePhone && !sameDineInTable) continue;

    const existingCarrier = normalizedCarrierId(existing.carrierId);
    const incomingCarrier = normalizedCarrierId(incoming.carrierId);
    if (existingCarrier && incomingCarrier && existingCarrier !== incomingCarrier) continue;

    const usedLineIds = new Set(existing.lines.map((line) => line.id));
    const appendedLines = incoming.lines.map((line) => {
      let id = line.id;
      if (usedLineIds.has(id)) {
        let attempts = 0;
        do {
          id = createLineId();
          attempts += 1;
          if (attempts > 100) throw new Error("追加訂單品項識別碼重複，無法安全合併。");
        } while (!id || usedLineIds.has(id));
      }
      usedLineIds.add(id);
      return {
        ...line,
        id,
        name: line.name.startsWith("[追加]") ? line.name : `[追加] ${line.name}`,
        choices: line.choices.map((choice) => ({ ...choice })),
      };
    });
    const allIds = [...new Set([...getRemoteOrderIds(existing), ...getRemoteOrderIds(incoming)])];
    const mergedOrderIds = allIds.filter((id) => id !== existing.remoteOrderId);
    const appendedNote = incoming.note.trim()
      ? `【追加訂單 ${incoming.remoteOrderId}】${incoming.note.trim()}`
      : "";
    const note = [existing.note.trim(), appendedNote].filter(Boolean).join("\n");

    return {
      ...existing,
      heldAt: mergedAt,
      ...(existing.carrierId || !incoming.carrierId ? {} : { carrierId: incoming.carrierId }),
      ...(existing.customerName || !incoming.customerName ? {} : { customerName: incoming.customerName }),
      ...(existing.pickupTime || !incoming.pickupTime ? {} : { pickupTime: incoming.pickupTime }),
      mergedOrderIds,
      note,
      lines: [...existing.lines, ...appendedLines],
    };
  }
  return null;
}
