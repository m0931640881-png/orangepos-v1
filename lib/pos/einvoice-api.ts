import CryptoJS from "crypto-js";
import type { AmegoCredentials, EInvoiceEnvironment, EcpayCredentials } from "./einvoice-credentials";
import { buildInvoiceBarcodeString } from "./einvoice-proof";
import { parseRemainingInvoiceCount } from "./einvoice-reminders";

export type EInvoiceProvider = "ecpay" | "amego";

/** ECPay's Issue Data JSON is assembled by the caller; this module only transports it. */
export interface EcpayIssuePayload {
  readonly [key: string]: unknown;
}

/** AMEGO payload fields are intentionally supplied by the caller (including tax treatment). */
export interface AmegoIssuePayload {
  OrderId: string;
  BuyerIdentifier: string;
  BuyerName: string;
  ProductItem: readonly Record<string, unknown>[];
  SalesAmount: number;
  FreeTaxSalesAmount: number;
  ZeroTaxSalesAmount: number;
  TaxType: string | number;
  TaxRate: number;
  TaxAmount: number;
  TotalAmount: number;
  CarrierType?: string;
  CarrierId1?: string;
  CarrierId2?: string;
  NPOBAN?: string;
  [key: string]: unknown;
}

export interface EcpayVoidPayload {
  invoiceNumber: string;
  /** ISO date or ISO date-time; sent to ECPay as yyyy-MM-dd. */
  invoiceDate: string;
  reason: string;
}

export interface AmegoVoidPayload {
  invoiceNumber: string;
  reason: string;
}

export interface NormalizedEInvoiceResult {
  invoiceNumber: string;
  issuedAt: string;
  randomCode: string;
  barcodeString: string;
  leftQrString: string;
  rightQrString: string;
  remainingInvoiceCount?: number;
}

export interface EInvoiceCredentialsByProvider {
  ecpay: EcpayCredentials;
  amego: AmegoCredentials;
}

export interface EInvoiceIssuePayloadByProvider {
  ecpay: EcpayIssuePayload;
  amego: AmegoIssuePayload;
}

export interface EInvoiceVoidPayloadByProvider {
  ecpay: EcpayVoidPayload;
  amego: AmegoVoidPayload;
}

export type EInvoiceFetcher = (input: string, init: RequestInit) => Promise<Response>;

const ECPAY_URLS: Record<EInvoiceEnvironment, string> = {
  test: "https://einvoice-stage.ecpay.com.tw/B2CInvoice/Issue",
  production: "https://einvoice.ecpay.com.tw/B2CInvoice/Issue",
};
const AMEGO_URLS: Record<"issue" | "void", string> = {
  issue: "https://invoice-api.amego.tw/json/f0401",
  void: "https://invoice-api.amego.tw/json/f0501",
};

/** Errors from ambiguous transport/response failures tell callers not to blindly retry. */
export class EInvoiceApiError extends Error {
  readonly outcomeUnknown: boolean;
  readonly provider: EInvoiceProvider;
  readonly operation: "issue" | "void";

  constructor(
    provider: EInvoiceProvider,
    operation: "issue" | "void",
    message: string,
    outcomeUnknown = false,
  ) {
    super(message);
    this.name = "EInvoiceApiError";
    this.provider = provider;
    this.operation = operation;
    this.outcomeUnknown = outcomeUnknown;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertEnvironment(environment: EInvoiceEnvironment): void {
  if (environment !== "test" && environment !== "production") {
    throw new Error("電子發票環境必須明確指定為 test 或 production。");
  }
}

function requireText(value: unknown, label: string): asserts value is string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`${label} 為必填文字。`);
  }
}

function validateEcpayCredentials(credentials: EcpayCredentials): void {
  if (!isRecord(credentials)) throw new Error("ECPay 憑證格式無效。");
  requireText(credentials.merchantId, "ECPay MerchantID");
  requireText(credentials.hashKey, "ECPay HashKey");
  requireText(credentials.hashIV, "ECPay HashIV");
}

function validateAmegoCredentials(credentials: AmegoCredentials): void {
  if (!isRecord(credentials)) throw new Error("AMEGO 憑證格式無效。");
  requireText(credentials.sellerTaxId, "AMEGO invoice 統一編號");
  requireText(credentials.appKey, "AMEGO APP Key");
}

