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

export function hasRequiredModifierGroup(groups: readonly ModifierGroup[]): boolean {
  return groups.some((group) => group.required && group.options.length > 0);
}

export function getMissingRequiredModifierGroup(
  groups: readonly ModifierGroup[],
  choices: readonly { groupId: string }[],
): ModifierGroup | undefined {
  return groups.find(
    (group) =>
      group.required &&
      group.options.length > 0 &&
      !choices.some((choice) => choice.groupId === group.id),
  );
}
