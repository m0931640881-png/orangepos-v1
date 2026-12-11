import { orderPayableTotal } from "./order-money";
import type { Order } from "./types";
import { encodeCsv } from "./usb-csv";

export const SALES_REPORT_HEADERS = [
  "結帳時間",
  "單據編號",
  "訂單類型",
  "桌號",
  "餐點內容摘要",
  "付款方式",
  "總金額",
  "電子發票號碼",
  "發票狀態",
] as const;

function displayTime(value: string): string {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString("zh-TW", { hour12: false }) : value;
}

function checkoutTime(order: Order): string {
  return [...(order.statusHistory ?? [])].reverse().find((event) => event.status === "已結帳")?.changedAt ?? order.createdAt;
}

function displayPaymentMethods(order: Order): string {
  const labels: Record<string, string> = {
    cash: "現金",
    "bank-transfer": "銀行轉帳",
    "line-pay": "LINE Pay",
    "credit-card": "信用卡",
  };
  return [...new Set(order.payments.map((payment) => labels[payment.method] ?? payment.method).filter(Boolean))].join("、");
}

function displayItems(order: Order): string {
  return order.lines.map((line) => {
    const gift = line.gifted ? "[贈]" : "";
    const choices = line.choices.map((choice) => `${choice.optionName}${choice.quantity > 1 ? ` ×${choice.quantity}` : ""}`).join("、");
    return `${gift}${line.name} × ${line.quantity}${choices ? `（${choices}）` : ""}`;
  }).join("；");
}

function invoiceStatus(order: Order): string {
  if (!order.einvoice) return "未開立";
  if (order.einvoice.voidStatus === "voided") return "已作廢";
  if (order.einvoice.voidStatus === "voiding") return "作廢處理中";
  if (order.einvoice.voidStatus === "rejected") return "作廢失敗";
  switch (order.einvoice.issueStatus) {
    case "issued": return "已開立";
    case "issuing": return "開立中";
    case "rejected": return "開立失敗";
    default: return "狀態未知";
  }
}

function isSalesDocument(order: Order): boolean {
  return order.status === undefined || order.status === "已結帳" || order.status === "已反結帳" || order.status === "已退貨";
}

export function createSalesReportCsv(orders: readonly Order[]): string {
  const rows: (string | number)[][] = [ [...SALES_REPORT_HEADERS] ];
  for (const order of orders) {
    if (!isSalesDocument(order)) continue;
    const isReversal = order.status === "已反結帳" || order.status === "已退貨";
    const total = orderPayableTotal(order) * (isReversal ? -1 : 1);
    rows.push([
      displayTime(checkoutTime(order)),
      order.number,
      order.mode,
      order.tableName ?? "",
      displayItems(order),
      displayPaymentMethods(order),
      total,
      order.einvoice?.invoiceNumber ?? "",
      invoiceStatus(order),
    ]);
  }
  return encodeCsv(rows);
}

export function createSalesReportFileName(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `OrangePOS_營業報表明細_${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}.csv`;
}
