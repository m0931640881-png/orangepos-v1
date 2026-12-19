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
  productSales?: { name: string; quantity: number; productId?: string; productName?: string; totalAmount?: number; categoryId?: string; categoryName?: string; categorySort?: number; gifted?: boolean }[];
  totalProductQuantity?: number;
  orderSources: ShiftReportAmountRow[];
  attendanceDetails?: { employeeName: string; clockIn: string; clockOut: string }[];
  openingCash?: number | null;
  cashSales?: number | null;
  cashRefunds?: number | null;
  expectedCash?: number | null;
  cashCounted?: number | null;
  cashDifference?: number | null;
  invoiceReminderLines?: string[];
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
  /** Select one independently cut handover slip, or preserve the legacy combined report. */
  reportPart?: "full" | "accounts" | "products";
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
  const reportPart = config.reportPart ?? "full";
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
  const staffRightEdge = edgeForFont(32);
  const staffValue = truncateText(formatText(report.handoverStaff), Math.max(0, staffRightEdge - 2));
  const productQuantityColumn = Math.max(0, staffRightEdge - textWidth(staffValue));

  // Printer reset followed immediately by the Big5-selection command.
  const output = [
    `${ESC}@\x1c&`,
    `${lineSpacingDots === undefined ? "" : `${ESC}3${String.fromCharCode(Math.round(lineSpacingDots * verticalScale(titleSize)))}`}${ESC}a\x01${fontCommands(titleSize)}${ESC}E\x01${centered(big5SafeCharacters(report.storeName), storeTitleColumns(titleSize))}\n${fontCommands("standard")}${ESC}E\x00${ESC}a\x00${lineSpacingDots === undefined ? "" : `${ESC}2`}`,
  ];
  const defaultTitle = reportPart === "accounts"
    ? "【交接班結算報表 - 帳務聯】"
    : reportPart === "products"
      ? "【交接班結算報表 - 商品統計】"
      : "【交接班結算報表】";
  append(report.reportTitle ?? defaultTitle, { align: 1, size: "doubleHeight", bold: true });
  append("=".repeat(columns), { size: "standard" });

  pair("班別單號", formatText(report.shiftNumber));
  pair("交班人員", formatText(report.handoverStaff), 32);
  if (reportPart !== "products") pair("開班時間", formatText(report.shiftStart), 38);
  pair("交班時間", formatText(report.shiftEnd), 38);

  const appendProductStatistics = () => {
    section(reportPart === "full" ? "當日銷售商品數量統計" : "商品銷售數量統計");
    const products = [...(report.productSales ?? [])].sort((left, right) => reportPart === "full"
      ? right.quantity - left.quantity
      : (left.categoryId ? left.categorySort ?? Number.MAX_SAFE_INTEGER : Number.MAX_SAFE_INTEGER) - (right.categoryId ? right.categorySort ?? Number.MAX_SAFE_INTEGER : Number.MAX_SAFE_INTEGER)
        || (left.categoryName ?? "").localeCompare(right.categoryName ?? "", "zh-TW")
        || left.name.localeCompare(right.name, "zh-TW"));
    const groups = new Map<string, { title: string; products: typeof products }>();
    for (const product of products) {
      const categoryKey = product.categoryId ?? "__other__";
      const title = product.categoryId ? product.categoryName?.trim() || "其他" : "其他";
      const group = groups.get(categoryKey) ?? { title, products: [] };
      group.products.push(product);
      groups.set(categoryKey, group);
    }
    const appendProductRow = (product: typeof products[number]) => {
      if (reportPart === "full") {
        pair(product.name, `x ${Math.trunc(product.quantity)}`);
        return;
      }
      const gifted = product.gifted || /^\[贈\]/u.test(product.name);
      const name = product.name.replace(/^\[贈\]\s*/u, "");
      const label = `${gifted ? "[贈] " : ""}${name}`;
      const quantity = truncateText(`× ${Math.trunc(product.quantity)}`, Math.max(0, reportColumns - productQuantityColumn));
      append(`${padRight(label, productQuantityColumn)}${quantity}`, { size: fontSize });
    };
    if (reportPart === "full") {
      products.forEach(appendProductRow);
    } else {
      for (const group of groups.values()) {
        append(`【${big5SafeCharacters(group.title)}】`, { size: "standard", bold: true });
        group.products.forEach(appendProductRow);
      }
    }
    const totalProductQuantity = report.totalProductQuantity ?? products.reduce((sum, product) => sum + product.quantity, 0);
    if (reportPart !== "full") append(padRight("-".repeat(columns), columns), { size: "standard" });
    if (reportPart === "full") pair("商品總銷售數", `${Math.trunc(totalProductQuantity)}份`);
    else emphasized("商品總銷售數", `${Math.trunc(totalProductQuantity)} 份`);
  };

  if (reportPart !== "products") {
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
  }

  if (reportPart !== "accounts") appendProductStatistics();

  if (reportPart !== "products") {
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

    if (reportPart === "full") {
      section("當班人員出勤紀錄");
      if (report.attendanceDetails?.length) {
        for (const attendance of report.attendanceDetails) {
          pair(attendance.employeeName, `${attendance.clockIn} ~ ${attendance.clockOut}`, 32);
        }
      } else {
        pair("本期無打卡紀錄", "", 32);
      }
    }

    append(padRight("-".repeat(columns), columns), { size: "standard" });
    const signature = (label: string) => {
      const underlineWidth = Math.min(24, Math.floor(columns / 2));
      append(`${padRight(label, columns - underlineWidth)}${"_".repeat(underlineWidth)}`, { size: "standard" });
    };
    signature(reportPart === "accounts" ? "交班人員簽名：" : "交班人簽名：");
    if (reportPart === "full") {
      append("");
      signature("接班人簽名：");
    }
    if (reportPart === "accounts" && report.invoiceReminderLines?.length) {
      append("-".repeat(columns), { size: "standard" });
      for (const line of report.invoiceReminderLines) append(line, { size: "standard", bold: true });
    }
  }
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
