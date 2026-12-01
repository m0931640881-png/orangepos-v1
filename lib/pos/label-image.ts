export const LABEL_IMAGE_SIZE_PX = { width: 320, height: 240 } as const;
export const LABEL_IMAGE_MIME_TYPE = "image/png" as const;

/**
 * 40 × 30 mm at 203 dpi (about 8 dots/mm), the common density used by TSPL label printers.
 * RawBT and the printer may still rescale this image according to their own configuration.
 */
export function getLabelImageCaptureSize(pixelRatio: number): { width: number; height: number } {
  if (!Number.isFinite(pixelRatio) || pixelRatio <= 0) {
    throw new Error("螢幕像素比例無效，無法產生標籤圖片。");
  }
  return {
    width: LABEL_IMAGE_SIZE_PX.width / pixelRatio,
    height: LABEL_IMAGE_SIZE_PX.height / pixelRatio,
  };
}
