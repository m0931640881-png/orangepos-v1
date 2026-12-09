import type { Choice, ModifierGroup } from "./types";

export type ModifierSelection = Pick<Choice, "groupId" | "optionId" | "quantity">;

export function normalizeModifierMaxSelect(value: unknown): number | undefined {
  const maxSelect = typeof value === "number" ? value : Number(value);
  return Number.isSafeInteger(maxSelect) && maxSelect > 0 ? maxSelect : undefined;
}

export function getModifierSelectedQuantity(
  groupId: string,
  choices: readonly ModifierSelection[],
): number {
  return choices.reduce((total, choice) => {
    if (choice.groupId !== groupId || !Number.isSafeInteger(choice.quantity) || choice.quantity < 1) return total;
    return total + choice.quantity;
  }, 0);
}

/** Single-select choices replace one another, so the cap only blocks additions to multi-select groups. */
export function isModifierOptionLocked(
  group: Pick<ModifierGroup, "id" | "multi" | "maxSelect">,
  choices: readonly ModifierSelection[],
  optionId: string,
): boolean {
  const maxSelect = normalizeModifierMaxSelect(group.maxSelect);
  if (!group.multi || maxSelect === undefined) return false;
  const alreadySelected = choices.some((choice) => choice.groupId === group.id && choice.optionId === optionId);
  return !alreadySelected && getModifierSelectedQuantity(group.id, choices) >= maxSelect;
}

export function isModifierQuantityIncreaseLocked(
  group: Pick<ModifierGroup, "id" | "multi" | "maxSelect">,
  choices: readonly ModifierSelection[],
): boolean {
  const maxSelect = normalizeModifierMaxSelect(group.maxSelect);
  return group.multi && maxSelect !== undefined && getModifierSelectedQuantity(group.id, choices) >= maxSelect;
}
