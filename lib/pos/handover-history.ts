import type { Category, HandoverProductSale, HandoverRecord, Order, Product } from "./types";
import { lineUnitTotal } from "./types";

export const HANDOVER_HISTORY_DAYS = 30;

export function localDateKey(value: string | Date): string | null {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function getRecentHandoverDateKeys(now = new Date(), days = HANDOVER_HISTORY_DAYS): string[] {
  const count = Math.max(1, Math.trunc(days));
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(today);
    date.setDate(today.getDate() - index);
    return localDateKey(date)!;
  });
}

export function pruneRecentHandoverRecords(
  records: readonly HandoverRecord[],
  now = new Date(),
  days = HANDOVER_HISTORY_DAYS,
): HandoverRecord[] {
  const count = Math.max(1, Math.trunc(days));
  const cutoff = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  cutoff.setDate(cutoff.getDate() - (count - 1));
  const end = now.getTime();
  return records
    .filter((record) => {
      const timestamp = Date.parse(record.recordedAt);
      return Number.isFinite(timestamp) && timestamp >= cutoff.getTime() && timestamp <= end;
    })
    .sort((left, right) => Date.parse(left.recordedAt) - Date.parse(right.recordedAt));
}

export function buildHandoverProductSales(
  orders: readonly Order[],
  salesOrderIds: ReadonlySet<string>,
  categories: readonly Category[],
  products: readonly Product[],
  options: {
    excludedOrderIds?: ReadonlySet<string>;
    returnedQuantitiesByLine?: ReadonlyMap<string, number>;
  } = {},
): HandoverProductSale[] {
  const categoryById = new Map(categories.map((category, index) => [category.id, { category, fallbackSort: index }]));
  const productById = new Map(products.map((product) => [product.id, product]));
  const totals = new Map<string, HandoverProductSale>();

  for (const order of orders) {
    if (!salesOrderIds.has(order.id) || options.excludedOrderIds?.has(order.id)) continue;
    for (const line of order.lines) {
      const returnedQuantity = options.returnedQuantitiesByLine?.get(JSON.stringify([order.id, line.id])) ?? 0;
      const quantity = Math.max(0, line.quantity - returnedQuantity);
      if (quantity <= 0) continue;
      const product = productById.get(line.productId);
      const categoryEntry = product ? categoryById.get(product.categoryId) : undefined;
      const category = categoryEntry?.category;
      const gifted = line.gifted === true;
      const productName = line.name.replace(/^\[贈\]\s*/u, "").trim() || line.name;
      const key = JSON.stringify([line.productId, productName, category?.id ?? "", gifted]);
      const prior = totals.get(key);
      const totalAmount = Math.round(lineUnitTotal(line) * quantity);
      totals.set(key, {
        productId: line.productId,
        productName,
        quantity: (prior?.quantity ?? 0) + quantity,
        totalAmount: Math.round((prior?.totalAmount ?? 0) + totalAmount),
        ...(category ? {
          categoryId: category.id,
          categoryName: category.name,
          categorySort: Number.isFinite(category.sort) ? category.sort : categoryEntry!.fallbackSort,
        } : {}),
        ...(gifted ? { gifted: true } : {}),
      });
    }
  }

  return [...totals.values()].sort((left, right) => {
    const leftSort = left.categoryId ? left.categorySort ?? Number.MAX_SAFE_INTEGER : Number.MAX_SAFE_INTEGER;
    const rightSort = right.categoryId ? right.categorySort ?? Number.MAX_SAFE_INTEGER : Number.MAX_SAFE_INTEGER;
    return leftSort - rightSort || (left.categoryName ?? "").localeCompare(right.categoryName ?? "", "zh-TW") || left.productName.localeCompare(right.productName, "zh-TW") || Number(Boolean(left.gifted)) - Number(Boolean(right.gifted));
  });
}