function jsonText(value: unknown, label: string): string {
  let serialized: string | undefined;
  try {
    serialized = JSON.stringify(value);
  } catch {
    throw new Error(`${label} 無法序列化為 JSON。`);
  }
  if (typeof serialized !== "string") throw new Error(`${label} 必須是可序列化的 JSON 值。`);
  return serialized;
}

function cryptoKey(value: string, label: string): CryptoJS.lib.WordArray {
  requireText(value, label);
  const bytes = CryptoJS.enc.Utf8.parse(value);
  if (bytes.sigBytes !== 16) throw new Error(`${label} 必須是 16 個 UTF-8 bytes（AES-128）。`);
  return bytes;
}

/** ECPay encrypts URI-encoded JSON with AES-128-CBC/PKCS7 and Base64-encodes the ciphertext. */
export function encryptEcpayData(value: unknown, hashKey: string, hashIV: string): string {
  const plaintext = encodeURIComponent(jsonText(value, "ECPay Data"));
  const encrypted = CryptoJS.AES.encrypt(
    plaintext,
    cryptoKey(hashKey, "ECPay HashKey"),
    {
      iv: cryptoKey(hashIV, "ECPay HashIV"),
      mode: CryptoJS.mode.CBC,
      padding: CryptoJS.pad.Pkcs7,
    },
  );
  return encrypted.ciphertext.toString(CryptoJS.enc.Base64);
}

/** Decrypts ECPay's Base64 AES ciphertext, URI-decodes it, then parses the original JSON. */
export function decryptEcpayData(ciphertextBase64: string, hashKey: string, hashIV: string): unknown {
  requireText(ciphertextBase64, "ECPay encrypted Data");
  const decrypted = CryptoJS.AES.decrypt(
    CryptoJS.lib.CipherParams.create({ ciphertext: CryptoJS.enc.Base64.parse(ciphertextBase64) }),
    cryptoKey(hashKey, "ECPay HashKey"),
    {
      iv: cryptoKey(hashIV, "ECPay HashIV"),
      mode: CryptoJS.mode.CBC,
      padding: CryptoJS.pad.Pkcs7,
    },
  ).toString(CryptoJS.enc.Utf8);
  if (!decrypted) throw new Error("ECPay Data 解密結果為空或無效。");
  return JSON.parse(decodeURIComponent(decrypted)) as unknown;
}

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

function makeEcpayOuterBody(
  data: unknown,
  credentials: EcpayCredentials,
): string {
  const outer = {
    MerchantID: credentials.merchantId,
    RqHeader: { Timestamp: nowSeconds() },
    Data: encryptEcpayData(data, credentials.hashKey, credentials.hashIV),
  };
  return jsonText(outer, "ECPay request");
}

function validateAmegoIssuePayload(payload: AmegoIssuePayload): void {
  if (!isRecord(payload)) throw new Error("AMEGO 開立資料必須是 JSON 物件。");
  requireText(payload.OrderId, "AMEGO OrderId");
  if (payload.OrderId.length > 40) throw new Error("AMEGO OrderId 不可超過 40 個字元。");
  requireText(payload.BuyerIdentifier, "AMEGO BuyerIdentifier");
  requireText(payload.BuyerName, "AMEGO BuyerName");
  if (!Array.isArray(payload.ProductItem) || payload.ProductItem.length === 0 || !payload.ProductItem.every(isRecord)) {
    throw new Error("AMEGO ProductItem 必須是至少含一筆商品物件的陣列。");
  }
  for (const key of ["SalesAmount", "FreeTaxSalesAmount", "ZeroTaxSalesAmount", "TaxRate", "TaxAmount", "TotalAmount"] as const) {
    if (typeof payload[key] !== "number" || !Number.isFinite(payload[key])) {
      throw new Error(`AMEGO ${key} 必須是有限數值。`);
    }
  }
  if (typeof payload.TaxType !== "string" && typeof payload.TaxType !== "number") {
    throw new Error("AMEGO TaxType 必須是字串或數值。");
  }
}

function normalizeEcpayInvoiceDate(value: string): string {
  requireText(value, "ECPay InvoiceDate");
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$)/.exec(value);
  if (!match) throw new Error("ECPay InvoiceDate 必須是 yyyy-MM-dd 或 ISO 日期時間。");
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw new Error("ECPay InvoiceDate 不是有效日期。");
  }
  return `${match[1]}-${match[2]}-${match[3]}`;
}

