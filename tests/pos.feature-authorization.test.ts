import { describe, expect, it } from "vitest";
import {
  FEATURE_ACTIVATION_STORAGE_KEYS,
  getFeatureAuthorizationCode,
  getFeatureAuthorizationForPanel,
  isFeatureAuthorizationCodeValid,
} from "../lib/pos/feature-authorization";

describe("first-use workspace feature authorization", () => {
  it("protects QR ordering and its P2P manager, plus the staff and invoice panels", () => {
    expect(getFeatureAuthorizationForPanel("qr")).toBe("qr-ordering");
    expect(getFeatureAuthorizationForPanel("peer-ordering")).toBe("qr-ordering");
    expect(getFeatureAuthorizationForPanel("staff")).toBe("employee-attendance");
    expect(getFeatureAuthorizationForPanel("einvoice")).toBe("e-invoice");
    expect(getFeatureAuthorizationForPanel("products")).toBeNull();
    expect(getFeatureAuthorizationForPanel("employee-setup")).toBeNull();
    expect(getFeatureAuthorizationForPanel(null)).toBeNull();
  });

  it("adds the machine code to the existing date formula and rejects other codes or dates", () => {
    const date = new Date(2026, 10, 26);
    expect(getFeatureAuthorizationCode(date, "1234")).toBe("5738");
    expect(isFeatureAuthorizationCodeValid("5738", date, "1234")).toBe(true);
    expect(isFeatureAuthorizationCodeValid(" 5738 ", date, "1234")).toBe(true);
    expect(isFeatureAuthorizationCodeValid("4504", date, "1234")).toBe(false);
    expect(isFeatureAuthorizationCodeValid("5738", new Date(2026, 10, 27), "1234")).toBe(false);
  });

  it("stores independent one-time authorization markers per feature", () => {
    const keys = Object.values(FEATURE_ACTIVATION_STORAGE_KEYS);
    expect(keys).toHaveLength(3);
    expect(new Set(keys).size).toBe(3);
  });
});
