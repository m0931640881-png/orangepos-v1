import {
  createDefaultPrinterLineFontSizes,
  createDefaultPrinterLineVisibility,
  type EscPosFontSize,
  type PrinterProfile,
  type TsplFontScale,
} from "./types";

const toEscPosSize: Record<TsplFontScale, EscPosFontSize> = {
  "1x": "standard",
  "1x2": "doubleHeight",
  "2x2": "doubleWidthHeight",
};

/**
 * Creates a display-only sample profile. It deliberately takes no saved printer
 * profile and contains no real network, Bluetooth, USB, or reroute endpoint.
 */
export function createPrinterSandboxProfile(
  titleScale: TsplFontScale,
  itemScale: TsplFontScale,
): PrinterProfile {
  const titleSize = toEscPosSize[titleScale];
  const itemSize = toEscPosSize[itemScale];
  const defaults = createDefaultPrinterLineFontSizes(80);

  return {
    id: "sandbox-preview",
    name: "沙盒預覽",
    enabled: false,
    printFullOrder: false,
    mode: "escpos",
    connection: "network",
    paperWidth: 80,
    receiptTitleSize: titleSize,
    receiptItemSize: itemSize,
    receiptTitleWeight: "bold",
    receiptItemWeight: "bold",
    receiptLeftMarginSpaces: 0,
    receiptTopFeedLines: 0,
    lineVisibility: createDefaultPrinterLineVisibility(),
    lineFontSizes: {
      ...defaults,
      receipt: { ...defaults.receipt, storeName: titleSize, items: itemSize },
      kitchen: { ...defaults.kitchen, printerName: titleSize, items: itemSize },
    },
  };
}
