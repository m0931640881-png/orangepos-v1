import type { Order } from "./types";

export type HandoverPaymentTotal = { name: string; count: number; amount: number };

/**
 * Summarize settled order payments using the order's net amount (received - change).
 * Any change is deducted from cash first; malformed/legacy payment splits are
 * reconciled to the order net while retaining their payment-method attribution.
 */
export function summarizeHandoverPayments(
  orders: readonly Pick<Order, "id" | "payments" | "received" | "change">[],
  netAmountsByOrderId?: ReadonlyMap<string, number>,
): HandoverPaymentTotal[] {
  const totals = new Map<string, HandoverPaymentTotal>();

  for (const order of orders) {
    const reportedNetAmount = netAmountsByOrderId?.get(order.id);
    if (netAmountsByOrderId && (!Number.isFinite(reportedNetAmount) || reportedNetAmount! <= 0)) continue;
    const entries = (order.payments ?? [])
      .map((payment) => ({
        name: payment.method.trim() || "其他",
        amount: Number.isFinite(payment.amount) ? Math.max(0, Math.round(payment.amount)) : 0,
      }))
      .filter((payment) => payment.amount > 0);
    const orderNet = netAmountsByOrderId
      ? Math.max(0, Math.round(reportedNetAmount!))
      : Number.isFinite(order.received) && Number.isFinite(order.change)
        ? Math.max(0, Math.round(order.received - order.change))
      : entries.reduce((sum, payment) => sum + payment.amount, 0);

    if (entries.length === 0) {
      if (orderNet > 0) {
        const prior = totals.get("其他") ?? { name: "其他", count: 0, amount: 0 };
        totals.set("其他", { ...prior, count: prior.count + 1, amount: prior.amount + orderNet });
      }
      continue;
    }

    const paidTotal = entries.reduce((sum, payment) => sum + payment.amount, 0);
    let difference = paidTotal - orderNet;
    if (difference > 0) {
      const cashFirst = [
        ...entries.map((payment, index) => ({ payment, index })).filter(({ payment }) => payment.name.includes("現金")),
        ...entries.map((payment, index) => ({ payment, index })).filter(({ payment }) => !payment.name.includes("現金")),
      ];
      for (const { payment } of cashFirst) {
        if (difference <= 0) break;
        const deduction = Math.min(payment.amount, difference);
        payment.amount -= deduction;
        difference -= deduction;
      }
    } else if (difference < 0) {
      const cashEntry = entries.find((payment) => payment.name.includes("現金"));
      (cashEntry ?? entries[0]!).amount += -difference;
    }

    for (const payment of entries) {
      if (payment.amount <= 0) continue;
      const prior = totals.get(payment.name) ?? { name: payment.name, count: 0, amount: 0 };
      totals.set(payment.name, {
        ...prior,
        count: prior.count + 1,
        amount: prior.amount + payment.amount,
      });
    }
  }

  return [...totals.values()];
}