function validateVoidPayload(provider: EInvoiceProvider, payload: EcpayVoidPayload | AmegoVoidPayload): void {
  requireText(payload.invoiceNumber, `${provider} 發票號碼`);
  requireText(payload.reason, `${provider} 作廢原因`);
  if (provider === "ecpay") {
    if (payload.invoiceNumber.length !== 10) throw new Error("ECPay 作廢發票號碼必須恰為 10 個字元。");
    if (payload.reason.length > 20) throw new Error("ECPay 作廢原因不可超過 20 個字元。");
    normalizeEcpayInvoiceDate((payload as EcpayVoidPayload).invoiceDate);
  }
}

function makeAmegoFormBody(invoice: string, rawJson: string, appKey: string, timestamp: number): string {
  const time = String(timestamp);
  const sign = CryptoJS.MD5(rawJson + time + appKey.trim()).toString(CryptoJS.enc.Hex).toLowerCase();
  // Sign the original JSON and let URLSearchParams form-encode it exactly once.
  return new URLSearchParams({ invoice: invoice.trim(), data: rawJson, time, sign }).toString();
}

async function post(
  provider: EInvoiceProvider,
  operation: "issue" | "void",
  url: string,
  body: string,
  headers: Record<string, string>,
  fetcher: EInvoiceFetcher,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetcher(url, { method: "POST", headers, body });
  } catch (error) {
    const detail = error instanceof Error ? ` ${error.message}` : "";
    throw new EInvoiceApiError(
      provider,
      operation,
      `${provider} ${operation} 網路錯誤；發票服務可能已受理本次請求，請先向服務商查詢結果再決定是否重送。${detail}`,
      true,
    );
  }

  let rawText: string;
  let parsed: unknown;
  try {
    rawText = await response.text();
    parsed = JSON.parse(rawText) as unknown;
  } catch {
    throw new EInvoiceApiError(
      provider,
      operation,
      `${provider} ${operation} 回應無法讀取或不是有效 JSON；服務可能已受理本次請求，請先查詢結果再決定是否重送。`,
      true,
    );
  }
  if (!response.ok) {
    throw new EInvoiceApiError(
      provider,
      operation,
      `${provider} ${operation} 回傳 HTTP ${response.status}；服務可能已受理本次請求，請先查詢結果再決定是否重送。`,
      true,
    );
  }
  return parsed;
}

function invalidResponse(provider: EInvoiceProvider, operation: "issue" | "void", detail: string): EInvoiceApiError {
  return new EInvoiceApiError(
    provider,
    operation,
    `${provider} ${operation} 回應格式無效（${detail}）；服務可能已受理本次請求，請先查詢結果再決定是否重送。`,
    true,
  );
}

function providerRejected(provider: EInvoiceProvider, operation: "issue" | "void", message: unknown): EInvoiceApiError {
  const detail = typeof message === "string" && message ? `：${message}` : "";
  return new EInvoiceApiError(provider, operation, `${provider} 明確拒絕${operation === "issue" ? "開立" : "作廢"}${detail}`, false);
}

function requireResponseText(value: unknown, provider: EInvoiceProvider, operation: "issue" | "void", field: string): string {
  if (typeof value !== "string" || !value.trim()) throw invalidResponse(provider, operation, `缺少 ${field}`);
  return value;
}

function optionalProofText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function optionalProofField(data: Record<string, unknown>, ...fields: string[]): string {
  for (const field of fields) {
    const value = optionalProofText(data[field]);
    if (value.trim()) return value;
  }
  return "";
}

function barcodeFallback(invoiceNumber: string, issuedAt: string, randomCode: string): string {
  try {
    return buildInvoiceBarcodeString(invoiceNumber, issuedAt, randomCode);
  } catch {
    return "";
  }
}

