import { describe, expect, it } from "vitest";
import {
  FEATURE_ACTIVATION_STORAGE_KEYS,
  getFeatureAuthorizationForPanel,
  isFeatureAuthorizationCodeValid,
} from "../lib/pos/feature-authorization";

describe("first-use workspace feature authorization", () => {
  it("protects the three requested workspace panels only", () => {
    expect(getFeatureAuthorizationForPanel("qr")).toBe("qr-ordering");
    expect(getFeatureAuthorizationForPanel("staff")).toBe("employee-attendance");
    expect(getFeatureAuthorizationForPanel("einvoice")).toBe("e-invoice");
    expect(getFeatureAuthorizationForPanel("products")).toBeNull();
    expect(getFeatureAuthorizationForPanel("employee-setup")).toBeNull();
    expect(getFeatureAuthorizationForPanel(null)).toBeNull();
  });

  it("uses the existing date code and rejects a code for another date", () => {
    const date = new Date(2026, 10, 26);
    expect(isFeatureAuthorizationCodeValid("4504", date)).toBe(true);
    expect(isFeatureAuthorizationCodeValid(" 4504 ", date)).toBe(true);
    expect(isFeatureAuthorizationCodeValid("1126", date)).toBe(false);
    expect(isFeatureAuthorizationCodeValid("4504", new Date(2026, 10, 27))).toBe(false);
  });

  it("stores independent one-time authorization markers per feature", () => {
    const keys = Object.values(FEATURE_ACTIVATION_STORAGE_KEYS);
    expect(keys).toHaveLength(3);
    expect(new Set(keys).size).toBe(3);
  });
});
