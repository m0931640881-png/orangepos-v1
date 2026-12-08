import { getOrderStatus } from "./orders";
import { orderDiscountAmount, orderPayableTotal } from "./order-money";
import { lineUnitTotal, type HandoverPeriod, type HandoverProductSale, type HandoverRecord, type Order, type OrderSource } from "./types";

export type RevenuePeriod = HandoverPeriod;
export type RevenueEventKind = "銷售" | "反結帳" | "品項退貨";

export type RevenueEvent = {
  occurredAt: string;
  kind: RevenueEventKind;
  orderId: string;
  orderNumber: string;
  source: OrderSource;
  description: string;
  quantity: number;
  /** Sales are positive; reversal and return adjustments are negative. */
  amount: number;
  discountAmount?: number;
};

export type HandoverReport = {
  period: RevenuePeriod;
  periodLabel: string;
  startAt: string;
  endAt: string;
  qrSalesAmount: number;
  posSalesAmount: number;
  salesAmount: number;
  discountTotal: number;
  settledOrderCount: number;
  productQuantity: number;
  reversalAmount: number;
  reversalCount: number;
  itemReturnAmount: number;
  netRevenue: number;
  handoverCount: number;
  handoverRecords: HandoverRecord[];
  events: RevenueEvent[];
  productSales: HandoverProductSale[];
  shiftQrSalesAmount?: number;
  shiftPosSalesAmount?: number;
  shiftSalesAmount?: number;
  shiftNetRevenue?: number;
  shiftProductSales?: HandoverProductSale[];
};

export function getRevenuePeriodBounds(anchor: Date, period: RevenuePeriod): { start: Date; end: Date } {
  const start = new Date(anchor);
  if (period === "day") {
    start.setHours(0, 0, 0, 0);
  } else if (period === "month") {
    start.setDate(1);
    start.setHours(0, 0, 0, 0);
  } else {
    start.setMonth(0, 1);
    start.setHours(0, 0, 0, 0);
  }
  const end = new Date(start);
  if (period === "day") end.setDate(end.getDate() + 1);
  else if (period === "month") end.setMonth(end.getMonth() + 1);
  else end.setFullYear(end.getFullYear() + 1);
  return { start, end };
}

