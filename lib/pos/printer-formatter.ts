import {
  lineTotal,
  lineUnitTotal,
  type EscPosFontSize,
  type PrinterBatchJob,
  type TsplFontScale,
} from "./types";
import { encodeBig5 } from "./big5-codec";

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
  return (character.codePointAt(0) ?? 0) <= 0x00ff ? 1 : 2;
}

function displayWidth(value: string): number {
  return Array.from(value).reduce(
    (sum, character) => sum + charWidth(character),
    0,
  );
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

function centered(value: string, width: number): string {
  const text = fitColumns(cleanText(value), width);
  return `${" ".repeat(Math.max(0, Math.floor((width - displayWidth(text)) / 2)))}${text}`;
}

function fontCommand(size: EscPosFontSize): string {
  const value =
    size === "doubleHeight" ? 0x10 : size === "doubleWidthHeight" ? 0x11 : 0;
  return `${GS}!${String.fromCharCode(value)}`;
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
    .replace(/\s*\(\s*\+?\s*(?:NT\$|\$|＄)?\s*[\d,]+(?:\.\d+)?\s*\)/gi, "")
    .replace(/\s*[+＋]\s*(?:NT\$|\$|＄)?\s*[\d,]+(?:\.\d+)?/g, "")
    .trim();
}

function formatChoice(
  choice: PrinterBatchJob["lines"][number]["choices"][number],
  includeAmount: boolean,
): string {
  const name = stripChoiceAmount(choice.optionName);
  const quantity = choice.quantity > 1 ? ` ×${choice.quantity}` : "";
  const amount = Math.round(choice.unitPrice * choice.quantity);
  const price = includeAmount && amount > 0 ? ` (+${amount})` : includeAmount && amount < 0 ? ` (${amount})` : "";
  return `${name}${quantity}${price}`;
}

function compactReceiptChoices(
  choices: string[],
  maxColumns: number,
): string[] {
  if (!choices.length) return [];
  const indent = "  ";
  const expanded = `${indent}${choices.join("、")}`;
  if (displayWidth(expanded) <= maxColumns) return [expanded];

  const compact = choices.map((choice) => choice.replace(/\s+/g, ""));
  const joined = `${indent}${compact.join(",")}`;
  if (displayWidth(joined) <= maxColumns) return [joined];

  for (let kept = compact.length - 1; kept >= 0; kept -= 1) {
    const omitted = compact.length - kept;
    const suffix = `...+${omitted}項`;
    const prefix = compact.slice(0, kept).join(",");
    const candidate = `${indent}${prefix ? `${prefix},` : ""}${suffix}`;
    if (displayWidth(candidate) <= maxColumns) return [candidate];
  }
  return [`${indent}...+${choices.length}項`];
}

function formatKitchenChoiceRows(
  choices: string[],
  maxColumns = 46,
): string[] {
  return choices.flatMap((choice) =>
    wrapColumns(choice, Math.max(1, maxColumns - 2)).map((row) => `  ${row}`),
  );
}

function formatOrderContext(job: PrinterBatchJob): string {
  const parts: string[] = [job.order.mode];
  if (job.order.tableName) parts.push(`桌號 ${cleanText(job.order.tableName)}`);
  if (job.order.pickupNumber) parts.push(`牌號 ${cleanText(job.order.pickupNumber)}`);
  return parts.join(" ／ ");
}

function formatEscPos(job: PrinterBatchJob): string {
  const profile = job.profile;
  const columns = profile.paperWidth === 58 ? 32 : 48;
  const margin = Math.max(0, Math.min(6, Math.trunc(profile.receiptLeftMarginSpaces ?? 0)));
  const width = Math.max(8, columns - margin);
  const titleSize = profile.receiptTitleSize ?? "doubleWidthHeight";
  const titleBold = (profile.receiptTitleWeight ?? "bold") === "bold";
  const titleColumns = Math.max(4, Math.floor(width / (titleSize === "doubleWidthHeight" ? 2 : 1)));
  const itemSize = profile.receiptItemSize ?? "standard";
  const itemBold = (profile.receiptItemWeight ?? "bold") === "bold";
  const itemWidthScale = itemSize === "doubleWidthHeight" ? 2 : 1;
  const prefix = " ".repeat(margin);
  const feedLines = Math.max(0, Math.min(5, Math.trunc(profile.receiptTopFeedLines ?? 0)));
  const lines: string[] = [`${ESC}@`, "\x1c&", LF.repeat(feedLines)];
  const line = (value: string, alignment: "left" | "center" = "left") => {
    lines.push(`${ESC}a${alignment === "center" ? "\x01" : "\x00"}`, prefix, value, LF, fontCommand("standard"), `${ESC}E\x00`);
  };
  const title = cleanText(job.order.storeName || "橘點 POS");
  const number = cleanText(job.order.number);
  const phone = cleanText(job.order.phoneNumber);
  const context = formatOrderContext(job);
  const note = cleanText(job.order.note);
  const sourceLabel = job.order.sourceLabel ?? "現場點餐";
  const isReceipt = job.printFullOrder;

  if (job.delegatedFromName) {
    line(scaledLine(centered(`【代印：${cleanText(job.delegatedFromName)}】`, width), "doubleHeight", true), "center");
  }

  if (isReceipt) {
    line(scaledLine(centered(title, titleColumns), titleSize, titleBold), "center");
    line(scaledLine(centered(context, width), "standard", false), "center");
    line(`訂單來源：${sourceLabel}`);
    line(`時間：${formatTime(job.order.createdAt)}`);
    if (job.order.mode === "電話" && phone) line(`電話：${phone}`);
    line("-".repeat(columns));

    const quantityWidth = Math.max(4, ...job.lines.map((item) => String(item.quantity).length));
    const amountWidth = Math.max(4, ...job.lines.map((item) => String(Math.round(lineTotal(item))).length));
    const fieldGap = 2;
    const rightWidth = quantityWidth + fieldGap + amountWidth;
    const headerLeftWidth = Math.max(0, width - rightWidth - 1);
    const headerRight = `${fitColumns("數量", quantityWidth)}${" ".repeat(fieldGap)}${fitColumns("小計", amountWidth)}`;
    line(`${fitColumns("商品名稱", headerLeftWidth)}${" ".repeat(Math.max(1, width - displayWidth(fitColumns("商品名稱", headerLeftWidth)) - displayWidth(headerRight)))}${headerRight}`);
    line("-".repeat(columns));

    for (const item of job.lines) {
      const amount = Math.round(lineTotal(item));
      const right = `${String(item.quantity).padStart(quantityWidth)}${" ".repeat(fieldGap)}${String(amount).padStart(amountWidth)}`;
      const rightPhysicalWidth = displayWidth(right) * itemWidthScale;
      const nameColumns = Math.max(0, Math.floor((width - rightPhysicalWidth - itemWidthScale) / itemWidthScale));
      const name = fitWithEllipsis(item.name, nameColumns);
      const gap = Math.max(1, Math.floor((width - displayWidth(name) * itemWidthScale - rightPhysicalWidth) / itemWidthScale));
      line(`${scaledLine(name, itemSize, itemBold)}${" ".repeat(gap)}${scaledLine(right, itemSize, itemBold)}`);
      const choiceNames = item.choices.map((choice) => formatChoice(choice, true));
      for (const row of compactReceiptChoices(choiceNames, Math.min(46, width)))
        line(scaledLine(row, "standard", itemBold));
    }

    line("-".repeat(columns));
    const totalCount = job.lines.reduce((sum, item) => sum + item.quantity, 0);
    const summarySize: EscPosFontSize = columns === 32 ? "doubleHeight" : "doubleWidthHeight";
    const summaryColumns = Math.max(8, Math.floor(width / (summarySize === "doubleWidthHeight" ? 2 : 1)));
    line(scaledLine(rightAlign(`應收：${Math.round(job.order.totalAmount)}`, `總數：${totalCount}`, summaryColumns), summarySize, true));
    line(scaledLine(job.order.precheckout ? "付款：尚未結帳" : rightAlign(`實收：${Math.round(job.order.received)}`, `找零：${Math.round(job.order.change)}`, summaryColumns), summarySize, true));
    if (note) line(`備註：${fitColumns(note, Math.max(1, width - 3))}`);
  } else {
    const printerName = cleanText(profile.name || "製作單");
    line(scaledLine(centered(printerName, titleColumns), titleSize, titleBold), "center");
    line(scaledLine(centered(`【${sourceLabel}】`, width), "doubleHeight", true), "center");
    line(scaledLine(centered(context, width), "standard", false), "center");
    line(scaledLine(centered(formatTime(job.order.createdAt), width), "standard", false), "center");
    if (job.order.mode === "電話" && phone) line(`電話：${phone}`);
    line("-".repeat(columns));

    const itemColumns = Math.max(4, Math.floor(width / itemWidthScale));
    for (const item of job.lines) {
      const itemText = `${cleanText(item.name)} x ${item.quantity}`;
      for (const row of wrapColumns(itemText, itemColumns))
        line(scaledLine(row, itemSize, itemBold));
      const kitchenChoices = item.choices.map((choice) => formatChoice(choice, false));
      for (const row of formatKitchenChoiceRows(kitchenChoices, 46))
        line(scaledLine(row, "doubleHeight", itemBold));
    }
    if (note) {
      line("-".repeat(columns));
      for (const row of wrapColumns(`備註：${note}`, width)) line(row);
    }
  }
  return `${lines.join("")}\x1b\x64\x03\x1d\x56\x42\x00`;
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

/** Builds the exact Unicode command stream consumed by the native module; Kotlin encodes it as Big5 before transport. */
export function formatPrinterJob(
  job: PrinterBatchJob,
  now = new Date(),
): string {
  if (!job.lines.length) throw new Error("分單後沒有商品，已略過空白出單。");
  return job.profile.mode === "tspl" ? formatTspl(job, now) : formatEscPos(job);
}

/** The exact raw Big5 byte stream represented by formatPrinterJob's command text. */
export function formatPrinterJobBytes(
  job: PrinterBatchJob,
  now = new Date(),
): Uint8Array {
  return encodeBig5(formatPrinterJob(job, now));
}

export type PrinterFormattingFailure = { id: string; error: string };
export function preparePrinterBatch(
  jobs: readonly PrinterBatchJob[],
  now = new Date(),
): {
  formatted: (PrinterBatchJob & { payload: string })[];
  failures: PrinterFormattingFailure[];
} {
  const formatted: (PrinterBatchJob & { payload: string })[] = [];
  const failures: PrinterFormattingFailure[] = [];
  for (const job of jobs) {
    try {
      formatted.push({ ...job, payload: formatPrinterJob(job, now) });
    } catch (error) {
      failures.push({
        id: job.id,
        error: error instanceof Error ? error.toString() : String(error),
      });
    }
  }
  return { formatted, failures };
}
