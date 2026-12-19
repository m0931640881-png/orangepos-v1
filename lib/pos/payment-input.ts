export type CashKeypadInput = { value: string; manual: boolean };

/** Add one fixed cash shortcut to the currently displayed received amount. */
export function applyCashShortcutAmount(currentValue: string, amount: number): string {
  const current = Number(currentValue);
  const safeCurrent = Number.isFinite(current) && current > 0 ? Math.trunc(current) : 0;
  const safeAmount = Number.isFinite(amount) && amount > 0 ? Math.trunc(amount) : 0;
  return String(safeCurrent + safeAmount);
}

/** Apply a calculator key without relying on React state captured by an event-handler closure. */
export function applyCashKeypadInput(currentValue: string, isManual: boolean, key: string, replaceOnNextDigit = false): CashKeypadInput {
  if (key === "清除") return { value: "", manual: true };
  const base = isManual ? currentValue : "";
  if (key === "⌫") return { value: base.slice(0, -1), manual: true };
  if (!/^\d$/.test(key)) return { value: base, manual: true };
  return { value: ((replaceOnNextDigit ? "" : base) + key).slice(0, 9), manual: true };
}
