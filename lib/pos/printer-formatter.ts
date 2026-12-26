import {
  createDefaultPrinterLineVisibility,
  createDefaultPrinterLineFontSizes,
  createDefaultPrinterLineFontWeights,
  createDefaultReceiptColumnOffsets,
  lineUnitTotal,
  type EscPosFontSize,
  type PrinterLineVisibility,
  type PrinterBatchJob,
  type PrinterFontMode,
  type TsplFontScale,
} from "./types";
import { encodeBig5 } from "./big5-codec";
import { encodeGBK } from "./gbk-codec";
import { Converter } from "opencc-js";
import { buildCode39Segments } from "./einvoice-print";
import { buildInvoiceBarcodeString, formatTaiwanInvoicePeriod } from "./einvoice-proof";
import QRCode from "qrcode";
import type { PrintTemplateField, PrintTicketTemplate } from "./print-template-cache";

const toSimplifiedChinese = Converter({ from: "tw", to: "cn" });

const ESC = "\x1b";
const GS = "\x1d";
const LF = "\n";
const TSPL_FONT = "TST24.BF2";

export const TSPL_LABEL_POSITIONS = {
  marginDots: 16,
  headerY: 16,
  productY: 48,
  choicesY: 92,
  footerPhoneY: 138,
  footerAddressY: 160,
  sequenceY: 160,
} as const;

