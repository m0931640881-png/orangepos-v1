import type { Product } from "./types";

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
