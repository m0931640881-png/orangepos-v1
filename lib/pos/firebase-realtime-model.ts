import type { Category, ModifierGroup, Product } from "@/lib/pos/types";

export type FirebaseStoreRecord = {
  storeId: string;
  username: string;
  password: string;
  storeName: string;
  isActive: boolean;
  enableScan: boolean;
  customerOrderingEnabled?: boolean;
  online: boolean;
  isOpen: boolean;
  boundDeviceId?: string;
  boundDeviceAt?: number;
  boundDevices: FirebaseBoundDevice[];
  maxDevices: number;
  updatedAt?: number;
  lastSeen?: number;
  connections?: Record<string, unknown>;
};
export type FirebaseBoundDevice = { deviceId: string; deviceName: string; boundAt: number };
export type FirebaseSharedMenu = {
  categories: Category[];
  products: Product[];
  groups: ModifierGroup[];
  updatedAt?: number;
};

export const MAX_SHARED_MENU_JSON_BYTES = 8 * 1024 * 1024;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

export function hasActiveConnections(connections: unknown): boolean {
  return isRecord(connections) && Object.keys(connections).length > 0;
}

/** Firebase merchant records use only the `isActive` flag for authorization. */
export function isStoreAccountActive(value: unknown): boolean {
  return isRecord(value) && value.isActive === true;
}

export function classifyDeviceBinding(boundDeviceId: unknown, deviceId: string): "unbound" | "same-device" | "other-device" {
  if (boundDeviceId === null || boundDeviceId === undefined || boundDeviceId === "") return "unbound";
  return boundDeviceId === deviceId ? "same-device" : "other-device";
}

export function normalizeBoundDevices(raw: Record<string, unknown>): FirebaseBoundDevice[] {
  const devices = Array.isArray(raw.bound_devices)
    ? raw.bound_devices.flatMap((item): FirebaseBoundDevice[] => {
      if (!isRecord(item) || typeof item.device_id !== "string" || !item.device_id.trim()) return [];
      return [{
        deviceId: item.device_id,
        deviceName: typeof item.device_name === "string" && item.device_name.trim() ? item.device_name : "未命名裝置",
        boundAt: typeof item.bound_at === "number" && Number.isFinite(item.bound_at) ? item.bound_at : 0,
      }];
    })
    : [];
  if (devices.length) return devices;
  // Migrate records written by the previous single-device authorization flow.
  if (typeof raw.bound_device_id === "string" && raw.bound_device_id.trim()) {
    return [{
      deviceId: raw.bound_device_id,
      deviceName: "舊版已綁定裝置",
      boundAt: typeof raw.bound_device_at === "number" && Number.isFinite(raw.bound_device_at) ? raw.bound_device_at : 0,
    }];
  }
  return [];
}

export function isValidSharedMenu(value: unknown): value is FirebaseSharedMenu {
  if (!isRecord(value) || !Array.isArray(value.categories) || !Array.isArray(value.products) || !Array.isArray(value.groups)) return false;
  const validCategories = value.categories.every((item) => isRecord(item)
    && typeof item.id === "string" && typeof item.name === "string"
    && typeof item.color === "string" && typeof item.sort === "number" && Number.isFinite(item.sort));
  const validProducts = value.products.every((item) => isRecord(item)
    && typeof item.id === "string" && typeof item.name === "string"
    && typeof item.subtitle === "string" && typeof item.price === "number" && Number.isFinite(item.price)
    && typeof item.categoryId === "string" && Array.isArray(item.groupIds)
    && item.groupIds.every((id) => typeof id === "string") && typeof item.active === "boolean"
    && (item.imageUri === undefined || typeof item.imageUri === "string"));
  const validGroups = value.groups.every((item) => isRecord(item)
    && typeof item.id === "string" && typeof item.name === "string"
    && typeof item.required === "boolean" && typeof item.multi === "boolean" && Array.isArray(item.options)
    && (item.maxSelect === undefined || (typeof item.maxSelect === "number" && Number.isSafeInteger(item.maxSelect) && item.maxSelect >= 0))
    && item.options.every((option) => isRecord(option) && typeof option.id === "string"
      && typeof option.name === "string" && typeof option.price === "number" && Number.isFinite(option.price)));
  return validCategories && validProducts && validGroups
    && (value.updatedAt === undefined || (typeof value.updatedAt === "number" && Number.isFinite(value.updatedAt)));
}

export function needsDefaultSharedMenu(value: unknown): boolean {
  // Do not silently replace malformed remote data; HQ can repair it explicitly via validated import.
  return value === null || value === undefined || (isValidSharedMenu(value) && value.products.length === 0);
}

export function sharedMenuRevisionMatches(value: unknown, expectedUpdatedAt?: number): boolean {
  return isValidSharedMenu(value) && value.updatedAt === expectedUpdatedAt;
}

function normalizedLoginIdentifier(value: unknown): string {
  return value === null || value === undefined ? "" : String(value).trim().toLowerCase();
}

export function storeMatchesLoginIdentifier(storeId: string, store: unknown, identifier: string): boolean {
  if (!isRecord(store)) return false;
  const account = normalizedLoginIdentifier(identifier);
  if (!account) return false;
  return [storeId, store.id, store.storeId, store.username, store.account, store.loginAccount]
    .some((candidate) => normalizedLoginIdentifier(candidate) === account);
}