function cleanText(value: unknown): string {
  return String(value ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .trim();
}

function remotePickupLabel(job: PrinterBatchJob): string | undefined {
  if (job.order.sourceType !== "remote" || !job.order.pickupNumber) return undefined;
  const number = cleanText(job.order.pickupNumber).replace(/^線上點餐\s*/u, "").replace(/\s*[號号]$/u, "").trim();
  return number ? `線上點餐 ${number}號` : undefined;
}

function charWidth(character: string): number {
  const codePoint = character.codePointAt(0) ?? 0;
  if (/[\p{M}\p{Cf}]/u.test(character) || (codePoint >= 0xfe00 && codePoint <= 0xfe0f) || (codePoint >= 0xe0100 && codePoint <= 0xe01ef)) return 0;
  if (codePoint <= 0x00ff || (codePoint >= 0xff61 && codePoint <= 0xff9f)) return 1;
  if (
    (codePoint >= 0x1100 && codePoint <= 0x11ff) ||
    (codePoint >= 0x2e80 && codePoint <= 0xa4cf) ||
    (codePoint >= 0xac00 && codePoint <= 0xd7af) ||
    (codePoint >= 0xf900 && codePoint <= 0xfaff) ||
    (codePoint >= 0xfe10 && codePoint <= 0xfe6f) ||
    (codePoint >= 0xff01 && codePoint <= 0xff60) ||
    (codePoint >= 0xffe0 && codePoint <= 0xffe6) ||
    (codePoint >= 0x1f000 && codePoint <= 0x1faff) ||
    (codePoint >= 0x20000 && codePoint <= 0x3fffd)
  ) return 2;
  return 1;
}

function displayWidth(value: string): number {
  return Array.from(value).reduce(
    (sum, character) => sum + charWidth(character),
    0,
  );
}

export function getPrinterDisplayWidth(value: string): number {
  return displayWidth(value);
}

function fitColumns(value: string, columns: number): string {
  let result = "";
  let width = 0;
  for (const character of Array.from(value)) {
    const next = charWidth(character);
    if (width + next > columns) break;
    result += character;
    width += next;
  }
  return result;
}

function wrapColumns(value: string, columns: number): string[] {
  const rows: string[] = [];
  let row = "";
  let width = 0;
  for (const character of Array.from(value)) {
    const next = charWidth(character);
    if (row && width + next > columns) {
      rows.push(row);
      row = "";
      width = 0;
    }
    row += character;
    width += next;
  }
  if (row) rows.push(row);
  return rows.length ? rows : [""];
}

function horizontalScale(size: EscPosFontSize): number {
  if (size === "doubleHeight") return 1;
  if (size === "doubleWidthHeight") return 2;
  return 1;
}

function fontCommand(size: EscPosFontSize): string {
  if (size === "doubleHeight") return `${GS}!\x01`;
  if (size === "doubleWidthHeight") return `${GS}!\x11`;
  return `${GS}!\x00`;
}

function scaledLine(text: string, size: EscPosFontSize, bold = false): string {
  return `${fontCommand(size)}${ESC}E${bold ? "\x01" : "\x00"}${text}`;
}

function formatTime(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return cleanText(value);
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

type EInvoiceTextParts = { beforeBarcode: string; afterBarcode: string };

function getEInvoiceTextParts(job: PrinterBatchJob): EInvoiceTextParts {
  const invoice = job.einvoice;
  if (job.profile.purpose !== "einvoice" || job.profile.mode !== "escpos") throw new Error("電子發票列印工作必須使用 ESC/POS 電子發票機。");
  if (!invoice || !invoice.invoiceNumber.trim() || !invoice.issuedAt.trim() || !/^\d{4}$/.test(invoice.randomCode.trim()) || !/^\d{8}$/.test(invoice.sellerTaxId.trim()) || !invoice.sellerName.trim()) {
    throw new Error("電子發票證明聯缺少服務商確認的完整發票資料。");
  }
  if (!Number.isInteger(invoice.totalAmount) || invoice.totalAmount <= 0) throw new Error("電子發票總額無效，無法列印證明聯。");
  if (!invoice.lines?.length || invoice.lines.some((line) => !line.name.trim() || !Number.isInteger(line.quantity) || line.quantity < 1 || !Number.isFinite(line.amount))) {
    throw new Error("電子發票缺少有效交易明細，拒絕列印不完整證明聯。");
  }
  if (invoice.buyerTaxId?.trim() && !/^\d{8}$/.test(invoice.buyerTaxId.trim())) throw new Error("買方統編格式無效，無法列印證明聯。");
  const barcode = invoice.barcodeString.trim().toUpperCase().replaceAll("*", "");
  let expectedBarcode = "";
  try { expectedBarcode = buildInvoiceBarcodeString(invoice.invoiceNumber, invoice.issuedAt, invoice.randomCode); } catch { /* Report the proof validation below. */ }
  if (!buildCode39Segments(barcode) || barcode.length !== 19 || barcode !== expectedBarcode) throw new Error("電子發票條碼不是與服務商發票資料相符的 19 碼 Code39 資料，請勿列印不完整證明聯。");
  for (const qr of [invoice.leftQrString, invoice.rightQrString]) {
    if (!qr.trim() || /[\u0000-\u001f\u007f]/.test(qr) || qr.length > 700) throw new Error("電子發票缺少有效的服務商 QR 資料，拒絕列印不完整證明聯。");
  }
  if (!invoice.leftQrString.startsWith(invoice.invoiceNumber) || !invoice.rightQrString.startsWith("**")) throw new Error("電子發票左右 QR 字串不符合財政部證明聯格式。");
  const columns = job.profile.paperWidth === 80 ? 42 : 32;
  const centered = (text: string, size: EscPosFontSize = "standard", bold = false) => {
    const capacity = Math.max(1, Math.floor(columns / horizontalScale(size)));
    return `${ESC}a\x01${scaledLine(fitColumns(cleanText(text), capacity), size, bold)}${LF}${ESC}a\x00${fontCommand("standard")}${ESC}E\x00`;
  };
  const row = (label: string, value: string) => {
    const left = cleanText(label);
    const right = cleanText(value);
    const rightText = fitColumns(right, Math.max(1, columns - displayWidth(left) - 1));
    return `${left}${" ".repeat(Math.max(1, columns - displayWidth(left) - displayWidth(rightText)))}${rightText}${LF}`;
  };
  const pairedRow = (leftValue: string, rightValue: string) => {
    const right = fitColumns(cleanText(rightValue), columns);
    const left = fitColumns(cleanText(leftValue), Math.max(1, columns - displayWidth(right) - 1));
    return `${left}${" ".repeat(Math.max(1, columns - displayWidth(left) - displayWidth(right)))}${right}${LF}`;
  };
  const period = invoice.invoicePeriod?.trim() || formatTaiwanInvoicePeriod(invoice.issuedAt);
  const issueDate = new Date(invoice.issuedAt);
  const issuedAt = Number.isFinite(issueDate.getTime())
    ? `${issueDate.getFullYear()}/${String(issueDate.getMonth() + 1).padStart(2, "0")}/${String(issueDate.getDate()).padStart(2, "0")} ${String(issueDate.getHours()).padStart(2, "0")}:${String(issueDate.getMinutes()).padStart(2, "0")}`
    : cleanText(invoice.issuedAt);
  let beforeBarcode = `${ESC}@${job.profile.fontMode === "utf8" ? "" : "\x1c&"}`;
  if (invoice.testSample) beforeBarcode += centered("【出單機排版測試樣張】", "standard", true);
  if (invoice.preview) beforeBarcode += centered("測試示意資料．非正式發票", "standard", true);
  beforeBarcode += centered(invoice.sellerName, "doubleHeight", true);
  beforeBarcode += centered("電子發票證明聯", "doubleHeight", true);
  if (period) beforeBarcode += centered(period.replace(/\s+/g, ""));
  beforeBarcode += `${"-".repeat(columns)}${LF}`;
  beforeBarcode += centered("發票號碼");
  const displayInvoiceNumber = invoice.invoiceNumber.replace(/^([A-Z]{2})(\d{8})$/i, "$1-$2");
  beforeBarcode += centered(displayInvoiceNumber, "doubleHeight", true);
  beforeBarcode += row("開立時間", issuedAt);
  beforeBarcode += pairedRow(`隨機碼：${invoice.randomCode}`, `總計：${Math.round(invoice.totalAmount).toLocaleString("en-US")}`);
  beforeBarcode += pairedRow(`賣方：${invoice.sellerTaxId}`, invoice.buyerTaxId?.trim() ? `買方：${invoice.buyerTaxId.trim()}` : "");
  return { beforeBarcode, afterBarcode: centered("請保存本證明聯") };
}

function formatEInvoice(job: PrinterBatchJob): string {
  const { beforeBarcode, afterBarcode } = getEInvoiceTextParts(job);
  const marker = (text: string) => `${ESC}a\x01${fontCommand("standard")}${text}${LF}${ESC}a\x00${fontCommand("standard")}${ESC}E\x00`;
  return `${beforeBarcode}${marker("[Code39 一維條碼]")}${marker("[左右雙 QR Code]")}${afterBarcode}${ESC}d\x04${GS}V\x42\x00`;
}

function code39Command(value: string): Uint8Array {
  const normalized = value.trim().toUpperCase().replaceAll("*", "");
  if (!buildCode39Segments(normalized) || normalized.length > 240) throw new Error("電子發票條碼不是有效的 Code39 資料，請勿列印不完整證明聯。");
  const bytes = [0x1b, 0x61, 0x01, 0x1d, 0x68, 0x2e, 0x1d, 0x77, 0x02, 0x1d, 0x48, 0x00, 0x1d, 0x6b, 0x04];
  for (const character of normalized) bytes.push(character.charCodeAt(0));
  bytes.push(0x00, 0x0a, 0x1b, 0x61, 0x00);
  return Uint8Array.from(bytes);
}

function horizontalQrRaster(leftValue: string, rightValue: string): Uint8Array {
  const values = [leftValue, rightValue];
  const minimumMatrices = values.map((value) => QRCode.create(value, { errorCorrectionLevel: "M" }).modules);
  const version = Math.max(6, ...minimumMatrices.map((matrix) => Math.ceil((matrix.size - 17) / 4)));
  const matrices = values.map((value) => QRCode.create(value, { errorCorrectionLevel: "M", version }).modules);
  const quietZone = 4;
  const slotWidth = 180;
  const gap = 24;
  const dotsPerModule = Math.floor((slotWidth - 16) / (matrices[0]!.size + quietZone * 2));
  if (dotsPerModule < 2) throw new Error("電子發票 QR 資料過長，無法在 58mm 紙寬上以可掃描尺寸列印。");
  const qrWidths = matrices.map((matrix) => (matrix.size + quietZone * 2) * dotsPerModule);
  if (qrWidths[0] !== qrWidths[1]) throw new Error("電子發票左右 QR Code 尺寸不一致，已停止列印。");
  const height = qrWidths[0]!;
  const widthBytes = Math.ceil((slotWidth * 2 + gap) / 8);
  if (height > 0xffff) throw new Error("電子發票 QR 點陣高度超出 ESC/POS 範圍。");
  const raster = new Uint8Array(widthBytes * height);
  matrices.forEach((matrix, codeIndex) => {
    const qrWidth = qrWidths[codeIndex]!;
    const left = codeIndex * (slotWidth + gap) + Math.floor((slotWidth - qrWidth) / 2);
    const top = Math.floor((height - qrWidth) / 2);
    for (let moduleY = -quietZone; moduleY < matrix.size + quietZone; moduleY += 1) {
      for (let moduleX = -quietZone; moduleX < matrix.size + quietZone; moduleX += 1) {
        const isDark = moduleX >= 0 && moduleY >= 0 && moduleX < matrix.size && moduleY < matrix.size
          && matrix.data[moduleY * matrix.size + moduleX] === 1;
        if (!isDark) continue;
        for (let pixelY = 0; pixelY < dotsPerModule; pixelY += 1) {
          for (let pixelX = 0; pixelX < dotsPerModule; pixelX += 1) {
            const x = left + (moduleX + quietZone) * dotsPerModule + pixelX;
            const y = top + (moduleY + quietZone) * dotsPerModule + pixelY;
            raster[y * widthBytes + Math.floor(x / 8)]! |= 0x80 >> (x % 8);
          }
        }
      }
    }
  });
  const header = Uint8Array.from([0x1b, 0x61, 0x01, 0x1d, 0x76, 0x30, 0x00, widthBytes & 0xff, widthBytes >> 8, height & 0xff, height >> 8]);
  const footer = Uint8Array.from([0x1b, 0x61, 0x00, 0x0a]);
  return concatBytes(header, raster, footer);
}

function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const output = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) { output.set(part, offset); offset += part.length; }
  return output;
}

function formatEInvoiceRawBytes(job: PrinterBatchJob): Uint8Array {
  if (!job.einvoice) throw new Error("電子發票機只能列印有效的電子發票證明聯資料。");
  if (job.einvoice.preview && !job.einvoice.testSample) throw new Error("測試示意發票禁止送至實體印表機。");
  const { beforeBarcode, afterBarcode } = getEInvoiceTextParts(job);
  const code39 = code39Command(job.einvoice.barcodeString);
  const qrs = horizontalQrRaster(job.einvoice.leftQrString, job.einvoice.rightQrString);
  const end = Uint8Array.from([0x1b, 0x64, 0x04, 0x1d, 0x56, 0x42, 0x00]);
  return concatBytes(encodePrinterJobPayload(job, beforeBarcode), code39, qrs, encodePrinterJobPayload(job, afterBarcode), end);
}

