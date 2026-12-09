import { describe, expect, it } from "vitest";
import CryptoJS from "crypto-js";
import { buildInvoiceBarcodeString, buildTaiwanInvoiceProofData, formatTaiwanInvoicePeriod, MOF_TEST_QR_AES_SEED, parseTaiwanInvoiceDateParts, resolveInvoiceQrAesKey } from "./einvoice-proof";

const aesKey = "00112233445566778899aabbccddeeff";

const input = {
  invoiceNumber: "AE30053187",
  issuedAt: "2026-12-09 12:00:00",
  randomCode: "4821",
  totalAmount: 190,
  salesAmount: 181,
  sellerTaxId: "12345678",
  buyerTaxId: "87654321",
  qrAesKey: aesKey,
  lines: [
    { name: "紅茶", quantity: 2, amount: 190 },
    { name: "折讓", quantity: 1, amount: -10 },
  ],
} as const;

describe("Taiwan MOF invoice proof data", () => {
  it("creates the 19-character ROC-period Code39 value from real issue data", () => {
    expect(buildInvoiceBarcodeString("AE30053187", "2026-12-09 12:00:00", "4821"))
      .toBe("11512AE300531874821");
    expect(buildInvoiceBarcodeString("AE30053187", "2026-11-30T17:00:00.000Z", "4821"))
      .toBe("11512AE300531874821");
  });

  it("safely parses local, slash-separated and ISO invoice dates into Taiwan calendar periods", () => {
    const fallback = new Date(2025, 0, 2, 12, 0, 0);
    expect(parseTaiwanInvoiceDateParts("2026-12-09 21:39:52", fallback)).toEqual({ year: 2026, month: 12, day: 9 });
    expect(parseTaiwanInvoiceDateParts("2026/12/09", fallback)).toEqual({ year: 2026, month: 12, day: 9 });
    expect(parseTaiwanInvoiceDateParts("2026-12-08T16:00:00.000Z", fallback)).toEqual({ year: 2026, month: 12, day: 9 });
    expect(formatTaiwanInvoicePeriod("2026/12/09", fallback)).toBe("115年11-12月");
  });

  it("falls back to the local current date when a provider date cannot be parsed", () => {
    const fallback = new Date(2026, 11, 9, 12, 0, 0);
    expect(parseTaiwanInvoiceDateParts("invalid provider date", fallback)).toEqual({ year: 2026, month: 12, day: 9 });
    expect(buildInvoiceBarcodeString("AE30053187", "invalid provider date", "4821", fallback))
      .toBe("11512AE300531874821");
    expect(formatTaiwanInvoicePeriod("invalid provider date", fallback)).toBe("115年11-12月");
    const proof = buildTaiwanInvoiceProofData({ ...input, issuedAt: "invalid provider date" }, fallback);
    expect(proof.leftQrString.slice(10, 17)).toBe("1151209");
    expect(proof.barcodeString).toBe("11512AE300531874821");
  });

  it("matches an independent AES-128-CBC/PKCS7 vector with the MOF IV and HEX key", () => {
    const output = buildTaiwanInvoiceProofData({ ...input, buyerTaxId: "", salesAmount: 0, lines: [{ name: "品項", quantity: 1, amount: 190 }] });
    const encrypted = CryptoJS.AES.encrypt(
      CryptoJS.enc.Utf8.parse("AE300531874821"),
      CryptoJS.enc.Hex.parse(aesKey),
      {
        iv: CryptoJS.enc.Base64.parse("Dt8lyToo17X/XkXaQvihuA=="),
        mode: CryptoJS.mode.CBC,
        padding: CryptoJS.pad.Pkcs7,
      },
    ).ciphertext.toString(CryptoJS.enc.Base64);
    expect(encrypted).toBe("ZoL4W9pf2gZa/xi1hR1Iwg==");
    expect(output.leftQrString.slice(0, 77)).toBe(
      `AE30053187` + `1151209` + `4821` + `00000000` + `000000be` + `00000000` + `12345678` + encrypted,
    );
    expect(output.leftQrString).toHaveLength(77 + ":**********:0:1:1:".length);
    expect(output.rightQrString).toBe("**品項:1:190");
  });

  it("stores buyer and seller IDs, pre-tax and total amounts, and all item rows", () => {
    const output = buildTaiwanInvoiceProofData(input);
    expect(output.leftQrString.slice(0, 77)).toMatch(/^AE3005318711512094821000000b5000000be8765432112345678/);
    expect(output.rightQrString).toBe("**紅茶:2:95:折讓:1:-10");
    expect(output.barcodeString).toBe("11512AE300531874821");
  });

  it("rejects missing or malformed merchant AES keys instead of making placeholder QR data", () => {
    expect(() => buildTaiwanInvoiceProofData({ ...input, qrAesKey: "" })).toThrow(/32 位十六進位/);
    expect(() => buildTaiwanInvoiceProofData({ ...input, qrAesKey: "x".repeat(32) })).toThrow(/32 位十六進位/);
  });

  it("uses the public AES seed only when test-environment credentials leave it blank", () => {
    expect(MOF_TEST_QR_AES_SEED).toBe("11111111111111111111111111111111");
    expect(resolveInvoiceQrAesKey("test", "")).toBe(MOF_TEST_QR_AES_SEED);
    expect(resolveInvoiceQrAesKey("test", "  ")).toBe(MOF_TEST_QR_AES_SEED);
    expect(resolveInvoiceQrAesKey("production", "")).toBe("");
    expect(resolveInvoiceQrAesKey("production", "a".repeat(32))).toBe("a".repeat(32));
  });

  it("rejects unconfirmed invoice fields, seller IDs, and amount overflow", () => {
    expect(() => buildTaiwanInvoiceProofData({ ...input, invoiceNumber: "" })).toThrow(/服務商回傳/);
    expect(() => buildTaiwanInvoiceProofData({ ...input, randomCode: "12" })).toThrow(/4 位數/);
    expect(() => buildTaiwanInvoiceProofData({ ...input, sellerTaxId: "97176270x" })).toThrow(/賣方統一編號/);
    expect(() => buildTaiwanInvoiceProofData({ ...input, totalAmount: 0 })).toThrow(/總計額/);
    expect(() => buildTaiwanInvoiceProofData({ ...input, totalAmount: 0x100000000 })).toThrow(/總計額/);
  });

  it("sanitizes field delimiters in product names and rejects invalid item quantities", () => {
    const output = buildTaiwanInvoiceProofData({ ...input, lines: [{ name: "熱茶:大杯", quantity: 1, amount: 190 }] });
    expect(output.rightQrString).toBe("**熱茶：大杯:1:190");
    expect(() => buildTaiwanInvoiceProofData({ ...input, lines: [{ name: "熱茶", quantity: 0, amount: 190 }] })).toThrow(/數量/);
  });
});
