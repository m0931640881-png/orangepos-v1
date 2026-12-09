import CryptoJS from "crypto-js";
import { describe, expect, it, vi } from "vitest";
import type { EInvoiceFetcher } from "./einvoice-api";
import { decryptEcpayData, encryptEcpayData } from "./einvoice-api";
import { probeEInvoiceConnection } from "./einvoice-connectivity";

const ecpayCredentials = { merchantId: "2000132", hashKey: "ejCk326UnaZWKisg", hashIV: "q9jcZX8Ib9LM8wYk" };
const amegoCredentials = { sellerTaxId: " 12345678 ", appKey: " merchant-app-key " };

function jsonResponse(value: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? "OK" : "Bad Request",
    text: async () => JSON.stringify(value),
  } as Response;
}

describe("e-invoice credential verification", () => {
  it("posts an ECPay encrypted read-only word-setting query and accepts RtnCode 1", async () => {
    const encryptedResult = encryptEcpayData({ RtnCode: 1, RtnMsg: "成功", InvoiceInfo: [] }, ecpayCredentials.hashKey, ecpayCredentials.hashIV);
    const fetcher = vi.fn<EInvoiceFetcher>().mockResolvedValue(jsonResponse({ TransCode: 1, TransMsg: "", Data: encryptedResult }));

    const result = await probeEInvoiceConnection("ecpay", "test", ecpayCredentials, fetcher);

    expect(result.success).toBe(true);
    expect(result.serverCode).toBe("RtnCode=1");
    expect(result.serverMessage).toBe("成功");
    expect(fetcher).toHaveBeenCalledOnce();
    const [url, init] = fetcher.mock.calls[0]!;
    expect(url).toBe("https://einvoice-stage.ecpay.com.tw/B2CInvoice/GetGovInvoiceWordSetting");
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({ "Content-Type": "application/json" });
    const outer = JSON.parse(String(init.body)) as { MerchantID: string; RqHeader: { Timestamp: string; Revision: string }; Data: string };
    expect(outer.MerchantID).toBe(ecpayCredentials.merchantId);
    expect(outer.RqHeader.Revision).toBe("1.0.0");
    expect(Number(outer.RqHeader.Timestamp)).toBeGreaterThan(1_700_000_000);
    expect(decryptEcpayData(outer.Data, ecpayCredentials.hashKey, ecpayCredentials.hashIV)).toEqual({
      MerchantID: ecpayCredentials.merchantId,
      InvoiceYear: expect.stringMatching(/^\d{2,3}$/),
    });
    expect(url).not.toContain("/Issue");
  });

  it("keeps the actual ECPay RtnCode and message when credentials are rejected", async () => {
    const encryptedResult = encryptEcpayData({ RtnCode: 10100073, RtnMsg: "HashKey 驗證錯誤" }, ecpayCredentials.hashKey, ecpayCredentials.hashIV);
    const fetcher = vi.fn<EInvoiceFetcher>().mockResolvedValue(jsonResponse({ TransCode: 1, Data: encryptedResult }));

    const result = await probeEInvoiceConnection("ecpay", "production", ecpayCredentials, fetcher);

    expect(result.success).toBe(false);
    expect(result.serverCode).toBe("RtnCode=10100073");
    expect(result.serverMessage).toBe("HashKey 驗證錯誤");
    expect(fetcher.mock.calls[0]?.[0]).toBe("https://einvoice.ecpay.com.tw/B2CInvoice/GetGovInvoiceWordSetting");
  });

  it("explains that ECPay TransCode 115 requires the invoice feature or matching test merchant credentials", async () => {
    const fetcher = vi.fn<EInvoiceFetcher>().mockResolvedValue(jsonResponse({ TransCode: 115, TransMsg: "B2C/B2B功能尚未開通，請聯繫所屬業務。" }));

    const result = await probeEInvoiceConnection("ecpay", "test", ecpayCredentials, fetcher);

    expect(result.success).toBe(false);
    expect(result.serverCode).toBe("TransCode=115");
    expect(result.serverMessage).toContain("官方測試特店編號 2000132");
    expect(result.serverMessage).toContain("B2C/B2B功能尚未開通");
  });

  it("posts the AMEGO invoice_list query with the documented MD5 signature and accepts code 0", async () => {
    const fetcher = vi.fn<EInvoiceFetcher>().mockResolvedValue(jsonResponse({ code: 0, msg: "", data_total: 0, data: [] }));

    const result = await probeEInvoiceConnection("amego", "test", amegoCredentials, fetcher);

    expect(result.success).toBe(true);
    expect(result.serverCode).toBe("code=0");
    expect(fetcher).toHaveBeenCalledOnce();
    const [url, init] = fetcher.mock.calls[0]!;
    expect(url).toBe("https://invoice-api.amego.tw/json/invoice_list");
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({ "Content-Type": "application/x-www-form-urlencoded" });
    const form = new URLSearchParams(String(init.body));
    expect(form.get("invoice")).toBe(amegoCredentials.sellerTaxId.trim());
    const rawData = form.get("data")!;
    const query = JSON.parse(rawData) as { date_select: number; date_start: string; date_end: string; limit: number; page: number };
    expect(query.date_select).toBe(1);
    expect(query.date_start).toMatch(/^\d{8}$/);
    expect(query.date_end).toBe(query.date_start);
    expect(query.limit).toBe(20);
    expect(query.page).toBe(1);
    const time = form.get("time")!;
    expect(Number(time)).toBeGreaterThan(1_700_000_000);
    expect(form.get("sign")).toBe(CryptoJS.MD5(rawData + time + amegoCredentials.appKey.trim()).toString(CryptoJS.enc.Hex).toLowerCase());
    expect(String(init.body)).toContain("data=%7B");
    expect(String(init.body)).not.toContain(rawData);
    expect(url).not.toContain("f0401");
  });

  it("shows the actual AMEGO error code and message", async () => {
    const fetcher = vi.fn<EInvoiceFetcher>().mockResolvedValue(jsonResponse({ code: 16, msg: "APP Key 驗證失敗" }));

    const result = await probeEInvoiceConnection("amego", "production", amegoCredentials, fetcher);

    expect(result.success).toBe(false);
    expect(result.serverCode).toBe("code=16");
    expect(result.serverMessage).toBe("APP Key 驗證失敗");
  });

  it("rejects malformed credentials before any network request", async () => {
    const fetcher = vi.fn<EInvoiceFetcher>().mockResolvedValue(jsonResponse({}));

    await expect(probeEInvoiceConnection(
      "ecpay",
      "test",
      { ...ecpayCredentials, hashKey: "short" },
      fetcher,
    )).rejects.toThrow("HashKey 與 HashIV 必須各為 16 個 ASCII 字元");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("reports provider transport failures instead of marking the connection successful", async () => {
    const fetcher = vi.fn<EInvoiceFetcher>().mockRejectedValue(new Error("Network request failed"));

    await expect(probeEInvoiceConnection("amego", "test", amegoCredentials, fetcher))
      .rejects.toThrow("光貿帳密驗證失敗：Network request failed");
  });
});
