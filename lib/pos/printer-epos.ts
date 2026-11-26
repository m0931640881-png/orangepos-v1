import type { CartLine, Order, PrinterLayout, PrinterPaperWidth } from "./types";

const EPOS_NAMESPACE = "http://www.epson-pos.com/schemas/2011/03/epos-print";
type EposFont = "font_a" | "font_b";

export function buildEposCashDrawerPulseXml(): string {
  return `<epos-print xmlns="${EPOS_NAMESPACE}"><pulse drawer="drawer_1" time="pulse_100"/></epos-print>`;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export type EposLine = { text: string; align?: "left" | "center" | "right"; width?: number; height?: number; font?: EposFont };

function fontForSize(size?: PrinterLayout["fontSize"]): EposFont {
  return size === "small" ? "font_b" : "font_a";
}

function scaleForSize(size?: PrinterLayout["fontSize"]): number {
  return size === "large" ? 2 : 1;
}

function isWideCharacter(value: string): boolean {
  return /[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff01-\uff60\u{20000}-\u{3fffd}]/u.test(value);
}

function wrapText(text: string, maxColumns: number): string[] {
  const wrapped: string[] = [];
  for (const paragraph of text.replace(/\r/g, "").split("\n")) {
    let current = "";
    let columns = 0;
    for (const character of paragraph) {
      const characterWidth = isWideCharacter(character) ? 2 : 1;
      if (current && columns + characterWidth > maxColumns) {
        wrapped.push(current);
        current = "";
        columns = 0;
      }
      current += character;
      columns += characterWidth;
    }
    wrapped.push(current);
  }
  return wrapped.length ? wrapped : [""];
}

export function buildEposPrintXml(
  lines: EposLine[],
  cut = true,
  paperWidth: PrinterPaperWidth = "80",
  defaultFont: EposFont = "font_a",
  defaultAlign: EposLine["align"] = "left",
  defaultScale = 1,
): string {
  const paperColumns = paperWidth === "58" ? 30 : 48;
  const textCommands = lines.flatMap((line) => {
    const width = Math.max(1, Math.min(8, Math.round(line.width ?? defaultScale)));
    const height = Math.max(1, Math.min(8, Math.round(line.height ?? defaultScale)));
    const font = line.font ?? defaultFont;
    const align = line.align ?? defaultAlign;
    const maxColumns = Math.max(1, Math.floor(paperColumns / width));
    return wrapText(line.text, maxColumns).map((text) =>
      `<text lang="zh-hant" font="${font}" smooth="true" align="${align}" width="${width}" height="${height}">${escapeXml(text)}</text>`,
    );
  }).join("");
  return `<epos-print xmlns="${EPOS_NAMESPACE}">${textCommands}<feed line="3"/>${cut ? '<cut type="feed"/>' : ""}</epos-print>`;
}

export function buildEposTestPrintXml(now = new Date()): string {
  return buildEposPrintXml([
    { text: "橘點 POS 測試列印", align: "center", width: 2, height: 2 },
    { text: "若印出此張紙，網路列印測試已送達。", align: "center" },
    { text: `時間：${now.toLocaleString("zh-TW", { hour12: false })}`, align: "center" },
  ]);
}

function lineUnitPrice(line: CartLine): number {
  return line.unitPrice + line.choices.reduce((sum, choice) => sum + choice.unitPrice * choice.quantity, 0);
}

function lineTotal(line: CartLine): number {
  return lineUnitPrice(line) * line.quantity;
}

function displayWidth(text: string): number {
  return Array.from(text).reduce((sum, character) => sum + (isWideCharacter(character) ? 2 : 1), 0);
}

function padColumns(text: string, columns: number, align: "left" | "center" | "right" = "left"): string {
  const spaces = Math.max(0, columns - displayWidth(text));
  if (align === "right") return `${" ".repeat(spaces)}${text}`;
  if (align === "center") {
    const left = Math.floor(spaces / 2);
    return `${" ".repeat(left)}${text}${" ".repeat(spaces - left)}`;
  }
  return `${text}${" ".repeat(spaces)}`;
}

function receiptColumns(paperWidth: PrinterPaperWidth, scale: number) {
  const total = Math.max(1, Math.floor((paperWidth === "58" ? 30 : 48) / scale));
  const quantity = paperWidth === "58" ? 4 : 6;
  const amount = paperWidth === "58" ? 8 : 10;
  const name = Math.max(1, total - quantity - amount - 2);
  return { total, name, quantity, amount };
}

function formatReceiptRow(name: string, quantity: number | string, amount: number | string, paperWidth: PrinterPaperWidth, scale: number): string[] {
  const columns = receiptColumns(paperWidth, scale);
  const nameLines = wrapText(name, columns.name);
  const row = `${padColumns(nameLines[0], columns.name)} ${padColumns(String(quantity), columns.quantity, "center")} ${padColumns(typeof amount === "number" ? amount.toFixed(0) : amount, columns.amount, "right")}`;
  return [row, ...nameLines.slice(1)];
}

function formatReceiptTime(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value;
  const two = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}`;
}

function formatSummaryRow(left: string, right: string, paperWidth: PrinterPaperWidth, scale: number): string {
  const { total } = receiptColumns(paperWidth, scale);
  const leftColumns = Math.floor((total - 2) / 2);
  const rightColumns = total - leftColumns - 2;
  return `${padColumns(left, leftColumns)}  ${padColumns(right, rightColumns, "right")}`;
}

export function buildEposReceiptXml(
  order: Order,
  businessName: string,
  layout?: PrinterLayout,
  paperWidth: PrinterPaperWidth = "80",
): string {
  const defaultScale = scaleForSize(layout?.fontSize);
  const productScale = scaleForSize(layout?.productFontSize ?? layout?.fontSize);
  const customizationScale = scaleForSize(layout?.customizationFontSize ?? layout?.fontSize);
  const productFont = fontForSize(layout?.productFontSize ?? layout?.fontSize);
  const customizationFont = fontForSize(layout?.customizationFontSize ?? layout?.fontSize);
  const align = layout?.alignment ?? "left";
  const lines: EposLine[] = [
    { text: businessName || "橘點 POS", align: "center", width: defaultScale, height: defaultScale },
    { text: order.mode, align: "center" },
    { text: order.mode === "內用" && order.tableName ? `桌號：${order.tableName}` : `取餐號碼：${order.pickupNumber || order.number}`, width: 2, height: 2 },
    { text: `時間：${formatReceiptTime(order.createdAt)}` },
  ];
  if (order.mode === "電話" && order.phoneNumber) lines.push({ text: `電話：${order.phoneNumber}` });
  const columns = receiptColumns(paperWidth, productScale);
  lines.push(
    { text: "-".repeat(columns.total), width: productScale },
    { text: `${padColumns("商品名稱", columns.name)} ${padColumns("數量", columns.quantity, "center")} ${padColumns("小計", columns.amount, "right")}`, width: productScale, font: productFont },
    { text: "-".repeat(columns.total), width: productScale },
  );
  for (const line of order.lines) {
    for (const row of formatReceiptRow(line.name, line.quantity, lineTotal(line), paperWidth, productScale)) {
      lines.push({ text: row, align: "left", width: productScale, height: productScale, font: productFont });
    }
    const choices = line.choices.map((choice) => `${choice.optionName}${choice.quantity > 1 ? ` x${choice.quantity}` : ""}${choice.unitPrice ? `($${choice.unitPrice * choice.quantity})` : ""}`).join("，");
    if (choices) lines.push({ text: `  ${choices}`, align, width: customizationScale, height: customizationScale, font: customizationFont });
    lines.push({ text: "-".repeat(columns.total), width: productScale });
  }
  const totalQuantity = order.lines.reduce((sum, line) => sum + line.quantity, 0);
  lines.push(
    { text: formatSummaryRow(`應收：${order.subtotal.toFixed(0)}`, `總數：${totalQuantity}`, paperWidth, defaultScale), width: defaultScale, height: defaultScale },
    { text: `實收：${order.received.toFixed(0)}`, width: defaultScale, height: defaultScale },
    { text: `找零：${order.change.toFixed(0)}`, width: defaultScale, height: defaultScale },
  );
  if (order.note.trim()) lines.push({ text: `備註：${order.note}`, align });
  return buildEposPrintXml(lines, true, paperWidth, fontForSize(layout?.fontSize), align, defaultScale);
}

export function buildEposKitchenXml(
  order: Order,
  items: CartLine[],
  routeName: string,
  layout?: PrinterLayout,
  paperWidth: PrinterPaperWidth = "80",
): string {
  const defaultScale = scaleForSize(layout?.fontSize);
  const productScale = scaleForSize(layout?.productFontSize ?? layout?.fontSize);
  const customizationScale = scaleForSize(layout?.customizationFontSize ?? layout?.fontSize);
  const productFont = fontForSize(layout?.productFontSize ?? layout?.fontSize);
  const customizationFont = fontForSize(layout?.customizationFontSize ?? layout?.fontSize);
  const align = layout?.alignment ?? "left";
  const lines: EposLine[] = [
    { text: routeName || "廚房單", align: "center", width: defaultScale, height: defaultScale },
    { text: `單號：${order.number}`, align: "center", width: defaultScale, height: defaultScale },
    { text: `${order.mode}${order.tableName ? `／桌號 ${order.tableName}` : ""}${order.pickupNumber ? `／牌號 ${order.pickupNumber}` : ""}` },
    { text: new Date(order.createdAt).toLocaleString("zh-TW", { hour12: false }) },
    { text: "--------------------------------" },
  ];
  for (const line of items) {
    lines.push({ text: `${line.name} x ${line.quantity}`, align, width: productScale, height: productScale, font: productFont });
    for (const choice of line.choices) {
      lines.push({ text: `  ${choice.optionName}${choice.quantity > 1 ? ` x${choice.quantity}` : ""}`, align, width: customizationScale, height: customizationScale, font: customizationFont });
    }
  }
  if (order.note.trim()) lines.push({ text: `備註：${order.note}`, width: defaultScale, height: defaultScale });
  return buildEposPrintXml(lines, true, paperWidth, fontForSize(layout?.fontSize), align, defaultScale);
}
