import { describe, expect, it, vi } from "vitest";
import type { EInvoiceFetcher } from "./einvoice-api";
import { probeEInvoiceConnection } from "./einvoice-connectivity";

const ecpayCredentials = { merchantId: "2000132", hashKey: "ejCk326UnaZWKisg", hashIV: "q9jcZX8Ib9LM8wYk" };
const amegoCredentials = { sellerTaxId: "12345678", appKey: "merchant-app-key" };

function response() {
  return { status: 405, type: "basic" } as Response;
}

describe("e-invoice connection probe", () => {
  it("probes the selected ECPay environment with a credential-free GET", async () => {
    const fetcher = vi.fn<EInvoiceFetcher>().mockResolvedValue(response());

    const result = await probeEInvoiceConnection("ecpay", "test", ecpayCredentials, fetcher);

    expect(result.checkedAt).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(fetcher).toHaveBeenCalledWith(
      "https://einvoice-stage.ecpay.com.tw/B2CInvoice/Issue",
      expect.objectContaining({ method: "GET", mode: "no-cors" }),
    );
    expect(fetcher.mock.calls[0]?.[1].body).toBeUndefined();
  });

  it("probes the AMEGO API host without sending invoice data or credentials", async () => {
    const fetcher = vi.fn<EInvoiceFetcher>().mockResolvedValue(response());

    await probeEInvoiceConnection("amego", "production", amegoCredentials, fetcher);

    expect(fetcher).toHaveBeenCalledWith(
      "https://invoice-api.amego.tw",
      expect.objectContaining({ method: "GET", mode: "no-cors" }),
    );
    expect(fetcher.mock.calls[0]?.[1].body).toBeUndefined();
  });

  it("rejects malformed credentials before any network request", async () => {
    const fetcher = vi.fn<EInvoiceFetcher>().mockResolvedValue(response());

    await expect(probeEInvoiceConnection(
      "ecpay",
      "test",
      { ...ecpayCredentials, hashKey: "short" },
      fetcher,
    )).rejects.toThrow("HashKey 與 HashIV 必須各為 16 個 ASCII 字元");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("returns a clear error when the provider host cannot be reached", async () => {
    const fetcher = vi.fn<EInvoiceFetcher>().mockRejectedValue(new Error("Network request failed"));

    await expect(probeEInvoiceConnection("amego", "test", amegoCredentials, fetcher))
      .rejects.toThrow("光貿 API 主機連線失敗：Network request failed");
  });
});
