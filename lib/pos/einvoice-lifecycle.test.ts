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
    expect(hasCompleteInvoiceProof({ barcodeString: "barcode", leftQrString: "left", rightQrString: "right" })).toBe(true);
    expect(hasCompleteInvoiceProof({ barcodeString: "", leftQrString: "left", rightQrString: "right" })).toBe(false);
    expect(hasCompleteInvoiceProof({ barcodeString: "barcode", leftQrString: "", rightQrString: "right" })).toBe(false);
  });
});
