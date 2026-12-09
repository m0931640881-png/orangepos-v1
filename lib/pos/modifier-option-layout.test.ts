import { describe, expect, it } from "vitest";
import { getModifierOptionColumns } from "./modifier-option-layout";

describe("客製選項網格自動欄數", () => {
  it("短選項預設五欄，包含空清單", () => {
    expect(getModifierOptionColumns(["不辣", "小辣", "中辣", "大辣"])).toBe(5);
    expect(getModifierOptionColumns([])).toBe(5);
    expect(getModifierOptionColumns(["加料選項"])).toBe(5);
  });

  it("六至八個字元改為三欄，九字以上改為兩欄", () => {
    expect(getModifierOptionColumns(["去冰少糖微辣"])).toBe(3);
    expect(getModifierOptionColumns(["加倍起司片放滿"])).toBe(3);
    expect(getModifierOptionColumns(["加倍起司片再多加一份"])).toBe(2);
  });
});
