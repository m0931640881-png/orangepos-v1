import {
  createDefaultPrinterLineVisibility,
  createDefaultPrinterLineFontSizes,
  createDefaultPrinterLineFontWeights,
  lineTotal,
  lineUnitTotal,
  type EscPosFontSize,
  type PrinterLineVisibility,
  type PrinterBatchJob,
  type TsplFontScale,
} from "./types";
import { encodeBig5 } from "./big5-codec";
import { encodeGBK } from "./gbk-codec";
import { Converter } from "opencc-js";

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

function rightAlign(left: string, right: string, width: number): string {
  const r = fitColumns(cleanText(right), width);
  const l = fitColumns(cleanText(left), Math.max(0, width - displayWidth(r) - 1));
  return `${l}${" ".repeat(Math.max(1, width - displayWidth(l) - displayWidth(r)))}${r}`;
}

function horizontalScale(size: EscPosFontSize): number {
  if (size === "doubleHeight") return 1.5;
  if (size === "doubleWidthHeight") return 2;
  return 1;
}

function fontCommand(size: EscPosFontSize): string {
  if (size === "doubleHeight") {
    // Font B is narrower/shorter than Font A; GS ! 0x11 scales both axes.
    return `${ESC}M\x01${ESC}!\x00${GS}!\x11`;
  }
  if (size === "doubleWidthHeight") {
    return `${ESC}M\x00${ESC}!\x30${GS}!\x11`;
  }
  return `${ESC}M\x00${ESC}!\x00${GS}!\x00`;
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

function fitWithEllipsis(value: string, columns: number): string {
  const text = cleanText(value);
  if (displayWidth(text) <= columns) return text;
  if (columns <= displayWidth("…")) return fitColumns(text, columns);
  return `${fitColumns(text, columns - displayWidth("…"))}…`;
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
  if (job.order.pickupNumber) parts.push(`牌號 ${cleanText(job.order.pickupNumber)}`);
  return parts.join(" / ");
}

export function formatPickupTicketPayload(job: PrinterBatchJob): string {
  const columns = 42;
  const fontSize = job.profile.pickupTicketFontSize ?? "standard";
  const isTable = job.order.mode === "內用" && Boolean(job.order.tableName);
  const number = isTable
    ? `桌號 ${cleanText(job.order.tableName)}`
    : `牌號 ${cleanText(job.order.pickupNumber || job.order.number)}`;
  const line = (text: string, alignment: "left" | "center" | "right" = "left", size: EscPosFontSize = "standard") => {
    const width = Math.max(1, Math.floor(columns / horizontalScale(size)));
    return `${ESC}3\x24${ESC}a${alignment === "center" ? "\x01" : alignment === "right" ? "\x02" : "\x00"}${scaledLine(fitColumns(text, width), size, true)}${LF}${ESC}2${fontCommand("standard")}\x1bE\x00`;
  };
  const wrapped = (text: string, alignment: "left" | "center" | "right", size: EscPosFontSize) =>
    wrapColumns(text, Math.max(1, Math.floor(columns / horizontalScale(size)))).map((row) => line(row, alignment, size));
  const body = [
    "\x1b@",
    line(cleanText(job.order.storeName || "橘點 POS"), "center", "doubleWidthHeight"),
    line("-".repeat(columns), "center", fontSize),
    line(cleanText(job.order.mode), "center", "doubleWidthHeight"),
    line(number, "center", "doubleWidthHeight"),
    line("-".repeat(columns), "center", fontSize),
    ...wrapped(`時間：${formatTime(job.order.createdAt)}`, "center", fontSize),
    line("-".repeat(columns), "center", fontSize),
    ...wrapped("請留意叫號取餐，謝謝光臨！", "center", fontSize),
    "\x1b2\x1bd\x05\x1dV\x42\x00",
  ];
  return body.join("");
}

function formatEscPos(job: PrinterBatchJob): string {
  if (job.ticketType === "pickup-ticket") return formatPickupTicketPayload(job);
  const profile = job.profile;
  const columns = profile.paperWidth === 58 ? 32 : 42;
  const margin = Math.max(0, Math.min(6, Math.trunc(profile.receiptLeftMarginSpaces ?? 0)));
  const width = Math.max(8, columns - margin);
  const configuredLineSpacing = profile.lineSpacingDots;
  const lineSpacingDots = Number.isInteger(configuredLineSpacing) && configuredLineSpacing! >= 24 && configuredLineSpacing! <= 60
    ? configuredLineSpacing!
    : 36;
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
  const feedLines = Math.max(0, Math.min(5, Math.trunc(profile.receiptTopFeedLines ?? 0)));
  const lines: string[] = [`${ESC}@`, ...(profile.fontMode === "utf8" ? [] : ["\x1c&"]), LF.repeat(feedLines)];
  const lineSpacingCommand = (size: EscPosFontSize) => {
    const minimumDots = size === "standard" ? 36 : size === "doubleHeight" ? 54 : 72;
    return `${ESC}3${String.fromCharCode(Math.max(lineSpacingDots, minimumDots))}`;
  };
  const line = (
    text: string,
    alignment: "left" | "center" | "right" = "left",
    size: EscPosFontSize = "standard",
    bold = false,
  ) => {
    const available = Math.max(1, Math.floor(width / horizontalScale(size)));
    const fitted = fitColumns(text, available);
    lines.push(lineSpacingCommand(size), `${ESC}a${alignment === "center" ? "\x01" : alignment === "right" ? "\x02" : "\x00"}`, alignment === "left" ? " ".repeat(margin) : "", scaledLine(fitted, size, bold), LF, fontCommand("standard"), `${ESC}E\x00`, `${ESC}2`);
  };
  const rowLine = (
    section: "receipt" | "kitchen",
    key: keyof PrinterLineVisibility["receipt"] | keyof PrinterLineVisibility["kitchen"],
    text: string,
    defaultSize: EscPosFontSize = "standard",
    alignment: "left" | "center" | "right" = "left",
    bold?: boolean,
  ) => {
    const configured = fontSizes[section][key as keyof typeof fontSizes[typeof section]];
    const configuredWeight = fontWeights[section][key as keyof typeof fontWeights[typeof section]];
    const size = configured ?? defaultSize;
    line(text, alignment, size, bold ?? configuredWeight === "bold");
  };
  const dividerLine = (section: "receipt" | "kitchen") => {
    const size = fontSizes[section].divider;
    line("-".repeat(Math.max(1, Math.floor(width / horizontalScale(size)))), "left", size);
  };
  const title = cleanText(job.order.storeName || "橘點 POS");
  const phone = cleanText(job.order.phoneNumber);
  const note = cleanText(job.order.note);
  const sourceLabel = job.order.sourceLabel ?? "現場點餐";
  const isReceipt = job.printFullOrder;

  if (job.delegatedFromName) {
    const delegation = `【代印：${cleanText(job.delegatedFromName)}】`;
    line(delegation, "center", "doubleHeight", true);
  }

  if (isReceipt) {
    if (visibility.receipt.storeName) {
      rowLine("receipt", "storeName", title, titleSize, "center");
    }
    if (visibility.receipt.orderContext) rowLine("receipt", "orderContext", formatReceiptContext(job), "doubleHeight", "center");
    if (visibility.receipt.source) rowLine("receipt", "source", `訂單來源：${sourceLabel}`);
    if (visibility.receipt.time) rowLine("receipt", "time", `時間：${formatTime(job.order.createdAt)}`, "standard", "left");
    if (visibility.receipt.phone && (job.order.mode === "電話" || job.order.p2pOrder) && phone) rowLine("receipt", "phone", `電話：${phone}`);
    if (job.order.p2pOrder && job.order.customerName) line(`取餐人：${cleanText(job.order.customerName)}`);
    if (job.order.p2pOrder && job.order.pickupTime) line(`預計取餐：${cleanText(job.order.pickupTime)}`);
    if (job.order.p2pOrder && job.order.paymentInfo) line(`付款方式：${cleanText(job.order.paymentInfo)}`);
    if (visibility.receipt.divider) dividerLine("receipt");

    const quantityWidth = Math.max(4, ...job.lines.map((item) => String(item.quantity).length));
    const amountWidth = Math.max(4, ...job.lines.map((item) => String(Math.round(lineTotal(item))).length));
    const fieldGap = 2;
    const rightWidth = quantityWidth + fieldGap + amountWidth;
    const headerLeftWidth = Math.max(0, width - rightWidth - 1);
    const headerRight = `${fitColumns("數量", quantityWidth)}${" ".repeat(fieldGap)}${fitColumns("小計", amountWidth)}`;
    const padCell = (value: string, cells: number, align: "left" | "center" | "right" = "left") => {
      const fitted = fitColumns(value, cells);
      const space = Math.max(0, cells - displayWidth(fitted));
      return align === "right" ? " ".repeat(space) + fitted : align === "center" ? " ".repeat(Math.floor(space / 2)) + fitted + " ".repeat(Math.ceil(space / 2)) : fitted + " ".repeat(space);
    };
    const compact80 = profile.paperWidth !== 58;
    const compactCellWidths = (size: EscPosFontSize) => {
      const scale = horizontalScale(size);
      return [Math.max(1, Math.floor(24 / scale)), Math.max(1, Math.floor(6 / scale)), Math.max(1, Math.floor(8 / scale))] as const;
    };
    const compactSummary = (size: EscPosFontSize, left: string, right: string) => {
      const scale = horizontalScale(size);
      const leftColumns = Math.max(1, Math.floor(20 / scale));
      const rightColumns = Math.max(1, Math.floor(17 / scale));
      return `${padCell(left, leftColumns)} ${fitColumns(right, rightColumns)}`;
    };
    if (visibility.receipt.header) {
      const size = fontSizes.receipt.header;
      const available = Math.max(1, Math.floor(width / horizontalScale(size)));
      const [nameColumns, quantityColumns, amountColumns] = compactCellWidths(size);
      const header = compact80
        ? `${padCell("商品名稱", nameColumns)}${padCell("數量", quantityColumns, "center")}${padCell("小計", amountColumns, "right")}`
        : `${fitColumns("商品名稱", Math.max(0, available - displayWidth(headerRight) - 1))}${" ".repeat(Math.max(1, available - displayWidth(fitColumns("商品名稱", Math.max(0, available - displayWidth(headerRight) - 1))) - displayWidth(headerRight)))}${headerRight}`;
      rowLine("receipt", "header", header);
    }
    if (visibility.receipt.divider) dividerLine("receipt");

    for (const item of job.lines) {
      if (!visibility.receipt.items) continue;
      const amount = Math.round(lineTotal(item));
      const right = `${String(item.quantity).padStart(quantityWidth)}${" ".repeat(fieldGap)}${String(amount).padStart(amountWidth)}`;
      const configuredSize = fontSizes.receipt.items ?? itemSize;
      const widthScale = horizontalScale(configuredSize);
      const rightPhysicalWidth = displayWidth(right) * widthScale;
      const nameColumns = Math.max(0, Math.floor((width - rightPhysicalWidth - widthScale) / widthScale));
      const name = fitWithEllipsis(item.name, compact80 ? 24 : nameColumns);
      const amountText = String(amount);
      const [compactNameColumns, compactQuantityColumns, compactAmountColumns] = compactCellWidths(configuredSize);
      const row = compact80
        ? `${padCell(fitWithEllipsis(item.name, compactNameColumns), compactNameColumns)}${padCell(String(item.quantity), compactQuantityColumns, "center")}${padCell(amountText, compactAmountColumns, "right")}`
        : `${name}${" ".repeat(Math.max(1, Math.floor((width - displayWidth(name) * widthScale - rightPhysicalWidth) / widthScale)))}${right}`;
      rowLine("receipt", "items", row, itemSize);
      if (visibility.receipt.choices) {
        const choiceSize = fontSizes.receipt.choices;
        const choiceWidth = Math.max(1, Math.floor(width / horizontalScale(choiceSize)));
        for (const row of formatChoiceRows(item.choices, true, choiceWidth))
          rowLine("receipt", "choices", row);
      }
    }

    if (visibility.receipt.divider) dividerLine("receipt");
    const totalCount = job.lines.reduce((sum, item) => sum + item.quantity, 0);
    if (visibility.receipt.amountSummary) {
      const size = fontSizes.receipt.amountSummary;
      const summaryColumns = compact80 ? 38 : Math.max(1, Math.floor(width / horizontalScale(size)));
      const summary = compact80
        ? compactSummary(size, `應收: ${Math.round(job.order.totalAmount)}`, `總數: ${totalCount}`)
        : rightAlign(`應收：${Math.round(job.order.totalAmount)}`, `總數：${totalCount}`, summaryColumns);
      rowLine("receipt", "amountSummary", summary, compact80 ? "standard" : "doubleWidthHeight");
    }
    if (visibility.receipt.paymentSummary) {
      const size = fontSizes.receipt.paymentSummary;
      const summaryColumns = Math.max(1, Math.floor(width / horizontalScale(size)));
      const paymentSummary = job.order.p2pOrder
        ? "線上訂單"
        : job.order.precheckout
          ? "付款：尚未結帳"
          : compact80
            ? compactSummary(size, `實收: ${Math.round(job.order.received)}`, `找零: ${Math.round(job.order.change)}`)
            : rightAlign(`實收：${Math.round(job.order.received)}`, `找零：${Math.round(job.order.change)}`, summaryColumns);
      rowLine("receipt", "paymentSummary", paymentSummary, compact80 ? "standard" : "doubleWidthHeight");
    }
    if (visibility.receipt.note && note) {
      const size = fontSizes.receipt.note;
      const noteColumns = Math.max(1, Math.floor(width / horizontalScale(size)));
      for (const row of wrapColumns(`備註：${note}`, noteColumns)) rowLine("receipt", "note", row);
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
    if (visibility.kitchen.divider) dividerLine("kitchen");

    for (const item of job.lines) {
      if (visibility.kitchen.items) {
        const size = fontSizes.kitchen.items;
        const itemColumns = Math.max(1, Math.floor(width / horizontalScale(size)));
        const itemText = `${cleanText(item.name)} x ${item.quantity}`;
        for (const row of wrapColumns(itemText, itemColumns)) rowLine("kitchen", "items", row, itemSize);
      }
      if (visibility.kitchen.choices) {
        const size = fontSizes.kitchen.choices;
        const choiceWidth = Math.max(1, Math.floor(width / horizontalScale(size)));
        for (const row of formatChoiceRows(item.choices, false, choiceWidth)) rowLine("kitchen", "choices", row, "standard");
      }
      if (visibility.kitchen.divider) dividerLine("kitchen");
    }
    if (visibility.kitchen.note && note) {
      if (visibility.kitchen.divider && job.lines.length === 0) dividerLine("kitchen");
      const size = fontSizes.kitchen.note;
      const noteColumns = Math.max(1, Math.floor(width / horizontalScale(size)));
      for (const row of wrapColumns(`備註：${note}`, noteColumns)) rowLine("kitchen", "note", row, "doubleHeight");
    }
  }
  return `${lines.join("")}${ESC}2\x1b\x64\x05\x1d\x56\x42\x00`;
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
  const pickupText = `牌號：${safeTsplText(job.order.pickupNumber || job.order.number, 18)}`;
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
): string {
  if (!job.lines.length && !job.payloadOverride) throw new Error("分單後沒有商品，已略過空白出單。");
  const payload = job.payloadOverride ?? (job.profile.mode === "tspl" ? formatTspl(job, now) : formatEscPos(job));
  return job.profile.mode === "escpos" && job.profile.fontMode === "simplified-gbk"
    ? toSimplifiedChinese(payload)
    : payload;
}

/** Encode the complete command stream once; ESC/POS controls remain in-order ASCII bytes. */
function encodePrinterJobPayload(job: PrinterBatchJob, payload: string): Uint8Array {
  if (job.profile.mode === "escpos" && job.profile.fontMode === "utf8") return new TextEncoder().encode(payload);
  if (job.profile.mode === "escpos" && job.profile.fontMode === "simplified-gbk") return encodeGBK(payload);
  return encodeBig5(payload);
}

/** Bytes represented by the command text in the selected character encoding. */
export function formatPrinterJobBytes(
  job: PrinterBatchJob,
  now = new Date(),
): Uint8Array {
  return encodePrinterJobPayload(job, formatPrinterJob(job, now));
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
      formatted.push({ ...job, payload, payloadBytes: encodePrinterJobPayload(job, payload) });
    } catch (error) {
      failures.push({
        id: job.id,
        error: error instanceof Error ? error.toString() : String(error),
      });
    }
  }
  return { formatted, failures };
}
