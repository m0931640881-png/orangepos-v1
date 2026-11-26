import type { Order } from "./types";
import { isOpenQrOrder } from "./orders";

export const MAX_SALES_DOCUMENT_QUERY_MONTHS = 3;

export function localDateStart(value: Date): Date {
  return new Date(value.getFullYear(), value.getMonth(), value.getDate());
}

export function addCalendarMonthsClamped(value: Date, months: number): Date {
  const target = new Date(value.getFullYear(), value.getMonth() + months, 1);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  return new Date(target.getFullYear(), target.getMonth(), Math.min(value.getDate(), lastDay));
}

export function getMaximumSalesDocumentEndDate(startDate: Date): Date {
  const maximum = addCalendarMonthsClamped(localDateStart(startDate), MAX_SALES_DOCUMENT_QUERY_MONTHS);
  maximum.setDate(maximum.getDate() - 1);
  return maximum;
}

export function getDefaultSalesDocumentDateRange(now = new Date()): { startDate: Date; endDate: Date } {
  const endDate = localDateStart(now);
  const startDate = new Date(endDate.getFullYear(), endDate.getMonth() - MAX_SALES_DOCUMENT_QUERY_MONTHS + 1, 1);
  return { startDate, endDate };
}

export function getSalesDocumentOrders(orders: Order[]): Order[] {
  return orders.filter((order) => !isOpenQrOrder(order));
}

export function filterSalesDocumentsByDateRange(orders: Order[], startDate: Date, endDate: Date): Order[] {
  const start = localDateStart(startDate).getTime();
  const endExclusive = localDateStart(endDate);
  endExclusive.setDate(endExclusive.getDate() + 1);
  if (endExclusive.getTime() <= start) return [];
  return orders.filter((order) => {
    const createdAt = Date.parse(order.createdAt);
    return Number.isFinite(createdAt) && createdAt >= start && createdAt < endExclusive.getTime();
  });
}
