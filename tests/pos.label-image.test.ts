import { describe, expect, it } from "vitest";
import {
  getLabelImageCaptureSize,
  LABEL_IMAGE_MIME_TYPE,
  LABEL_IMAGE_SIZE_PX,
} from "../lib/pos/label-image";

describe("40 × 30 mm label PNG sizing", () => {
  it("uses 320 × 240 pixels for 40 × 30 mm at 203 dpi", () => {
    expect(LABEL_IMAGE_SIZE_PX).toEqual({ width: 320, height: 240 });
    expect(LABEL_IMAGE_MIME_TYPE).toBe("image/png");
  });

  it("converts physical capture pixels to React Native logical dimensions", () => {
    expect(getLabelImageCaptureSize(2)).toEqual({ width: 160, height: 120 });
    expect(getLabelImageCaptureSize(3)).toEqual({ width: 320 / 3, height: 80 });
  });

  it("rejects an invalid device pixel ratio", () => {
    expect(() => getLabelImageCaptureSize(0)).toThrow("像素比例無效");
    expect(() => getLabelImageCaptureSize(Number.NaN)).toThrow("像素比例無效");
  });
});
