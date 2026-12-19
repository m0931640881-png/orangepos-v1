import type { ScreenDensity, ScreenOrientationPreference } from "./types";

export type PosLayoutTier = "large" | "tablet" | "compact";

export function getPosLayoutTier(width: number): PosLayoutTier {
  if (!Number.isFinite(width) || width < 768) return "compact";
  if (width < 1024) return "tablet";
  return "large";
}

export type PosLayoutMetrics = {
  densityScale: number;
  isPortraitLayout: boolean;
  landscapeCartWidthAdjustment: number;
  portraitCartHeightRatio: number;
  productRowAdjustment: number;
};

/** Return layout measurements without scaling the rendered page or changing touch coordinates. */
export function getPosLayoutMetrics(density: ScreenDensity, orientation: ScreenOrientationPreference = "landscape"): PosLayoutMetrics {
  const isPortraitLayout = orientation === "portrait";
  const densityScale = density === "compact" ? 0.9 : density === "comfortable" ? 1.1 : 1;

  return {
    densityScale,
    isPortraitLayout,
    landscapeCartWidthAdjustment: density === "compact" ? -2 : density === "comfortable" ? 2 : 0,
    portraitCartHeightRatio: density === "compact" ? 0.34 : density === "comfortable" ? 0.4 : 0.36,
    productRowAdjustment: density === "compact" ? 1 : density === "comfortable" ? -1 : 0,
  };
}
