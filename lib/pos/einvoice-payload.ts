import type { CartLine, Order } from "./types";
import { lineTotal } from "./types";
import { orderPayableTotal } from "./order-money";
import type { InvoiceCheckoutDraft } from "./einvoice-ui";
import type { AmegoIssuePayload, EcpayIssuePayload } from "./einvoice-api";

function stableOrderReference(order: Order): string {
  const safeId = order.id.replace(/[^A-Za-z0-9]/g, "");
  if (!safeId) throw new Error("訂單編號無效，無法建立電子發票服務商訂單識別碼。");
  return `POS${safeId}`.slice(0, 40);
}

function salesItems(order: Order, divisor: 1 | 1.05): { name: string; quantity: number; unitPrice: number; amount: number }[] {
  const items = order.lines.map((line: CartLine) => {
    const gross = lineTotal(line);
    const amount = Math.round(gross / divisor);
    return {
      name: line.name + (line.choices.length ? `（${line.choices.map((choice) => choice.optionName).join("、")}）` : ""),
      quantity: line.quantity,
      unitPrice: amount / line.quantity,
      amount,
    };
  });
  if (order.discountAmount && order.discountAmount > 0) {
    const amount = Math.round(-order.discountAmount / divisor);
    items.push({ name: order.discountLabel || "整單折讓", quantity: 1, unitPrice: amount, amount });
  }
  return items;
}

export function buildEcpayIssuePayload(
  order: Order,
  draft: InvoiceCheckoutDraft,
  merchantId: string,
  defaultNoticeEmail = "",
  merchantAddress = "",
): EcpayIssuePayload {
  const totalAmount = orderPayableTotal(order);
  if (!Number.isInteger(totalAmount) || totalAmount <= 0) throw new Error("電子發票金額必須為正整數。");
  const printed = draft.mode === "general" || draft.mode === "business";
  const payload: Record<string, unknown> = {
    MerchantID: merchantId,
    RelateNumber: stableOrderReference(order),
    CustomerIdentifier: draft.mode === "business" ? draft.buyerTaxId.trim() : "",
    CustomerName: printed ? (draft.mode === "general" ? "消費者" : draft.buyerName.trim() || "消費者") : "",
    CustomerAddr: printed
      ? draft.buyerAddress.trim() || merchantAddress.trim() || "台灣實體門市現場取件"
      : "",
    CustomerPhone: "",
    CustomerEmail: draft.buyerEmail.trim() || defaultNoticeEmail.trim() || "receipt@orangepos.tw",
    Print: printed ? "1" : "0",
    Donation: draft.mode === "donation" ? "1" : "0",
    LoveCode: draft.mode === "donation" ? draft.donationCode.trim() : "",
    CarrierType: draft.mode === "carrier" ? "3" : "",
    CarrierNum: draft.mode === "carrier" ? draft.carrierCode.trim().toUpperCase() : "",
    TaxType: "1",
    SalesAmount: totalAmount,
    InvType: "07",
    vat: "1",
    Items: salesItems(order, 1).map((item, index) => ({
      ItemSeq: index + 1,
      ItemName: item.name.slice(0, 500),
      ItemCount: item.quantity,
      ItemWord: "份",
      ItemPrice: item.unitPrice,
      ItemTaxType: "1",
      ItemAmount: item.amount,
      ItemRemark: "",
    })),
  };
  if (!printed) {
    delete payload.CustomerName;
    delete payload.CustomerAddr;
    delete payload.CustomerPhone;
    delete payload.CustomerEmail;
  }
  return payload;
}

export function buildAmegoIssuePayload(
  order: Order,
  draft: InvoiceCheckoutDraft,
): AmegoIssuePayload {
  const buyerTaxId = draft.mode === "business" ? draft.buyerTaxId.trim() : "";
  const divisor = buyerTaxId ? 1.05 : 1;
  const items = salesItems(order, divisor);
  const grossTotal = orderPayableTotal(order);
  const salesAmount = buyerTaxId ? Math.round(grossTotal / 1.05) : grossTotal;
  if (buyerTaxId && items.length) {
    const roundingAdjustment = salesAmount - items.reduce((sum, item) => sum + item.amount, 0);
    const last = items[items.length - 1];
    last.amount += roundingAdjustment;
    last.unitPrice = last.amount / last.quantity;
  }
  if (!Number.isInteger(grossTotal) || grossTotal <= 0 || !Number.isInteger(salesAmount)) {
    throw new Error("電子發票金額必須為正整數。");
  }
  const taxAmount = buyerTaxId ? grossTotal - salesAmount : 0;
  const payload: AmegoIssuePayload = {
    OrderId: stableOrderReference(order),
    BuyerIdentifier: buyerTaxId || "0000000000",
    BuyerName: draft.buyerName.trim() || "消費者",
    BuyerAddress: draft.buyerAddress.trim(),
    BuyerTelephoneNumber: draft.buyerPhone.trim(),
    BuyerEmailAddress: draft.buyerEmail.trim(),
    CarrierType: draft.mode === "carrier" ? "3J0002" : "",
    CarrierId1: draft.mode === "carrier" ? draft.carrierCode.trim().toUpperCase() : "",
    CarrierId2: draft.mode === "carrier" ? draft.carrierCode.trim().toUpperCase() : "",
    NPOBAN: draft.mode === "donation" ? draft.donationCode.trim() : "",
    ProductItem: items.map((item) => ({
      Description: item.name.slice(0, 256),
      Quantity: item.quantity,
      Unit: "份",
      UnitPrice: item.unitPrice,
      Amount: item.amount,
      Remark: "",
    })),
    SalesAmount: salesAmount,
    FreeTaxSalesAmount: 0,
    ZeroTaxSalesAmount: 0,
    TaxType: 1,
    TaxRate: 0.05,
    TaxAmount: taxAmount,
    TotalAmount: grossTotal,
    DetailVat: buyerTaxId ? 0 : 1,
    DetailAmountRound: 1,
  };
  return payload;
}
