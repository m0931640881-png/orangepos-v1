import { Buffer } from "buffer";
import iconv from "iconv-lite";
import type { CartLine, Order, PrinterLayout, PrinterPaperWidth } from "./types";
import { lineUnitTotal } from "./types";

const ESC = 0x1b;
const GS = 0x1d;

type TextRow = { text: string; align?: PrinterLayout["alignment"]; size?: number };

function wide(character: string): boolean {
  return /[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff01-\uff60\u{20000}-\u{3fffd}]/u.test(character);
}

function displayWidth(value: string): number {
  return Array.from(value).reduce((sum, character) => sum + (wide(character) ? 2 : 1), 0);
}

function wrapText(value: string, columns: number): string[] {
  const rows: string[] = [];
  for (const paragraph of value.replace(/\r/g, "").split("\n")) {
    let row = "";
    let width = 0;
    for (const character of paragraph) {
      const nextWidth = wide(character) ? 2 : 1;
      if (row && width + nextWidth > columns) {
        rows.push(row);
        row = "";
        width = 0;
      }
      row += character;
      width += nextWidth;
    }
    rows.push(row);
  }
  return rows.length ? rows : [""];
}

function fontScale(size: PrinterLayout["fontSize"]): number {
  return size === "large" ? 2 : 1;
}

function encodeRows(rows: TextRow[], cut = true, codePage?: number): Uint8Array {
  const output: Buffer[] = [Buffer.from([ESC, 0x40])];
  if (Number.isInteger(codePage) && codePage! >= 0 && codePage! <= 255) output.push(Buffer.from([ESC, 0x74, codePage!]));
  for (const row of rows) {
    const align = row.align === "center" ? 1 : row.align === "right" ? 2 : 0;
    const scale = Math.max(1, Math.min(2, row.size ?? 1));
    output.push(Buffer.from([ESC, 0x61, align, GS, 0x21, scale > 1 ? 0x11 : 0x00]));
    output.push(iconv.encode(row.text, "big5"));
    output.push(Buffer.from([0x0a]));
  }
  output.push(Buffer.from([GS, 0x21, 0x00, ESC, 0x61, 0, 0x0a, 0x0a]));
  if (cut) output.push(Buffer.from([GS, 0x56, 0x00]));
  return Buffer.concat(output);
}

function paperColumns(width: PrinterPaperWidth, size: number): number {
  return Math.max(10, Math.floor((width === "58" ? 32 : 48) / size));
}

function summaryColumnRows(left: string, right: string, totalColumns: number): string[] {
  const targetStart = Math.floor(totalColumns * 0.54);
  const rightStart = Math.min(targetStart, totalColumns - displayWidth(right));
  if (displayWidth(left) + Math.max(1, rightStart - displayWidth(left)) + displayWidth(right) > totalColumns) {
    return [left, `${" ".repeat(Math.max(0, rightStart))}${right}`];
  }
  const gap = Math.max(1, rightStart - displayWidth(left));
  return [`${left}${" ".repeat(gap)}${right}`];
}

export function padEscposReceiptColumns(name: string, quantity: string, amount: string, totalColumns: number): string {
  const quantityWidth = Math.max(4, displayWidth(quantity));
  const amountWidth = Math.max(8, displayWidth(amount));
  const nameWidth = Math.max(1, totalColumns - quantityWidth - amountWidth - 2);
  const nameCell = `${name}${" ".repeat(Math.max(0, nameWidth - displayWidth(name)))}`;
  const quantityCell = `${" ".repeat(Math.max(0, quantityWidth - displayWidth(quantity)))}${quantity}`;
  const amountCell = `${" ".repeat(Math.max(0, amountWidth - displayWidth(amount)))}${amount}`;
  return `${nameCell} ${quantityCell} ${amountCell}`;
}

function formatTime(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value;
  return date.toLocaleString("zh-TW", { hour12: false });
}

export function buildEscposReceiptBytes(
  order: Order,
  businessName: string,
  layout: PrinterLayout,
  paperWidth: PrinterPaperWidth,
  codePage?: number,
): Uint8Array {
  const base = fontScale(layout.fontSize);
  const product = fontScale(layout.productFontSize);
  const custom = fontScale(layout.customizationFontSize);
  const columns = paperColumns(paperWidth, product);
  const rows: TextRow[] = [
    { text: businessName || "橘點 POS", align: "center", size: 2 },
    { text: order.mode, align: "center" },
    { text: order.mode === "內用" && order.tableName ? `桌號：${order.tableName}` : `取餐號碼：${order.pickupNumber || order.number}`, size: base },
    { text: `時間：${formatTime(order.createdAt)}` },
  ];
  if (order.mode === "電話" && order.phoneNumber) rows.push({ text: `電話：${order.phoneNumber}` });
  rows.push(
    { text: "-".repeat(columns) },
    { text: padEscposReceiptColumns("商品名稱", "數量", "小計", columns), size: product },
    { text: "-".repeat(columns) },
  );
  for (const line of order.lines) {
    const quantityText = `x${line.quantity}`;
    const amountText = `$${Math.round(lineUnitTotal(line) * line.quantity)}`;
    const amountWidth = Math.max(8, displayWidth(amountText));
    const quantityWidth = Math.max(4, displayWidth(quantityText));
    const nameWidth = Math.max(1, columns - amountWidth - quantityWidth - 2);
    wrapText(line.name, nameWidth).forEach((text, index) => rows.push({
      text: index === 0 ? padEscposReceiptColumns(text, quantityText, amountText, columns) : text,
      size: product,
    }));
    const choices = line.choices.map((choice) => `${choice.optionName}${choice.quantity > 1 ? ` x${choice.quantity}` : ""}${choice.unitPrice ? ` (+${choice.unitPrice * choice.quantity})` : ""}`).join("、");
    if (choices) for (const text of wrapText(`  ${choices}`, columns)) rows.push({ text, size: custom, align: layout.alignment });
    rows.push({ text: "-".repeat(columns) });
  }
  const quantity = order.lines.reduce((sum, line) => sum + line.quantity, 0);
  rows.push(
    { text: "-".repeat(columns) },
  );
  const summaryColumns = paperColumns(paperWidth, base);
  for (const text of summaryColumnRows(`總金額：${Math.round(order.subtotal)}`, `總數：${quantity}`, summaryColumns)) rows.push({ text, size: base });
  for (const text of summaryColumnRows(`實收：${Math.round(order.received)}`, `找零：${Math.round(order.change)}`, summaryColumns)) rows.push({ text, size: base });
  if (order.note.trim()) for (const text of wrapText(`備註：${order.note}`, columns)) rows.push({ text, align: layout.alignment });
  return encodeRows(rows, true, codePage);
}

