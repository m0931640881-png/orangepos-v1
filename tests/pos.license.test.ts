import { describe, expect, it } from "vitest";
import { getAuthorizationDateLabel, getDateAuthorizationCode, getMachineBoundAuthorizationCode, isDateAuthorizationCodeValid } from "../lib/pos/license-code";

describe("date-based POS authorization code", () => {
  it("matches the provided Nov 26 Thursday example", () => {
    const date = new Date(2026, 10, 26);
    expect(date.getDay()).toBe(4);
    expect(getDateAuthorizationCode(date)).toBe("4504");
    expect(getAuthorizationDateLabel(date)).toBe("11 月 26 日（星期四）");
  });

  it("uses seven for Sunday", () => {
    expect(getDateAuthorizationCode(new Date(2023, 0, 1))).toBe("707");
  });

  it("keeps month and day in MMDD order before multiplying", () => {
    const date = new Date(2026, 0, 2);
    expect(date.getDay()).toBe(5);
    expect(getDateAuthorizationCode(date)).toBe(String(102 * 5));
  });

  it("validates the code locally after trimming whitespace", () => {
    const date = new Date(2026, 10, 26);
    expect(isDateAuthorizationCodeValid(" 4504 ", date)).toBe(true);
    expect(isDateAuthorizationCodeValid("4505", date)).toBe(false);
  });

  it("adds the four-digit machine application code to the weekday-weighted date code", () => {
    const monday = new Date(2026, 11, 7);
    expect(monday.getDay()).toBe(1);
    expect(getDateAuthorizationCode(monday)).toBe("1207");
    expect(getMachineBoundAuthorizationCode(getDateAuthorizationCode(monday), "4321")).toBe("5528");
  });
});