function decodeEcpayResponse(
  response: unknown,
  credentials: EcpayCredentials,
  operation: "issue" | "void",
): Record<string, unknown> {
  if (!isRecord(response) || typeof response.TransCode !== "number") {
    throw invalidResponse("ecpay", operation, "缺少 TransCode");
  }
  if (response.TransCode !== 1) throw providerRejected("ecpay", operation, response.TransMsg ?? response.TransCode);
  if (typeof response.Data !== "string") throw invalidResponse("ecpay", operation, "缺少 Data");
  let data: unknown;
  try {
    data = decryptEcpayData(response.Data, credentials.hashKey, credentials.hashIV);
  } catch {
    throw invalidResponse("ecpay", operation, "Data 無法解密或解析");
  }
  if (!isRecord(data) || typeof data.RtnCode !== "number") {
    throw invalidResponse("ecpay", operation, "解密後缺少 RtnCode");
  }
  if (data.RtnCode !== 1) throw providerRejected("ecpay", operation, data.RtnMsg ?? data.RtnCode);
  return data;
}

function normalizeAmegoInvoiceTime(value: unknown, operation: "issue" | "void"): string {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    const milliseconds = value > 10_000_000_000 ? value : value * 1000;
    const date = new Date(milliseconds);
    if (Number.isFinite(date.getTime())) return date.toISOString();
  }
  return requireResponseText(value, "amego", operation, "invoice_time");
}

function amegoResult(data: Record<string, unknown>, operation: "issue" | "void"): NormalizedEInvoiceResult {
  const invoiceNumber = requireResponseText(data.invoice_number, "amego", operation, "invoice_number");
  if (operation === "void") {
    return { invoiceNumber, issuedAt: "", randomCode: "", barcodeString: "", leftQrString: "", rightQrString: "" };
  }
  const issuedAt = normalizeAmegoInvoiceTime(data.invoice_time, operation);
  const randomCode = requireResponseText(data.random_number, "amego", operation, "random_number");
  const remainingInvoiceCount = parseRemainingInvoiceCount(data);
  return {
    invoiceNumber,
    issuedAt,
    randomCode,
    barcodeString: optionalProofField(data, "barcode") || barcodeFallback(invoiceNumber, issuedAt, randomCode),
    leftQrString: optionalProofField(data, "qrcode_left", "QRCodeLeft", "QRCode_Left"),
    rightQrString: optionalProofField(data, "qrcode_right", "QRCodeRight", "QRCode_Right"),
    ...(remainingInvoiceCount !== undefined ? { remainingInvoiceCount } : {}),
  };
}

function decodeAmegoResponse(response: unknown, operation: "issue" | "void"): Record<string, unknown> {
  if (!isRecord(response)) throw invalidResponse("amego", operation, "缺少 code");
  const nested = isRecord(response.data) ? response.data : {};
  const code = typeof response.code === "number" ? response.code : nested.code;
  if (typeof code !== "number") throw invalidResponse("amego", operation, "缺少 code");
  if (code !== 0) {
    throw providerRejected("amego", operation, response.message ?? response.msg ?? nested.message ?? nested.msg ?? code);
  }
  return { ...response, ...nested };
}

function resultFromEcpay(data: Record<string, unknown>, operation: "issue" | "void", invoiceNumber = ""): NormalizedEInvoiceResult {
  if (operation === "void") {
    return { invoiceNumber, issuedAt: "", randomCode: "", barcodeString: "", leftQrString: "", rightQrString: "" };
  }
  const nested = isRecord(data.data) ? data.data : {};
  const result = { ...data, ...nested };
  const realInvoiceNumber = requireResponseText(result.InvoiceNo, "ecpay", operation, "InvoiceNo");
  const issuedAt = requireResponseText(result.InvoiceDate, "ecpay", operation, "InvoiceDate");
  const randomCode = requireResponseText(result.RandomNumber, "ecpay", operation, "RandomNumber");
  const remainingInvoiceCount = parseRemainingInvoiceCount(result);
  return {
    invoiceNumber: realInvoiceNumber,
    issuedAt,
    randomCode,
    // ECPay documents no proof strings; use its actual InvoiceNo/Date/RandomNumber only for the barcode.
    barcodeString: optionalProofField(result, "barcode", "Barcode", "BarCode") || barcodeFallback(realInvoiceNumber, issuedAt, randomCode),
    leftQrString: optionalProofField(result, "qrcode_left", "QRCodeLeft", "QRCode_Left"),
    rightQrString: optionalProofField(result, "qrcode_right", "QRCodeRight", "QRCode_Right"),
    ...(remainingInvoiceCount !== undefined ? { remainingInvoiceCount } : {}),
  };
}

