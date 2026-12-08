import type { EscPosFontSize } from "./types";
export type EscPosPreviewFontSize = EscPosFontSize | "doubleWidth";

export type EscPosPreviewMetrics = {
  /** Horizontal font scale; ESC/POS double-height does not widen glyphs. */
  fontScaleX: number;
  /** Vertical correction applied to a block container, not an inline Text span. */
  blockScaleY: number;
  /** Layout height reserves the physical paper feed consumed by the glyph. */
  rowHeightScale: number;
};

/** Narrow phones stack the two slip previews; wider tablets keep them side by side. */
export function shouldStackPrinterPreviewCards(availableWidth: number): boolean {
  return !Number.isFinite(availableWidth) || availableWidth < 620;
}

/** Reserve the greater of configured paper feed and the scaled glyph height. */
export function getEscPosPreviewLineHeight(lineSpacingPixels: number, baseFontSize: number, rowHeightScale: number): number {
  return Math.max(lineSpacingPixels, baseFontSize * 1.2 * rowHeightScale);
}

/**
 * Maps actual ESC/POS size modes to preview layout metrics. Keeping vertical
 * scaling on a block container makes the double-height glyph visible in both
 * React Native and React Native Web; transforms on nested inline Text are not
 * consistently painted by those renderers.
 */
export function getEscPosPreviewMetrics(size: EscPosPreviewFontSize): EscPosPreviewMetrics {
  if (size === "doubleWidthHeight") {
    return { fontScaleX: 2, blockScaleY: 1, rowHeightScale: 2 };
  }
  if (size === "doubleWidth") {
    return { fontScaleX: 2, blockScaleY: 1, rowHeightScale: 1 };
  }
  if (size === "doubleHeight") {
    return { fontScaleX: 1, blockScaleY: 2, rowHeightScale: 2 };
  }
  return { fontScaleX: 1, blockScaleY: 1, rowHeightScale: 1 };
}
