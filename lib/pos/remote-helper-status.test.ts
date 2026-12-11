import { describe, expect, it } from "vitest";
import { isRemoteHelperStatusFresh } from "./remote-helper-status";

describe("遠端助手狀態心跳", () => {
  const now = Date.parse("2026-12-11T08:00:15.000Z");

  it("updatedAt 在 15 秒內視為在線", () => {
    expect(isRemoteHelperStatusFresh({ updatedAt: "2026-12-11T08:00:00.000Z" }, now)).toBe(true);
    expect(isRemoteHelperStatusFresh({ updatedAt: now }, now)).toBe(true);
  });

  it("超過 15 秒、未來時間、缺欄位或無效 JSON 視為離線", () => {
    expect(isRemoteHelperStatusFresh({ updatedAt: "2026-12-11T07:59:59.999Z" }, now)).toBe(false);
    expect(isRemoteHelperStatusFresh({ updatedAt: "2026-12-11T08:00:16.000Z" }, now)).toBe(false);
    expect(isRemoteHelperStatusFresh({}, now)).toBe(false);
    expect(isRemoteHelperStatusFresh("not-json", now)).toBe(false);
  });
});
