import { afterEach, describe, expect, it, vi } from "vitest";
import CryptoJS from "crypto-js";
import {
  decryptEcpayData,
  encryptEcpayData,
  EInvoiceApiError,
  issueEInvoice,
  voidEInvoice,
  type EInvoiceFetcher,
} from "./einvoice-api";

const ecpayCredentials = {
  merchantId: "2000132",
  hashKey: "ejCk326UnaZWKisg",
  hashIV: "q9jcZX8Ib9LM8wYk",
};
const amegoCredentials = { sellerTaxId: " 12345678 ", appKey: " amego-test-key " };
const amegoIssuePayload = {
  OrderId: "order-0001",
  BuyerIdentifier: "0000000000",
  BuyerName: "測試買家",
  CarrierType: "",
  CarrierId1: "",
  CarrierId2: "",
  NPOBAN: "",
  ProductItem: [{ Description: "商品", Quantity: 1, Unit: "件", UnitPrice: 100, Amount: 100 }],
  SalesAmount: 100,
  FreeTaxSalesAmount: 0,
  ZeroTaxSalesAmount: 0,
  TaxType: 1,
  TaxRate: 0.05,
  TaxAmount: 5,
  TotalAmount: 105,
};

afterEach(() => vi.restoreAllMocks());

function responseJson(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
}

function decodeOuterBody(body: string): { MerchantID: string; RqHeader: { Timestamp: number }; Data: string } {
  return JSON.parse(body) as { MerchantID: string; RqHeader: { Timestamp: number }; Data: string };
}

