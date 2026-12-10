import { describe, expect, it } from "vitest";
import {
  createInvoiceCheckoutDraft,
  formatRocInvoicePeriod,
  isInvoiceEnvironmentAllowed,
  invoiceRequiresPaper,
  normalizeCarrierCode,
  parseMobileCarrierScan,
  sanitizeMobileCarrierInput,
  validateMobileCarrierCode,
  validateInvoiceCheckoutDraft,
} from "../lib/pos/einvoice-ui";
import { buildCode39Segments } from "../lib/pos/einvoice-print";

describe("electronic invoice checkout validation", () => {
  it("requires explicit local permission before production invoice issue but leaves test mode available", () => {
    expect(isInvoiceEnvironmentAllowed("production", false, false)).toBe(false);
    expect(isInvoiceEnvironmentAllowed("production", true, false)).toBe(false);
    expect(isInvoiceEnvironmentAllowed("production", true, true)).toBe(true);
    expect(isInvoiceEnvironmentAllowed("test", true, false)).toBe(true);
  });

  it("accepts the general no-carrier mode and requires paper for general/business invoices", () => {
    const draft = createInvoiceCheckoutDraft();
    expect(validateInvoiceCheckoutDraft(draft)).toBeNull();
    expect(validateInvoiceCheckoutDraft(draft, "ecpay")).toBeNull();
    expect(invoiceRequiresPaper("general")).toBe(true);
    expect(invoiceRequiresPaper("business")).toBe(true);
    expect(invoiceRequiresPaper("carrier")).toBe(false);
    expect(invoiceRequiresPaper("donation")).toBe(false);
  });

  it("requires a slash-leading eight-character mobile barcode", () => {
    expect(validateInvoiceCheckoutDraft({ ...createInvoiceCheckoutDraft(), mode: "carrier", carrierCode: "/AB12C3D" })).toBeNull();
    expect(validateInvoiceCheckoutDraft({ ...createInvoiceCheckoutDraft(), mode: "carrier", carrierCode: "/AB12C3" })).toContain("共 8 碼");
    expect(validateInvoiceCheckoutDraft({ ...createInvoiceCheckoutDraft(), mode: "carrier", carrierCode: "AB12C3D4" })).toContain("以 / 開頭");
  });

  it("normalizes scanner input and validates the cloud mobile carrier code without issuing an invoice", () => {
    expect(normalizeCarrierCode("  /ab12c3d  ")).toBe("/AB12C3D");
    expect(sanitizeMobileCarrierInput("中文 /ab 12c3d　＋")).toBe("/AB12C3D");
    expect(sanitizeMobileCarrierInput("/ab12c3dXYZ")).toBe("/AB12C3D");
    expect(parseMobileCarrierScan(" /ab12c3d ")).toBe("/AB12C3D");
    expect(parseMobileCarrierScan("/AB12C3")).toBeNull();
    expect(validateMobileCarrierCode("  /ab12c3d  ")).toBeNull();
    expect(validateMobileCarrierCode("/AB12 C3D")).toContain("共 8 碼");
    expect(validateMobileCarrierCode("/AB12C3界")).toContain("英數字");
  });

  it("requires numeric donation codes and exactly eight buyer tax-id digits", () => {
    expect(validateInvoiceCheckoutDraft({ ...createInvoiceCheckoutDraft(), mode: "donation", donationCode: "1234567" })).toBeNull();
    expect(validateInvoiceCheckoutDraft({ ...createInvoiceCheckoutDraft(), mode: "donation", donationCode: "ABC" })).toContain("數字愛心碼");
    expect(validateInvoiceCheckoutDraft({ ...createInvoiceCheckoutDraft(), mode: "business", buyerTaxId: "12345678" })).toBeNull();
    expect(validateInvoiceCheckoutDraft({ ...createInvoiceCheckoutDraft(), mode: "business", buyerTaxId: "12345678" }, "ecpay")).toBeNull();
    expect(validateInvoiceCheckoutDraft({ ...createInvoiceCheckoutDraft(), mode: "business", buyerTaxId: "1234567" })).toContain("8 碼數字");
  });

  it("formats the Taiwan ROC invoice period as two-month periods", () => {
    expect(formatRocInvoicePeriod(new Date(2026, 0, 1))).toBe("115年1期");
    expect(formatRocInvoicePeriod(new Date(2026, 11, 1))).toBe("115年6期");
  });
});

describe("Code39 invoice barcode", () => {
  it("encodes uppercase invoice numbers with start/stop symbols", () => {
    const barcode = buildCode39Segments("AB12345678");
    expect(barcode).not.toBeNull();
    expect(barcode!.segments.some((segment) => segment.black)).toBe(true);
    expect(barcode!.width).toBeGreaterThan(0);
  });

  it("rejects unsupported barcode characters instead of silently changing data", () => {
    expect(buildCode39Segments("AB:12")).toBeNull();
  });
});
