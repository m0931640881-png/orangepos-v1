import { describe, expect, it } from "vitest";
import { canVoidConfirmedInvoice, createPendingInvoiceSnapshot, hasCompleteInvoiceProof } from "./einvoice-lifecycle";

describe("electronic invoice lifecycle guards", () => {
  it("stores a pending issue state without placing credentials on the order", () => {
    expect(createPendingInvoiceSnapshot("amego", "test")).toEqual({
      provider: "amego",
      environment: "test",
      issueStatus: "issuing",
      voidStatus: "not-requested",
    });
  });

  it("allows void only after a confirmed issue and prevents ambiguous automatic resubmission", () => {
    const issued = { ...createPendingInvoiceSnapshot("ecpay", "production"), issueStatus: "issued" as const, invoiceNumber: "AB12345678", issuedAt: "2026-12-09" };
    expect(canVoidConfirmedInvoice(issued)).toBe(true);
    expect(canVoidConfirmedInvoice({ ...issued, voidStatus: "voiding" })).toBe(false);
    expect(canVoidConfirmedInvoice({ ...issued, voidStatus: "unknown" })).toBe(false);
    expect(canVoidConfirmedInvoice({ ...issued, voidStatus: "voided" })).toBe(false);
    expect(canVoidConfirmedInvoice({ ...issued, issueStatus: "unknown" })).toBe(false);
  });

  it("requires the service-provided barcode and both QR strings before proof printing", () => {
    const proof = {
      invoiceNumber: "AB12345678",
      issuedAt: "2026-12-09T03:00:00Z",
      sellerName: "橘點餐廳",
      sellerTaxId: "12345678",
      randomCode: "1234",
      barcodeString: "barcode",
      leftQrString: "left",
      rightQrString: "right",
    };
    expect(hasCompleteInvoiceProof(proof)).toBe(true);
    expect(hasCompleteInvoiceProof({ ...proof, invoiceNumber: "" })).toBe(false);
    expect(hasCompleteInvoiceProof({ ...proof, issuedAt: "" })).toBe(false);
    expect(hasCompleteInvoiceProof({ ...proof, issuedAt: "not-a-date" })).toBe(false);
    expect(hasCompleteInvoiceProof({ ...proof, sellerName: "" })).toBe(false);
    expect(hasCompleteInvoiceProof({ ...proof, sellerTaxId: "" })).toBe(false);
    expect(hasCompleteInvoiceProof({ ...proof, randomCode: "" })).toBe(false);
    expect(hasCompleteInvoiceProof({ ...proof, barcodeString: "" })).toBe(false);
    expect(hasCompleteInvoiceProof({ ...proof, leftQrString: "" })).toBe(false);
    expect(hasCompleteInvoiceProof({ ...proof, rightQrString: "" })).toBe(false);
  });
});
