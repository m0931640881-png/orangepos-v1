import { encodeBig5 } from "./big5-codec";

export interface ShiftReportAmountRow {
  name: string;
  count?: number | null;
  amount?: number | null;
}

export interface ShiftSettlementReport {
  storeName: string;
  reportTitle?: string;
  shiftNumber?: string;
  handoverStaff?: string;
  shiftStart?: string;
  shiftEnd?: string;
  transactionCount?: number | null;
  salesTotal?: number | null;
  discountTotal?: number | null;
  reversalCount?: number | null;
  reversalAmount?: number | null;
  netRevenue?: number | null;
  paymentMethods: ShiftReportAmountRow[];
  productSales?: { name: string; quantity: number }[];
  totalProductQuantity?: number;
  orderSources: ShiftReportAmountRow[];
  attendanceDetails?: { employeeName: string; clockIn: string; clockOut: string }[];
  openingCash?: number | null;
  cashSales?: number | null;
  cashRefunds?: number | null;
  expectedCash?: number | null;
  cashCounted?: number | null;
  cashDifference?: number | null;
}

export type ShiftReport = ShiftSettlementReport;
import type { EscPosFontSize } from "./types";
export type ShiftReportFontSize =
  | EscPosFontSize
  | "normal"
  | "doubleWidth"
  ;

export interface ShiftReportConfig {
  /** Paper width in millimeters; defaults to 80 mm (48 columns). */
  paperWidth?: number;
  /** Optional alias for callers already using a `paperWidthMm` setting. */
  paperWidthMm?: number;
  /** Optional ESC/POS line spacing in dots (24–60); omitted preserves printer defaults. */
  lineSpacingDots?: number;
  /** Base body font; the required title and emphasized rows keep their own sizes. */
  fontSize?: ShiftReportFontSize;
  /** Store-title size. Defaults to double-width, double-height (2x2). */
  titleSize?: ShiftReportFontSize;
}

export type ShiftReportFormatterConfig = ShiftReportConfig;

const ESC = "\x1b";
const GS = "\x1d";
const DEFAULT_COLUMNS = 42;

function charWidth(character: string): number {
  const codepoint = character.codePointAt(0) ?? 0;
  return /[\u1100-\u11ff\u2000-\u206f\u2e80-\u303f\ua000-\ua4cf\uac00-\ud7af\uf900-\ufaff\ufe10-\ufe6f\uff00-\uff60\uffe0-\uffe6]/u.test(
    character,
  ) || codepoint > 0xffff
    ? 2
    : 1;
}

function textWidth(text: string): number {
  return Array.from(text).reduce(
    (width, character) => width + charWidth(character),
    0,
  );
}

function big5SafeCharacters(value: string | undefined): string {
  // Line breaks and tabs from user-provided labels must never become printer commands.
  const cleaned = (value ?? "—")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[\u0000-\u001f\u007f]/g, "");
  let result = "";
  for (const character of cleaned) {
    try {
      encodeBig5(character);
      result += character;
    } catch {
      // Keep arbitrary input printable without allowing unsupported Unicode to abort a print job.
      result += "?";
    }
  }
  return result;
}

function truncateText(value: string, maxColumns: number): string {
  let result = "";
  let width = 0;
  for (const character of Array.from(big5SafeCharacters(value))) {
    const nextWidth = charWidth(character);
    if (width + nextWidth > maxColumns) break;
    result += character;
    width += nextWidth;
  }
  return result;
}

function padRight(value: string, columns: number): string {
  const truncated = truncateText(value, columns);
  return truncated + " ".repeat(Math.max(0, columns - textWidth(truncated)));
}

function centered(value: string, columns: number): string {
  const fitted = truncateText(value, columns);
  const left = Math.floor((columns - textWidth(fitted)) / 2);
  return (
    " ".repeat(left) + fitted + " ".repeat(columns - left - textWidth(fitted))
  );
}

function formatCount(value: number | null | undefined): string {
  return value == null || !Number.isFinite(value)
    ? "—"
    : `${Math.trunc(value).toLocaleString("en-US")} 筆`;
}

function formatCompactCount(
  value: number | null | undefined,
  unit: "筆" | "單",
): string {
  return value == null || !Number.isFinite(value)
    ? "—"
    : `${Math.trunc(value).toLocaleString("en-US")}${unit}`;
}

function formatMoney(value: number | null | undefined): string {
  return value == null || !Number.isFinite(value)
    ? "—"
    : `$${Math.trunc(value).toLocaleString("en-US")}`;
}

