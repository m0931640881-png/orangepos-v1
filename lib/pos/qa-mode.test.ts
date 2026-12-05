import { describe, expect, it } from "vitest";
import { isPosQaModeEnabled } from "./qa-mode";

describe("POS QA mode flag", () => {
  it("enables the self-test center in development builds", () => {
    expect(isPosQaModeEnabled("development", undefined)).toBe(true);
  });

  it("enables the self-test center for an explicit QA build flag", () => {
    expect(isPosQaModeEnabled("production", "1")).toBe(true);
  });

  it("keeps ordinary production builds hidden", () => {
    expect(isPosQaModeEnabled("production", undefined)).toBe(false);
    expect(isPosQaModeEnabled("production", "0")).toBe(false);
  });
});