function getFetcher(fetcher?: EInvoiceFetcher): EInvoiceFetcher {
  const selected = fetcher ?? globalThis.fetch;
  if (typeof selected !== "function") throw new Error("目前執行環境沒有可用的 fetch 實作。");
  return selected as EInvoiceFetcher;
}

export async function issueEInvoice<P extends EInvoiceProvider>(
  provider: P,
  environment: EInvoiceEnvironment,
  credentials: EInvoiceCredentialsByProvider[P],
  issuePayload: EInvoiceIssuePayloadByProvider[P],
  fetcher?: EInvoiceFetcher,
): Promise<NormalizedEInvoiceResult> {
  assertEnvironment(environment);
  const transport = getFetcher(fetcher);

  if (provider === "ecpay") {
    const ecpayCredentials = credentials as EcpayCredentials;
    const payload = issuePayload as EcpayIssuePayload;
    validateEcpayCredentials(ecpayCredentials);
    if (!isRecord(payload) || Object.keys(payload).length === 0) throw new Error("ECPay Issue Data 必須是非空 JSON 物件。");
    const body = makeEcpayOuterBody(payload, ecpayCredentials);
    const response = await post(
      "ecpay", "issue", ECPAY_URLS[environment], body,
      { "Content-Type": "application/json" }, transport,
    );
    return resultFromEcpay(decodeEcpayResponse(response, ecpayCredentials, "issue"), "issue");
  }

  const amegoCredentials = credentials as AmegoCredentials;
  const payload = issuePayload as AmegoIssuePayload;
  validateAmegoCredentials(amegoCredentials);
  validateAmegoIssuePayload(payload);
  const rawJson = jsonText(payload, "AMEGO 開立資料");
  const body = makeAmegoFormBody(amegoCredentials.sellerTaxId, rawJson, amegoCredentials.appKey, nowSeconds());
  const response = await post(
    "amego", "issue", AMEGO_URLS.issue, body,
    { "Content-Type": "application/x-www-form-urlencoded" }, transport,
  );
  return amegoResult(decodeAmegoResponse(response, "issue"), "issue");
}

export async function voidEInvoice<P extends EInvoiceProvider>(
  provider: P,
  environment: EInvoiceEnvironment,
  credentials: EInvoiceCredentialsByProvider[P],
  voidPayload: EInvoiceVoidPayloadByProvider[P],
  fetcher?: EInvoiceFetcher,
): Promise<NormalizedEInvoiceResult> {
  assertEnvironment(environment);
  const transport = getFetcher(fetcher);

  if (provider === "ecpay") {
    const ecpayCredentials = credentials as EcpayCredentials;
    const payload = voidPayload as EcpayVoidPayload;
    validateEcpayCredentials(ecpayCredentials);
    validateVoidPayload("ecpay", payload);
    const data = {
      MerchantID: ecpayCredentials.merchantId,
      InvoiceNo: payload.invoiceNumber,
      InvoiceDate: normalizeEcpayInvoiceDate(payload.invoiceDate),
      Reason: payload.reason,
    };
    const body = makeEcpayOuterBody(data, ecpayCredentials);
    const response = await post(
      "ecpay", "void", ECPAY_URLS[environment].replace(/\/Issue$/, "/Invalid"), body,
      { "Content-Type": "application/json" }, transport,
    );
    decodeEcpayResponse(response, ecpayCredentials, "void");
    return resultFromEcpay({}, "void", payload.invoiceNumber);
  }

  const amegoCredentials = credentials as AmegoCredentials;
  const payload = voidPayload as AmegoVoidPayload;
  validateAmegoCredentials(amegoCredentials);
  validateVoidPayload("amego", payload);
  const rawJson = jsonText([{ CancelInvoiceNumber: payload.invoiceNumber, CancelReason: payload.reason }], "AMEGO 作廢資料");
  const body = makeAmegoFormBody(amegoCredentials.sellerTaxId, rawJson, amegoCredentials.appKey, nowSeconds());
  const response = await post(
    "amego", "void", AMEGO_URLS.void, body,
    { "Content-Type": "application/x-www-form-urlencoded" }, transport,
  );
  decodeAmegoResponse(response, "void");
  // AMEGO void responses may omit invoice_number; the caller already supplied it.
  return {
    invoiceNumber: payload.invoiceNumber,
    issuedAt: "",
    randomCode: "",
    barcodeString: "",
    leftQrString: "",
    rightQrString: "",
  };
}
