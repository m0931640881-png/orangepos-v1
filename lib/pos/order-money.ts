import type { Order } from "./types";

export function orderDiscountAmount(order: Pick<Order, "discountAmount">): number {
  const value = order.discountAmount ?? 0;
  return Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
}

/** `subtotal` remains the pre-discount amount for legacy compatibility. */
export function orderPayableTotal(order: Pick<Order, "subtotal" | "discountAmount">): number {
  return Math.max(0, Math.round(order.subtotal) - orderDiscountAmount(order));
}

export function calculateDiscountAmount(subtotal: number, discount: { kind: "percent"; rate: number } | { kind: "amount"; amount: number }): number {
  const gross = Number.isFinite(subtotal) ? Math.max(0, Math.round(subtotal)) : 0;
  const requested = discount.kind === "percent"
    ? Math.round(gross * Math.max(0, Math.min(1, discount.rate)))
    : Number.isFinite(discount.amount) ? Math.round(discount.amount) : 0;
  return Math.min(gross, Math.max(0, requested));
}

export function hasCashPayment(payments: readonly { method: string; amount: number }[]): boolean {
  return payments.some((payment) => payment.amount > 0 && /現金|cash/i.test(payment.method));
}