function placeCellText(cells: string[], start: number, value: string): void {
  let position = start;
  for (const character of Array.from(value)) {
    const width = charWidth(character);
    if (width === 0) {
      if (position > start) cells[position - 1] = `${cells[position - 1] ?? ""}${character}`;
      continue;
    }
    if (position + width > cells.length) break;
    cells[position] = character;
    if (width === 2) cells[position + 1] = "";
    position += width;
  }
}

function positionedReceiptRows(
  name: string,
  quantity: string,
  subtotal: string,
  size: EscPosFontSize,
  columns: number,
  positions: ReturnType<typeof createDefaultReceiptColumnOffsets>[EscPosFontSize],
  preset: EscPosFontSize = size,
  edgeInsetCells = 0,
  leftInsetCells = 0,
): string[] {
  const capacity = Math.max(1, Math.floor(columns / horizontalScale(size)) - (columns === 32 ? 2 : 0));
  const toRenderedCell = (value: number) => Math.round(value * horizontalScale(preset) / horizontalScale(size));
  const boundedIndex = (value: number) => Math.max(0, Math.min(capacity - 1, toRenderedCell(value)));
  const nameStart = Math.min(capacity - 1, boundedIndex(positions.itemName) + leftInsetCells);
  const originalQuantityStart = Math.min(capacity - 1, boundedIndex(positions.quantity) + leftInsetCells);
  const originalSubtotalEdge = boundedIndex(positions.subtotal);
  let quantityStart = originalQuantityStart;
  let subtotalEdge = originalSubtotalEdge;
  if (edgeInsetCells > 0) {
    const inset = Math.max(1, Math.round(edgeInsetCells / horizontalScale(size)));
    quantityStart = Math.min(capacity - 1, quantityStart + inset);
    subtotalEdge = Math.max(0, subtotalEdge - inset);
    const quantityWidth = displayWidth(quantity);
    const amountWidth = displayWidth(fitColumns(subtotal, capacity));
    while (quantityStart + quantityWidth + amountWidth > subtotalEdge
      && quantityStart > originalQuantityStart
      && subtotalEdge < originalSubtotalEdge) {
      quantityStart -= 1;
      subtotalEdge += 1;
    }
  }
  const nameCapacity = Math.max(0, quantityStart - nameStart - 1);
  const nameText = cleanText(name);
  const nameFits = fitColumns(nameText, nameCapacity);
  const shownName = displayWidth(nameText) > nameCapacity && nameCapacity >= displayWidth("…")
    ? `${fitColumns(nameText, nameCapacity - displayWidth("…"))}…`
    : nameFits;
  const makeRow = (itemName: string, qty = "", amount = "") => {
    const cells = Array.from({ length: capacity }, () => " ");
    placeCellText(cells, nameStart, itemName);
    placeCellText(cells, quantityStart, qty);
    const fittedAmount = fitColumns(amount, Math.max(1, subtotalEdge + 1));
    placeCellText(cells, Math.max(0, subtotalEdge - displayWidth(fittedAmount) + 1), fittedAmount);
    return cells.join("");
  };
  return [makeRow(shownName, quantity, subtotal)];
}

function stripChoiceAmount(value: string): string {
  return cleanText(value)
    .replace(/[（(]\s*[+＋\-－−]?\s*(?:NT\$|US\$|\$|＄|¥|￥)?\s*[\d,]+(?:\.\d+)?\s*(?:元|圓)?\s*[）)]/gi, "")
    .replace(/\s*[+＋\-－−]\s*(?:NT\$|US\$|\$|＄|¥|￥)?\s*[\d,]+(?:\.\d+)?\s*(?:元|圓)?/gi, "")
    .replace(/\s+(?:NT\$|US\$|\$|＄|¥|￥)\s*[\d,]+(?:\.\d+)?\s*(?:元|圓)?/gi, "")
    .replace(/\s+[\d,]+(?:\.\d+)?\s*(?:元|圓)/gi, "")
    .trim();
}

function formatChoice(
  choice: PrinterBatchJob["lines"][number]["choices"][number],
  includeAmount: boolean,
): string {
  if (choice.displayText) return cleanText(choice.displayText);
  const rawName = cleanText(choice.optionName);
  const embeddedAmount = rawName.match(/\s*\(\s*\+?\s*(?:NT\$|\$|＄)?\s*[\d,]+(?:\.\d+)?\s*\)/i)?.[0] ?? "";
  const name = stripChoiceAmount(rawName);
  const quantity = choice.quantity > 1 ? ` ×${choice.quantity}` : "";
  const amount = Math.round(choice.unitPrice * choice.quantity);
  const price = includeAmount
    ? amount > 0 ? ` (+${amount})` : amount < 0 ? ` (${amount})` : embeddedAmount
    : "";
  return `${name}${quantity}${price}`;
}

function receiptLineTotal(item: PrinterBatchJob["lines"][number]): number {
  const basePrice = item.gifted === true ? 0 : item.unitPrice;
  const modifierTotal = item.choices.reduce((sum, choice) => sum + choice.unitPrice * choice.quantity, 0);
  return (basePrice + modifierTotal) * item.quantity;
}

function groupReceiptLinesByCategory(lines: PrinterBatchJob["lines"]): PrinterBatchJob["lines"] {
  const groups = new Map<string, PrinterBatchJob["lines"]>();
  for (const item of lines) {
    const key = cleanText(item.categoryName) || "";
    const group = groups.get(key) ?? [];
    group.push(item);
    groups.set(key, group);
  }
  return [...groups.values()].flat();
}

function photoStyleChoiceRows(choices: string[], maxColumns: number): string[] {
  const normalized = choices.map(cleanText).filter(Boolean);
  if (!normalized.length) return [];
  const capacity = Math.max(1, maxColumns - 2);
  const rows: string[] = [];
  let row = "";
  for (const choice of normalized) {
    const candidate = row ? `${row}、${choice}` : choice;
    if (displayWidth(candidate) <= capacity) {
      row = candidate;
      continue;
    }
    if (row) rows.push(`  ${row}`);
    if (displayWidth(choice) <= capacity) {
      row = choice;
      continue;
    }
    const chunks = wrapColumns(choice, capacity);
    rows.push(...chunks.slice(0, -1).map((chunk) => `  ${chunk}`));
    row = chunks[chunks.length - 1] ?? "";
  }
  if (row) rows.push(`  ${row}`);
  return rows;
}

function formatChoiceRows(
  choices: PrinterBatchJob["lines"][number]["choices"],
  includeAmount: boolean,
  maxColumns: number,
): string[] {
  return photoStyleChoiceRows(
    choices.map((choice) => formatChoice(choice, includeAmount)),
    Math.min(46, maxColumns),
  );
}

