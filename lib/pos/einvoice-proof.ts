import CryptoJS from "crypto-js";
import type { InvoicePrintLine } from "./einvoice-print";

export type TaiwanDateParts = { year: number; month: number; day: number };

export type TaiwanInvoiceProofInput = {
  invoiceNumber: string;
  issuedAt: string;
  randomCode: string;
  totalAmount: number;
  salesAmount: number;
  sellerTaxId: string;
  buyerTaxId?: string;
  qrAesKey: string;
  lines: readonly InvoicePrintLine[];
};

export type TaiwanInvoiceProofData = {
  barcodeString: string;
  leftQrString: string;
  rightQrString: string;
};

const MOF_QR_IV = "Dt8lyToo17X/XkXaQvihuA==";
export const MOF_TEST_QR_AES_SEED = "11111111111111111111111111111111";

export function resolveInvoiceQrAesKey(environment: "test" | "production", configuredKey?: string): string {
  const key = configuredKey?.trim() ?? "";
  if (key) return key;
  return environment === "test" ? MOF_TEST_QR_AES_SEED : "";
}

function validCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 1912 || year > 2999 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function parseTaiwanInvoiceDateParts(value: string, fallbackDate = new Date()): TaiwanDateParts {
  const text = value.trim();
  const localFields = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T]\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?)?$/.exec(text);
  if (localFields) {
    const parts = { year: Number(localFields[1]), month: Number(localFields[2]), day: Number(localFields[3]) };
    if (validCalendarDate(parts.year, parts.month, parts.day)) return parts;
  }

  const date = new Date(text);
  if (Number.isFinite(date.getTime())) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Taipei",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(date);
    const part = (type: "year" | "month" | "day") => Number(parts.find((item) => item.type === type)?.value);
    const result = { year: part("year"), month: part("month"), day: part("day") };
    if (validCalendarDate(result.year, result.month, result.day)) return result;
  }

  const safeFallback = Number.isFinite(fallbackDate.getTime()) ? fallbackDate : new Date();
  return { year: safeFallback.getFullYear(), month: safeFallback.getMonth() + 1, day: safeFallback.getDate() };
}

export function formatTaiwanInvoicePeriod(value: string, fallbackDate = new Date()): string {
  const { year, month } = parseTaiwanInvoiceDateParts(value, fallbackDate);
  const firstMonth = Math.floor((month - 1) / 2) * 2 + 1;
  return `${year - 1911}年${String(firstMonth).padStart(2, "0")}-${String(firstMonth + 1).padStart(2, "0")}月`;
}

function normalizedInvoiceNumber(value: string): string {
  const invoiceNumber = value.trim().toUpperCase();
  if (!/^[A-Z]{2}\d{8}$/.test(invoiceNumber)) throw new Error("電子發票號碼必須是服務商回傳的 2 碼字軌與 8 碼數字。");
  return invoiceNumber;
}

function normalizedRandomCode(value: string): string {
  const randomCode = value.trim();
  if (!/^\d{4}$/.test(randomCode)) throw new Error("電子發票隨機碼必須是服務商回傳的 4 位數。");
  return randomCode;
}

export function buildInvoiceBarcodeString(invoiceNumber: string, issuedAt: string, randomCode: string, fallbackDate = new Date()): string {
  const invoice = normalizedInvoiceNumber(invoiceNumber);
  const random = normalizedRandomCode(randomCode);
  const date = parseTaiwanInvoiceDateParts(issuedAt, fallbackDate);
  const rocYear = date.year - 1911;
  if (rocYear < 1 || rocYear > 999) throw new Error("電子發票民國年份超出條碼格式範圍。");
  const periodMonth = Math.ceil(date.month / 2) * 2;
  return `${String(rocYear).padStart(3, "0")}${String(periodMonth).padStart(2, "0")}${invoice}${random}`;
}

