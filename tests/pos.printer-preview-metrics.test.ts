import { describe, expect, it } from "vitest";
import { getEscPosPreviewLineHeight, getEscPosPreviewMetrics, shouldStackPrinterPreviewCards } from "../lib/pos/printer-preview-metrics";

describe("ESC/POS 預覽字級度量", () => {
  it("中字保留原字寬、將整個區塊垂直放大兩倍並預留雙倍行高", () => {
    expect(getEscPosPreviewMetrics("standard")).toEqual({
      fontScaleX: 1,
      blockScaleY: 1,
      rowHeightScale: 1,
    });
    expect(getEscPosPreviewMetrics("doubleHeight")).toEqual({
      fontScaleX: 1,
      blockScaleY: 2,
      rowHeightScale: 2,
    });
  });

  it("大字維持 ESC/POS 2×2，不額外重複垂直縮放", () => {
    expect(getEscPosPreviewMetrics("doubleWidthHeight")).toEqual({
      fontScaleX: 2,
      blockScaleY: 1,
      rowHeightScale: 2,
    });
  });

  it("行框高度至少容納依 GS ! 放大的字體，避免相鄰行重疊", () => {
    expect(getEscPosPreviewLineHeight(16, 10, 1)).toBe(16);
    expect(getEscPosPreviewLineHeight(16, 10, 2)).toBe(24);
    expect(getEscPosPreviewLineHeight(28, 10, 2)).toBe(28);
  });

  it("手機窄螢幕上下排列收據與廚房預覽，平板維持並排", () => {
    expect(shouldStackPrinterPreviewCards(390)).toBe(true);
    expect(shouldStackPrinterPreviewCards(619)).toBe(true);
    expect(shouldStackPrinterPreviewCards(620)).toBe(false);
    expect(shouldStackPrinterPreviewCards(1024)).toBe(false);
  });
});