export function findStoreByLoginIdentifier(stores: Record<string, Record<string, unknown>>, identifier: string) {
  return Object.entries(stores).find(([storeId, store]) => storeMatchesLoginIdentifier(storeId, store, identifier));
}

export function findStoreByCredentials(stores: Record<string, Record<string, unknown>>, username: string, password: string) {
  const match = findStoreByLoginIdentifier(stores, username);
  return match && typeof match[1].password === "string" && match[1].password === password ? match : undefined;
}

export function projectMenuOnly(menu: FirebaseSharedMenu): FirebaseSharedMenu {
  return {
    categories: menu.categories.map(({ id, name, color, sort }) => ({ id, name, color, sort })),
    products: menu.products.map(({ id, name, subtitle, price, categoryId, groupIds, active }) => ({
      id, name, subtitle, price, categoryId, groupIds, active,
    })),
    groups: menu.groups.map(({ id, name, required, multi, maxSelect, options }) => ({
      id, name, required, multi,
      ...(maxSelect !== undefined ? { maxSelect } : {}),
      options: options.map(({ id: optionId, name: optionName, price }) => ({ id: optionId, name: optionName, price })),
    })),
    ...(menu.updatedAt !== undefined ? { updatedAt: menu.updatedAt } : {}),
  };
}

/** Keep device-local photos when replacing menu content from Firebase. */
export function mergeRemoteMenuPreservingLocalImages<T extends { id: string; name: string; categoryId: string; imageUri?: string }>(
  localProducts: T[], remoteProducts: T[], localCategories: Category[], remoteCategories: Category[],
): T[] {
  const localNames = new Map(localCategories.map((category) => [category.id, category.name.trim().toLocaleLowerCase()]));
  const remoteNames = new Map(remoteCategories.map((category) => [category.id, category.name.trim().toLocaleLowerCase()]));
  const byId = new Map(localProducts.map((product) => [product.id, product]));
  const byName = new Map(localProducts.map((product) => [`${localNames.get(product.categoryId) ?? ""}\u0000${product.name.trim().toLocaleLowerCase()}`, product]));
  return remoteProducts.map((product) => {
    const match = byId.get(product.id) ?? byName.get(`${remoteNames.get(product.categoryId) ?? ""}\u0000${product.name.trim().toLocaleLowerCase()}`);
    return match?.imageUri ? { ...product, imageUri: match.imageUri } : product;
  });
}

/** Parse an exported or pasted menu and retain only the Firebase menu whitelist. */
export function parseSharedMenuJson(contents: string): FirebaseSharedMenu {
  if (new TextEncoder().encode(contents).byteLength > MAX_SHARED_MENU_JSON_BYTES) {
    throw new Error("菜單 JSON 超過 8 MB。");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(contents);
  } catch {
    throw new Error("內容不是有效 JSON。");
  }

  const root = isRecord(parsed) ? parsed : null;
  const candidate = root && isRecord(root.menu)
    ? root.menu
    : root && isRecord(root.sharedMenu)
      ? root.sharedMenu
      : parsed;
  if (!isValidSharedMenu(candidate)) {
    throw new Error("菜單結構不符合格式；需包含 categories、products、groups，且價格與客製選項欄位正確。");
  }

  const menu = projectMenuOnly(candidate);
  if (menu.categories.length === 0 || menu.products.length === 0) {
    throw new Error("匯入菜單至少需要一個分類與一項商品；空菜單會被系統視為尚未初始化。");
  }

  const categoryIds = new Set<string>();
  for (const category of menu.categories) {
    if (!category.id.trim() || !category.name.trim() || categoryIds.has(category.id)) {
      throw new Error("分類 ID／名稱不得空白，且分類 ID 不可重複。");
    }
    categoryIds.add(category.id);
  }

  const groupIds = new Set<string>();
  for (const group of menu.groups) {
    if (!group.id.trim() || !group.name.trim() || groupIds.has(group.id)) {
      throw new Error("客製群組 ID／名稱不得空白，且群組 ID 不可重複。");
    }
    groupIds.add(group.id);
    const optionIds = new Set<string>();
    for (const option of group.options) {
      if (!option.id.trim() || !option.name.trim() || option.price < 0 || optionIds.has(option.id)) {
        throw new Error(`客製群組「${group.name}」的選項需有唯一 ID、名稱及非負價格。`);
      }
      optionIds.add(option.id);
    }
  }

  const productIds = new Set<string>();
  for (const product of menu.products) {
    if (!product.id.trim() || !product.name.trim() || product.price < 0 || productIds.has(product.id)) {
      throw new Error("商品 ID／名稱不得空白、價格不可為負數，且商品 ID 不可重複。");
    }
    if (!categoryIds.has(product.categoryId)) {
      throw new Error(`商品「${product.name}」指定了不存在的分類。`);
    }
    const linkedGroups = new Set<string>();
    for (const groupId of product.groupIds) {
      if (!groupIds.has(groupId) || linkedGroups.has(groupId)) {
        throw new Error(`商品「${product.name}」含有不存在或重複的客製群組關聯。`);
      }
      linkedGroups.add(groupId);
    }
    productIds.add(product.id);
  }

  return menu;
}
