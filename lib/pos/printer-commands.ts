import { Buffer } from "buffer";
import type { PrinterTextEncoding } from "./native-printer";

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
  const { nativePrinter } = await import("./native-printer");
  return new Uint8Array(Buffer.from(await nativePrinter.encodeText(text, encoding), "base64"));
};

export async function buildEscPosReceipt(
  job: ReceiptJob,
  options: { paperWidth: 58 | 80; encoding?: PrinterTextEncoding; codePage?: number; cut?: boolean; encoder?: PrinterTextEncoder },
): Promise<Uint8Array> {
  const encoding = options.encoding ?? "Big5";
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
  parts.push(raw(ESC, 0x61, 0), await encoder(body, encoding), raw(LF, LF, ESC, 0x64, 3));
  if (options.cut !== false) parts.push(raw(GS, 0x56, 0));
  return join(parts);
}

export type LabelSize = "35x25" | "40x30";
export type LabelJob = { name: string; price?: number; barcode?: string; quantity?: number };

function safeTsplText(value: string): string {
  return value.replace(/[\r\n\t]+/g, " ").replace(/"/g, "'").slice(0, 180);
}

export async function buildTsplLabels(
  jobs: readonly LabelJob[],
  options: { size: LabelSize; encoding?: PrinterTextEncoding; gapMm?: number; encoder?: PrinterTextEncoder },
): Promise<Uint8Array> {
  if (!jobs.length) throw new Error("至少需要一項商品才能建立標籤列印資料。");
  if (jobs.length > 500) throw new Error("單次標籤列印最多 500 張，請分批列印。");
  const encoding = options.encoding ?? "Big5";
  const encoder = options.encoder ?? defaultEncoder;
  const [width, height] = options.size.split("x").map(Number);
  const gap = Math.max(0, Math.min(10, Math.round(options.gapMm ?? 2)));
  const codePage = encoding === "Big5" ? "950" : encoding === "GB18030" ? "936" : "UTF-8";
  const text = jobs.map((job) => {
    const itemName = safeTsplText(job.name);
    const price = job.price === undefined ? "" : `\nTEXT 16,112,"TSS24.BF2",0,1,1,"$${Math.round(job.price)}"`;
    const barcode = job.barcode ? `\nBARCODE 16,154,"128",38,1,0,2,2,"${safeTsplText(job.barcode)}"` : "";
    return `SIZE ${width} mm,${height} mm\nGAP ${gap} mm,0 mm\nDIRECTION 1\nREFERENCE 0,0\nCODEPAGE ${codePage}\nCLS\nTEXT 16,20,"TSS24.BF2",0,1,1,"${itemName}"${price}${barcode}\nPRINT 1,1\n`;
  }).join("");
  return encoder(text, encoding);
}
