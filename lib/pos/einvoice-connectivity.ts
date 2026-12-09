import CryptoJS from "crypto-js";
import {
  decryptEcpayData,
  encryptEcpayData,
  type EInvoiceFetcher,
  type EInvoiceProvider,
} from "./einvoice-api";
import type { AmegoCredentials, EInvoiceEnvironment, EcpayCredentials } from "./einvoice-credentials";

export type ConnectionProbeCredentials = {
  ecpay: EcpayCredentials;
  amego: AmegoCredentials;
};

export type ConnectionProbeResult = {
  checkedAt: string;
  success: boolean;
  serverCode: string;
  serverMessage: string;
};

const ECPAY_ENDPOINTS: Record<EInvoiceEnvironment, string> = {
  test: "https://einvoice-stage.ecpay.com.tw/B2CInvoice/GetGovInvoiceWordSetting",
  production: "https://einvoice.ecpay.com.tw/B2CInvoice/GetGovInvoiceWordSetting",
};
const AMEGO_ENDPOINT = "https://invoice-api.amego.tw/json/invoice_list";
const PROBE_TIMEOUT_MS = 12_000;

function taiwanDateParts(date = new Date()): { year: string; month: string; day: string } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return { year: values.year ?? "", month: values.month ?? "", day: values.day ?? "" };
}

function taiwanInvoiceYear(): string {
  const { year } = taiwanDateParts();
  const rocYear = Number(year) - 1911;
  if (!Number.isInteger(rocYear) || rocYear < 1) throw new Error("無法取得有效的台灣發票年度。");
  return String(rocYear);
}

