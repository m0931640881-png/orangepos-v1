import { describe, expect, it } from "vitest";
import { isEngineerMasterCode } from "../lib/pos/engineer-access";

describe("engineer recovery verifier", () => {
  it("accepts the configured recovery code", () => {
    expect(isEngineerMasterCode("8899" + "6688")).toBe(true);
  });

  it("rejects malformed or incorrect values", () => {
    expect(isEngineerMasterCode("88996687")).toBe(false);
    expect(isEngineerMasterCode("8899668")).toBe(false);
    expect(isEngineerMasterCode("abcdefgh")).toBe(false);
  });
});
