import type { Category, Product } from "./types";
import { UNASSIGNED_PRODUCT_CATEGORY_ID } from "./modifier-products";

export type MoveDirection = "up" | "down";

export function moveId<T extends string>(items: readonly T[], id: T, direction: MoveDirection): T[] {
  const index = items.indexOf(id);
  const target = index + (direction === "up" ? -1 : 1);
  if (index < 0 || target < 0 || target >= items.length) return [...items];
  const reordered = [...items];
  [reordered[index], reordered[target]] = [reordered[target]!, reordered[index]!];
  return reordered;
}

export function assignKitchenPrinters(
  products: readonly Product[],
  selectedProductIds: readonly string[],
  printerIds: readonly string[],
): Product[] {
  const selected = new Set(selectedProductIds);
  const uniquePrinterIds = [...new Set(printerIds)];
  return products.map((product) => selected.has(product.id)
    ? { ...product, kitchenPrinterIds: [...new Set([...(product.kitchenPrinterIds ?? []), ...uniquePrinterIds])] }
    : product);
}

export function clearKitchenPrinters(products: readonly Product[], selectedProductIds: readonly string[]): Product[] {
  const selected = new Set(selectedProductIds);
  return products.map((product) => selected.has(product.id) ? { ...product, kitchenPrinterIds: [] } : product);
}

export function reorderCatalog(
  categories: readonly Category[],
  products: readonly Product[],
  categoryIds: readonly string[],
  productIds: readonly string[],
): { categories: Category[]; products: Product[] } {
  const categoryOrder = new Map(categoryIds.map((id, index) => [id, index]));
  const productOrder = new Map(productIds.map((id, index) => [id, index]));
  const knownCategoryIds = new Set(categories.map((category) => category.id));
  const originalCategoryOrder = new Map(categories.map((category, index) => [category.id, index]));
  const originalProductOrder = new Map(products.map((product, index) => [product.id, index]));

  const orderedCategories = [...categories].sort((left, right) =>
    (categoryOrder.get(left.id) ?? Number.MAX_SAFE_INTEGER) - (categoryOrder.get(right.id) ?? Number.MAX_SAFE_INTEGER)
    || (originalCategoryOrder.get(left.id) ?? 0) - (originalCategoryOrder.get(right.id) ?? 0))
    .map((category, index) => ({ ...category, sort: index }));

  const productCategoryOrder = (product: Product) => knownCategoryIds.has(product.categoryId)
    ? product.categoryId
    : UNASSIGNED_PRODUCT_CATEGORY_ID;
  const orderedProducts = [...products].sort((left, right) => {
    const groupDifference = (categoryOrder.get(productCategoryOrder(left)) ?? Number.MAX_SAFE_INTEGER)
      - (categoryOrder.get(productCategoryOrder(right)) ?? Number.MAX_SAFE_INTEGER);
    if (groupDifference !== 0) return groupDifference;
    const itemDifference = (productOrder.get(left.id) ?? Number.MAX_SAFE_INTEGER)
      - (productOrder.get(right.id) ?? Number.MAX_SAFE_INTEGER);
    return itemDifference || (originalProductOrder.get(left.id) ?? 0) - (originalProductOrder.get(right.id) ?? 0);
  });

  return { categories: orderedCategories, products: orderedProducts };
}

export function upsertCategory(categories: readonly Category[], category: Category): Category[] {
  const index = categories.findIndex((item) => item.id === category.id);
  if (index < 0) return [...categories, category];
  return categories.map((item, itemIndex) => itemIndex === index ? category : item);
}

export function upsertProduct(products: readonly Product[], product: Product): Product[] {
  const index = products.findIndex((item) => item.id === product.id);
  if (index < 0) return [...products, product];
  return products.map((item, itemIndex) => itemIndex === index ? product : item);
}