function aesVerification(invoiceNumber: string, randomCode: string, aesKey: string): string {
  const keyText = aesKey.trim();
  if (!/^[\da-fA-F]{32}$/.test(keyText)) {
    throw new Error("財政部 QR Code AES 金鑰必須是店家自行取得的 32 位十六進位金鑰。");
  }
  const key = CryptoJS.enc.Hex.parse(keyText);
  const encrypted = CryptoJS.AES.encrypt(
    CryptoJS.enc.Utf8.parse(`${invoiceNumber}${randomCode}`),
    key,
    {
      iv: CryptoJS.enc.Base64.parse(MOF_QR_IV),
      mode: CryptoJS.mode.CBC,
      padding: CryptoJS.pad.Pkcs7,
    },
  ).ciphertext.toString(CryptoJS.enc.Base64);
  if (encrypted.length !== 24) throw new Error("財政部 QR AES 驗證資訊長度異常。");
  return encrypted;
}

function taxIdentifier(value: string | undefined, label: string, allowConsumer: boolean): string {
  const text = value?.trim() ?? "";
  if (!text && allowConsumer) return "00000000";
  if (!/^\d{8}$/.test(text)) throw new Error(`${label}必須是 8 位數統一編號。`);
  return text;
}

function amountHex(value: number, label: string): string {
  if (!Number.isSafeInteger(value) || value < 0 || value > 0xffffffff) {
    throw new Error(`${label}必須是 0 至 4,294,967,295 間的整數金額。`);
  }
  return value.toString(16).padStart(8, "0");
}

function decimalText(value: number): string {
  if (!Number.isFinite(value)) throw new Error("電子發票品項價格無效。");
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}

function itemName(value: string): string {
  const name = value.trim().replaceAll(":", "：");
  if (!name) throw new Error("電子發票品項名稱不可空白。");
  return name;
}

/**
 * Builds MOF domestic-invoice QR data from confirmed provider invoice values.
 * `salesAmount` is pre-tax; for consumer invoices whose tax cannot be separated,
 * pass 0 as specified by MOF. The AES key must be the merchant's MOF QR key.
 */
export function buildTaiwanInvoiceProofData(input: TaiwanInvoiceProofInput, fallbackDate = new Date()): TaiwanInvoiceProofData {
  const invoice = normalizedInvoiceNumber(input.invoiceNumber);
  const random = normalizedRandomCode(input.randomCode);
  const date = parseTaiwanInvoiceDateParts(input.issuedAt, fallbackDate);
  const rocYear = date.year - 1911;
  if (rocYear < 1 || rocYear > 999) throw new Error("電子發票民國年份超出 QR 格式範圍。");
  if (!Number.isSafeInteger(input.totalAmount) || input.totalAmount <= 0) throw new Error("電子發票總計額必須是正整數。");
  if (!Number.isSafeInteger(input.salesAmount) || input.salesAmount < 0) throw new Error("電子發票銷售額必須是非負整數。");
  if (!input.lines.length || input.lines.length > 9999) throw new Error("電子發票必須有 1 至 9,999 筆有效品項。");

  const sellerTaxId = taxIdentifier(input.sellerTaxId, "賣方統一編號", false);
  const buyerTaxId = taxIdentifier(input.buyerTaxId, "買方統一編號", true);
  const invoiceDate = `${String(rocYear).padStart(3, "0")}${String(date.month).padStart(2, "0")}${String(date.day).padStart(2, "0")}`;
  const verification = aesVerification(invoice, random, input.qrAesKey);
  const fixed77 = [
    invoice,
    invoiceDate,
    random,
    amountHex(input.salesAmount, "銷售額"),
    amountHex(input.totalAmount, "總計額"),
    buyerTaxId,
    sellerTaxId,
    verification,
  ].join("");
  if (fixed77.length !== 77) throw new Error("財政部 QR 左側固定資料長度不是 77 碼。");

  const items = input.lines.map((line) => {
    if (!Number.isFinite(line.quantity) || line.quantity <= 0) throw new Error("電子發票品項數量必須大於 0。");
    const unitPrice = line.amount / line.quantity;
    return `${itemName(line.name)}:${decimalText(line.quantity)}:${decimalText(unitPrice)}`;
  });
  const leftQrString = `${fixed77}:**********:${items.length}:${items.length}:1:`;
  const rightQrString = `**${items.join(":")}`;
  return {
    barcodeString: buildInvoiceBarcodeString(invoice, input.issuedAt, random, fallbackDate),
    leftQrString,
    rightQrString,
  };
}
