import { lineTotal } from "./types";

export type PeerPaymentMethod = "cash" | "bank-transfer" | "line-pay";
export type PeerPaymentStatus = "awaiting-collection" | "awaiting-verification" | "paid";
export type PeerOrderStatus = "待接單" | "已接單" | "已結帳" | "已反結帳" | "已退貨";

export type PeerOrderChoice = {
  groupId: string;
  groupName: string;
  optionId: string;
  optionName: string;
  unitPrice: number;
  quantity: number;
};

export type PeerOrderLine = {
  id: string;
  productId: string;
  name: string;
  unitPrice: number;
  quantity: number;
  choices: PeerOrderChoice[];
};

/** Minimal structural shape needed by the report; does not depend on the evolving persisted Order type. */
export type PeerOrder = {
  id: string;
  number: string;
  createdAt: string;
  mode: string;
  tableName?: string;
  phoneNumber?: string;
  pickupNumber?: string;
  customerName?: string;
  pickupTime?: string;
  status: PeerOrderStatus;
  source?: "qr" | "pos";
  p2pPayment?: {
    method: PeerPaymentMethod;
    status: PeerPaymentStatus;
    transferLastFive?: string;
    linePayNote?: string;
  };
  lines: PeerOrderLine[];
  subtotal: number;
  note: string;
};

export type PeerDailyPendingSummary = {
  orderCount: number;
  totalAmount: number;
};

export type PeerDailyReport = {
  date: string;
  paidOrderCount: number;
  paidTotalAmount: number;
  paidAmountByMethod: {
    cash: number;
    bankTransfer: number;
    linePay: number;
  };
  pending: {
    awaitingCollection: PeerDailyPendingSummary;
    awaitingVerification: PeerDailyPendingSummary;
  };
  topProducts: Array<{
    productId: string;
    productName: string;
    quantity: number;
    totalAmount: number;
  }>;
};

const VOID_STATUSES = new Set<PeerOrderStatus>(["已反結帳", "已退貨"]);

function isOnLocalDate(createdAt: string, date: string): boolean {
  const parsed = new Date(createdAt);
  if (Number.isNaN(parsed.getTime())) return false;
  const localDate = `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, "0")}-${String(parsed.getDate()).padStart(2, "0")}`;
  return localDate === date;
}

function isValidPeerOrder(order: PeerOrder, date: string): boolean {
  return Boolean(order.p2pPayment) && !VOID_STATUSES.has(order.status) && isOnLocalDate(order.createdAt, date);
}

export function formatPeerPaymentMethod(method: PeerPaymentMethod): string {
  switch (method) {
    case "cash": return "現金";
    case "bank-transfer": return "銀行轉帳";
    case "line-pay": return "LINE Pay";
  }
}

export function formatPeerPaymentStatus(status: PeerPaymentStatus): string {
  switch (status) {
    case "awaiting-collection": return "待收款";
    case "awaiting-verification": return "待核帳";
    case "paid": return "已付款";
  }
}

export function buildPeerDailyReport(orders: PeerOrder[], date: string): PeerDailyReport {
  const report: PeerDailyReport = {
    date,
    paidOrderCount: 0,
    paidTotalAmount: 0,
    paidAmountByMethod: { cash: 0, bankTransfer: 0, linePay: 0 },
    pending: {
      awaitingCollection: { orderCount: 0, totalAmount: 0 },
      awaitingVerification: { orderCount: 0, totalAmount: 0 },
    },
    topProducts: [],
  };
  const products = new Map<string, { productId: string; productName: string; quantity: number; totalAmount: number }>();

  for (const order of orders) {
    if (!isValidPeerOrder(order, date) || !order.p2pPayment) continue;
    const amount = order.subtotal;
    const payment = order.p2pPayment;

    if (payment.status === "paid") {
      report.paidOrderCount += 1;
      report.paidTotalAmount += amount;
      switch (payment.method) {
        case "cash": report.paidAmountByMethod.cash += amount; break;
        case "bank-transfer": report.paidAmountByMethod.bankTransfer += amount; break;
        case "line-pay": report.paidAmountByMethod.linePay += amount; break;
      }
      for (const line of order.lines) {
        const existing = products.get(line.productId);
        const product = existing ?? { productId: line.productId, productName: line.name, quantity: 0, totalAmount: 0 };
        product.quantity += line.quantity;
        product.totalAmount += lineTotal(line);
        products.set(line.productId, product);
      }
    } else if (payment.status === "awaiting-collection") {
      report.pending.awaitingCollection.orderCount += 1;
      report.pending.awaitingCollection.totalAmount += amount;
    } else if (payment.status === "awaiting-verification") {
      report.pending.awaitingVerification.orderCount += 1;
      report.pending.awaitingVerification.totalAmount += amount;
    }
  }

  report.topProducts = [...products.values()].sort((a, b) =>
    b.quantity - a.quantity || b.totalAmount - a.totalAmount || (a.productName < b.productName ? -1 : a.productName > b.productName ? 1 : 0),
  );
  return report;
}

function csvCell(value: string | number): string {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function formatLineDetails(lines: PeerOrderLine[]): string {
  return lines.map((line) => {
    const choices = line.choices.map((choice) =>
      `${choice.groupName}：${choice.optionName}${choice.quantity > 1 ? ` x${choice.quantity}` : ""}`,
    );
    const specification = choices.length > 0 ? `（${choices.join("；")}）` : "";
    return `${line.name} x${line.quantity}${specification}`;
  }).join("；");
}

export function buildPeerDailyCsv(orders: PeerOrder[], date: string): string {
  const headers = ["訂單編號", "時間", "取餐人", "電話", "取餐時間", "品項規格明細", "付款方式", "核帳狀態", "後五碼", "LINE Pay備註", "總金額"];
  const dayOrders = orders
    .filter((order) => isValidPeerOrder(order, date))
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  const rows = dayOrders.map((order) => {
    const payment = order.p2pPayment!;
    return [
      order.number,
      order.createdAt,
      order.customerName ?? "",
      order.phoneNumber ?? "",
      order.pickupTime ?? "",
      formatLineDetails(order.lines),
      formatPeerPaymentMethod(payment.method),
      formatPeerPaymentStatus(payment.status),
      payment.transferLastFive ?? "",
      payment.linePayNote ?? "",
      Math.round(order.subtotal),
    ].map(csvCell).join(",");
  });
  return `\uFEFF${[headers.map(csvCell).join(","), ...rows].join("\r\n")}`;
}