function formatReceiptContext(job: PrinterBatchJob): string {
  const remotePickup = remotePickupLabel(job);
  if (remotePickup) return `${job.order.mode}${job.order.mode === "內用" && job.order.tableName ? `  ${cleanText(job.order.tableName)}` : ""} · ${remotePickup}`;
  if (job.order.p2pOrder && job.order.pickupNumber) return `${job.order.mode} 取餐號 #${cleanText(job.order.pickupNumber)}`;
  if (job.order.mode === "內用" && job.order.tableName)
    return `內用  ${cleanText(job.order.tableName)}`;
  if (job.order.mode === "電話")
    return `電話${job.order.pickupNumber ? `  牌號 ${cleanText(job.order.pickupNumber)}` : ""}`;
  return `外帶${job.order.pickupNumber ? `  牌號 ${cleanText(job.order.pickupNumber)}` : ""}`;
}

function formatKitchenContext(job: PrinterBatchJob): string {
  const parts: string[] = [job.order.mode];
  if (job.order.tableName) parts.push(cleanText(job.order.tableName));
  if (remotePickupLabel(job)) parts.push(remotePickupLabel(job)!);
  else if (job.order.pickupNumber) parts.push(`牌號 ${cleanText(job.order.pickupNumber)}`);
  return parts.join(" / ");
}

export function formatPickupTicketPayload(job: PrinterBatchJob): string {
  const columns = 42;
  const fontSize = job.profile.pickupTicketFontSize ?? "standard";
  const isTable = job.order.mode === "內用" && Boolean(job.order.tableName);
  const remotePickup = remotePickupLabel(job);
  const number = isTable
    ? `桌號 ${cleanText(job.order.tableName)}${remotePickup ? ` · ${remotePickup}` : ""}`
    : remotePickup ?? `牌號 ${cleanText(job.order.pickupNumber || job.order.number)}`;
  const line = (text: string, alignment: "left" | "center" | "right" = "left", size: EscPosFontSize = "standard") => {
    const width = Math.max(1, Math.floor(columns / horizontalScale(size)));
    return `${ESC}3\x24${ESC}a${alignment === "center" ? "\x01" : alignment === "right" ? "\x02" : "\x00"}${scaledLine(fitColumns(text, width), size, true)}${LF}${ESC}2${fontCommand("standard")}\x1bE\x00`;
  };
  const wrapped = (text: string, alignment: "left" | "center" | "right", size: EscPosFontSize) =>
    wrapColumns(text, Math.max(1, Math.floor(columns / horizontalScale(size)))).map((row) => line(row, alignment, size));
  const body = [
    "\x1b@",
    line(cleanText(job.order.storeName || "橘點 POS"), "center", "doubleWidthHeight"),
    line("-".repeat(columns), "center", "standard"),
    line(cleanText(job.order.mode), "center", "doubleWidthHeight"),
    line(number, "center", "doubleWidthHeight"),
    line("-".repeat(columns), "center", "standard"),
    ...wrapped(`時間：${formatTime(job.order.createdAt)}`, "center", fontSize),
    line("-".repeat(columns), "center", "standard"),
    ...wrapped("請留意叫號取餐，謝謝光臨！", "center", fontSize),
    "\x1b2\x1bd\x06\x1dV\x42\x00",
  ];
  return body.join("");
}

