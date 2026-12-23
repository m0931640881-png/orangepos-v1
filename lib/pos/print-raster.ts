import { inflate } from "pako";
import type { PrinterBatchJob, PrinterBatchLine, PrinterFontMode } from "./types";
import { encodeBig5 } from "./big5-codec";
import type { PrintTicketTemplate, PrintTemplateField, PrintTemplateSnapshot, PrintTicketType } from "./print-template-cache";
import { encodePrinterPayloadForProfile } from "./printer-formatter";

export type RasterRow = {
  type: "text" | "rule";
  text?: string;
  align?: "left" | "center" | "right";
  fontSize?: number;
  bold?: boolean;
  indentDots?: number;
  heightDots?: number;
  widthRatio?: number;
};
export type RasterDocument = {
  widthDots: number;
  heightDots: number;
  rows: RasterRow[];
  boldExtraDots: number;
};
export type RasterPngRenderer = (document: RasterDocument) => Promise<string>;

const MAX_NATIVE_PAYLOAD_BYTES = 4 * 1024 * 1024;
const GS_V0 = [0x1d, 0x76, 0x30, 0x00] as const;
const CUT = [0x1d, 0x56, 0x42, 0x00] as const;
const FEED_LINES = [0x1b, 0x64, 0x04] as const;

function clean(value: unknown): string {
  return typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim() : "";
}
function enabled(template: PrintTicketTemplate, field: PrintTemplateField): boolean {
  return template.fields[field] !== false;
}
function money(value: number): string {
  return Math.round(Number.isFinite(value) ? value : 0).toLocaleString("en-US");
}
function formatClock(value: string): string {
  const date = new Date(value);
  if (!Number.isNaN(date.getTime())) {
    try { return new Intl.DateTimeFormat("zh-TW", { timeZone: "Asia/Taipei", hour: "2-digit", minute: "2-digit", hour12: false }).format(date); }
    catch { return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`; }
  }
  const match = value.match(/(?:T|\s)(\d{1,2}:\d{2})/);
  return match?.[1] ?? clean(value);
}
function totalQuantity(lines: readonly PrinterBatchLine[]): number {
  return lines.reduce((total, line) => total + Math.max(0, Math.trunc(line.quantity)), 0);
}
function lineAmount(line: PrinterBatchLine, includeQuantity = true): number {
  const base = line.gifted ? 0 : line.unitPrice;
  const addOns = line.choices.reduce((sum, choice) => sum + choice.unitPrice * choice.quantity, 0);
  return Math.round((base + addOns) * (includeQuantity ? line.quantity : 1));
}
function choiceText(choice: PrinterBatchLine["choices"][number], includePrice: boolean): string {
  if (choice.displayText?.trim()) return clean(choice.displayText);
  const quantity = choice.quantity > 1 ? `　${choice.quantity}` : "";
  const amount = Math.round(choice.unitPrice * choice.quantity);
  const price = includePrice && amount !== 0 ? ` (${amount > 0 ? "+" : ""}${amount})` : "";
  return `${clean(choice.optionName)}${quantity}${price}`.trim();
}
function orderContext(job: PrinterBatchJob): string {
  const order = job.order;
  const parts = [clean(order.mode)];
  if (order.mode === "內用" && order.tableName?.trim()) parts.push(`桌號 ${clean(order.tableName)}`);
  const remote = order.sourceType === "remote" && order.pickupNumber ? `線上點餐 ${clean(order.pickupNumber)}號` : "";
  if (remote) parts.push(remote);
  else if (order.pickupNumber) parts.push(`牌號 ${clean(order.pickupNumber)}`);
  return parts.filter(Boolean).join("　");
}
function safeLabelSize(job: PrinterBatchJob, template: PrintTicketTemplate): { widthMm: 35 | 40 | 50; heightMm: 25 | 30 } {
  const width = template.labelWidthMm ?? job.profile.labelWidthMm;
  const height = template.labelHeightMm ?? job.profile.labelHeightMm;
  if (width === 50 || (width === undefined && height === 30)) return { widthMm: 50, heightMm: 30 };
  if (width === 40) return { widthMm: 40, heightMm: 30 };
  return { widthMm: 35, heightMm: 25 };
}
function isTemplateField(value: string): value is PrintTemplateField {
  return ["storeName", "orderContext", "source", "time", "tableName", "pickupTime", "phone", "customerName", "items", "choices", "unitAmount", "amountDue", "totalQuantity", "received", "change", "paymentStatus", "note", "invoiceNumber", "carrierCode", "buyerTaxId", "footerFreeText", "stationName", "pickupNumber", "cupSequence"].includes(value);
}

function estimatedTextWidth(text: string, fontSize: number): number {
  return Array.from(text).reduce((width, char) => width + ((char.codePointAt(0) ?? 0) <= 0x00ff ? fontSize * 0.58 : fontSize), 0);
}
function wrapText(text: string, maxWidth: number, fontSize: number): string[] {
  const normalized = clean(text);
  if (!normalized) return [];
  const rows: string[] = [];
  let row = "";
  for (const character of Array.from(normalized)) {
    if (row && estimatedTextWidth(row + character, fontSize) > maxWidth) {
      rows.push(row);
      row = character;
    } else row += character;
  }
  if (row) rows.push(row);
  return rows;
}

/** Customization entries are atomic tokens: they wrap only between choices, never inside a choice name. */
export function wrapWholeTokens(tokens: readonly string[], maxWidth: number, fontSize: number): { text: string; fontSize?: number }[] {
  const result: { text: string; fontSize?: number }[] = [];
  let current: string[] = [];
  for (const input of tokens) {
    const token = clean(input);
    if (!token) continue;
    const candidate = [...current, token].join("、");
    if (current.length && estimatedTextWidth(candidate, fontSize) > maxWidth) {
      result.push({ text: current.join("、") });
      current = [];
    }
    if (!current.length && estimatedTextWidth(token, fontSize) > maxWidth) {
      result.push({ text: token, fontSize: Math.max(10, fontSize * maxWidth / estimatedTextWidth(token, fontSize)) });
      continue;
    }
    current.push(token);
  }
  if (current.length) result.push({ text: current.join("、") });
  return result;
}

function kindForJob(job: PrinterBatchJob): PrintTicketType | null {
  if (job.einvoice || job.profile.purpose === "einvoice") return null;
  if (job.profile.mode === "tspl" || job.profile.purpose === "label") return "label";
  if (job.ticketType === "pickup-ticket") return "callNumber";
  if (job.order.precheckout) return "hold";
  if (job.printFullOrder) return "receipt";
  return "kitchen";
}

function textRow(text: string, width: number, fontSize: number, align: RasterRow["align"] = "left", bold = false, indentDots = 0): RasterRow[] {
  const value = clean(text);
  if (!value) return [];
  const usable = Math.max(fontSize, width - indentDots - 12);
  return wrapText(value, usable, fontSize).map((line) => ({ type: "text", text: line, align, fontSize, bold, indentDots, heightDots: Math.ceil(fontSize * 1.36 + 4) }));
}
function addSection(sections: Map<string, RasterRow[]>, key: string, rows: RasterRow[]): void {
  if (rows.length) sections.set(key, [...(sections.get(key) ?? []), ...rows]);
}
function optionalRows(template: PrintTicketTemplate, field: PrintTemplateField, text: string, width: number, fontSize: number, align: RasterRow["align"] = "left", bold = false): RasterRow[] {
  // Empty values always suppress the entire row, including its label prefix.
  if (!enabled(template, field) || !clean(text)) return [];
  return textRow(text, width, fontSize, align, bold);
}
function orderItemText(line: PrinterBatchLine): string {
  const itemTotal = lineAmount(line);
  return `${clean(line.name)}　${Math.max(0, Math.trunc(line.quantity))}　${money(itemTotal)}`;
}
function choiceTokens(line: PrinterBatchLine, includePrice: boolean): string[] {
  return line.choices.map((choice) => choiceText(choice, includePrice)).filter(Boolean);
}
function makeDivider(width: number, template: PrintTicketTemplate): RasterRow {
  return { type: "rule", widthRatio: template.dividerWidthRatio, heightDots: 16 };
}
function orderHeaderSections(job: PrinterBatchJob, template: PrintTicketTemplate, width: number, scale: number): Map<string, RasterRow[]> {
  const sections = new Map<string, RasterRow[]>();
  const order = job.order;
  const normal = Math.max(12, Math.round(20 * scale));
  const title = Math.max(16, Math.round((template.titleFontSize ?? 30) * scale));
  addSection(sections, "storeName", optionalRows(template, "storeName", clean(order.storeName || "橘點 POS"), width, title, "center", true));
  addSection(sections, "orderContext", optionalRows(template, "orderContext", orderContext(job), width, normal + 6, "center", true));
  addSection(sections, "source", optionalRows(template, "source", order.sourceLabel ? `訂單來源：${clean(order.sourceLabel)}` : "", width, Math.max(12, normal - 3)));
  addSection(sections, "time", optionalRows(template, "time", `時間：${formatClock(order.createdAt)}`, width, Math.max(12, normal - 3)));
  addSection(sections, "tableName", optionalRows(template, "tableName", order.tableName ? `桌號：${clean(order.tableName)}` : "", width, normal));
  addSection(sections, "pickupTime", optionalRows(template, "pickupTime", order.pickupTime ? `取餐時間：${clean(order.pickupTime)}` : "", width, normal));
  addSection(sections, "phone", optionalRows(template, "phone", order.phoneNumber ? `電話：${clean(order.phoneNumber)}` : "", width, normal));
  addSection(sections, "customerName", optionalRows(template, "customerName", order.customerName ? `取餐人：${clean(order.customerName)}` : "", width, normal));
  return sections;
}

function buildOrderSections(job: PrinterBatchJob, template: PrintTicketTemplate, width: number, kind: "receipt" | "hold"): Map<string, RasterRow[]> {
  const sections = orderHeaderSections(job, template, width, template.fontSizeScale);
  const normal = Math.max(12, Math.round(20 * template.fontSizeScale));
  const innerWidth = width - 32;
  if (enabled(template, "items")) {
    for (const line of job.lines) {
      addSection(sections, "items", textRow(orderItemText(line), innerWidth, normal + 7, "left", true, 4));
      if (enabled(template, "choices")) {
        const tokens = choiceTokens(line, true);
        const wrapped = wrapWholeTokens(tokens, innerWidth - 14, Math.max(12, normal + 2));
        addSection(sections, "choices", wrapped.flatMap((entry) => textRow(entry.text, innerWidth - 14, Math.round(entry.fontSize ?? Math.max(12, normal - 2)), "left", true, 16)));
      }
    }
  }
  addSection(sections, "amountDue", optionalRows(template, "amountDue", `應收：${money(job.order.totalAmount)}`, width, normal + 6, "right", true));
  addSection(sections, "totalQuantity", optionalRows(template, "totalQuantity", `總數：${totalQuantity(job.lines)}`, width, normal + 6, "right", true));
  if (kind === "hold") {
    addSection(sections, "paymentStatus", optionalRows(template, "paymentStatus", "付款：尚未結帳", width, normal + 6, "center", true));
  } else {
    addSection(sections, "received", optionalRows(template, "received", `實收：${money(job.order.received)}`, width, normal + 6, "right", true));
    addSection(sections, "change", optionalRows(template, "change", `找零：${money(job.order.change)}`, width, normal + 6, "right", true));
  }
  addSection(sections, "note", optionalRows(template, "note", job.order.note ? `整單備註：${clean(job.order.note)}` : "", width, normal));
  const invoice = job.order.invoiceReceipt;
  if (invoice?.issueStatus === "issued") {
    const number = clean(invoice.invoiceNumber).replace(/^([A-Z]{2})(\d{8})$/i, "$1-$2");
    addSection(sections, "invoiceNumber", optionalRows(template, "invoiceNumber", number ? `發票號碼：${number}` : "", width, normal));
    addSection(sections, "carrierCode", optionalRows(template, "carrierCode", invoice.mode === "carrier" && invoice.carrierCode ? `載具：${clean(invoice.carrierCode)}` : "", width, normal));
    addSection(sections, "buyerTaxId", optionalRows(template, "buyerTaxId", invoice.mode === "business" && invoice.buyerTaxId ? `統編：${clean(invoice.buyerTaxId)}` : "", width, normal));
  }
  addSection(sections, "footerFreeText", optionalRows(template, "footerFreeText", template.footerFreeText, width, normal, "center"));
  return sections;
}

function configuredRows(sections: Map<string, RasterRow[]>, template: PrintTicketTemplate, width: number, defaultKeys: string[]): RasterRow[] {
  const keys = template.rows.length ? template.rows : defaultKeys;
  const hasDivider = keys.includes("divider");
  const output: RasterRow[] = [];
  const rendered = new Set<string>();
  for (const key of keys) {
    if (!hasDivider && output.length > 0 && ["items", "pickupNumber", "amountDue", "totalQuantity"].includes(key)) {
      output.push(makeDivider(width, template));
    }
    if (key === "divider") {
      output.push(makeDivider(width, template));
      continue;
    }
    if (!isTemplateField(key) || rendered.has(key)) continue;
    const rows = sections.get(key);
    if (rows?.length) output.push(...rows);
    rendered.add(key);
  }
  return output;
}
function documentOf(widthDots: number, rows: RasterRow[], template: PrintTicketTemplate): RasterDocument {
  const contentHeight = rows.reduce((sum, row) => sum + (row.heightDots ?? 24), 0);
  return { widthDots, heightDots: Math.max(1, contentHeight + 24), rows, boldExtraDots: template.boldExtraDots };
}
function printerPaperWidthDots(job: PrinterBatchJob, template: PrintTicketTemplate): number {
  return (template.paperWidthMm ?? job.profile.paperWidth ?? 80) === 58 ? 384 : 576;
}
function buildReceiptDocument(job: PrinterBatchJob, template: PrintTicketTemplate, kind: "receipt" | "hold"): RasterDocument {
  const widthDots = printerPaperWidthDots(job, template);
  const sections = buildOrderSections(job, template, widthDots, kind);
  const rows = configuredRows(sections, template, widthDots, kind === "hold"
    ? ["storeName", "orderContext", "source", "time", "phone", "customerName", "pickupTime", "divider", "items", "divider", "amountDue", "paymentStatus", "note", "footerFreeText"]
    : ["storeName", "orderContext", "source", "time", "phone", "customerName", "pickupTime", "divider", "items", "divider", "amountDue", "totalQuantity", "received", "change", "note", "invoiceNumber", "carrierCode", "buyerTaxId", "footerFreeText"]);
  return documentOf(widthDots, rows, template);
}
function buildKitchenDocuments(job: PrinterBatchJob, template: PrintTicketTemplate): RasterDocument[] {
  const widthDots = printerPaperWidthDots(job, template);
  const normal = Math.max(14, Math.round(22 * template.fontSizeScale));
  const title = Math.max(18, Math.round((template.titleFontSize ?? 32) * template.fontSizeScale));
  const makeRows = (lines: readonly PrinterBatchLine[]): RasterRow[] => {
    const sections = new Map<string, RasterRow[]>();
    addSection(sections, "stationName", optionalRows(template, "stationName", `【${clean(job.profile.name || "製作單")}】`, widthDots, title, "center", true));
    addSection(sections, "source", optionalRows(template, "source", job.order.sourceLabel ? `【${clean(job.order.sourceLabel)}】` : "", widthDots, Math.max(12, normal - 3), "center", true));
    addSection(sections, "orderContext", optionalRows(template, "orderContext", orderContext(job), widthDots, normal + 6, "center", true));
    addSection(sections, "time", optionalRows(template, "time", `時間：${formatClock(job.order.createdAt)}`, widthDots, Math.max(12, normal - 3), "center"));
    addSection(sections, "phone", optionalRows(template, "phone", job.order.mode === "電話" && job.order.phoneNumber ? `電話：${clean(job.order.phoneNumber)}` : "", widthDots, normal));
    if (enabled(template, "items")) for (const line of lines) {
      addSection(sections, "items", textRow(`${clean(line.name)}　${Math.max(0, Math.trunc(line.quantity))}`, widthDots - 32, normal + 7, "left", true));
      if (enabled(template, "choices")) {
        const choices = wrapWholeTokens(choiceTokens(line, false), widthDots - 48, Math.max(12, normal + 2));
        addSection(sections, "choices", choices.flatMap((entry) => textRow(entry.text, widthDots - 48, Math.round(entry.fontSize ?? Math.max(12, normal - 2)), "left", true, 16)));
      }
    }
    addSection(sections, "totalQuantity", optionalRows(template, "totalQuantity", `總數量：${totalQuantity(lines)}`, widthDots, title, "center", true));
    addSection(sections, "note", optionalRows(template, "note", job.order.note ? `整單備註：${clean(job.order.note)}` : "", widthDots, normal, "left", true));
    addSection(sections, "footerFreeText", optionalRows(template, "footerFreeText", template.footerFreeText, widthDots, normal, "center"));
    return configuredRows(sections, template, widthDots, ["stationName", "source", "orderContext", "time", "phone", "divider", "items", "totalQuantity", "note", "footerFreeText"]);
  };
  if (template.cutMode === "one-item-one-cut") {
    return job.lines.flatMap((line) => Array.from({ length: Math.max(1, Math.trunc(line.quantity)) }, () => documentOf(widthDots, makeRows([{ ...line, quantity: 1 }]), template)));
  }
  return [documentOf(widthDots, makeRows(job.lines), template)];
}
function buildCallNumberDocument(job: PrinterBatchJob, template: PrintTicketTemplate): RasterDocument {
  const widthDots = printerPaperWidthDots(job, template);
  const normal = Math.max(14, Math.round(22 * template.fontSizeScale));
  const sections = new Map<string, RasterRow[]>();
  const number = clean(job.order.pickupNumber || job.order.number);
  const label = job.order.mode === "內用" && job.order.tableName ? `桌號 ${clean(job.order.tableName)}` : `取餐號 ${number}`;
  const preferredNumberFont = Math.max(18, Math.round((template.numberFontSize ?? 72) * template.fontSizeScale));
  const numberFont = Math.max(18, Math.min(preferredNumberFont, Math.floor(preferredNumberFont * (widthDots - 24) / Math.max(1, estimatedTextWidth(label, preferredNumberFont)))));
  addSection(sections, "storeName", optionalRows(template, "storeName", clean(job.order.storeName || "橘點 POS"), widthDots, Math.max(20, Math.round((template.titleFontSize ?? 34) * template.fontSizeScale)), "center", true));
  addSection(sections, "pickupNumber", optionalRows(template, "pickupNumber", label, widthDots, numberFont, "center", true));
  addSection(sections, "amountDue", optionalRows(template, "amountDue", `應收總數：${money(job.order.totalAmount)}`, widthDots, normal + 6, "center", true));
  addSection(sections, "time", optionalRows(template, "time", `時間：${formatClock(job.order.createdAt)}`, widthDots, normal, "center"));
  addSection(sections, "footerFreeText", optionalRows(template, "footerFreeText", template.footerFreeText, widthDots, normal, "center"));
  return documentOf(widthDots, configuredRows(sections, template, widthDots, ["storeName", "pickupNumber", "amountDue", "time", "footerFreeText"]), template);
}
function buildLabelDocuments(job: PrinterBatchJob, template: PrintTicketTemplate): RasterDocument[] {
  const size = safeLabelSize(job, template);
  const widthDots = size.widthMm * 8;
  const heightDots = size.heightMm * 8;
  const margin = 12;
  const maxWidth = widthDots - margin * 2;
  const normal = Math.max(10, Math.round(16 * template.fontSizeScale));
  const rowsForLabel = (line: PrinterBatchLine, index: number, count: number): RasterRow[] => {
    const sections = new Map<string, RasterRow[]>();
    addSection(sections, "storeName", optionalRows(template, "storeName", clean(job.order.storeName), widthDots, Math.max(10, normal - 1), "center", true));
    addSection(sections, "pickupNumber", optionalRows(template, "pickupNumber", job.order.pickupNumber ? `牌號 ${clean(job.order.pickupNumber)}` : "", widthDots, normal, "center", true));
    addSection(sections, "items", optionalRows(template, "items", clean(line.name), maxWidth, normal + 1, "center", true));
    addSection(sections, "unitAmount", optionalRows(template, "unitAmount", money(lineAmount(line, false)), widthDots, normal, "center", true));
    if (enabled(template, "choices")) {
      const choices = wrapWholeTokens(choiceTokens(line, true), maxWidth, Math.max(10, normal - 2));
      addSection(sections, "choices", choices.flatMap((entry) => textRow(entry.text, maxWidth, Math.round(entry.fontSize ?? Math.max(10, normal - 2)), "center")));
    }
    addSection(sections, "cupSequence", optionalRows(template, "cupSequence", `(${index}/${count})`, widthDots, normal, "center", true));
    addSection(sections, "footerFreeText", optionalRows(template, "footerFreeText", template.footerFreeText, widthDots, Math.max(10, normal - 2), "center"));
    const rows = configuredRows(sections, template, widthDots, ["storeName", "pickupNumber", "items", "unitAmount", "choices", "cupSequence", "footerFreeText"]);
    const totalHeight = rows.reduce((sum, row) => sum + (row.heightDots ?? 24), 0);
    if (totalHeight > heightDots - margin * 2) {
      const ratio = (heightDots - margin * 2) / totalHeight;
      return rows.map((row) => row.type === "text" ? { ...row, fontSize: Math.max(8, Math.floor((row.fontSize ?? normal) * ratio)), heightDots: Math.max(10, Math.floor((row.heightDots ?? normal * 1.36) * ratio)) } : row);
    }
    return rows;
  };
  const documents: RasterDocument[] = [];
  for (const line of job.lines) {
    const count = Math.max(1, Math.trunc(line.quantity));
    for (let serial = 1; serial <= count; serial += 1) {
      documents.push({ widthDots, heightDots, rows: rowsForLabel({ ...line, quantity: 1 }, serial, count), boldExtraDots: template.boldExtraDots });
    }
  }
  return documents;
}

export function buildRasterDocuments(job: PrinterBatchJob, snapshot: PrintTemplateSnapshot): { kind: PrintTicketType; documents: RasterDocument[] } | null {
  const kind = kindForJob(job);
  if (!kind) return null; // Dedicated electronic-invoice proof jobs stay byte-for-byte on the existing path.
  const template = snapshot.templates[kind];
  if (!template?.enabled) return null;
  if (kind === "label") return { kind, documents: buildLabelDocuments(job, template) };
  if (kind === "kitchen") return { kind, documents: buildKitchenDocuments(job, template) };
  if (kind === "callNumber") return { kind, documents: [buildCallNumberDocument(job, template)] };
  return { kind, documents: [buildReceiptDocument(job, template, kind)] };
}

function concatBytes(chunks: readonly Uint8Array[]): Uint8Array {
  const size = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  if (size > MAX_NATIVE_PAYLOAD_BYTES) throw new Error("Raster 列印資料超過原生列印服務 4 MiB 上限。");
  const result = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.length; }
  return result;
}

function base64ToBytes(base64: string): Uint8Array {
  const normalized = base64.replace(/^data:image\/png;base64,/, "").replace(/\s/g, "");
  const binary = globalThis.atob(normalized);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}
function uint32(bytes: Uint8Array, offset: number): number {
  return (((bytes[offset]! * 0x1000000) + (bytes[offset + 1]! << 16) + (bytes[offset + 2]! << 8) + bytes[offset + 3]!) >>> 0);
}
function paeth(left: number, above: number, upperLeft: number): number {
  const estimate = left + above - upperLeft;
  const leftDistance = Math.abs(estimate - left);
  const aboveDistance = Math.abs(estimate - above);
  const diagonalDistance = Math.abs(estimate - upperLeft);
  return leftDistance <= aboveDistance && leftDistance <= diagonalDistance ? left : aboveDistance <= diagonalDistance ? above : upperLeft;
}

type DecodedPng = { width: number; height: number; rgba: Uint8Array };
export function decodePngBase64(base64: string): DecodedPng {
  const png = base64ToBytes(base64);
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  if (png.length < 33 || signature.some((value, index) => png[index] !== value)) throw new Error("Raster renderer 回傳的不是有效 PNG。");
  let width = 0; let height = 0; let bitDepth = 0; let colorType = 0; let interlace = 0;
  const compressed: Uint8Array[] = [];
  let palette: Uint8Array | undefined;
  let transparency: Uint8Array | undefined;
  for (let offset = 8; offset + 12 <= png.length;) {
    const length = uint32(png, offset);
    if (length > png.length - offset - 12) throw new Error("Raster PNG chunk 長度無效。");
    const type = String.fromCharCode(png[offset + 4]!, png[offset + 5]!, png[offset + 6]!, png[offset + 7]!);
    const data = png.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") {
      width = uint32(data, 0); height = uint32(data, 4); bitDepth = data[8]!; colorType = data[9]!; interlace = data[12]!;
    } else if (type === "IDAT") compressed.push(data);
    else if (type === "PLTE") palette = data;
    else if (type === "tRNS") transparency = data;
    offset += length + 12;
    if (type === "IEND") break;
  }
  if (!width || !height || width * height > 12_000_000 || bitDepth !== 8 || interlace !== 0) throw new Error("Raster PNG 尺寸、色深或 interlace 格式不支援。");
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 0 ? 1 : colorType === 4 ? 2 : colorType === 3 ? 1 : 0;
  if (!channels || (colorType === 3 && !palette)) throw new Error("Raster PNG 色彩格式不支援。");
  const rowBytes = width * channels;
  const filtered = inflate(concatBytes(compressed));
  if (filtered.length !== height * (rowBytes + 1)) throw new Error("Raster PNG 解壓後資料長度錯誤。");
  const raw = new Uint8Array(height * rowBytes);
  for (let y = 0; y < height; y += 1) {
    const filter = filtered[y * (rowBytes + 1)]!;
    const src = y * (rowBytes + 1) + 1;
    const dst = y * rowBytes;
    for (let x = 0; x < rowBytes; x += 1) {
      const value = filtered[src + x]!;
      const left = x >= channels ? raw[dst + x - channels]! : 0;
      const above = y > 0 ? raw[dst + x - rowBytes]! : 0;
      const upperLeft = y > 0 && x >= channels ? raw[dst + x - rowBytes - channels]! : 0;
      const predictor = filter === 0 ? 0 : filter === 1 ? left : filter === 2 ? above : filter === 3 ? Math.floor((left + above) / 2) : filter === 4 ? paeth(left, above, upperLeft) : NaN;
      if (!Number.isFinite(predictor)) throw new Error("Raster PNG 使用未知 filter。");
      raw[dst + x] = (value + predictor) & 0xff;
    }
  }
  const rgba = new Uint8Array(width * height * 4);
  for (let index = 0; index < width * height; index += 1) {
    const source = index * channels; const target = index * 4;
    if (colorType === 6) rgba.set(raw.subarray(source, source + 4), target);
    else if (colorType === 2) { rgba[target] = raw[source]!; rgba[target + 1] = raw[source + 1]!; rgba[target + 2] = raw[source + 2]!; rgba[target + 3] = 255; }
    else if (colorType === 0) { rgba[target] = raw[source]!; rgba[target + 1] = raw[source]!; rgba[target + 2] = raw[source]!; rgba[target + 3] = 255; }
    else if (colorType === 4) { rgba[target] = raw[source]!; rgba[target + 1] = raw[source]!; rgba[target + 2] = raw[source]!; rgba[target + 3] = raw[source + 1]!; }
    else {
      const paletteIndex = raw[source]!; const color = paletteIndex * 3;
      if (color + 2 >= palette!.length) throw new Error("Raster PNG palette index 無效。");
      rgba[target] = palette![color]!; rgba[target + 1] = palette![color + 1]!; rgba[target + 2] = palette![color + 2]!; rgba[target + 3] = transparency?.[paletteIndex] ?? 255;
    }
  }
  return { width, height, rgba };
}

export function encodeGsV0Raster(width: number, height: number, rgba: Uint8Array, boldExtraDots = 1, threshold = 172): Uint8Array {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 0xffff || height > 0xffff || rgba.length !== width * height * 4) {
    throw new Error("Raster 像素尺寸或 RGBA 長度無效。");
  }
  const rowBytes = Math.ceil(width / 8);
  const bitmap = new Uint8Array(width * height);
  for (let index = 0; index < width * height; index += 1) {
    const at = index * 4;
    const alpha = rgba[at + 3]!;
    const gray = Math.round((rgba[at]! * 299 + rgba[at + 1]! * 587 + rgba[at + 2]! * 114) / 1000);
    const composite = Math.round((gray * alpha + 255 * (255 - alpha)) / 255);
    if (composite < threshold) bitmap[index] = 1;
  }
  const bold = Math.max(0, Math.min(2, Math.trunc(boldExtraDots)));
  if (bold) {
    for (let y = 0; y < height; y += 1) {
      for (let x = width - 1; x >= 0; x -= 1) {
        if (!bitmap[y * width + x]) continue;
        for (let extra = 1; extra <= bold && x + extra < width; extra += 1) bitmap[y * width + x + extra] = 1;
      }
    }
  }
  const raster = new Uint8Array(rowBytes * height);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    if (bitmap[y * width + x]) raster[y * rowBytes + Math.floor(x / 8)]! |= 0x80 >> (x % 8);
  }
  const command = new Uint8Array(8 + raster.length);
  command.set(GS_V0, 0);
  command[4] = rowBytes & 0xff; command[5] = (rowBytes >> 8) & 0xff;
  command[6] = height & 0xff; command[7] = (height >> 8) & 0xff;
  command.set(raster, 8);
  return command;
}

export function pngBase64ToGsV0(base64: string, boldExtraDots = 1): Uint8Array {
  const decoded = decodePngBase64(base64);
  return encodeGsV0Raster(decoded.width, decoded.height, decoded.rgba, boldExtraDots);
}

function pageEnd(cut: boolean): Uint8Array {
  return Uint8Array.from(cut ? [...FEED_LINES, ...CUT] : [0x0a, 0x0a]);
}
function concatPayload(chunks: Uint8Array[]): Uint8Array {
  return concatBytes([Uint8Array.from([0x1b, 0x40]), ...chunks]);
}

function displayWidth(text: string): number {
  return Array.from(text).reduce((sum, char) => sum + ((char.codePointAt(0) ?? 0) <= 0xff ? 1 : 2), 0);
}
function wrapNativeText(text: string, maxColumns: number): string[] {
  const output: string[] = [];
  let row = "";
  let width = 0;
  for (const char of Array.from(text)) {
    const charWidth = (char.codePointAt(0) ?? 0) <= 0xff ? 1 : 2;
    if (row && width + charWidth > maxColumns) { output.push(row); row = ""; width = 0; }
    row += char;
    width += charWidth;
  }
  if (row) output.push(row);
  return output;
}
function escPosDocumentText(document: RasterDocument, fontMode?: PrinterFontMode): string {
  const columns = document.widthDots === 384 ? 32 : document.widthDots === 576 ? 42 : Math.max(16, Math.floor(document.widthDots / 13.7));
  const chunks = ["\x1b@", ...(fontMode === "utf8" ? [] : ["\x1c&"])];
  for (const row of document.rows) {
    if (row.type === "rule") {
      const width = Math.max(1, Math.floor(columns * Math.max(0.1, Math.min(1, row.widthRatio ?? 0.66))));
      chunks.push(`\x1b3\x22\x1ba\x00${"-".repeat(width)}\n\x1d!\x00\x1bE\x00\x1b2`);
      continue;
    }
    if (!row.text) continue;
    const fontSize = row.fontSize ?? 18;
    const scale = Math.max(1, Math.min(8, Math.ceil(fontSize / 24)));
    const size = scale - 1;
    const font = `\x1d!${String.fromCharCode((size << 4) | size)}`;
    const lineSpacing = `\x1b3${String.fromCharCode(Math.min(255, Math.max(32, scale * 24)))}`;
    const indent = Math.max(0, Math.round((row.indentDots ?? 0) / 12));
    const capacity = Math.max(1, Math.floor(columns / scale) - indent);
    const wrapped = wrapNativeText(row.text, capacity);
    for (const part of wrapped) {
      const text = `${" ".repeat(indent)}${part}`;
      chunks.push(`${lineSpacing}\x1ba${row.align === "center" ? "\x01" : row.align === "right" ? "\x02" : "\x00"}${font}\x1bE${row.bold ? "\x01" : "\x00"}${text}\n\x1bE\x00\x1d!\x00\x1b2`);
    }
  }
  chunks.push("\x1b2\x1d!\x00\x1bE\x00\x1bd\x04\x1dVB\x00");
  return chunks.join("");
}

function tsplDocumentText(job: PrinterBatchJob, document: RasterDocument): string {
  const templateWidth = document.widthDots / 8;
  const templateHeight = document.heightDots / 8;
  const gap = Math.max(0, Math.min(10, job.profile.labelGapMm ?? 2));
  const chunks = [`SIZE ${templateWidth} mm,${templateHeight} mm\r\n`, `GAP ${gap} mm,0\r\n`, "DIRECTION 1\r\n", "CLS\r\n"];
  let y = 8;
  for (const row of document.rows) {
    if (row.type === "rule") { y += Math.max(2, Math.round((row.heightDots ?? 12) / 2)); continue; }
    if (!row.text) continue;
    const size = row.fontSize ?? 14;
    const scale = size >= 20 ? 2 : 1;
    const text = row.text.replace(/[\r\n\t]/g, " ").replace(/"/g, "'");
    const widthDots = displayWidth(text) * 12 * scale;
    const x = row.align === "center" ? Math.max(0, Math.floor((document.widthDots - widthDots) / 2)) : row.align === "right" ? Math.max(0, document.widthDots - widthDots - 8) : Math.max(8, row.indentDots ?? 0);
    chunks.push(`TEXT ${x},${y},\"TST24.BF2\",0,${scale},${scale},\"${text}\"\r\n`);
    y += Math.max(12, Math.round((row.heightDots ?? size * 1.36) * 0.65));
  }
  chunks.push("PRINT 1,1\r\n");
  return chunks.join("");
}

function jobWithBytes(job: PrinterBatchJob, bytes: Uint8Array, suffix?: string, marker = "[Native BIG5 text]"): PrinterBatchJob {
  return {
    ...job,
    ...(suffix ? { id: `${job.id}:ticket:${suffix}` } : {}),
    payloadBytesOverride: bytes,
    payloadOverride: marker,
  };
}

/** Prefer native text whenever the document is fully Big5 encodable; raster is a multilingual fallback only. */
export async function rasterizePrinterBatchJobs(
  jobs: readonly PrinterBatchJob[],
  snapshot: PrintTemplateSnapshot,
  renderPng: RasterPngRenderer,
  localKitchenCutMode: PrintTemplateSnapshot["templates"]["kitchen"]["cutMode"] = "whole-order",
): Promise<PrinterBatchJob[]> {
  const output: PrinterBatchJob[] = [];
  for (const job of jobs) {
    const kind = kindForJob(job);
    if (!kind) { output.push(job); continue; }
    const sourceTemplate = snapshot.templates[kind];
    if (!sourceTemplate?.enabled) continue;
    const template = kind === "kitchen" && !sourceTemplate.cutModeConfigured
      ? { ...sourceTemplate, cutMode: localKitchenCutMode }
      : sourceTemplate;
    const effectiveSnapshot = template === sourceTemplate
      ? snapshot
      : { ...snapshot, templates: { ...snapshot.templates, kitchen: template } };
    const raster = buildRasterDocuments(job, effectiveSnapshot);
    if (!raster || raster.documents.length === 0) continue;

    const nativeChunks: Uint8Array[] = [];
    let useNativeText = true;
    for (const document of raster.documents) {
      try {
        const text = job.profile.mode === "tspl" ? tsplDocumentText(job, document) : escPosDocumentText(document, job.profile.fontMode);
        // Raster is a fallback specifically for content not fully representable in Big5,
        // even when the selected printer profile uses another native text encoding.
        encodeBig5(text);
        nativeChunks.push(encodePrinterPayloadForProfile(job.profile.mode, job.profile.fontMode, text));
      } catch {
        useNativeText = false;
        break;
      }
    }
    const splitPerItem = kind === "kitchen" && template.cutMode === "one-item-one-cut";
    if (useNativeText) {
      if (splitPerItem) {
        raster.documents.forEach((_, index) => {
          if (nativeChunks[index]!.length > MAX_NATIVE_PAYLOAD_BYTES) throw new Error(`「${job.profile.name}」單張原生文字資料超過 4 MiB。`);
          output.push(jobWithBytes(job, nativeChunks[index]!, String(index + 1)));
        });
      } else {
        const bytes = concatBytes(nativeChunks);
        if (bytes.length > MAX_NATIVE_PAYLOAD_BYTES) throw new Error(`「${job.profile.name}」原生文字資料超過 4 MiB，請縮短單據或分批列印。`);
        output.push(jobWithBytes(job, bytes));
      }
      continue;
    }

    const rasterChunks: Uint8Array[] = [];
    for (const document of raster.documents) {
      const png = await renderPng(document);
      rasterChunks.push(pngBase64ToGsV0(png, template.boldExtraDots), pageEnd(true));
    }
    if (splitPerItem) {
      let offset = 0;
      raster.documents.forEach((_, index) => {
        // Each kitchen item is a separate printer job so the existing 350ms per-endpoint pause remains effective.
        const bytes = concatPayload(rasterChunks.slice(offset, offset + 2));
        if (bytes.length > MAX_NATIVE_PAYLOAD_BYTES) throw new Error(`「${job.profile.name}」單張 raster 資料超過 4 MiB。`);
        output.push(jobWithBytes(job, bytes, String(index + 1), "[GS v 0 raster]"));
        offset += 2;
      });
    } else {
      const bytes = concatPayload(rasterChunks);
      if (bytes.length > MAX_NATIVE_PAYLOAD_BYTES) throw new Error(`「${job.profile.name}」單據 raster 資料超過 4 MiB，請縮短單據或分批列印。`);
      output.push(jobWithBytes(job, bytes, undefined, "[GS v 0 raster]"));
    }
  }
  return output;
}

export function rasterDocumentSvgMarkup(document: RasterDocument): string {
  let y = 12;
  const elements = [`<rect width="${document.widthDots}" height="${document.heightDots}" fill="#fff"/>`];
  for (const row of document.rows) {
    const height = row.heightDots ?? 24;
    if (row.type === "rule") {
      const ruleWidth = Math.round(document.widthDots * Math.max(0.1, Math.min(1, row.widthRatio ?? 0.66)));
      const x = Math.round((document.widthDots - ruleWidth) / 2);
      const centerY = y + Math.floor(height / 2);
      elements.push(`<path d="M${x} ${centerY} H${x + ruleWidth}" fill="none" stroke="#000" stroke-width="2" stroke-dasharray="6 6"/>`);
    } else if (row.text) {
      const fontSize = row.fontSize ?? 20;
      const anchor = row.align === "center" ? "middle" : row.align === "right" ? "end" : "start";
      const x = row.align === "center" ? document.widthDots / 2 : row.align === "right" ? document.widthDots - 12 : 12 + (row.indentDots ?? 0);
      const text = row.text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      elements.push(`<text x="${x}" y="${y + Math.ceil((height + fontSize * 0.72) / 2)}" font-family="sans-serif" font-size="${fontSize}" font-weight="${row.bold ? 800 : 500}" text-anchor="${anchor}" fill="#000">${text}</text>`);
    }
    y += height;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${document.widthDots}" height="${document.heightDots}" viewBox="0 0 ${document.widthDots} ${document.heightDots}">${elements.join("")}</svg>`;
}
