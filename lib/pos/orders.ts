import type { Order, OrderStatus, OrderStatusEvent } from "./types";

export const ORDER_FILTERS: readonly ("全部" | OrderStatus)[] = [
  "全部",
  "待接單",
  "已接單",
  "已結帳",
  "已反結帳",
  "已退貨",
];

export function getOrderStatus(order: Pick<Order, "status" | "statusHistory">): OrderStatus {
  return order.status ?? order.statusHistory?.at(-1)?.status ?? "已結帳";
}

export function transitionSettledOrder(
  order: Order,
  nextStatus: "已反結帳" | "已退貨",
  changedAt = new Date().toISOString(),
): Order {
  const currentStatus = getOrderStatus(order);
  if (currentStatus !== "已結帳") {
    throw new Error("只有已結帳的單據可以反結帳或整筆退貨。");
  }

  const history: OrderStatusEvent[] = order.statusHistory?.length
    ? [...order.statusHistory]
    : [{ status: currentStatus, changedAt: order.createdAt }];

  return {
    ...order,
    status: nextStatus,
    statusHistory: [...history, { status: nextStatus, changedAt }],
  };
}
