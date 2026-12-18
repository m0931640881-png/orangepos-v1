import type {
  EscPosFontSize,
  PrinterLineFontSizes,
  PrinterLineFontWeights,
  PrinterProfile,
  ReceiptColumnOffsets,
} from "./types";
import { RECEIPT_COLUMN_POSITION_VERSION } from "./types";

/**
 * 已確認的預設收據樣板設定。
 * 建立印表機 profile 時可使用：
 *   { ...createDefaultReceiptTemplateSettings(58), id, name, connection }
 * 版面尺寸及欄位位置會按 58／80mm 選擇對應值。
 */
export type DefaultReceiptTemplateSettings = Pick<
  PrinterProfile,
  | "purpose"
  | "mode"
  | "fontMode"
  | "paperWidth"
  | "showCategoryPrefix"
  | "receiptLeftMarginSpaces"
  | "receiptTopFeedLines"
  | "lineSpacingDots"
  | "lineFontSizes"
  | "lineFontWeights"
  | "receiptColumnOffsets"
  | "receiptColumnOffsetsVersion"
>;

const createLineFontSizes = (): PrinterLineFontSizes => ({
  receipt: {
    storeName: "doubleWidthHeight",
    orderContext: "doubleHeight",
    source: "standard",
    time: "standard",
    phone: "standard",
    divider: "standard",
    header: "standard",
    items: "doubleHeight",
    choices: "doubleHeight",
    amountSummary: "doubleHeight",
    paymentSummary: "doubleHeight",
    note: "doubleHeight",
  },
  kitchen: {
    printerName: "doubleWidthHeight",
    source: "doubleHeight",
    orderContext: "doubleHeight",
    time: "standard",
    phone: "standard",
    divider: "standard",
    items: "doubleHeight",
    choices: "standard",
    note: "doubleHeight",
  },
});

const createLineFontWeights = (): PrinterLineFontWeights => ({
  receipt: {
    storeName: "bold",
    orderContext: "bold",
    source: "regular",
    time: "regular",
    phone: "regular",
    divider: "regular",
    header: "regular",
    items: "bold",
    choices: "regular",
    amountSummary: "bold",
    paymentSummary: "bold",
    note: "regular",
  },
  kitchen: {
    printerName: "bold",
    source: "bold",
    orderContext: "bold",
    time: "regular",
    phone: "regular",
    divider: "regular",
    items: "bold",
    choices: "regular",
    note: "bold",
  },
});

const createColumnOffsets = (paperWidth: 58 | 80): ReceiptColumnOffsets => {
  const columns = paperWidth === 58 ? 32 : 42;
  const bigMax = Math.floor(columns / 2);
  return {
    standard: {
      itemName: 0,
      customization: 2,
      quantity: paperWidth === 58 ? 18 : 24,
      subtotal: paperWidth === 58 ? 29 : 37,
    },
    doubleHeight: {
      itemName: 0,
      customization: 2,
      quantity: paperWidth === 58 ? 18 : 24,
      subtotal: paperWidth === 58 ? 27 : 36,
    },
    doubleWidthHeight: {
      itemName: 0,
      customization: 1,
      quantity: Math.min(13, bigMax - 4),
      subtotal: Math.min(20, bigMax - 1),
    },
  };
};

/** 回傳一份可直接 spread 到印表機 profile 的獨立設定副本。 */
export function createDefaultReceiptTemplateSettings(
  paperWidth: 58 | 80 = 80,
): DefaultReceiptTemplateSettings {
  return {
    purpose: "receipt",
    mode: "escpos",
    fontMode: "traditional-big5",
    paperWidth,
    showCategoryPrefix: false,
    receiptLeftMarginSpaces: 1,
    receiptTopFeedLines: 0,
    lineSpacingDots: 34,
    lineFontSizes: createLineFontSizes(),
    lineFontWeights: createLineFontWeights(),
    receiptColumnOffsets: createColumnOffsets(paperWidth),
    receiptColumnOffsetsVersion: RECEIPT_COLUMN_POSITION_VERSION,
  };
}

/** 依指定字級縮放因子回傳水平字寬倍率。 */
export function receiptTemplateHorizontalScale(size: EscPosFontSize): 1 | 2 {
  return size === "doubleWidthHeight" ? 2 : 1;
}
