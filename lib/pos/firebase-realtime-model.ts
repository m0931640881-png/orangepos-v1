import type { Category, ModifierGroup, Product } from "@/lib/pos/types";

export type FirebaseStoreRecord = {
  storeId: string;
  username: string;
  password: string;
  storeName: string;
  isActive: boolean;
  enableScan: boolean;
  online: boolean;
  isOpen: boolean;
  updatedAt?: number;
  lastSeen?: number;
  connections?: Record<string, unknown>;
};
export type FirebaseSharedMenu = {
  categories: Category[];
  products: Product[];
  groups: ModifierGroup[];
  updatedAt?: number;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

export function hasActiveConnections(connections: unknown): boolean {
  return isRecord(connections) && Object.keys(connections).length > 0;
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
    && item.groupIds.every((id) => typeof id === "string") && typeof item.active === "boolean");
  const validGroups = value.groups.every((item) => isRecord(item)
    && typeof item.id === "string" && typeof item.name === "string"
    && typeof item.required === "boolean" && typeof item.multi === "boolean" && Array.isArray(item.options)
    && item.options.every((option) => isRecord(option) && typeof option.id === "string"
      && typeof option.name === "string" && typeof option.price === "number" && Number.isFinite(option.price)));
  return validCategories && validProducts && validGroups
    && (value.updatedAt === undefined || typeof value.updatedAt === "number");
}

export function needsDefaultSharedMenu(value: unknown): boolean {
  return !isValidSharedMenu(value) || value.products.length === 0;
}

export function findStoreByCredentials(stores: Record<string, Record<string, unknown>>, username: string, password: string) {
  const account = username.trim().toLowerCase();
  return Object.entries(stores).find(([, store]) => typeof store.username === "string"
    && store.username.toLowerCase() === account
    && typeof store.password === "string"
    && store.password === password);
}

export function projectMenuOnly(menu: FirebaseSharedMenu): FirebaseSharedMenu {
  return {
    categories: menu.categories.map(({ id, name, color, sort }) => ({ id, name, color, sort })),
    products: menu.products.map(({ id, name, subtitle, price, categoryId, imageUri, groupIds, active }) => ({ id, name, subtitle, price, categoryId, ...(imageUri ? { imageUri } : {}), groupIds, active })),
    groups: menu.groups.map(({ id, name, required, multi, options }) => ({ id, name, required, multi, options: options.map(({ id: optionId, name: optionName, price }) => ({ id: optionId, name: optionName, price })) })),
    ...(menu.updatedAt !== undefined ? { updatedAt: menu.updatedAt } : {}),
  };
}
