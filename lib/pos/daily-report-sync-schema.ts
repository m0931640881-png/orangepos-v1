import { getOrderStatus } from "./orders";
import { orderPayableTotal } from "./order-money";
import { buildHandoverReport } from "./revenue";
import { lineUnitTotal, type Order } from "./types";

export type DailyReportInvoiceRecord = {
  time: string;
  orderNo: string;
  invoiceNo: string;
  amount: number;
  status: "issued" | "void";
};

export type DailyReportSyncPayload = {
  sourceMode: "dual_pos";
  date: string;
  totalAmount: number;
  orderCount: number;
  bySource: Record<string, { orderCount: number; amount: number }>;
  items: Record<string, { qty: number; amount: number }>;
  invoiceSummary: {
    issuedCount: number;
    issuedAmount: number;
    voidCount: number;
    voidAmount: number;
    numberRange: string;
  };
  invoiceRecords: DailyReportInvoiceRecord[];
  updatedAt: number;
};

type TaipeiDateParts = { year: number; month: number; day: number };
type DateTimeParts = TaipeiDateParts & { hour: number; minute: number; second: number };

function dateTimeParts(date: Date, timeZone: string): DateTimeParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    calendar: "gregory",
    numberingSystem: "latn",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour),
    minute: Number(values.minute),
    second: Number(values.second),
  };
}