export function buildEscposKitchenBytes(
  order: Order,
  items: CartLine[],
  routeName: string,
  layout: PrinterLayout,
  paperWidth: PrinterPaperWidth,
  codePage?: number,
): Uint8Array {
  const base = fontScale(layout.fontSize);
  const product = fontScale(layout.productFontSize);
  const custom = fontScale(layout.customizationFontSize);
  const columns = paperColumns(paperWidth, product);
  const rows: TextRow[] = [
    { text: routeName || "廚房單", align: "center", size: base },
    { text: `單號：${order.number}`, align: "center", size: base },
    { text: `${order.mode}${order.tableName ? `／桌號 ${order.tableName}` : ""}${order.pickupNumber ? `／牌號 ${order.pickupNumber}` : ""}` },
    { text: `時間：${formatTime(order.createdAt)}` },
    { text: "-".repeat(columns) },
  ];
  for (const line of items) {
    for (const text of wrapText(`${line.name}  x ${line.quantity}`, columns)) rows.push({ text, size: product, align: layout.alignment });
    for (const choice of line.choices) {
      for (const text of wrapText(`  ${choice.optionName}${choice.quantity > 1 ? ` x${choice.quantity}` : ""}`, columns)) rows.push({ text, size: custom, align: layout.alignment });
    }
  }
  if (order.note.trim()) for (const text of wrapText(`備註：${order.note}`, columns)) rows.push({ text, size: base });
  return encodeRows(rows, true, codePage);
}

export function buildEscposTestPrint(now = new Date(), codePage?: number): Uint8Array {
  return encodeRows([
    { text: "ORANGE POS PRINTER TEST", align: "center", size: 2 },
    { text: "橘點 POS 測試列印", align: "center" },
    { text: `TIME ${now.toISOString()}` },
    { text: "若有出紙，請確認中文字及裁切結果。" },
  ], true, codePage);
}

export function decodeEscposTextPreview(bytes: Uint8Array): string {
  const source = Buffer.from(bytes);
  const output: string[] = [];
  let textBytes: number[] = [];
  let alignment = 0;
  let size = false;
  const flushLine = () => {
    const text = iconv.decode(Buffer.from(textBytes), "big5");
    textBytes = [];
    const format = [alignment === 1 ? "置中" : alignment === 2 ? "靠右" : "靠左", size ? "雙倍字" : "標準字"].join("／");
    output.push(text ? `[${format}] ${text}` : "");
  };

  for (let index = 0; index < source.length; index += 1) {
    const byte = source[index];
    if (byte === 0x1b) {
      const command = source[index + 1];
      if (command === 0x40) { index += 1; continue; }
      if (command === 0x74) { index += 2; continue; }
      if (command === 0x61) { alignment = source[index + 2] ?? 0; index += 2; continue; }
      index += 1;
      continue;
    }
    if (byte === 0x1d) {
      const command = source[index + 1];
      if (command === 0x21) { size = (source[index + 2] ?? 0) !== 0; index += 2; continue; }
      if (command === 0x56) { index += 2; continue; }
      index += 1;
      continue;
    }
    if (byte === 0x0a) { flushLine(); continue; }
    if (byte !== 0x0d) textBytes.push(byte);
  }
  if (textBytes.length) flushLine();
  return output.join("\n").trimEnd();
}

export function buildEscposSimulationPreview(
  now: Date,
  businessName: string,
  layout: PrinterLayout,
  paperWidth: PrinterPaperWidth,
  codePage?: number,
): string {
  const lines: CartLine[] = [
    { id: "demo-1", productId: "demo-noodle", name: "招牌牛肉麵", unitPrice: 220, quantity: 1, choices: [] },
    { id: "demo-2", productId: "demo-tea", name: "珍珠奶茶", unitPrice: 75, quantity: 2, choices: [] },
    { id: "demo-3", productId: "demo-side", name: "滷味拼盤", unitPrice: 120, quantity: 1, choices: [] },
  ];
  const total = lines.reduce((sum, line) => sum + lineUnitTotal(line) * line.quantity, 0);
  const order: Order = {
    id: "demo-order", number: "DEMO-001", createdAt: now.toISOString(), mode: "外帶", pickupNumber: "001",
    lines, subtotal: total, payments: [{ method: "現金", amount: total }], received: total, change: 0, note: "",
  };
  return decodeEscposTextPreview(buildEscposReceiptBytes(order, businessName, layout, paperWidth, codePage));
}