function formatEscPos(job: PrinterBatchJob, receiptTemplate?: PrintTicketTemplate): string {
  if (job.ticketType === "pickup-ticket") return formatPickupTicketPayload(job);
  const profile = job.profile;
  const columns = profile.paperWidth === 58 ? 32 : 42;
  const safeColumns = profile.paperWidth === 58 ? columns - 2 : columns;
  const margin = Math.max(profile.paperWidth === 58 ? 1 : 0, Math.min(6, Math.trunc(profile.receiptLeftMarginSpaces ?? 1)));
  const width = Math.max(8, columns - margin);
  const configuredLineSpacing = profile.lineSpacingDots;
  const lineSpacingDots = Number.isInteger(configuredLineSpacing) && configuredLineSpacing! >= 24 && configuredLineSpacing! <= 60
    ? configuredLineSpacing!
    : 34;
  const titleSize = profile.receiptTitleSize ?? "doubleWidthHeight";
  const itemSize = profile.receiptItemSize ?? "doubleHeight";
  const fontWeights = profile.lineFontWeights ?? createDefaultPrinterLineFontWeights(
    profile.receiptTitleWeight ?? "bold",
    profile.receiptItemWeight ?? "bold",
  );
  const visibility: PrinterLineVisibility = profile.lineVisibility ?? createDefaultPrinterLineVisibility();
  const defaults = createDefaultPrinterLineFontSizes(profile.paperWidth === 58 ? 58 : 80);
  const fontSizes = profile.lineFontSizes ?? {
    ...defaults,
    receipt: { ...defaults.receipt, storeName: profile.receiptTitleSize ?? defaults.receipt.storeName, items: profile.receiptItemSize ?? defaults.receipt.items },
    kitchen: { ...defaults.kitchen, printerName: profile.receiptTitleSize ?? defaults.kitchen.printerName, items: profile.receiptItemSize ?? defaults.kitchen.items },
  };
  const columnOffsets = profile.receiptColumnOffsets ?? createDefaultReceiptColumnOffsets(profile.paperWidth === 58 ? 58 : 80);
  const feedLines = Math.max(0, Math.min(5, Math.trunc(profile.receiptTopFeedLines ?? 0)));
  const lines: string[] = [`${ESC}@`, ...(profile.fontMode === "utf8" ? [] : ["\x1c&"]), LF.repeat(feedLines)];
  const lineSpacingCommand = (size: EscPosFontSize, compactFollowingGap = false) => {
    const glyphHeight = size === "standard" ? 24 : 48;
    const minimumDots = size === "standard" ? 32 : size === "doubleHeight" ? 52 : 60;
    const effectiveDots = Math.max(lineSpacingDots, minimumDots);
    const dots = compactFollowingGap
      ? glyphHeight + Math.round((effectiveDots - glyphHeight) * 0.5)
      : effectiveDots;
    return `${ESC}3${String.fromCharCode(dots)}`;
  };
  const line = (
    text: string,
    alignment: "left" | "center" | "right" = "left",
    size: EscPosFontSize = "standard",
    bold = false,
    indent = 0,
    absolutePosition = false,
    compactFollowingGap = false,
  ) => {
    const scale = horizontalScale(size);
    const leftSpaces = absolutePosition ? (profile.paperWidth === 58 ? 1 : 0) : alignment === "left" ? margin + Math.max(0, Math.trunc(indent)) : 0;
    const available = absolutePosition
      ? Math.max(1, Math.floor(columns / scale) - (profile.paperWidth === 58 ? 2 : 0))
      : alignment === "center" && profile.paperWidth === 58
        ? Math.max(1, Math.floor(safeColumns / scale))
        : alignment === "right" && profile.paperWidth === 58
          ? Math.max(1, Math.floor(safeColumns / scale) - 1)
          : Math.max(1, Math.floor((width - leftSpaces * scale) / scale));
    const fitted = fitColumns(text, available);
    const rendered = `${absolutePosition && profile.paperWidth === 58 ? " " : ""}${fitted}${alignment === "right" && profile.paperWidth === 58 ? " " : ""}`;
    lines.push(lineSpacingCommand(size, compactFollowingGap), `${ESC}a${alignment === "center" ? "\x01" : alignment === "right" ? "\x02" : "\x00"}`, !absolutePosition && alignment === "left" ? " ".repeat(leftSpaces) : "", scaledLine(rendered, size, bold), LF, fontCommand("standard"), `${ESC}E\x00`, `${ESC}2`);
  };
  const rowLine = (
    section: "receipt" | "kitchen",
    key: keyof PrinterLineVisibility["receipt"] | keyof PrinterLineVisibility["kitchen"],
    text: string,
    defaultSize: EscPosFontSize = "standard",
    alignment: "left" | "center" | "right" = "left",
    bold?: boolean,
    indent = 0,
    absolutePosition = false,
    compactFollowingGap = false,
  ) => {
    const configured = fontSizes[section][key as keyof typeof fontSizes[typeof section]];
    const configuredWeight = fontWeights[section][key as keyof typeof fontWeights[typeof section]];
    const size = configured ?? defaultSize;
    line(text, alignment, size, bold ?? configuredWeight === "bold", indent, absolutePosition, compactFollowingGap);
  };
  const dividerLine = () => {
    const inset = profile.paperWidth === 58 ? " " : "";
    lines.push(lineSpacingCommand("standard"), `${ESC}a\x00`, scaledLine(`${inset}${"-".repeat(safeColumns)}`, "standard"), LF, fontCommand("standard"), `${ESC}E\x00`, `${ESC}2`);
  };
  const title = cleanText(job.order.storeName || "橘點 POS");
  const phone = cleanText(job.order.phoneNumber);
  const note = cleanText(job.order.note);
  const sourceLabel = job.order.sourceLabel ?? "現場點餐";
  const isReceipt = job.printFullOrder;

  if (job.isReversal) line("【反結帳單】", "center", "doubleWidthHeight", true);
  if (job.delegatedFromName) {
    const delegation = `【代印：${cleanText(job.delegatedFromName)}】`;
    line(delegation, "center", "doubleHeight", true);
  }

  if (isReceipt) {
    const fields = receiptTemplate?.fields;
    const rows = receiptTemplate?.rows.length
      ? receiptTemplate.rows
      : ["storeName", "orderContext", "source", "time", "phone", "customerName", "pickupTime", "paymentInfo", "divider", "items", "divider", "amountDue", "totalQuantity", "received", "change", "paymentStatus", "note", "invoiceNumber", "carrierCode", "donationCode", "buyerTaxId", "footerFreeText"];
    const templateVisible = (field: PrintTemplateField) => fields?.[field] !== false;
    const columnPreset = fontSizes.receipt.header;
    const columnPositions = columnOffsets[columnPreset];
    const receiptInsetCells = Math.max(1, Math.round(columns * 5 / (profile.paperWidth === 58 ? 58 : 80)));
    const positionedRow = (name: string, quantity: string, subtotal: string, size: EscPosFontSize) =>
      positionedReceiptRows(name, quantity, subtotal, size, columns, columnPositions, columnPreset, receiptInsetCells, profile.paperWidth === 58 ? margin - 1 : margin);
    const customizationStart = (size: EscPosFontSize) => Math.max(0, Math.min(
      Math.floor(columns / horizontalScale(size)) - (profile.paperWidth === 58 ? 3 : 1),
      Math.round((columnPositions.itemName + margin + 2) * horizontalScale(columnPreset) / horizontalScale(size)),
    ));
    const summaryLeftPhysical = customizationStart(fontSizes.receipt.choices) * horizontalScale(fontSizes.receipt.choices);
    const summaryLine = (left: string, right: string, key: "amountSummary" | "paymentSummary") => {
      const rightText = cleanText(right);
      const delimiterAt = rightText.lastIndexOf("：");
      const rightPrefix = delimiterAt >= 0 ? rightText.slice(0, delimiterAt + 1) : "";
      const quantityValuePhysicalStart = Math.round(columnPositions.quantity * horizontalScale(columnPreset)) + margin + receiptInsetCells;
      const layoutFor = (size: EscPosFontSize) => {
        const scale = horizontalScale(size);
        const summaryColumns = Math.max(1, Math.floor(columns / scale) - (profile.paperWidth === 58 ? 2 : 0));
        const leftStart = Math.min(summaryColumns - 1, Math.floor(summaryLeftPhysical / scale));
        const valueStart = Math.min(summaryColumns - 1, Math.floor(quantityValuePhysicalStart / scale));
        const rightStart = Math.max(0, valueStart - displayWidth(rightPrefix));
        const leftCapacity = Math.max(0, rightStart - leftStart - 1);
        return { size, leftStart, rightStart, leftCapacity, rightCapacity: Math.max(1, summaryColumns - rightStart), fits: leftCapacity >= displayWidth(cleanText(left)) };
      };
      const layout = layoutFor("doubleHeight");
      const fittedLeft = fitColumns(cleanText(left), layout.leftCapacity);
      const fittedRight = fitColumns(rightText, layout.rightCapacity);
      const text = `${" ".repeat(layout.leftStart)}${fittedLeft}${" ".repeat(Math.max(1, layout.rightStart - layout.leftStart - displayWidth(fittedLeft)))}${fittedRight}`;
      lines.push(lineSpacingCommand(layout.size), `${ESC}a\x00`, scaledLine(text, layout.size, true), LF, fontCommand("standard"), `${ESC}E\x00`, `${ESC}2`);
    };
    const renderItems = () => {
      if (!visibility.receipt.items || !templateVisible("items")) return;
      if (visibility.receipt.header) {
        const size = fontSizes.receipt.header;
        rowLine("receipt", "header", positionedRow("商品名稱", "數量", "小計", size)[0] ?? "", size, "left", undefined, 0, true);
        if (visibility.receipt.divider) dividerLine();
      }
      for (const item of groupReceiptLinesByCategory(job.lines)) {
        const amount = Math.round(receiptLineTotal(item)) * (job.isReversal ? -1 : 1);
        const configuredSize = fontSizes.receipt.items;
        const categoryPrefix = job.profile.showCategoryPrefix && item.categoryName?.trim() ? `[${cleanText(item.categoryName)}] ` : "";
        const choiceSize = fontSizes.receipt.choices;
        const choiceStart = Math.max(0, customizationStart(choiceSize) - (profile.paperWidth === 58 ? 1 : 0));
        const choiceWidth = Math.max(1, Math.floor(columns / horizontalScale(choiceSize)) - (profile.paperWidth === 58 ? 2 : 0) - choiceStart);
        const choiceRows = visibility.receipt.choices && templateVisible("choices") ? formatChoiceRows(item.choices, true, choiceWidth) : [];
        for (const row of positionedRow(`${categoryPrefix}${item.name}`, String(item.quantity), String(amount), configuredSize))
          rowLine("receipt", "items", row, configuredSize, "left", undefined, 0, true, choiceRows.length > 0);
        for (const row of choiceRows)
          rowLine("receipt", "choices", `${" ".repeat(choiceStart)}${row.replace(/^ {2}/, "")}`, choiceSize, "left", undefined, 0, true);
        if (item.note?.trim() && templateVisible("note") && visibility.receipt.note) {
          const size = fontSizes.receipt.note;
          const noteStart = Math.max(0, customizationStart(size) - (profile.paperWidth === 58 ? 1 : 0));
          const noteColumns = Math.max(1, Math.floor(columns / horizontalScale(size)) - (profile.paperWidth === 58 ? 2 : 0) - noteStart);
          for (const noteRow of wrapColumns(`備註：${cleanText(item.note)}`, noteColumns)) rowLine("receipt", "note", `${" ".repeat(noteStart)}${noteRow}`, size, "left", undefined, 0, true);
        }
      }
    };
    let amountSummaryRendered = false;
    let paymentSummaryRendered = false;
    const renderAmountSummary = () => {
      if (amountSummaryRendered) return;
      amountSummaryRendered = true;
      if (!visibility.receipt.amountSummary) return;
      const showAmount = templateVisible("amountDue") && rows.includes("amountDue");
      const showQuantity = templateVisible("totalQuantity") && rows.includes("totalQuantity");
      if (!showAmount && !showQuantity) return;
      if (showAmount && (job.order.discountAmount ?? 0) > 0) {
        const discountLine = `原價 ${Math.round(job.order.subtotal ?? (job.order.totalAmount + (job.order.discountAmount ?? 0)))} 折讓 -${Math.round(job.order.discountAmount ?? 0)}`;
        rowLine("receipt", "amountSummary", fitColumns(discountLine, profile.paperWidth !== 58 ? 42 : safeColumns), "standard");
      }
      summaryLine(showAmount ? `應收：${Math.round(job.order.totalAmount) * (job.isReversal ? -1 : 1)}` : "", showQuantity ? `總數：${job.lines.reduce((sum, item) => sum + item.quantity, 0)}` : "", "amountSummary");
    };
    const renderPaymentSummary = () => {
      if (paymentSummaryRendered) return;
      paymentSummaryRendered = true;
      if (!visibility.receipt.paymentSummary) return;
      if (job.order.precheckout) return;
      const showReceived = templateVisible("received") && rows.includes("received");
      const showChange = templateVisible("change") && rows.includes("change");
      if (!showReceived && !showChange) return;
      if (job.order.p2pOrder) line("線上訂單", "left", "standard");
      else summaryLine(showReceived ? `實收：${Math.round(job.order.received) * (job.isReversal ? -1 : 1)}` : "", showChange ? `找零：${Math.round(job.order.change) * (job.isReversal ? -1 : 1)}` : "", "paymentSummary");
    };
    const invoiceReceipt = job.order.invoiceReceipt;
    for (const key of rows) {
      switch (key) {
        case "storeName":
          if (visibility.receipt.storeName && templateVisible("storeName")) rowLine("receipt", "storeName", title, "doubleWidthHeight", "center");
          break;
        case "orderContext":
          if (visibility.receipt.orderContext && templateVisible("orderContext")) {
            const remotePickup = remotePickupLabel(job);
            if (remotePickup) {
              line(cleanText(job.order.mode), "center", "doubleHeight", true);
              line(remotePickup, "center", "doubleHeight", true);
            } else rowLine("receipt", "orderContext", formatReceiptContext(job), "doubleWidthHeight", "center");
          }
          break;
        case "source":
          if (visibility.receipt.source && templateVisible("source") && sourceLabel) rowLine("receipt", "source", `訂單來源：${sourceLabel}`);
          break;
        case "time":
          if (visibility.receipt.time && templateVisible("time")) line(`時間：${formatTime(job.order.createdAt)}`, "left", "standard");
          break;
        case "phone":
          if (visibility.receipt.phone && templateVisible("phone") && (job.order.mode === "電話" || job.order.p2pOrder) && phone) rowLine("receipt", "phone", `電話：${phone}`);
          break;
        case "customerName":
          if (templateVisible("customerName") && job.order.customerName) line(`取餐人：${cleanText(job.order.customerName)}`);
          break;
        case "pickupTime":
          if (templateVisible("pickupTime") && job.order.pickupTime) line(`預計取餐：${cleanText(job.order.pickupTime)}`);
          break;
        case "paymentInfo":
          if (templateVisible("paymentInfo") && job.order.p2pOrder && job.order.paymentInfo) line(`付款方式：${cleanText(job.order.paymentInfo)}`);
          break;
        case "tableName":
          if (templateVisible("tableName") && job.order.tableName) line(`桌號：${cleanText(job.order.tableName)}`);
          break;
        case "divider":
          if (visibility.receipt.divider) dividerLine();
          break;
        case "items":
          renderItems();
          break;
        case "amountDue":
        case "totalQuantity":
          renderAmountSummary();
          break;
        case "received":
        case "change":
          renderPaymentSummary();
          break;
        case "paymentStatus":
          if (templateVisible("paymentStatus") && job.order.precheckout) line("付款：尚未結帳", "center", "doubleWidthHeight", true);
          break;
        case "note":
          if (visibility.receipt.note && templateVisible("note") && note) {
            const size = fontSizes.receipt.note;
            const noteStart = Math.max(0, customizationStart(size) - (profile.paperWidth === 58 ? 1 : 0));
            const noteColumns = Math.max(1, Math.floor(columns / horizontalScale(size)) - (profile.paperWidth === 58 ? 2 : 0) - noteStart);
            for (const noteRow of wrapColumns(`整單備註：${note}`, noteColumns)) rowLine("receipt", "note", `${" ".repeat(noteStart)}${noteRow}`, size, "left", undefined, 0, true);
          }
          break;
        case "invoiceNumber":
          if (templateVisible("invoiceNumber") && invoiceReceipt?.issueStatus === "issued" && invoiceReceipt.invoiceNumber?.trim()) {
            const number = invoiceReceipt.invoiceNumber.trim().replace(/^([A-Z]{2})(\d{8})$/i, "$1-$2");
            const rowIndex = rows.indexOf("invoiceNumber");
            if (rows[rowIndex - 1] !== "divider") dividerLine();
            line(`電子發票：${number}`, "left", "doubleHeight", true);
          }
          break;
        case "carrierCode":
          if (templateVisible("carrierCode") && invoiceReceipt?.mode === "carrier" && invoiceReceipt.carrierCode?.trim()) line(`載具：${invoiceReceipt.carrierCode.trim()}`);
          break;
        case "donationCode":
          if (templateVisible("donationCode") && invoiceReceipt?.mode === "donation" && invoiceReceipt.donationCode?.trim()) line(`捐贈碼：${invoiceReceipt.donationCode.trim()}`);
          break;
        case "buyerTaxId":
          if (templateVisible("buyerTaxId") && invoiceReceipt?.mode === "business" && invoiceReceipt.buyerTaxId?.trim()) line(`統編：${invoiceReceipt.buyerTaxId.trim()}`);
          break;
        case "footerFreeText":
          if (receiptTemplate?.footerFreeText?.trim()) line(receiptTemplate.footerFreeText.trim(), "center");
          break;
      }
    }
  } else {
    const printerName = cleanText(profile.name || "製作單");
    if (visibility.kitchen.printerName) {
      rowLine("kitchen", "printerName", printerName, titleSize, "center");
    }
    if (visibility.kitchen.source) {
      rowLine("kitchen", "source", `【${sourceLabel}】`, "doubleHeight", "center");
    }
    if (visibility.kitchen.orderContext) {
      rowLine("kitchen", "orderContext", formatKitchenContext(job), "doubleHeight", "center");
    }
    if (visibility.kitchen.time) {
      rowLine("kitchen", "time", formatTime(job.order.createdAt), "standard", "center");
    }
    if (visibility.kitchen.phone && job.order.mode === "電話" && phone) rowLine("kitchen", "phone", `電話：${phone}`);
    if (visibility.kitchen.divider) dividerLine();

    for (const item of job.lines) {
      if (visibility.kitchen.items) {
        const size = fontSizes.kitchen.items;
        for (const row of positionedReceiptRows(item.name, `x ${item.quantity}`, "", size, columns, columnOffsets[fontSizes.receipt.header], fontSizes.receipt.header)) rowLine("kitchen", "items", row, size, "left", undefined, 0, true);
      }
      if (visibility.kitchen.choices) {
        const size = fontSizes.kitchen.choices;
        const choiceStart = Math.max(0, Math.min(Math.floor(columns / horizontalScale(size)) - 1, Math.round((columnOffsets[fontSizes.receipt.header].itemName + 2) * horizontalScale(fontSizes.receipt.header) / horizontalScale(size))));
        const choiceWidth = Math.max(1, Math.floor(columns / horizontalScale(size)) - (profile.paperWidth === 58 ? 2 : 0) - choiceStart);
        for (const row of formatChoiceRows(item.choices, false, choiceWidth)) rowLine("kitchen", "choices", `${" ".repeat(choiceStart)}${row.replace(/^ {2}/, "")}`, size, "left", undefined, 0, true);
      }
      if (visibility.kitchen.divider) dividerLine();
    }
    if (visibility.kitchen.note && note) {
      if (visibility.kitchen.divider && job.lines.length === 0) dividerLine();
      const size = fontSizes.kitchen.note;
      const noteColumns = Math.max(1, Math.floor((profile.paperWidth === 58 ? safeColumns : width) / horizontalScale(size)));
      for (const row of wrapColumns(`整單備註：${note}`, noteColumns)) rowLine("kitchen", "note", row, "doubleHeight");
    }
    dividerLine();
    const totalQuantity = job.lines.reduce((sum, item) => sum + Math.max(0, Math.trunc(item.quantity)), 0);
    line(`商品總數：${totalQuantity} 份`, "center", "doubleWidthHeight", true);
  }
  return `${lines.join("")}${ESC}2\x1b\x64\x06\x1d\x56\x42\x00`;
}

