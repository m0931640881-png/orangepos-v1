import type { OrderNoteGroup } from "./types";

export type OrderNoteSelections = Readonly<Record<string, readonly string[]>>;

export function parseOrderNoteLimit(value: string): number | undefined {
  const clean = value.trim();
  if (!clean) return undefined;
  if (!/^\d+$/.test(clean)) throw new Error("限選數量需為非負整數。");
  const limit = Number(clean);
  if (!Number.isSafeInteger(limit)) throw new Error("限選數量超出有效範圍。");
  return limit > 0 ? limit : undefined;
}

export function toggleOrderNoteOption(
  group: OrderNoteGroup,
  currentSelections: OrderNoteSelections,
  optionId: string,
): { selections: string[]; limitReached: boolean } {
  const selected = [...(currentSelections[group.id] ?? [])];
  if (selected.includes(optionId)) {
    return { selections: selected.filter((id) => id !== optionId), limitReached: false };
  }
  if (!group.multi) return { selections: [optionId], limitReached: false };
  const limit = Number.isSafeInteger(group.maxSelect) && (group.maxSelect ?? 0) > 0 ? group.maxSelect! : 0;
  if (limit > 0 && selected.length >= limit) return { selections: selected, limitReached: true };
  return { selections: [...selected, optionId], limitReached: false };
}

export function composeOrderNote(
  groups: readonly OrderNoteGroup[],
  selections: OrderNoteSelections,
  manualText: string,
): string {
  const selectedNames = groups.flatMap((group) => {
    const selected = new Set(selections[group.id] ?? []);
    return group.options.filter((option) => selected.has(option.id)).map((option) => option.name.trim());
  }).filter(Boolean);
  const manual = manualText.trim();
  return [...selectedNames, ...(manual ? [manual] : [])].join("、");
}

export function moveOrderNoteItem<T>(items: readonly T[], fromIndex: number, toIndex: number): T[] {
  const result = [...items];
  if (fromIndex < 0 || fromIndex >= result.length || toIndex < 0 || toIndex >= result.length || fromIndex === toIndex) return result;
  const [item] = result.splice(fromIndex, 1);
  result.splice(toIndex, 0, item);
  return result;
}
