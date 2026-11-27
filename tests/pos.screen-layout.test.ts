import { describe, expect, it } from "vitest";
import { getPosLayoutMetrics } from "../lib/pos/screen-layout";

describe("POS 螢幕響應式布局", () => {
  it("手機窄直向改用上下堆疊，保留直向商品區空間", () => {
    const metrics = getPosLayoutMetrics(390, 844, "standard");
    expect(metrics.isNarrowPortrait).toBe(true);
    expect(metrics.portraitCartHeightRatio).toBe(0.36);
  });

  it("平板橫向維持收銀與商品雙欄工作台", () => {
    expect(getPosLayoutMetrics(1280, 800, "standard").isNarrowPortrait).toBe(false);
  });

  it("600 dp 直向小平板仍維持收銀與商品並列", () => {
    expect(getPosLayoutMetrics(600, 960, "standard").isNarrowPortrait).toBe(false);
  });

  it("較精簡增加可見商品列、縮窄收銀欄並減少密度", () => {
    expect(getPosLayoutMetrics(1024, 768, "compact")).toMatchObject({
      densityScale: 0.9,
      landscapeCartWidthAdjustment: -2,
      productRowAdjustment: 1,
    });
  });

  it("較寬鬆增加觸控空間並減少商品列", () => {
    expect(getPosLayoutMetrics(1024, 768, "comfortable")).toMatchObject({
      densityScale: 1.1,
      landscapeCartWidthAdjustment: 2,
      productRowAdjustment: -1,
    });
  });
});