function safeTsplText(value: unknown, maxLength = 160): string {
  return cleanText(value).replace(/"/g, "'").slice(0, maxLength);
}

function scaleTuple(scale: TsplFontScale): [number, number] {
  if (scale === "2x2") return [2, 2];
  if (scale === "1x2") return [1, 2];
  return [1, 1];
}

function tsplTextWidth(value: string, scaleX: number): number {
  return Array.from(value).reduce(
    (width, character) =>
      width + ((character.codePointAt(0) ?? 0) <= 0x00ff ? 12 : 24) * scaleX,
    0,
  );
}

function tsplFit(value: string, maxDots: number, scaleX: number): string {
  let result = "";
  for (const character of Array.from(value)) {
    if (tsplTextWidth(result + character, scaleX) > maxDots) break;
    result += character;
  }
  return result;
}

function tsplLabel(
  job: PrinterBatchJob,
  item: PrinterBatchJob["lines"][number],
  serial: number,
  count: number,
  now: Date,
): string {
  const profile = job.profile;
  const widthMm = profile.labelWidthMm ?? 35;
  const heightMm = profile.labelHeightMm ?? 25;
  const gapMm = profile.labelGapMm ?? 2;
  const widthDots = widthMm * 8;
  const heightDots = heightMm * 8;
  const offsetX = (profile.labelXOffsetMm ?? 0) * 8;
  const offsetY = (profile.labelYOffsetMm ?? 0) * 8;
  const x = (value: number) => value + offsetX;
  const y = (value: number) => value + offsetY;
  const margin = TSPL_LABEL_POSITIONS.marginDots;
  const rightLimit = widthDots - margin;
  const commands: string[] = [
    `SIZE ${widthMm} mm,${heightMm} mm\r\n`,
    `GAP ${gapMm} mm,0 mm\r\n`,
    "DIRECTION 1\r\n",
    "CODEPAGE 950\r\n",
    "CLS\r\n",
  ];
  const addDashedRule = (atY: number) => {
    const drawY = y(atY);
    const drawLeft = x(margin);
    const drawRight = x(rightLimit);
    if (drawY < 0 || drawY >= heightDots || drawLeft < 0 || drawRight > widthDots) {
      throw new Error(
        "目前貼紙尺寸或 X/Y 偏移會使分隔線超出紙張範圍；請調整貼紙尺寸或偏移量。",
      );
    }
    for (let segmentX = margin; segmentX < rightLimit; segmentX += 12) {
      const segmentWidth = Math.min(6, rightLimit - segmentX);
      commands.push(`BAR ${x(segmentX)},${drawY},${segmentWidth},1\r\n`);
    }
  };
  const addText = (
    value: string,
    atX: number,
    atY: number,
    scale: TsplFontScale,
    bold = false,
    alignRight = false,
    allowRightBleed = false,
    maxDots?: number,
  ) => {
    const [sx, sy] = scaleTuple(scale);
    const availableDots = Math.min(
      widthDots - margin * (allowRightBleed ? 1 : 2),
      maxDots ?? widthDots,
    );
    const text = tsplFit(safeTsplText(value), Math.max(12, availableDots), sx);
    const textX = alignRight ? rightLimit - tsplTextWidth(text, sx) : atX;
    const drawX = x(textX);
    const drawY = atY;
    const textWidth = tsplTextWidth(text, sx);
    const textHeight = 24 * sy;
    const outOfBounds = (left: number) =>
      left < 0 ||
      drawY < 0 ||
      left + textWidth > widthDots ||
      drawY + textHeight > heightDots;
    if (text && (outOfBounds(drawX) || (bold && outOfBounds(drawX + 1)))) {
      throw new Error(
        "目前貼紙尺寸或 X/Y 偏移會使文字超出紙張範圍；請調整貼紙尺寸、字級或偏移量。",
      );
    }
    const command = (drawX: number) =>
      `TEXT ${drawX},${atY},"${TSPL_FONT}",0,${sx},${sy},"${text}"\r\n`;
    commands.push(command(drawX));
    if (bold && text) commands.push(command(drawX + 1));
  };

  const storeScale = profile.labelStoreNameScale ?? "1x";
  const pickupScale = profile.labelPickupScale ?? "1x2";
  const [storeXScale, storeYScale] = scaleTuple(storeScale);
  const [, pickupYScale] = scaleTuple(pickupScale);
  const headerY = TSPL_LABEL_POSITIONS.headerY;
  const verticalGap = 4;
  const headerBottom = headerY + Math.max(24 * storeYScale, 24 * pickupYScale);
  const headerRuleY = headerBottom + 2;
  const productY = headerBottom + verticalGap + 4;
  const productScale = profile.labelProductScale ?? "1x2";
  const [, productYScale] = scaleTuple(productScale);
  const priceScale: TsplFontScale = "1x2";
  const [, priceYScale] = scaleTuple(priceScale);
  const productBottom = Math.max(
    productY + 24 * productYScale,
    productY + 24 * priceYScale,
  );
  const choicesY = productBottom + verticalGap;
  const choiceScale = profile.labelChoicesScale ?? "1x";
  const [choiceYScale] = scaleTuple(choiceScale);
  const choices = item.choices.map((choice) => formatChoice(choice, false)).join("、");
  const choiceText = choices;
  const choicesBottom = choicesY + (choiceText ? 24 * choiceYScale : 0);
  const footerScale = profile.labelFooterScale ?? "1x";
  const [footerXScale, footerYScale] = scaleTuple(footerScale);
  const footerLineHeight = 24 * footerYScale;
  const footerY = heightDots - margin - footerLineHeight;
  const footerRuleY = footerY - verticalGap;
  const contentBottom = choiceText ? choicesBottom : productBottom;
  if (contentBottom > footerRuleY - 2) {
    throw new Error(
      "目前貼紙高度無法容納所選字級與客製、底部電話序號列；請降低字級或增加貼紙高度。",
    );
  }
  addDashedRule(headerRuleY);
  const storeText = safeTsplText(job.order.storeName || "橘點 POS", 40);
  const pickupText = `${safeTsplText(job.order.mode, 8)} ${safeTsplText(remotePickupLabel(job) ?? `牌號：${job.order.pickupNumber || job.order.number}`, 24)}`;
  const [pickupXScale] = scaleTuple(pickupScale);
  const pickupWidth = tsplTextWidth(pickupText, pickupXScale);
  const storeAvailable = Math.max(12, rightLimit - margin - pickupWidth - 8);
  const store = tsplFit(storeText, storeAvailable, storeXScale);
  addText(store, margin, y(headerY), storeScale, false);
  addText(pickupText, 0, y(headerY), pickupScale, true, true);
  if (job.delegatedFromName) {
    const marker = `【代印：${safeTsplText(job.delegatedFromName, 24)}】`;
    const markerMax = Math.max(12, rightLimit - margin - pickupWidth - 8);
    addText(
      marker,
      margin,
      y(headerY + 24),
      "1x",
      true,
      false,
      false,
      markerMax,
    );
  }

  const [productXScale] = scaleTuple(productScale);
  const product = safeTsplText(item.name);
  const price = `${Math.round(lineUnitTotal(item))}`;
  const [priceXScale] = scaleTuple(priceScale);
  const priceWidth = tsplTextWidth(price, priceXScale);
  const productAvailable = Math.max(
    24,
    widthDots - margin * 2 - priceWidth - 12,
  );
  const clippedProduct = tsplFit(product, productAvailable, productXScale);
  addText(clippedProduct, margin, y(productY), productScale, true);
  addText(price, 0, y(productY), priceScale, true, true);
  addText(choiceText, margin, y(choicesY), choiceScale, false);

  const sequenceText = `(${serial}/${count})`;
  const phoneWidth = Math.max(
    12,
    rightLimit - margin - tsplTextWidth(sequenceText, footerXScale) - 4,
  );
  const phoneNumber =
    job.order.mode === "電話" ? safeTsplText(job.order.storePhone || "") : "";
  const detailedPhoneText = phoneNumber ? `訂購電話：${phoneNumber}` : "";
  const phoneText = detailedPhoneText
    ? tsplTextWidth(detailedPhoneText, footerXScale) <= phoneWidth
      ? detailedPhoneText
      : `電話：${phoneNumber}`
    : "";
  if (phoneText && tsplTextWidth(phoneText, footerXScale) > phoneWidth) {
    throw new Error(
      "店家電話與杯數序號無法同列；請縮小底部字級或增加貼紙寬度。",
    );
  }
  addDashedRule(footerRuleY);
  if (phoneText)
    addText(
      phoneText,
      margin,
      y(footerY),
      footerScale,
      false,
      false,
      false,
      phoneWidth,
    );
  addText(sequenceText, 0, y(footerY), footerScale, true, true);
  void now;
  return `${commands.join("")}PRINT 1,1\r\n`;
}

function formatTspl(job: PrinterBatchJob, now: Date): string {
  const total = job.lines.reduce((sum, item) => sum + item.quantity, 0);
  if (total < 1 || total > 500)
    throw new Error("單次 TSPL 列印張數必須為 1–500 張。");
  return job.lines
    .flatMap((item) => {
      if (!Number.isInteger(item.quantity) || item.quantity < 1)
        throw new Error("標籤列印張數必須是正整數。");
      return Array.from({ length: item.quantity }, (_, index) =>
        tsplLabel(job, item, index + 1, item.quantity, now),
      );
    })
    .join("");
}

/** Builds the Unicode command stream used for previews and paired with its exact encoded byte stream for native transport. */
export function formatPrinterJob(
  job: PrinterBatchJob,
  now = new Date(),
  receiptTemplate?: PrintTicketTemplate,
): string {
  if (!job.lines.length && !job.payloadOverride && !job.einvoice) throw new Error("分單後沒有商品，已略過空白出單。");
  if (job.profile.purpose === "einvoice" && !job.einvoice) throw new Error("電子發票機只能列印有效的電子發票證明聯資料。");
  const payload = job.payloadOverride ?? (job.einvoice ? formatEInvoice(job) : job.profile.mode === "tspl" ? formatTspl(job, now) : formatEscPos(job, receiptTemplate));
  return job.profile.mode === "escpos" && job.profile.fontMode === "simplified-gbk"
    ? toSimplifiedChinese(payload)
    : payload;
}

/** Encode the complete command stream once; ESC/POS controls remain in-order ASCII bytes. */
export function encodePrinterPayloadForProfile(mode: PrinterBatchJob["profile"]["mode"], fontMode: PrinterFontMode | undefined, payload: string, alreadySimplified = false): Uint8Array {
  const converted = mode === "escpos" && fontMode === "simplified-gbk" && !alreadySimplified ? toSimplifiedChinese(payload) : payload;
  if (mode === "escpos" && fontMode === "utf8") return new TextEncoder().encode(converted);
  if (mode === "escpos" && fontMode === "simplified-gbk") return encodeGBK(converted);
  return encodeBig5(converted);
}

function encodePrinterJobPayload(job: PrinterBatchJob, payload: string): Uint8Array {
  return encodePrinterPayloadForProfile(job.profile.mode, job.profile.fontMode, payload, job.profile.mode === "escpos" && job.profile.fontMode === "simplified-gbk");
}

/** Bytes represented by the command text in the selected character encoding. */
export function formatPrinterJobBytes(
  job: PrinterBatchJob,
  now = new Date(),
  receiptTemplate?: PrintTicketTemplate,
): Uint8Array {
  if (job.einvoice) return formatEInvoiceRawBytes(job);
  if (job.payloadBytesOverride) return job.payloadBytesOverride;
  return encodePrinterJobPayload(job, formatPrinterJob(job, now, receiptTemplate));
}

export function formatEInvoicePrinterJobBytes(job: PrinterBatchJob): Uint8Array {
  return formatEInvoiceRawBytes(job);
}

export type PrinterFormattingFailure = { id: string; error: string };
export function preparePrinterBatch(
  jobs: readonly PrinterBatchJob[],
  now = new Date(),
): {
  formatted: (PrinterBatchJob & { payload: string; payloadBytes: Uint8Array })[];
  failures: PrinterFormattingFailure[];
} {
  const formatted: (PrinterBatchJob & { payload: string; payloadBytes: Uint8Array })[] = [];
  const failures: PrinterFormattingFailure[] = [];
  for (const job of jobs) {
    try {
      const payload = formatPrinterJob(job, now);
      formatted.push({ ...job, payload, payloadBytes: job.einvoice ? formatEInvoiceRawBytes(job) : job.payloadBytesOverride ?? encodePrinterJobPayload(job, payload) });
    } catch (error) {
      failures.push({
        id: job.id,
        error: error instanceof Error ? error.toString() : String(error),
      });
    }
  }
  return { formatted, failures };
}
