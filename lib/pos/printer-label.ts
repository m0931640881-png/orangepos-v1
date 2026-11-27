import { Buffer } from "buffer";
import iconv from "iconv-lite";
import type { CartLine, LabelSize, Order, PrinterLayout } from "./types";
import { lineUnitTotal } from "./types";

type LabelLine = { text: string; rightText?: string; scale: number; align: "left" | "center" | "right" };

function textWidth(text: string): number {
  return Array.from(text).reduce((total, character) => total + (/^[\u0000-\u00ff]$/.test(character) ? 1 : 2), 0);
}

function wrapText(text: string, maxColumns: number): string[] {
  const result: string[] = [];
  let line = "";
  let width = 0;
  for (const character of text.replace(/[\r\n\t]/g, " ")) {
    const characterWidth = /^[\u0000-\u00ff]$/.test(character) ? 1 : 2;
    if (line && width + characterWidth > maxColumns) {
      result.push(line);
      line = "";
      width = 0;
    }
    line += character;
    width += characterWidth;
  }
  if (line || result.length === 0) result.push(line);
  return result;
}

function safeTsplText(text: string): string {
  return text.replace(/[\r\n\t]/g, " ").replace(/"/g, "'").replace(/\\/g, "／");
}

function scaleFor(size: PrinterLayout["fontSize"]): number {
  return size === "large" ? 2 : 1;
}

function labelDimensions(size: LabelSize) {
  return size === "35x25" ? { widthMm: 35, heightMm: 25 } : { widthMm: 40, heightMm: 30 };
}

function textCommand(text: string, x: number, y: number, scale: number): Buffer {
  const prefix = Buffer.from(`TEXT ${x},${y},"TSS24.BF2",0,${scale},${scale},"`, "ascii");
  const content = iconv.encode(safeTsplText(text), "gb18030");
  const suffix = Buffer.from("\"\r\n", "ascii");
  return Buffer.concat([prefix, content, suffix]);
}

function alignedX(text: string, scale: number, widthDots: number, align: LabelLine["align"]): number {
  const margin = 8;
  const estimatedWidth = textWidth(text) * 12 * scale;
  if (align === "right") return Math.max(margin, widthDots - margin - estimatedWidth);
  if (align === "center") return Math.max(margin, Math.floor((widthDots - estimatedWidth) / 2));
  return margin;
}

function buildOneLabel(
  order: Order,
  line: CartLine,
  labelSize: LabelSize,
  layout: PrinterLayout,
  businessName: string,
  merchantContact: { phone: string; address: string },
  copyIndex: number,
): Buffer {
  const { widthMm, heightMm } = labelDimensions(labelSize);
  const widthDots = Math.floor(widthMm * 8);
  const heightDots = Math.floor(heightMm * 8);
  const commands: Buffer[] = [
    Buffer.from(`SIZE ${widthMm} mm,${heightMm} mm\r\nGAP 2 mm,0 mm\r\nDIRECTION 1\r\nCLS\r\nCODEPAGE 936\r\n`, "ascii"),
  ];
  const rows: LabelLine[] = [];
  const infoScale = scaleFor(layout.fontSize);
  const productScale = scaleFor(layout.productFontSize);
  const choiceScale = scaleFor(layout.customizationFontSize);
  rows.push({ text: businessName.trim() || "橘點 POS", rightText: `牌號：${order.pickupNumber || order.number}`, scale: infoScale, align: "left" });

  const capacity = (scale: number) => Math.max(2, Math.floor((widthDots - 18) / (12 * scale)));
  const productRows = wrapText(line.name, capacity(productScale)).slice(0, 3);
  productRows.forEach((text, index) => rows.push({ text, ...(index === 0 ? { rightText: `$${Math.round(lineUnitTotal(line))}` } : {}), scale: productScale, align: "left" }));
  const choiceText = line.choices.map((choice) => `${choice.optionName}${choice.quantity > 1 ? ` x${choice.quantity}` : ""}`).join("、");
  if (choiceText) {
    for (const text of wrapText(choiceText, capacity(choiceScale)).slice(0, 2)) rows.push({ text, scale: choiceScale, align: layout.alignment });
  }
  rows.push({ text: `訂購電話：${merchantContact.phone || "未設定"}`, scale: 1, align: "left" });
  rows.push({ text: `地址：${merchantContact.address || "未設定"}`, rightText: `(${copyIndex}/${line.quantity})`, scale: 1, align: "left" });

  let y = 4;
  let rendered = 0;
  for (const row of rows) {
    const lineHeight = 26 * row.scale;
    if (y + lineHeight > heightDots - 3) break;
    commands.push(textCommand(row.text, alignedX(row.text, row.scale, widthDots, row.align), y, row.scale));
    if (row.rightText) commands.push(textCommand(row.rightText, alignedX(row.rightText, row.scale, widthDots, "right"), y, row.scale));
    y += lineHeight;
    rendered += 1;
  }
  if (rendered < rows.length && y + 26 <= heightDots - 3) {
    commands.push(textCommand("…", 8, y, 1));
  }
  commands.push(Buffer.from("PRINT 1,1\r\n", "ascii"));
  return Buffer.concat(commands);
}

/** Build one TSPL ticket per labelled product unit. GP-2120TU lists TSPL support; verify paper gap and font on-device. */
export function buildTsplLabelJob(
  order: Order,
  lines: CartLine[],
  labelSize: LabelSize,
  layout: PrinterLayout,
  businessName: string,
  merchantContact: { phone: string; address: string } = { phone: "", address: "" },
): Uint8Array {
  const output: Buffer[] = [];
  for (const line of lines) {
    for (let copyIndex = 1; copyIndex <= line.quantity; copyIndex += 1) {
      output.push(buildOneLabel(order, line, labelSize, layout, businessName, merchantContact, copyIndex));
    }
  }
  if (!output.length) throw new Error("沒有已勾選列印標籤的商品，不會送出標籤資料。");
  return Buffer.concat(output);
}

export function buildTsplTestLabel(labelSize: LabelSize = "35x25", now = new Date()): Uint8Array {
  const dimensions = labelDimensions(labelSize);
  const ascii = `SIZE ${dimensions.widthMm} mm,${dimensions.heightMm} mm\r\nGAP 2 mm,0 mm\r\nDIRECTION 1\r\nCLS\r\nCODEPAGE 936\r\nTEXT 8,8,"TSS24.BF2",0,1,1,"`;
  const text = iconv.encode("橘點 POS 測試標籤", "gb18030");
  const date = Buffer.from(`"\r\nTEXT 8,40,"TSS24.BF2",0,1,1,"${now.toISOString().slice(0, 10)}"\r\nPRINT 1,1\r\n`, "ascii");
  return Buffer.concat([Buffer.from(ascii, "ascii"), text, date]);
}
