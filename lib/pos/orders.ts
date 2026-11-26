import type { Order, OrderItemReturnEvent, OrderStatus, OrderStatusEvent } from "./types";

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

export function isOpenQrOrder(order: Order): boolean {
  if (order.source !== "qr") return false;
  const status = getOrderStatus(order);
  return status === "待接單" || status === "已接單";
}

export function getOpenQrOrders(orders: Order[]): Order[] {
  return orders.filter(isOpenQrOrder);
}

export function transitionSettledOrder(order: Order, changedAt = new Date().toISOString()): Order {
  const currentStatus = getOrderStatus(order);
  if (currentStatus !== "已結帳") {
    throw new Error("只有已結帳的單據可以反結帳。");
  }

  const history: OrderStatusEvent[] = order.statusHistory?.length
    ? [...order.statusHistory]
    : [{ status: currentStatus, changedAt: order.createdAt }];

  return {
    ...order,
    status: "已反結帳",
    statusHistory: [...history, { status: "已反結帳", changedAt }],
  };
}

export function returnedQuantity(order: Order, lineId: string): number {
  return (order.itemReturns ?? [])
    .filter((event) => event.lineId === lineId)
    .reduce((sum, event) => sum + event.quantity, 0);
}

export function remainingReturnQuantity(order: Order, lineId: string): number {
  const line = order.lines.find((item) => item.id === lineId);
  return line ? Math.max(0, line.quantity - returnedQuantity(order, lineId)) : 0;
}

export function returnOrderLine(
  order: Order,
  lineId: string,
  changedAt = new Date().toISOString(),
): Order {
  if (getOrderStatus(order) !== "已結帳") {
    throw new Error("只有已結帳的單據可以辦理品項退貨。");
  }
  const line = order.lines.find((item) => item.id === lineId);
  if (!line) throw new Error("找不到要退貨的商品品項。");
  const quantity = remainingReturnQuantity(order, lineId);
  if (quantity <= 0) throw new Error("此品項已全數退回。");

  const event: OrderItemReturnEvent = { lineId, quantity, returnedAt: changedAt };
  const itemReturns = [...(order.itemReturns ?? []), event];
  const fullyReturned = order.lines.length > 0 && order.lines.every(
    (item) => item.quantity <= returnedQuantity({ ...order, itemReturns }, item.id),
  );
  if (!fullyReturned) return { ...order, itemReturns };

  const history: OrderStatusEvent[] = order.statusHistory?.length
    ? [...order.statusHistory]
    : [{ status: "已結帳", changedAt: order.createdAt }];
  return {
    ...order,
    itemReturns,
    status: "已退貨",
    statusHistory: [...history, { status: "已退貨", changedAt }],
  };
}
