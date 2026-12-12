import { describe, expect, it } from "vitest";
import { getPosLayoutMetrics, getPosLayoutTier } from "../lib/pos/screen-layout";

describe("POS 螢幕響應式布局", () => {
  it("依即時視窗寬度切換手機、平板與大螢幕 POS 三段布局", () => {
    expect(getPosLayoutTier(767)).toBe("compact");
    expect(getPosLayoutTier(768)).toBe("tablet");
    expect(getPosLayoutTier(1099)).toBe("tablet");
    expect(getPosLayoutTier(1100)).toBe("large");
  });

  it("選擇直向時改用上下堆疊，保留直向商品區空間", () => {
    const metrics = getPosLayoutMetrics("standard", "portrait");
    expect(metrics.isPortraitLayout).toBe(true);
    expect(metrics.portraitCartHeightRatio).toBe(0.36);
  });

  it("平板橫向維持收銀與商品雙欄工作台", () => {
    expect(getPosLayoutMetrics("standard", "landscape").isPortraitLayout).toBe(false);
  });

  it("直向平板依方向選擇切換成收銀與商品上下分區", () => {
    expect(getPosLayoutMetrics("standard", "portrait").isPortraitLayout).toBe(true);
  });

  it("較精簡增加可見商品列、縮窄收銀欄並減少密度", () => {
    expect(getPosLayoutMetrics("compact", "landscape")).toMatchObject({
      densityScale: 0.9,
      landscapeCartWidthAdjustment: -2,
      productRowAdjustment: 1,
    });
  });

  it("較寬鬆增加觸控空間並減少商品列", () => {
    expect(getPosLayoutMetrics("comfortable", "landscape")).toMatchObject({
      densityScale: 1.1,
      landscapeCartWidthAdjustment: 2,
      productRowAdjustment: -1,
    });
  });
});