function formatNegativeMoney(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return `-${formatMoney(Math.abs(value))}`;
}

function formatSignedMoney(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${value >= 0 ? "+" : "-"}${formatMoney(Math.abs(value))}`;
}

function formatText(value: string | undefined): string {
  return value === undefined || value.length === 0 ? "—" : value;
}

function normalPair(label: string, value: string, columns: number, rightEdge = columns): string {
  const edge = Math.max(1, Math.min(columns, rightEdge));
  const right = truncateText(value, Math.max(0, edge - 2));
  const left = truncateText(label, Math.max(0, edge - textWidth(right) - 2));
  return `${left}${" ".repeat(Math.max(2, edge - textWidth(left) - textWidth(right)))}${right}`;
}

function proportionalSize(size: ShiftReportFontSize): EscPosFontSize {
  if (size === "normal") return "standard";
  if (size === "doubleWidth") return "doubleWidthHeight";
  return size;
}

function horizontalScale(size: ShiftReportFontSize): number {
  const normalized = proportionalSize(size);
  return normalized === "doubleWidthHeight" ? 2 : 1;
}

function verticalScale(size: ShiftReportFontSize): number {
  const normalized = proportionalSize(size);
  return normalized === "doubleHeight" || normalized === "doubleWidthHeight" ? 2 : 1;
}

function fontCommands(size: ShiftReportFontSize): string {
  const normalized = proportionalSize(size);
  if (normalized === "doubleHeight") return `${GS}!\x01`;
  if (normalized === "doubleWidthHeight") return `${GS}!\x11`;
  return `${GS}!\x00`;
}

function storeTitleColumns(size: ShiftReportFontSize): number {
  return Math.max(1, Math.floor(DEFAULT_COLUMNS / horizontalScale(size)));
}

/** Build a complete Big5 ESC/POS handover report as printer-ready bytes. */
export function buildShiftReport(
  report: ShiftSettlementReport,
  config: ShiftReportConfig = {},
): Uint8Array {
  const fontSize = config.fontSize ?? "normal";
  const titleSize = config.titleSize ?? "doubleWidthHeight";
  const lineSpacingDots = Number.isInteger(config.lineSpacingDots) && config.lineSpacingDots! >= 24 && config.lineSpacingDots! <= 60
    ? config.lineSpacingDots
    : undefined;
  const columns = DEFAULT_COLUMNS;
  const reportColumns = Math.max(1, Math.floor(columns / horizontalScale(fontSize)));
  const edgeForFont = (physicalEdge: number) => Math.floor(physicalEdge / horizontalScale(fontSize));
  const rows: string[] = [];

  const append = (
    content: string,
    options: { align?: 0 | 1; size?: ShiftReportFontSize; bold?: boolean } = {},
  ) => {
    const align = options.align ?? 0;
    const size = options.size ?? fontSize;
    const scale = verticalScale(size);
    const bold = options.bold ?? false;
    const rowSpacing = lineSpacingDots === undefined
      ? ""
      : `${ESC}3${String.fromCharCode(Math.round(lineSpacingDots * scale))}`;
    rows.push(
      `${rowSpacing}${ESC}a${String.fromCharCode(align)}${fontCommands(size)}${ESC}E${bold ? "\x01" : "\x00"}${content}\n${fontCommands("standard")}${ESC}E\x00${ESC}a\x00${lineSpacingDots === undefined ? "" : `${ESC}2`}`,
    );
  };
  const section = (label: string) => {
    append("-".repeat(columns), { size: "standard" });
    append(padRight(`[ ${label} ]`, columns), { size: "standard" });
  };
  const pair = (label: string, value: string, rightEdge = 32) =>
    append(normalPair(label, value, reportColumns, edgeForFont(rightEdge)), { size: fontSize });
  const emphasized = (label: string, value: string, rightEdge = 32) =>
    append(normalPair(label, value, reportColumns, edgeForFont(rightEdge)), { size: fontSize, bold: true });

  // Printer reset followed immediately by the Big5-selection command.
  const output = [
    `${ESC}@\x1c&`,
    `${lineSpacingDots === undefined ? "" : `${ESC}3${String.fromCharCode(Math.round(lineSpacingDots * verticalScale(titleSize)))}`}${ESC}a\x01${fontCommands(titleSize)}${ESC}E\x01${centered(big5SafeCharacters(report.storeName), storeTitleColumns(titleSize))}\n${fontCommands("standard")}${ESC}E\x00${ESC}a\x00${lineSpacingDots === undefined ? "" : `${ESC}2`}`,
  ];
  append(report.reportTitle ?? "【交接班結算報表】", { align: 1, size: "doubleWidthHeight", bold: true });
  append("=".repeat(columns), { size: "standard" });

  pair("班別單號", formatText(report.shiftNumber));
  pair("交班人員", formatText(report.handoverStaff), 32);
  pair("開班時間", formatText(report.shiftStart), 38);
  pair("交班時間", formatText(report.shiftEnd), 38);

  section("營業總覽");
  pair("總交易筆數", formatCount(report.transactionCount));
  pair("銷售總額", formatMoney(report.salesTotal));
  pair("折扣與折讓", formatNegativeMoney(report.discountTotal));
  pair(
    `作廢／退單 (${formatCompactCount(report.reversalCount, "筆")})`,
    formatNegativeMoney(report.reversalAmount),
  );
  emphasized("營業淨額", formatMoney(report.netRevenue));

  section("付款方式明細");
  for (const payment of report.paymentMethods) {
    pair(
      `${formatText(payment.name)} (${formatCompactCount(payment.count, "筆")})`,
      formatMoney(payment.amount),
    );
  }

  section("當日銷售商品數量統計");
  const productSales = [...(report.productSales ?? [])].sort((a, b) => b.quantity - a.quantity);
  for (const product of productSales) pair(product.name, `x ${Math.trunc(product.quantity)}`);
  const totalProductQuantity = report.totalProductQuantity ?? productSales.reduce((sum, product) => sum + product.quantity, 0);
  pair("商品總銷售數", `${Math.trunc(totalProductQuantity)}份`);

  section("訂單來源統計");
  for (const source of report.orderSources) {
    pair(
      `${formatText(source.name)} (${formatCompactCount(source.count, "單")})`,
      formatMoney(source.amount),
    );
  }

  section("錢箱現金盤點");
  pair("開班備用金", formatMoney(report.openingCash));
  pair("＋ 現金銷售收入", formatMoney(report.cashSales));
  pair("－ 現金退款／支出", formatMoney(report.cashRefunds));
  emphasized("錢箱應有現金", formatMoney(report.expectedCash));
  pair("實際點鈔金額", formatMoney(report.cashCounted));
  emphasized("現金短溢差額", formatSignedMoney(report.cashDifference));

  section("當班人員出勤紀錄");
  if (report.attendanceDetails?.length) {
    for (const attendance of report.attendanceDetails) {
      pair(attendance.employeeName, `${attendance.clockIn} ~ ${attendance.clockOut}`, 32);
    }
  } else {
    pair("本期無打卡紀錄", "", 32);
  }

  append(padRight("-".repeat(columns), columns), { size: "standard" });
  const signature = (label: string) => {
    const underlineWidth = Math.min(24, Math.floor(columns / 2));
    append(
      `${padRight(label, columns - underlineWidth)}${"_".repeat(underlineWidth)}`,
      { size: "standard" },
    );
  };
  signature("交班人簽名：");
  append("");
  signature("接班人簽名：");
  output.push(...rows, `${lineSpacingDots === undefined ? "" : `${ESC}2`}${ESC}d\x05${GS}V\x42\x00`);
  return encodeBig5(output.join(""));
}

/** Deterministic example data for tests and previews only; it is not live business data. */
export function createShiftReportSample(): ShiftSettlementReport {
  return {
    storeName: "橘點 POS",
    shiftNumber: "SH-20261203-01",
    handoverStaff: "陳店長",
    shiftStart: "12/03 08:00",
    shiftEnd: "12/03 16:00",
    transactionCount: 48,
    salesTotal: 12850,
    discountTotal: 350,
    reversalCount: 1,
    reversalAmount: 180,
    netRevenue: 12320,
    productSales: [{ name: "珍珠奶茶", quantity: 24 }, { name: "紅茶", quantity: 12 }],
    totalProductQuantity: 36,
    paymentMethods: [
      { name: "現金收款", count: 30, amount: 7500 },
      { name: "LINE Pay", count: 12, amount: 3120 },
      { name: "信用卡", count: 6, amount: 1700 },
    ],
    orderSources: [
      { name: "現場點餐", count: 22, amount: 5400 },
      { name: "桌邊掃碼", count: 18, amount: 4620 },
      { name: "線上點餐", count: 8, amount: 2300 },
    ],
    openingCash: 3000,
    cashSales: 7500,
    cashRefunds: 200,
    expectedCash: 10300,
  };
}

/** Backward-friendly aliases; the UI-facing API is createShiftReportSample(). */
export const createSampleShiftReport = createShiftReportSample;
