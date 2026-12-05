import type { Category, ModifierGroup, Product } from "./types";

/** Beverage items expose sweetness/ice choices, never a default spicy-level choice. */
export function getProductModifierGroups(
  product: Product,
  categories: readonly Category[],
  groups: readonly ModifierGroup[],
): ModifierGroup[] {
  const category = categories.find((item) => item.id === product.categoryId);
  const isBeverage = /飲料|飲品|drink|beverage/i.test(
    `${category?.name ?? ""} ${product.categoryId}`,
  );

  return groups.filter(
    (group) =>
      product.groupIds.includes(group.id) &&
      !(isBeverage && /辣/.test(group.name)),
  );
}
