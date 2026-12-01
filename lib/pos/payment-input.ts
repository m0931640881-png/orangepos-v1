export type CashKeypadInput = { value: string; manual: boolean };

/** Apply a calculator key without relying on React state captured by an event-handler closure. */
export function applyCashKeypadInput(currentValue: string, isManual: boolean, key: string, replaceOnNextDigit = false): CashKeypadInput {
  if (key === "清除") return { value: "", manual: true };
  const base = isManual ? currentValue : "";
  if (key === "⌫") return { value: base.slice(0, -1), manual: true };
  if (!/^\d$/.test(key)) return { value: base, manual: true };
  return { value: ((replaceOnNextDigit ? "" : base) + key).slice(0, 9), manual: true };
}
