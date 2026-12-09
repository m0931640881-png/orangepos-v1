import { describe, expect, it } from "vitest";
import {
  getModifierSelectedQuantity,
  isModifierOptionLocked,
  isModifierQuantityIncreaseLocked,
  normalizeModifierMaxSelect,
} from "./modifier-selection";
import type { ModifierGroup } from "./types";

const multiGroup: ModifierGroup = {
  id: "toppings",
  name: "加料",
  required: false,
  multi: true,
  maxSelect: 2,
  options: [],
};
const selected = [
  { groupId: "toppings", optionId: "cheese", quantity: 1 },
  { groupId: "toppings", optionId: "meat", quantity: 1 },
];

describe("客製群組限選份數", () => {
  it("按群組加總已選選項份數，並在達上限時鎖定未選項與加量", () => {
    expect(getModifierSelectedQuantity("toppings", selected)).toBe(2);
    expect(isModifierOptionLocked(multiGroup, selected, "egg")).toBe(true);
    expect(isModifierOptionLocked(multiGroup, selected, "cheese")).toBe(false);
    expect(isModifierQuantityIncreaseLocked(multiGroup, selected)).toBe(true);
  });

  it("單一加料已選兩份即達上限；減少或取消已選項不會被鎖住", () => {
    const twoCheeses = [{ groupId: "toppings", optionId: "cheese", quantity: 2 }];
    expect(getModifierSelectedQuantity("toppings", twoCheeses)).toBe(2);
    expect(isModifierOptionLocked(multiGroup, twoCheeses, "egg")).toBe(true);
    expect(isModifierOptionLocked(multiGroup, twoCheeses, "cheese")).toBe(false);
    expect(isModifierQuantityIncreaseLocked(multiGroup, twoCheeses)).toBe(true);
  });

  it("限選未滿時仍可選取，未設定或填 0 均不限量", () => {
    const oneCheese = [selected[0]!];
    expect(isModifierOptionLocked(multiGroup, oneCheese, "egg")).toBe(false);
    expect(isModifierQuantityIncreaseLocked(multiGroup, oneCheese)).toBe(false);
    expect(normalizeModifierMaxSelect(undefined)).toBeUndefined();
    expect(normalizeModifierMaxSelect(0)).toBeUndefined();
    expect(isModifierOptionLocked({ ...multiGroup, maxSelect: 0 }, selected, "egg")).toBe(false);
  });

  it("單選群組保留直接替換選項的原有操作", () => {
    const singleGroup = { ...multiGroup, multi: false, maxSelect: 1 };
    expect(isModifierOptionLocked(singleGroup, [{ groupId: "toppings", optionId: "cheese", quantity: 1 }], "meat")).toBe(false);
  });
});
