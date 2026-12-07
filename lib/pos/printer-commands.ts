import { Buffer } from "buffer";
export type PrinterTextEncoding = "UTF-8" | "Big5" | "GB18030";
import { createDefaultProductLabelTemplate, type ProductLabelTemplate } from "./types";

export type PrinterTextEncoder = (text: string, encoding: PrinterTextEncoding) => Promise<Uint8Array>;
export type ReceiptLine = { name: string; quantity: number; amount: number };
export type ReceiptJob = {
  title: string;
  storeName?: string;
  orderNumber?: string;
  createdAt?: string;
  mode?: string;
  tableOrPickup?: string;
  lines: ReceiptLine[];
  total?: number;
  received?: number;
  change?: number;
  note?: string;
};

const ESC = 0x1b;
const GS = 0x1d;
const LF = 0x0a;

function raw(...bytes: number[]): Uint8Array {
  return Uint8Array.from(bytes);
}

function join(parts: Uint8Array[]): Uint8Array {
  const result = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

function displayWidth(value: string): number {
  return Array.from(value).reduce((width, character) => {
    const point = character.codePointAt(0) ?? 0;
    return width + (point <= 0x00ff ? 1 : 2);
  }, 0);
}

function wrapByColumns(value: string, maxColumns: number): string[] {
  const rows: string[] = [];
  let row = "";
  let columns = 0;
  for (const character of Array.from(value)) {
    const width = displayWidth(character);
    if (row && columns + width > maxColumns) {
      rows.push(row);
      row = "";
      columns = 0;
    }
    row += character;
    columns += width;
  }
  if (row || rows.length === 0) rows.push(row);
  return rows;
}

function formatItem(line: ReceiptLine, columns: number, showAmount: boolean): string[] {
  const quantity = `x${Math.max(1, Math.trunc(line.quantity))}`;
  const amount = showAmount ? `$${Math.round(line.amount)}` : "";
  const suffix = [quantity, amount].filter(Boolean).join(" ");
  const suffixWidth = displayWidth(suffix);
  const nameWidth = Math.max(4, columns - suffixWidth - 1);
  const nameRows = wrapByColumns(line.name || "(未命名商品)", nameWidth);
  const first = nameRows.shift() ?? "";
  const padding = Math.max(1, columns - displayWidth(first) - suffixWidth);
  return [`${first}${" ".repeat(padding)}${suffix}`, ...nameRows];
}

const defaultEncoder: PrinterTextEncoder = async (text, encoding) => {
  if (encoding !== "UTF-8") throw new Error("非 UTF-8 編碼需明確提供 encoder；RawBT 收據請使用純文字 URI。");
  return new Uint8Array(Buffer.from(text, "utf8"));
};

export async function buildEscPosReceipt(
  job: ReceiptJob,
  options: { paperWidth: 58 | 80; encoding?: PrinterTextEncoding; codePage?: number; cut?: boolean; encoder?: PrinterTextEncoder },
): Promise<Uint8Array> {
  const encoding = options.encoding ?? "UTF-8";
  const encoder = options.encoder ?? defaultEncoder;
  const columns = options.paperWidth === 58 ? 32 : 48;
  const parts: Uint8Array[] = [raw(ESC, 0x40)];
  if (options.codePage !== undefined) {
    if (!Number.isInteger(options.codePage) || options.codePage < 0 || options.codePage > 255) throw new Error("ESC/POS code page 必須介於 0–255；請依印表機手冊設定。");
    parts.push(raw(ESC, 0x74, options.codePage));
  }
  parts.push(raw(ESC, 0x61, 1), raw(ESC, 0x45, 1), raw(GS, 0x21, 0x11));
  parts.push(await encoder(job.title || "橘點 POS", encoding), raw(LF));
  parts.push(raw(GS, 0x21, 0), raw(ESC, 0x45, 0), raw(LF));

  const header = [job.storeName, job.orderNumber ? `單號：${job.orderNumber}` : undefined, job.createdAt, [job.mode, job.tableOrPickup].filter(Boolean).join(" · ")]
    .filter((value): value is string => Boolean(value));
  const items = job.lines.flatMap((line) => formatItem(line, columns, job.title !== "廚房單"));
  const summary = job.title === "廚房單" ? [] : [
    ...(job.total === undefined ? [] : [`總計：${Math.round(job.total)}`]),
    ...(job.received === undefined ? [] : [`實收：${Math.round(job.received)}`]),
    ...(job.change === undefined ? [] : [`找零：${Math.round(job.change)}`]),
  ];
  const body = [
    ...header,
    "-".repeat(columns),
    ...items,
    ...(job.note ? [`備註：${job.note}`] : []),
    ...summary,
  ].join("\n");
  parts.push(raw(ESC, 0x61, 0), await encoder(body, encoding));
  parts.push(raw(ESC, 0x64, 4));
  if (options.cut !== false) parts.push(raw(GS, 0x56, 0x42, 0x00));
  return join(parts);
}

export type LabelSize = "35x25" | "40x30";
export type LabelJob = { name: string; choices?: string[]; price?: number; barcode?: string; quantity?: number };

function safeTsplText(value: string): string {
  return value.replace(/[\r\n\t]+/g, " ").replace(/"/g, "'").slice(0, 180);
}

const LABEL_FONT_SCALE: Record<ProductLabelTemplate["fontSize"], number> = {
  small: 1,
  medium: 2,
  large: 3,
};

function tsplTextWidthDots(value: string, scale: number): number {
  return Array.from(value).reduce((width, character) => {
    const point = character.codePointAt(0) ?? 0;
    return width + (point <= 0x00ff ? 12 : 24) * scale;
  }, 0);
}

function truncateTsplText(value: string, maxDots: number, scale: number): string {
  const characters = Array.from(value);
  let result = "";
  for (const character of characters) {
    if (tsplTextWidthDots(result + character, scale) > maxDots) break;
    result += character;
  }
  if (result.length < value.length) {
    const ellipsis = "…";
    while (result && tsplTextWidthDots(result + ellipsis, scale) > maxDots) {
      result = Array.from(result).slice(0, -1).join("");
    }
    result += ellipsis;
  }
  return result;
}

function wrapTsplText(value: string, maxDots: number, scale: number): string[] {
  const rows: string[] = [];
  let row = "";
  for (const character of Array.from(value)) {
    if (row && tsplTextWidthDots(row + character, scale) > maxDots) {
      rows.push(row);
      row = "";
    }
    row += character;
  }
  if (row) rows.push(row);
  return rows;
}

function alignedTsplX(
  text: string,
  labelWidthDots: number,
  alignment: ProductLabelTemplate["alignment"],
  scale: number,
  marginDots: number,
): number {
  const maxTextWidth = labelWidthDots - marginDots * 2;
  const usedWidth = Math.min(maxTextWidth, tsplTextWidthDots(text, scale));
  if (alignment === "center") return marginDots + Math.floor((maxTextWidth - usedWidth) / 2);
  if (alignment === "right") return marginDots + maxTextWidth - usedWidth;
  return marginDots;
}

function buildTemplateTextCommands(
  job: LabelJob,
  size: LabelSize,
  template: ProductLabelTemplate,
): string[] {
  const [widthMm, heightMm] = size.split("x").map(Number);
  const widthDots = widthMm * 8;
  const heightDots = heightMm * 8;
  const marginDots = 16;
  const lineGapDots = 4;
  const fieldGapDots = 6;
  const textScale = LABEL_FONT_SCALE[template.fontSize];
  const lineHeightDots = 24 * textScale;
  const maxTextWidth = widthDots - marginDots * 2;
  const productName = template.showProductName ? safeTsplText(job.name).trim() : "";
  const choiceText = safeTsplText((job.choices ?? []).filter(Boolean).join("、")).trim();
  const choiceLines = choiceText ? wrapTsplText(`客製：${choiceText}`, maxTextWidth, textScale) : [];
  const price = template.showPrice && job.price !== undefined
    ? `NT$ ${Math.round(job.price)}`
    : "";
  const barcode = template.showBarcode ? safeTsplText(job.barcode ?? "").trim() : "";
  let nameLines = productName ? wrapTsplText(productName, maxTextWidth, textScale) : [];
  const textLines = () => [...nameLines, ...choiceLines];
  const priceHeight = price ? lineHeightDots : 0;
  const barcodeHeight = barcode ? 38 : 0;
  const fieldCount = Number(Boolean(nameLines.length || choiceLines.length)) + Number(Boolean(price)) + Number(Boolean(barcode));
  const fieldGaps = Math.max(0, fieldCount - 1) * fieldGapDots;

  if (price && tsplTextWidthDots(price, textScale) > maxTextWidth) {
    throw new Error("價格文字超出標籤可用寬度，請縮小字級或更換標籤尺寸。");
  }
  const requiredHeight = () =>
    marginDots * 2 +
    textLines().length * lineHeightDots +
    Math.max(0, textLines().length - 1) * lineGapDots +
    priceHeight +
    barcodeHeight +
    fieldGaps;
  while (nameLines.length > 1 && requiredHeight() > heightDots) {
    nameLines = nameLines.slice(0, -1);
    const last = nameLines.length - 1;
    nameLines[last] = truncateTsplText(nameLines[last], maxTextWidth, textScale);
  }
  if (!nameLines.length && !choiceLines.length && !price && !barcode) {
    throw new Error("模板沒有可列印欄位或測試資料；請至少啟用並提供一個欄位。");
  }
  if (requiredHeight() > heightDots) {
    throw new Error("商品名稱或客製選項超出標籤高度，請縮小字級、減少客製內容或改用較大尺寸。");
  }

  const commands: string[] = [];
  let y = marginDots;
  const rows = textLines();
  for (const [index, line] of rows.entries()) {
    const x = alignedTsplX(line, widthDots, template.alignment, textScale, marginDots);
    commands.push(`TEXT ${x},${y},"TSS24.BF2",0,${textScale},${textScale},"${line}"`);
    y += lineHeightDots;
    if (index < rows.length - 1) y += lineGapDots;
  }
  if (price) {
    if (rows.length) y += fieldGapDots;
    const x = alignedTsplX(price, widthDots, template.alignment, textScale, marginDots);
    commands.push(`TEXT ${x},${y},"TSS24.BF2",0,${textScale},${textScale},"${price}"`);
    y += lineHeightDots;
  }
  if (barcode) {
    if (rows.length || price) y += fieldGapDots;
    const barcodeWidth = barcode.length * 12 + 35;
    if (barcodeWidth > maxTextWidth) {
      throw new Error("條碼資料超出標籤可用寬度，請縮短條碼內容或更換標籤尺寸。");
    }
    const barcodeX = template.alignment === "center"
      ? marginDots + Math.floor((maxTextWidth - barcodeWidth) / 2)
      : template.alignment === "right"
        ? marginDots + maxTextWidth - barcodeWidth
        : marginDots;
    if (y + barcodeHeight > heightDots - marginDots) {
      throw new Error("條碼超出標籤可用高度，請縮小字級、關閉欄位或改用較大尺寸。");
    }
    commands.push(`BARCODE ${barcodeX},${y},"128",${barcodeHeight},1,0,1,2,"${barcode}"`);
  }
  return commands;
}

export function getProductLabelTemplateFitError(
  size: LabelSize,
  template: ProductLabelTemplate,
  sample: LabelJob = { name: "橘點 POS 測試商品", price: 100, barcode: "TEST-001" },
): string | null {
  try {
    buildTemplateTextCommands(sample, size, template);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : "模板版面檢查失敗。";
  }
}

export async function buildTsplLabels(
  jobs: readonly LabelJob[],
  options: { size: LabelSize; encoding?: PrinterTextEncoding; gapMm?: number; template?: ProductLabelTemplate; encoder?: PrinterTextEncoder },
): Promise<Uint8Array> {
  if (!jobs.length) throw new Error("至少需要一項商品才能建立標籤列印資料。");
  const printJobs: LabelJob[] = [];
  for (const job of jobs) {
    const copies = job.quantity ?? 1;
    if (!Number.isInteger(copies) || copies < 1) throw new Error("標籤列印張數必須是正整數。");
    if (printJobs.length + copies > 500) throw new Error("單次標籤列印最多 500 張，請分批列印。");
    for (let copy = 0; copy < copies; copy += 1) printJobs.push({ ...job, quantity: undefined });
  }
  const encoding = options.encoding ?? "UTF-8";
  const encoder = options.encoder ?? defaultEncoder;
  const [width, height] = options.size.split("x").map(Number);
  const gap = Math.max(0, Math.min(10, Math.round(options.gapMm ?? 2)));
  const codePage = encoding === "Big5" ? "950" : encoding === "GB18030" ? "936" : "UTF-8";
  const text = printJobs.map((job) => {
    const template = options.template ?? (job.choices?.length ? createDefaultProductLabelTemplate() : undefined);
    if (template) {
      const content = buildTemplateTextCommands(job, options.size, template).join("\n");
      return `SIZE ${width} mm, ${height} mm\nGAP ${gap} mm, 0\nCLS\nCODEPAGE ${codePage}\n${content}\nPRINT 1\n`;
    }
    const itemName = safeTsplText(job.name);
    const price = job.price === undefined ? "" : `\nTEXT 16,112,"TSS24.BF2",0,1,1,"$${Math.round(job.price)}"`;
    const barcode = job.barcode ? `\nBARCODE 16,154,"128",38,1,0,2,2,"${safeTsplText(job.barcode)}"` : "";
    return `SIZE ${width} mm, ${height} mm\nGAP ${gap} mm, 0\nCLS\nCODEPAGE ${codePage}\nTEXT 16,20,"TSS24.BF2",0,1,1,"${itemName}"${price}${barcode}\nPRINT 1\n`;
  }).join("");
  return encoder(text, encoding);
}
