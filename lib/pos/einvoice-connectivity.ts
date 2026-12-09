import type { EInvoiceFetcher, EInvoiceProvider } from "./einvoice-api";
import type { AmegoCredentials, EInvoiceEnvironment, EcpayCredentials } from "./einvoice-credentials";

export type ConnectionProbeCredentials = {
  ecpay: EcpayCredentials;
  amego: AmegoCredentials;
};

const ECPAY_ENDPOINTS: Record<EInvoiceEnvironment, string> = {
  test: "https://einvoice-stage.ecpay.com.tw/B2CInvoice/Issue",
  production: "https://einvoice.ecpay.com.tw/B2CInvoice/Issue",
};
const AMEGO_ENDPOINT = "https://invoice-api.amego.tw";
const PROBE_TIMEOUT_MS = 12_000;

/**
 * Performs a read-only, credential-free GET to the configured provider host.
 * It confirms HTTPS host reachability only; it never issues or voids an invoice
 * and does not claim that the merchant credentials have been authenticated.
 */
export async function probeEInvoiceConnection<P extends EInvoiceProvider>(
  provider: P,
  environment: EInvoiceEnvironment,
  credentials: ConnectionProbeCredentials[P],
  fetcher?: EInvoiceFetcher,
): Promise<{ checkedAt: string }> {
  const transport = fetcher ?? globalThis.fetch;
  if (typeof transport !== "function") throw new Error("目前執行環境沒有可用的 fetch 實作。");

  if (provider === "ecpay") {
    const value = credentials as EcpayCredentials;
    if (!/^\d{1,10}$/.test(value.merchantId.trim())) throw new Error("綠界 MerchantID 格式不正確。");
    if (!/^[\x00-\x7F]{16}$/.test(value.hashKey) || !/^[\x00-\x7F]{16}$/.test(value.hashIV)) {
      throw new Error("綠界 HashKey 與 HashIV 必須各為 16 個 ASCII 字元。");
    }
  } else {
    const value = credentials as AmegoCredentials;
    if (!/^\d{8}$/.test(value.sellerTaxId.trim())) throw new Error("光貿賣方統一編號必須是 8 位數字。");
    if (!value.appKey.trim()) throw new Error("光貿 APP Key 尚未填寫。");
  }

  const endpoint = provider === "ecpay" ? ECPAY_ENDPOINTS[environment] : AMEGO_ENDPOINT;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    // A simple GET with no body or credentials avoids invoice transactions and
    // works around browser CORS restrictions by accepting an opaque response.
    await transport(endpoint, {
      method: "GET",
      mode: "no-cors",
      cache: "no-store",
      signal: controller.signal,
    });
    return { checkedAt: new Date().toISOString() };
  } catch (error) {
    const detail = error instanceof Error && error.name === "AbortError"
      ? "連線逾時。"
      : error instanceof Error && error.message
        ? error.message
        : "請檢查網路或服務商主機狀態。";
    throw new Error(`${provider === "ecpay" ? "綠界" : "光貿"} API 主機連線失敗：${detail}`);
  } finally {
    clearTimeout(timeout);
  }
}