export function formatRevenuePeriodLabel(anchor: Date, period: RevenuePeriod): string {
  const year = anchor.getFullYear();
  const month = String(anchor.getMonth() + 1).padStart(2, "0");
  if (period === "year") return `${year} 年`;
  if (period === "month") return `${year} 年 ${month} 月`;
  return `${year} 年 ${month} 月 ${String(anchor.getDate()).padStart(2, "0")} 日`;
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function dateMs(value: string): number | null {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function isWithin(value: string, startMs: number, endMs: number): boolean {
  const timestamp = dateMs(value);
  return timestamp !== null && timestamp >= startMs && timestamp < endMs;
}

function orderSource(order: Order): OrderSource {
  return order.source === "qr" ? "qr" : "pos";
}

function isSettled(order: Order): boolean {
  const status = getOrderStatus(order);
  return status === "已結帳" || status === "已反結帳" || status === "已退貨" ||
    (order.statusHistory ?? []).some((event) => event.status === "已結帳");
}

type ReturnRecord = { occurredAt: string; quantity: number; amount: number; description: string };

function orderReturnRecords(order: Order): ReturnRecord[] {
  const returns = order.itemReturns ?? [];
  if (returns.length) {
    return returns.flatMap((event) => {
      const line = order.lines.find((candidate) => candidate.id === event.lineId);
      if (!line || !Number.isFinite(event.quantity) || event.quantity <= 0) return [];
      return [{
        occurredAt: event.returnedAt,
        quantity: event.quantity,
        amount: roundMoney(lineUnitTotal(line) * event.quantity * (order.subtotal > 0 ? orderPayableTotal(order) / order.subtotal : 1)),
        description: `${line.name} × ${event.quantity}`,
      }];
    });
  }
  if (getOrderStatus(order) !== "已退貨") return [];
  const returnedAt = order.statusHistory?.find((event) => event.status === "已退貨")?.changedAt ?? order.createdAt;
  const quantity = order.lines.reduce((sum, line) => sum + line.quantity, 0);
  return [{
    occurredAt: returnedAt,
    quantity,
    amount: roundMoney(orderPayableTotal(order)),
    description: "全單退貨（舊版單據無品項退貨歷程）",
  }];
}

function orderReversalRecords(order: Order): { occurredAt: string }[] {
  const recorded = (order.statusHistory ?? [])
    .filter((event) => event.status === "已反結帳")
    .map((event) => ({ occurredAt: event.changedAt }));
  if (recorded.length) return recorded;
  return getOrderStatus(order) === "已反結帳" ? [{ occurredAt: order.createdAt }] : [];
}

function orderDescription(order: Order): string {
  return order.lines.map((line) => `${line.name} × ${line.quantity}`).join("、") || "（無商品明細）";
}

export function buildHandoverReport(
  orders: Order[],
  period: RevenuePeriod,
  anchor: Date,
  handoverRecords: HandoverRecord[] = [],
  boundsOverride?: { start: Date; end: Date },
): HandoverReport {
  const calendarBounds = getRevenuePeriodBounds(anchor, period);
  const start = boundsOverride?.start ?? calendarBounds.start;
  const end = boundsOverride?.end ?? calendarBounds.end;
  const startMs = start.getTime();
  const endMs = end.getTime();
  const events: RevenueEvent[] = [];
  const periodHandovers = handoverRecords
    .filter((record) => isWithin(record.recordedAt, startMs, endMs))
    .sort((left, right) => (dateMs(left.recordedAt) ?? 0) - (dateMs(right.recordedAt) ?? 0));

  for (const order of orders) {
    if (isSettled(order) && isWithin(order.createdAt, startMs, endMs)) {
      events.push({
        occurredAt: order.createdAt,
        kind: "銷售",
        orderId: order.id,
        orderNumber: order.number,
        source: orderSource(order),
        description: orderDescription(order),
        quantity: order.lines.reduce((sum, line) => sum + line.quantity, 0),
        amount: roundMoney(orderPayableTotal(order)),
        discountAmount: orderDiscountAmount(order),
      });
    }

    const returnRecords = orderReturnRecords(order);
    for (const record of returnRecords) {
      if (isWithin(record.occurredAt, startMs, endMs)) {
        events.push({
          occurredAt: record.occurredAt,
          kind: "品項退貨",
          orderId: order.id,
          orderNumber: order.number,
          source: orderSource(order),
          description: record.description,
          quantity: record.quantity,
          amount: -record.amount,
        });
      }
    }

    for (const reversal of orderReversalRecords(order)) {
      const reversedAtMs = dateMs(reversal.occurredAt);
      if (reversedAtMs === null || reversedAtMs < startMs || reversedAtMs >= endMs) continue;
      const priorReturns = returnRecords
        .filter((record) => {
          const returnedAtMs = dateMs(record.occurredAt);
          return returnedAtMs !== null && returnedAtMs <= reversedAtMs;
        })
        .reduce((sum, record) => sum + record.amount, 0);
      const reversalAmount = roundMoney(Math.max(0, orderPayableTotal(order) - priorReturns));
      events.push({
        occurredAt: reversal.occurredAt,
        kind: "反結帳",
        orderId: order.id,
        orderNumber: order.number,
        source: orderSource(order),
        description: orderDescription(order),
        quantity: 0,
        amount: -reversalAmount,
      });
    }
  }

  events.sort((left, right) => (dateMs(left.occurredAt) ?? 0) - (dateMs(right.occurredAt) ?? 0));
  const salesEvents = events.filter((event) => event.kind === "銷售");
  const qrSalesAmount = roundMoney(salesEvents.filter((event) => event.source === "qr").reduce((sum, event) => sum + event.amount, 0));
  const posSalesAmount = roundMoney(salesEvents.filter((event) => event.source === "pos").reduce((sum, event) => sum + event.amount, 0));
  const salesAmount = roundMoney(qrSalesAmount + posSalesAmount);
  const discountTotal = roundMoney(salesEvents.reduce((sum, event) => sum + (event.discountAmount ?? 0), 0));
  const settledOrderCount = salesEvents.length;
  const productQuantity = salesEvents.reduce((sum, event) => sum + event.quantity, 0);
  const productTotals = new Map<string, HandoverProductSale>();
  for (const order of orders) {
    if (!isSettled(order) || !isWithin(order.createdAt, startMs, endMs)) continue;
    for (const line of order.lines) {
      const key = JSON.stringify([line.productId, line.name]);
      const amount = roundMoney(lineUnitTotal(line) * line.quantity);
      const existing = productTotals.get(key);
      productTotals.set(key, {
        productId: line.productId,
        productName: line.name,
        quantity: (existing?.quantity ?? 0) + line.quantity,
        totalAmount: roundMoney((existing?.totalAmount ?? 0) + amount),
      });
    }
  }
  const productSales = [...productTotals.values()].sort((left, right) => left.productName.localeCompare(right.productName));
  const reversalEvents = events.filter((event) => event.kind === "反結帳");
  const returnEvents = events.filter((event) => event.kind === "品項退貨");
  const reversalAmount = -reversalEvents.reduce((sum, event) => sum + event.amount, 0);
  const itemReturnAmount = -returnEvents.reduce((sum, event) => sum + event.amount, 0);

  return {
    period,
    periodLabel: formatRevenuePeriodLabel(anchor, period),
    startAt: start.toISOString(),
    endAt: end.toISOString(),
    qrSalesAmount,
    posSalesAmount,
    salesAmount: roundMoney(salesAmount),
    discountTotal,
    settledOrderCount,
    productQuantity,
    reversalAmount: roundMoney(reversalAmount),
    reversalCount: reversalEvents.length,
    itemReturnAmount: roundMoney(itemReturnAmount),
    netRevenue: roundMoney(salesAmount - reversalAmount - itemReturnAmount),
    handoverCount: periodHandovers.length,
    handoverRecords: periodHandovers,
    events,
    productSales,
  };
}

export function buildCurrentShiftReport(orders: Order[], now: Date, handoverRecords: HandoverRecord[] = []): HandoverReport {
  const dayBounds = getRevenuePeriodBounds(now, "day");
  const lastHandoverAt = handoverRecords.reduce<Date | null>((latest, record) => {
    const timestamp = Date.parse(record.recordedAt);
    if (!Number.isFinite(timestamp) || timestamp < dayBounds.start.getTime() || timestamp > now.getTime()) return latest;
    return !latest || timestamp > latest.getTime() ? new Date(timestamp) : latest;
  }, null);
  return buildHandoverReport(orders, "day", now, handoverRecords, {
    start: lastHandoverAt ?? dayBounds.start,
    end: now,
  });
}