describe("ECPay AES transport", () => {
  it("matches the official URL-encoded JSON AES-128-CBC/PKCS7 known vector", () => {
    const json = { Name: "Test", ID: "A123456789" };
    const knownCiphertext = "uvI4yrErM37XNQkXGAgRgJAgHn2t72jahaMZzYhWL1HmvH4WV18VJDP2i9pTbC+tby5nxVExLLFyAkbjbS2Dvg==";
    expect(encryptEcpayData(json, "ejCk326UnaZWKisg", "q9jcZX8Ib9LM8wYk")).toBe(knownCiphertext);
    expect(decryptEcpayData(knownCiphertext, "ejCk326UnaZWKisg", "q9jcZX8Ib9LM8wYk")).toEqual(json);
  });

  it("posts to the selected stage endpoint, wraps encrypted outer JSON, and normalizes the decrypted response", async () => {
    const invoiceData = { RtnCode: 1, InvoiceNo: "AB12345678", InvoiceDate: "2026-12-09 12:34:56", RandomNumber: "5678", RemainingInvoiceCount: 73, TransactionCount: 999 };
    const fetcher = vi.fn<EInvoiceFetcher>(async (_url, _init) => responseJson({
      TransCode: 1,
      Data: encryptEcpayData(invoiceData, ecpayCredentials.hashKey, ecpayCredentials.hashIV),
    }));

    const result = await issueEInvoice("ecpay", "test", ecpayCredentials, { RelateNumber: "order-1" }, fetcher);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][0]).toBe("https://einvoice-stage.ecpay.com.tw/B2CInvoice/Issue");
    expect(fetcher.mock.calls[0][1].headers).toEqual({ "Content-Type": "application/json" });
    const outer = decodeOuterBody(String(fetcher.mock.calls[0][1].body));
    expect(outer.MerchantID).toBe(ecpayCredentials.merchantId);
    expect(outer.RqHeader.Timestamp).toBeGreaterThanOrEqual(Math.floor(Date.now() / 1000) - 1);
    expect(outer.RqHeader.Timestamp).toBeLessThanOrEqual(Math.floor(Date.now() / 1000));
    expect(decryptEcpayData(outer.Data, ecpayCredentials.hashKey, ecpayCredentials.hashIV)).toEqual({ RelateNumber: "order-1" });
    expect(result).toEqual({
      invoiceNumber: "AB12345678",
      issuedAt: "2026-12-09 12:34:56",
      randomCode: "5678",
      barcodeString: "11512AB123456785678",
      leftQrString: "",
      rightQrString: "",
      remainingInvoiceCount: 73,
    });
  });

  it("posts the exact encrypted ECPay Invalid data with a normalized date", async () => {
    const fetcher = vi.fn<EInvoiceFetcher>(async () => responseJson({
      TransCode: 1,
      Data: encryptEcpayData({ RtnCode: 1 }, ecpayCredentials.hashKey, ecpayCredentials.hashIV),
    }));
    const result = await voidEInvoice("ecpay", "production", ecpayCredentials, {
      invoiceNumber: "AB12345678",
      invoiceDate: "2026-02-03T19:20:21+08:00",
      reason: "退貨",
    }, fetcher);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][0]).toBe("https://einvoice.ecpay.com.tw/B2CInvoice/Invalid");
    const outer = decodeOuterBody(String(fetcher.mock.calls[0][1].body));
    expect(decryptEcpayData(outer.Data, ecpayCredentials.hashKey, ecpayCredentials.hashIV)).toEqual({
      MerchantID: ecpayCredentials.merchantId,
      InvoiceNo: "AB12345678",
      InvoiceDate: "2026-02-03",
      Reason: "退貨",
    });
    expect(result.invoiceNumber).toBe("AB12345678");
  });

  it("uses optional ECPay proof fields when present", async () => {
    const invoiceData = {
      RtnCode: 1,
      InvoiceNo: "AE30053187",
      InvoiceDate: "2026-12-09 12:34:56",
      RandomNumber: "4821",
      barcode: "11512AE300531874821",
      qrcode_left: "AE30053187" + "0".repeat(67),
      qrcode_right: "**品項:1:190",
    };
    const fetcher = vi.fn<EInvoiceFetcher>(async () => responseJson({
      TransCode: 1,
      Data: encryptEcpayData(invoiceData, ecpayCredentials.hashKey, ecpayCredentials.hashIV),
    }));
    await expect(issueEInvoice("ecpay", "test", ecpayCredentials, { RelateNumber: "order-1" }, fetcher))
      .resolves.toMatchObject({ barcodeString: invoiceData.barcode, leftQrString: invoiceData.qrcode_left, rightQrString: invoiceData.qrcode_right });
  });

  it("rejects malformed void inputs before making a request", async () => {
    const fetcher = vi.fn<EInvoiceFetcher>();
    await expect(voidEInvoice("ecpay", "test", ecpayCredentials, {
      invoiceNumber: "123456789",
      invoiceDate: "2026-02-30",
      reason: "原因",
    }, fetcher)).rejects.toThrow(/恰為 10 個字元/);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("rejects ECPay void reasons longer than the documented 20 characters", async () => {
    const fetcher = vi.fn<EInvoiceFetcher>();
    await expect(voidEInvoice("ecpay", "test", ecpayCredentials, {
      invoiceNumber: "AB12345678",
      invoiceDate: "2026-02-03",
      reason: "X".repeat(21),
    }, fetcher)).rejects.toThrow(/不可超過 20 個字元/);
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("AMEGO form transport", () => {
  it("signs raw JSON plus Unix time and sends the URL-encoded form fields and normalized response", async () => {
    vi.spyOn(Date, "now").mockReturnValue(1_800_000_000_000);
    const apiResult = {
      code: 0,
      invoice_number: "AB12345678",
      invoice_time: "2026-12-09 12:00:00",
      random_number: "2468",
      barcode: "barcode-data",
      qrcode_left: "left-qr",
      qrcode_right: "right-qr",
    };
    const fetcher = vi.fn<EInvoiceFetcher>(async () => responseJson(apiResult));

    const result = await issueEInvoice("amego", "test", amegoCredentials, amegoIssuePayload, fetcher);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][0]).toBe("https://invoice-api.amego.tw/json/f0401");
    expect(fetcher.mock.calls[0][1].headers).toEqual({ "Content-Type": "application/x-www-form-urlencoded" });
    const form = new URLSearchParams(String(fetcher.mock.calls[0][1].body));
    const rawJson = JSON.stringify(amegoIssuePayload);
    expect(form.get("invoice")).toBe(amegoCredentials.sellerTaxId.trim());
    expect(form.get("data")).toBe(rawJson);
    expect(form.get("time")).toBe("1800000000");
    expect(form.get("sign")).toBe(CryptoJS.MD5(rawJson + "1800000000" + amegoCredentials.appKey.trim()).toString(CryptoJS.enc.Hex).toLowerCase());
    expect(String(fetcher.mock.calls[0][1].body)).toContain("data=%7B");
    expect(String(fetcher.mock.calls[0][1].body)).not.toContain(rawJson);
    expect(result).toEqual({
      invoiceNumber: "AB12345678",
      issuedAt: "2026-12-09 12:00:00",
      randomCode: "2468",
      barcodeString: "barcode-data",
      leftQrString: "left-qr",
      rightQrString: "right-qr",
    });
  });

  it("sends the documented AMEGO void array to f0501 and uses the supplied invoice number", async () => {
    const fetcher = vi.fn<EInvoiceFetcher>(async () => responseJson({ code: 0 }));
    const result = await voidEInvoice("amego", "production", amegoCredentials, {
      invoiceNumber: "AB12345678",
      reason: "退貨",
    }, fetcher);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][0]).toBe("https://invoice-api.amego.tw/json/f0501");
    const form = new URLSearchParams(String(fetcher.mock.calls[0][1].body));
    expect(JSON.parse(form.get("data") ?? "")).toEqual([
      { CancelInvoiceNumber: "AB12345678", CancelReason: "退貨" },
    ]);
    expect(result).toEqual({
      invoiceNumber: "AB12345678",
      issuedAt: "",
      randomCode: "",
      barcodeString: "",
      leftQrString: "",
      rightQrString: "",
    });
  });

  it("validates the AMEGO issue payload before sending anything", async () => {
    const fetcher = vi.fn<EInvoiceFetcher>();
    await expect(issueEInvoice("amego", "test", amegoCredentials, {
      ...amegoIssuePayload,
      OrderId: "x".repeat(41),
    }, fetcher)).rejects.toThrow(/OrderId 不可超過 40/);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("normalizes the documented numeric Unix invoice_time", async () => {
    const fetcher = vi.fn<EInvoiceFetcher>(async () => responseJson({
      code: 0,
      invoice_number: "AB12345678",
      invoice_time: 1_800_000_000,
      random_number: "2468",
      barcode: "barcode-data",
      qrcode_left: "left-qr",
      qrcode_right: "right-qr",
    }));
    const result = await issueEInvoice("amego", "test", amegoCredentials, amegoIssuePayload, fetcher);
    expect(result.issuedAt).toBe("2027-01-15T08:00:00.000Z");
  });

  it("preserves a successful invoice with missing QR fields and derives the barcode from real issue values", async () => {
    const fetcher = vi.fn<EInvoiceFetcher>(async () => responseJson({
      code: 0,
      invoice_number: "AB12345678",
      invoice_time: "2026-12-09 12:00:00",
      random_number: "2468",
    }));
    const result = await issueEInvoice("amego", "test", amegoCredentials, amegoIssuePayload, fetcher);
    expect(result).toMatchObject({ invoiceNumber: "AB12345678", randomCode: "2468", barcodeString: "11512AB123456782468", leftQrString: "", rightQrString: "" });
  });

  it("reads AMEGO invoice and QR fields from nested data and preserves provider proof strings", async () => {
    const fetcher = vi.fn<EInvoiceFetcher>(async () => responseJson({
      code: 0,
      data: {
        invoice_number: "AE30053187",
        invoice_time: "2026-12-09 12:00:00",
        random_number: "4821",
        remaining_invoice_count: "0",
        barcode: "provider-barcode",
        qrcode_left: "provider-left-qr",
        qrcode_right: "provider-right-qr",
      },
    }));
    const result = await issueEInvoice("amego", "test", amegoCredentials, amegoIssuePayload, fetcher);
    expect(result).toEqual({
      invoiceNumber: "AE30053187",
      issuedAt: "2026-12-09 12:00:00",
      randomCode: "4821",
      barcodeString: "provider-barcode",
      leftQrString: "provider-left-qr",
      rightQrString: "provider-right-qr",
      remainingInvoiceCount: 0,
    });
  });

  it("uses real AMEGO issue values to build only the 19-character barcode when QR fields are absent", async () => {
    const fetcher = vi.fn<EInvoiceFetcher>(async () => responseJson({
      code: 0,
      invoice_number: "AE30053187",
      invoice_time: "2026-12-09 12:00:00",
      random_number: "4821",
    }));
    const result = await issueEInvoice("amego", "test", amegoCredentials, amegoIssuePayload, fetcher);
    expect(result.barcodeString).toBe("11512AE300531874821");
    expect(result.barcodeString).toHaveLength(19);
    expect(result.leftQrString).toBe("");
    expect(result.rightQrString).toBe("");
  });
});

describe("failure semantics", () => {
  it("marks network failures as potentially accepted and never retries automatically", async () => {
    const fetcher = vi.fn<EInvoiceFetcher>(async () => { throw new Error("offline"); });
    let caught: unknown;
    try {
      await issueEInvoice("amego", "test", amegoCredentials, amegoIssuePayload, fetcher);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(EInvoiceApiError);
    expect(caught).toMatchObject({ outcomeUnknown: true, operation: "issue", provider: "amego" });
    expect((caught as Error).message).toMatch(/may|可能已受理/);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("marks invalid JSON responses as outcome-unknown", async () => {
    const fetcher = vi.fn<EInvoiceFetcher>(async () => new Response("not json", { status: 200 }));
    await expect(issueEInvoice("amego", "test", amegoCredentials, amegoIssuePayload, fetcher))
      .rejects.toMatchObject({ outcomeUnknown: true });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("distinguishes an explicit provider rejection from an ambiguous transport failure", async () => {
    const fetcher = vi.fn<EInvoiceFetcher>(async () => responseJson({ code: 1001, message: "rejected" }));
    await expect(issueEInvoice("amego", "test", amegoCredentials, amegoIssuePayload, fetcher))
      .rejects.toMatchObject({ outcomeUnknown: false });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
