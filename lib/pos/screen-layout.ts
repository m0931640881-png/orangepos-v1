import type { ScreenDensity } from "./types";

export type PosLayoutMetrics = {
  densityScale: number;
  isNarrowPortrait: boolean;
  landscapeCartWidthAdjustment: number;
  portraitCartHeightRatio: number;
  productRowAdjustment: number;
};

/** Return layout measurements without scaling the rendered page or changing touch coordinates. */
export function getPosLayoutMetrics(width: number, height: number, density: ScreenDensity): PosLayoutMetrics {
  const isNarrowPortrait = width < 560 && height > width;
  const densityScale = density === "compact" ? 0.9 : density === "comfortable" ? 1.1 : 1;

  return {
    densityScale,
    isNarrowPortrait,
    landscapeCartWidthAdjustment: density === "compact" ? -2 : density === "comfortable" ? 2 : 0,
    portraitCartHeightRatio: density === "compact" ? 0.34 : density === "comfortable" ? 0.4 : 0.36,
    productRowAdjustment: density === "compact" ? 1 : density === "comfortable" ? -1 : 0,
  };
}
