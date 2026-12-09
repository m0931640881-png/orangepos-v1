import { describe, expect, it } from "vitest";
import type { Order } from "./types";
import { createInvoiceCheckoutDraft } from "./einvoice-ui";
import { buildAmegoIssuePayload, buildEcpayIssuePayload } from "./einvoice-payload";

const order: Order = {
  id: "order-12345",
  number: "001",
  createdAt: "2026-12-09T06:00:00.000Z",
  mode: "外帶",
  lines: [{ id: "line-1", productId: "product-1", name: "紅茶", unitPrice: 100, quantity: 2, choices: [] }],
  subtotal: 200,
  discountAmount: 10,
  discountLabel: "9折",
  payments: [{ method: "現金", amount: 190 }],
  received: 200,
  change: 10,
  note: "",
};

describe("electronic invoice issue payload mapping", () => {
  it("uses consumer for general ECPay paper invoices and supplies a default notification email", () => {
    const payload = buildEcpayIssuePayload(order, createInvoiceCheckoutDraft(), "2000132");
    expect(payload).toMatchObject({ Print: "1", CustomerName: "消費者", CustomerIdentifier: "" });
    expect(payload.CustomerAddr).toBe("台灣實體門市現場取件");
    expect(payload.CustomerPhone).toBe("");
    expect(payload.CustomerEmail).toBe("receipt@orangepos.tw");
  });

  it("uses the merchant address for paper invoices when the buyer did not provide one", () => {
    const payload = buildEcpayIssuePayload(order, createInvoiceCheckoutDraft(), "2000132", "", "台北市中山區中山北路一段");
    expect(payload.CustomerAddr).toBe("台北市中山區中山北路一段");
  });

  it("prefers an explicitly provided buyer address for paper invoices", () => {
    const draft = { ...createInvoiceCheckoutDraft(), buyerAddress: "買方地址" };
    expect(buildEcpayIssuePayload(order, draft, "2000132", "", "商家地址").CustomerAddr).toBe("買方地址");
  });

  it("prefers buyer email, then the merchant notification email, before the fallback address", () => {
    const draft = createInvoiceCheckoutDraft();
    expect(buildEcpayIssuePayload(order, draft, "2000132", " billing@example.tw ").CustomerEmail).toBe("billing@example.tw");
    expect(buildEcpayIssuePayload(order, { ...draft, buyerEmail: "buyer@example.tw" }, "2000132", "billing@example.tw").CustomerEmail).toBe("buyer@example.tw");
  });

  it("keeps a valid notification email and consumer name for every non-paper issue mode", () => {
    const carrier = { ...createInvoiceCheckoutDraft(), mode: "carrier" as const, carrierCode: "/AB123CD" };
    const donation = { ...createInvoiceCheckoutDraft(), mode: "donation" as const, donationCode: "168001" };
    const business = { ...createInvoiceCheckoutDraft(), mode: "business" as const, buyerTaxId: "12345678" };
    for (const draft of [carrier, donation, business]) {
      const payload = buildEcpayIssuePayload(order, draft, "2000132");
      expect(payload.CustomerName).toBe("消費者");
      expect(payload.CustomerEmail).toBe("receipt@orangepos.tw");
    }
  });

  it("builds ECPay carrier payload with order totals and a discount item", () => {
    const draft = { ...createInvoiceCheckoutDraft(), mode: "carrier" as const, carrierCode: "/AB123CD" };
    const payload = buildEcpayIssuePayload(order, draft, "2000132");
    expect(payload).toMatchObject({
      MerchantID: "2000132",
      RelateNumber: "POSorder12345",
      CarrierType: "3",
      CarrierNum: "/AB123CD",
      Print: "0",
      Donation: "0",
      SalesAmount: 190,
      CustomerName: "消費者",
      CustomerEmail: "receipt@orangepos.tw",
    });
    expect(payload.Items).toEqual([
      expect.objectContaining({ ItemName: "紅茶", ItemCount: 2, ItemAmount: 200 }),
      expect.objectContaining({ ItemName: "9折", ItemCount: 1, ItemAmount: -10 }),
    ]);
  });

  it("builds AMEGO no-tax-ID payload using its no-tax split and the donation code", () => {
    const draft = { ...createInvoiceCheckoutDraft(), mode: "donation" as const, donationCode: "168001" };
    const payload = buildAmegoIssuePayload(order, draft);
    expect(payload).toMatchObject({
      OrderId: "POSorder12345",
      BuyerIdentifier: "0000000000",
      BuyerName: "消費者",
      NPOBAN: "168001",
      SalesAmount: 190,
      TaxAmount: 0,
      TotalAmount: 190,
      DetailVat: 1,
    });
  });

  it("calculates the tax-exclusive line amounts for a buyer tax ID", () => {
    const draft = { ...createInvoiceCheckoutDraft(), mode: "business" as const, buyerTaxId: "12345678", buyerName: "買方公司" };
    const payload = buildAmegoIssuePayload(order, draft);
    expect(payload).toMatchObject({ BuyerIdentifier: "12345678", SalesAmount: 181, TaxAmount: 9, TotalAmount: 190, DetailVat: 0 });
    expect(payload.ProductItem.map((item) => item.Amount)).toEqual([190, -9]);
  });
});
