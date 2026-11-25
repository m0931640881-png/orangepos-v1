import { describe, expect, it } from "vitest";
import { cartTotal, lineTotal } from "../lib/pos/types";
import type { CartLine } from "../lib/pos/types";

const line: CartLine = {
  id: "line-1",
  productId: "hotpot-1",
  name: "梅花豬鍋",
  unitPrice: 260,
  quantity: 2,
  choices: [
    { groupId: "extra", groupName: "加料", optionId: "cheese", optionName: "加起司", unitPrice: 20, quantity: 2 },
    { groupId: "extra", groupName: "加料", optionId: "egg", optionName: "加蛋", unitPrice: 15, quantity: 1 },
  ],
};

describe("POS 本機訂單金額計算", () => {
  it("依客製選項份數計算單件客製總價並乘商品數量", () => {
    expect(lineTotal(line)).toBe(630);
  });

  it("以同一購物車多筆明細加總應收", () => {
    expect(cartTotal([line, { ...line, id: "line-2", quantity: 1, choices: [] }])).toBe(890);
  });

  it("空購物車的應收為零", () => {
    expect(cartTotal([])).toBe(0);
  });
});