function taiwanCalendarDate(): string {
  const { year, month, day } = taiwanDateParts();
  if (!/^\d{4}$/.test(year) || !/^\d{2}$/.test(month) || !/^\d{2}$/.test(day)) {
    throw new Error("無法取得台灣日期，請確認裝置日期設定。");
  }
  return `${year}${month}${day}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function displayValue(value: unknown): string {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return "";
}

function responseMessage(value: unknown, keys: string[]): string {
  if (!isRecord(value)) return "";
  for (const key of keys) {
    const text = displayValue(value[key]);
    if (text) return text;
  }
  return "";
}

async function readResponseJson(response: Response, providerName: string): Promise<Record<string, unknown>> {
  let raw: string;
  try {
    raw = await response.text();
  } catch {
    throw new Error(`${providerName} 回應內容讀取失敗（HTTP ${response.status}）。`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    const status = `${response.status}${response.statusText ? ` ${response.statusText}` : ""}`;
    throw new Error(`${providerName} 回傳非 JSON 資料（HTTP ${status}）。`);
  }
  if (!isRecord(parsed)) throw new Error(`${providerName} 回應格式不是 JSON 物件。`);
  return parsed;
}

function result(success: boolean, serverCode: string, serverMessage: string): ConnectionProbeResult {
  return { checkedAt: new Date().toISOString(), success, serverCode, serverMessage };
}

async function testEcpayCredentials(
  environment: EInvoiceEnvironment,
  credentials: EcpayCredentials,
  fetcher: EInvoiceFetcher,
  signal: AbortSignal,
): Promise<ConnectionProbeResult> {
  const merchantId = credentials.merchantId.trim();
  const timestamp = String(Math.floor(Date.now() / 1000));
  const payload = { MerchantID: merchantId, InvoiceYear: taiwanInvoiceYear() };
  const requestBody = JSON.stringify({
    MerchantID: merchantId,
    RqHeader: { Timestamp: timestamp, Revision: "1.0.0" },
    Data: encryptEcpayData(payload, credentials.hashKey, credentials.hashIV),
  });
  const response = await fetcher(ECPAY_ENDPOINTS[environment], {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: requestBody,
    cache: "no-store",
    signal,
  });
  const outer = await readResponseJson(response, "綠界");
  if (typeof outer.TransCode !== "number") {
    const httpCode = `HTTP_${response.status}`;
    const message = responseMessage(outer, ["TransMsg", "RtnMsg", "Message"])
      || `${response.status}${response.statusText ? ` ${response.statusText}` : ""}`;
    return result(false, httpCode, message);
  }
  if (outer.TransCode !== 1) {
    return result(false, `TransCode=${outer.TransCode}`, responseMessage(outer, ["TransMsg"]) || "綠界未接受此查詢請求。");
  }
  if (typeof outer.Data !== "string" || !outer.Data.trim()) {
    return result(false, "TransCode=1", responseMessage(outer, ["TransMsg"]) || "綠界回應未包含加密查詢結果。");
  }
  let data: unknown;
  try {
    data = decryptEcpayData(outer.Data, credentials.hashKey, credentials.hashIV);
  } catch (error) {
    const message = error instanceof Error ? error.message : "綠界加密查詢結果無法解密。";
    return result(false, "TransCode=1", message);
  }
  if (!isRecord(data) || typeof data.RtnCode !== "number") {
    return result(false, "TransCode=1", "綠界解密後的回應缺少 RtnCode。");
  }
  const serverMessage = responseMessage(data, ["RtnMsg"])
    || (data.RtnCode === 1 ? "查詢成功。" : "綠界查詢未成功。");
  const serverCode = response.ok ? `RtnCode=${data.RtnCode}` : `RtnCode=${data.RtnCode} / HTTP_${response.status}`;
  return result(response.ok && data.RtnCode === 1, serverCode, serverMessage);
}

async function testAmegoCredentials(
  credentials: AmegoCredentials,
  fetcher: EInvoiceFetcher,
  signal: AbortSignal,
): Promise<ConnectionProbeResult> {
  const time = String(Math.floor(Date.now() / 1000));
  const today = taiwanCalendarDate();
  const data = JSON.stringify({ date_select: 1, date_start: today, date_end: today, limit: 20, page: 1 });
  const sign = CryptoJS.MD5(data + time + credentials.appKey).toString(CryptoJS.enc.Hex);
  const body = new URLSearchParams({
    invoice: credentials.sellerTaxId.trim(),
    data,
    time,
    sign,
  }).toString();
  const response = await fetcher(AMEGO_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    cache: "no-store",
    signal,
  });
  const parsed = await readResponseJson(response, "光貿");
  if (typeof parsed.code !== "number") {
    const httpCode = `HTTP_${response.status}`;
    const message = responseMessage(parsed, ["msg", "message", "error"])
      || `${response.status}${response.statusText ? ` ${response.statusText}` : ""}`;
    return result(false, httpCode, message);
  }
  const serverMessage = responseMessage(parsed, ["msg"]) || (parsed.code === 0 ? "查詢成功。" : "光貿查詢未成功。");
  const serverCode = response.ok ? `code=${parsed.code}` : `code=${parsed.code} / HTTP_${response.status}`;
  return result(response.ok && parsed.code === 0, serverCode, serverMessage);
}

/**
 * Authenticates the selected provider using an official read-only query API.
 * It never calls an invoice issue or void endpoint.
 */
export async function probeEInvoiceConnection<P extends EInvoiceProvider>(
  provider: P,
  environment: EInvoiceEnvironment,
  credentials: ConnectionProbeCredentials[P],
  fetcher?: EInvoiceFetcher,
): Promise<ConnectionProbeResult> {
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

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    return provider === "ecpay"
      ? await testEcpayCredentials(environment, credentials as EcpayCredentials, transport, controller.signal)
      : await testAmegoCredentials(credentials as AmegoCredentials, transport, controller.signal);
  } catch (error) {
    const detail = error instanceof Error && error.name === "AbortError"
      ? "查詢逾時，請檢查網路後重試。"
      : error instanceof Error && error.message
        ? error.message
        : "請檢查網路或服務商主機狀態。";
    const providerName = provider === "ecpay" ? "綠界" : "光貿";
    throw new Error(`${providerName}帳密驗證失敗：${detail}`);
  } finally {
    clearTimeout(timeout);
  }
}
