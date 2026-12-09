export type ModifierOptionColumns = 2 | 3 | 5;

/**
 * Compact labels use five columns. Longer labels get wider cards so they remain readable:
 * six to eight code points use three columns; nine or more use two.
 */
export function getModifierOptionColumns(labels: readonly string[]): ModifierOptionColumns {
  const longestLabel = labels.reduce((longest, label) => Math.max(longest, Array.from(label.trim()).length), 0);
  if (longestLabel >= 9) return 2;
  if (longestLabel > 5) return 3;
  return 5;
}
