import type { Product } from "./types";

export const UNASSIGNED_PRODUCT_CATEGORY_ID = "__uncategorized__";

export function filterModifierProductsByCategory(
  products: Product[],
  categoryId: string,
  categoryIds: string[],
): Product[] {
  if (!categoryId) return [];

  if (categoryId === UNASSIGNED_PRODUCT_CATEGORY_ID) {
    const knownCategoryIds = new Set(categoryIds);
    return products.filter((product) => !knownCategoryIds.has(product.categoryId));
  }

  return products.filter((product) => product.categoryId === categoryId);
}

export function toggleModifierCategorySelection(
  selectedProductIds: string[],
  categoryProducts: Product[],
): string[] {
  const categoryProductIds = new Set(categoryProducts.map((product) => product.id));
  const allSelected = categoryProducts.length > 0
    && categoryProducts.every((product) => selectedProductIds.includes(product.id));

  if (allSelected) return selectedProductIds.filter((id) => !categoryProductIds.has(id));

  const selectedIds = new Set(selectedProductIds);
  return [
    ...selectedProductIds,
    ...categoryProducts.filter((product) => !selectedIds.has(product.id)).map((product) => product.id),
  ];
}

export function syncModifierGroupProducts(
  products: Product[],
  groupId: string,
  selectedProductIds: string[],
): Product[] {
  const selectedIds = new Set(selectedProductIds);

  return products.map((product) => {
    const groupIds = product.groupIds ?? [];
    const currentlyLinked = groupIds.includes(groupId);
    const shouldBeLinked = selectedIds.has(product.id);

    if (currentlyLinked === shouldBeLinked) return product;

    return {
      ...product,
      groupIds: shouldBeLinked
        ? [...groupIds, groupId]
        : groupIds.filter((id) => id !== groupId),
    };
  });
}
