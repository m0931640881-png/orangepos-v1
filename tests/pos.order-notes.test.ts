import { describe, expect, it } from "vitest";
import type { OrderNoteGroup } from "../lib/pos/types";
import { composeOrderNote, moveOrderNoteItem, parseOrderNoteLimit, toggleOrderNoteOption } from "../lib/pos/order-notes";

const groups: OrderNoteGroup[] = [
  { id: "utensils", name: "餐具", multi: true, maxSelect: 2, options: [{ id: "no", name: "不需餐具" }, { id: "one", name: "餐具 1 份" }, { id: "two", name: "餐具 2 份" }] },
  { id: "serve", name: "出餐", multi: false, options: [{ id: "first", name: "先上" }, { id: "later", name: "後上" }] },
];

describe("整單備註選項", () => {
  it("空白與 0 代表不限數量，正整數保留為上限", () => {
    expect(parseOrderNoteLimit("")).toBeUndefined();
    expect(parseOrderNoteLimit("0")).toBeUndefined();
    expect(parseOrderNoteLimit("2")).toBe(2);
    const unlimitedGroup = { ...groups[0], maxSelect: parseOrderNoteLimit("0") };
    const one = toggleOrderNoteOption(unlimitedGroup, {}, "no");
    const two = toggleOrderNoteOption(unlimitedGroup, { utensils: one.selections }, "one");
    expect(toggleOrderNoteOption(unlimitedGroup, { utensils: two.selections }, "two")).toEqual({ selections: ["no", "one", "two"], limitReached: false });
  });

  it("依每組上限限制新增選項，但仍可取消既有選項", () => {
    const one = toggleOrderNoteOption(groups[0], {}, "one");
    const two = toggleOrderNoteOption(groups[0], { utensils: one.selections }, "two");
    const blocked = toggleOrderNoteOption(groups[0], { utensils: two.selections }, "no");
    const removed = toggleOrderNoteOption(groups[0], { utensils: blocked.selections }, "one");
    expect(two.selections).toEqual(["one", "two"]);
    expect(blocked).toEqual({ selections: ["one", "two"], limitReached: true });
    expect(removed).toEqual({ selections: ["two"], limitReached: false });
  });

  it("單選群組切換選項時以新選取取代舊選取", () => {
    expect(toggleOrderNoteOption(groups[1], { serve: ["first"] }, "later")).toEqual({ selections: ["later"], limitReached: false });
  });

  it("按群組及群組內設定順序輸出純文字，再接上手動輸入", () => {
    expect(composeOrderNote(groups, { utensils: ["two", "one"], serve: ["later"] }, "  VIP 招待  ")).toBe("餐具 1 份、餐具 2 份、後上、VIP 招待");
  });

  it("依穩定索引調整群組或選項順序", () => {
    expect(moveOrderNoteItem(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
    expect(moveOrderNoteItem(["a", "b"], -1, 1)).toEqual(["a", "b"]);
  });
});