export function getTaipeiDateKey(date: Date): string {
  const parts = dateTimeParts(date, "Asia/Taipei");
  return `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

/** Taipei is UTC+08:00 year-round; the half-open range is safe across device timezone settings. */
export function getTaipeiDayBounds(date: Date): { start: Date; end: Date } {
  const [year, month, day] = getTaipeiDateKey(date).split("-").map(Number);
  const start = new Date(Date.UTC(year, month - 1, day) - 8 * 60 * 60 * 1000);
  return { start, end: new Date(start.getTime() + 24 * 60 * 60 * 1000) };
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function withinTaipeiDate(value: string | undefined, dateKey: string): DateTimeParts | null {
  if (!value?.trim()) return null;
  const trimmed = value.trim();
  const dateOnly = /^(\d{4}-\d{2}-\d{2})$/u.exec(trimmed);
  if (dateOnly) {
    if (dateOnly[1] !== dateKey) return null;
    return { ...parseDateKey(dateKey), hour: 0, minute: 0, second: 0 };
  }

  // Provider timestamps without an explicit offset are Taiwan-local wall time.
  const isoLike = trimmed.includes("T") ? trimmed : trimmed.replace(" ", "T");
  const zoned = /(?:Z|[+-]\d{2}:?\d{2})$/iu.test(isoLike) ? isoLike : `${isoLike}+08:00`;
  const timestamp = new Date(zoned);
  if (!Number.isFinite(timestamp.getTime()) || getTaipeiDateKey(timestamp) !== dateKey) return null;
  return dateTimeParts(timestamp, "Asia/Taipei");
}

function parseDateKey(value: string): TaipeiDateParts {
  const [year, month, day] = value.split("-").map(Number);
  return { year, month, day };
}

function formatTime(parts: DateTimeParts): string {
  return `${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}:${String(parts.second).padStart(2, "0")}`;
}

function formatInvoiceNumber(value: string): string {
  const number = value.trim().toUpperCase();
  const unseparated = /^([A-Z]{2})-?(\d{8})$/u.exec(number);
  return unseparated ? `${unseparated[1]}-${unseparated[2]}` : number;
}

function sourceName(order: Order): string {
  if (order.sourceType === "remote" || order.remoteOrderId) return "遠端預約";
  if (order.sourceType === "dine_in" || order.mode === "內用") return "內用";
  if (order.sourceType === "takeout" || order.mode === "外帶") return "外帶";
  if (order.mode === "電話") return "電話訂單";
  if (order.source === "qr") return "掃碼點餐";
  return "現場點餐";
}

function currentValidSale(order: Order): boolean {
  // Only fully settled orders count as valid. This excludes open QR orders,
  // reversed/returned orders and any legacy cancellation status.
  return getOrderStatus(order) === "已結帳";
}

function withinDay(value: string, start: Date, end: Date): boolean {
  const time = Date.parse(value);
  return Number.isFinite(time) && time >= start.getTime() && time < end.getTime();
}

export function buildDailyReportSyncPayload(
  orders: Order[],
  reportDate: Date,
  updatedAt = Date.now(),
): DailyReportSyncPayload {
  const date = getTaipeiDateKey(reportDate);
  const { start, end } = getTaipeiDayBounds(reportDate);
  const report = buildHandoverReport(orders, "day", reportDate, [], { start, end });
  const ordersById = new Map(orders.map((order) => [order.id, order]));
  const salesOrderIds = new Set(report.events.filter((event) => event.kind === "銷售").map((event) => event.orderId));
  const validSaleIds = new Set(
    orders.filter((order) => salesOrderIds.has(order.id) && currentValidSale(order)).map((order) => order.id),
  );
  const dailyEvents = report.events.filter((event) => {
    const order = ordersById.get(event.orderId);
    if (!order) return false;
    if (event.kind === "銷售") return validSaleIds.has(event.orderId);
    // If a sale was cancelled/fully returned on its order day, omit both sides.
    // Keep refunds/reversals for older orders as negative revenue on this day.
    if (!validSaleIds.has(event.orderId) && withinDay(order.createdAt, start, end)) return false;
    return true;
  });

  const bySource: DailyReportSyncPayload["bySource"] = {};
  for (const event of dailyEvents) {
    const order = ordersById.get(event.orderId);
    if (!order) continue;
    const key = sourceName(order);
    const total = bySource[key] ?? { orderCount: 0, amount: 0 };
    if (event.kind === "銷售" && validSaleIds.has(event.orderId)) total.orderCount += 1;
    total.amount = roundMoney(total.amount + event.amount);
    bySource[key] = total;
  }

  const items: DailyReportSyncPayload["items"] = {};
  for (const order of orders) {
    if (!validSaleIds.has(order.id)) continue;
    for (const line of order.lines) {
      const returnedQuantity = (order.itemReturns ?? [])
        .filter((returned) => returned.lineId === line.id && withinDay(returned.returnedAt, start, end))
        .reduce((sum, returned) => sum + Math.max(0, returned.quantity), 0);
      const quantity = Math.max(0, line.quantity - returnedQuantity);
      if (quantity <= 0) continue;
      const item = items[line.name] ?? { qty: 0, amount: 0 };
      item.qty += quantity;
      item.amount = roundMoney(item.amount + lineUnitTotal(line) * quantity);
      items[line.name] = item;
    }
  }

  const invoiceRecords: DailyReportInvoiceRecord[] = [];
  const issuedNumbers = new Set<string>();
  let issuedAmount = 0;
  let voidAmount = 0;
  for (const order of orders) {
    const invoice = order.einvoice;
    if (!invoice?.invoiceNumber?.trim()) continue;
    const invoiceNo = formatInvoiceNumber(invoice.invoiceNumber);
    const amount = orderPayableTotal(order);
    const issuedAt = invoice.issueStatus === "issued" ? withinTaipeiDate(invoice.issuedAt, date) : null;
    if (issuedAt) {
      issuedNumbers.add(invoiceNo);
      issuedAmount += amount;
      invoiceRecords.push({ time: formatTime(issuedAt), orderNo: order.number, invoiceNo, amount, status: "issued" });
    }
    const voidedAt = invoice.voidStatus === "voided" ? withinTaipeiDate(invoice.voidedAt, date) : null;
    if (voidedAt) {
      voidAmount += amount;
      invoiceRecords.push({ time: formatTime(voidedAt), orderNo: order.number, invoiceNo, amount, status: "void" });
    }
  }
  invoiceRecords.sort((left, right) => left.time.localeCompare(right.time)
    || left.invoiceNo.localeCompare(right.invoiceNo)
    || left.status.localeCompare(right.status));
  const sortedInvoiceNumbers = [...issuedNumbers].sort((left, right) => left.localeCompare(right, "en"));

  const totalAmount = dailyEvents.reduce((sum, event) => sum + event.amount, 0);
  return {
    sourceMode: "dual_pos",
    date,
    totalAmount: roundMoney(totalAmount),
    orderCount: validSaleIds.size,
    bySource,
    items: Object.fromEntries(Object.entries(items).sort(([left], [right]) => left.localeCompare(right, "zh-Hant"))),
    invoiceSummary: {
      issuedCount: invoiceRecords.filter((record) => record.status === "issued").length,
      issuedAmount: roundMoney(issuedAmount),
      voidCount: invoiceRecords.filter((record) => record.status === "void").length,
      voidAmount: roundMoney(voidAmount),
      numberRange: sortedInvoiceNumbers.length
        ? `${sortedInvoiceNumbers[0]} ~ ${sortedInvoiceNumbers.at(-1)}`
        : "",
    },
    invoiceRecords,
    updatedAt,
  };
}
