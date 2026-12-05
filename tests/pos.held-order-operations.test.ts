import { describe, expect, it } from "vitest";
import { heldOrderToPrintOrder, mergeHeldOrders, splitHeldOrder } from "../lib/pos/held-order-operations";
import type { HeldOrder } from "../lib/pos/types";

const makeOrder = (overrides: Partial<HeldOrder> = {}): HeldOrder => ({
  id: "held-1",
  heldAt: "2026-12-05T00:00:00.000Z",
  mode: "內用",
  tableName: "A01",
  note: "少冰",
  lines: [{
    id: "line-1",
    productId: "drink-1",
    name: "紅茶",
    unitPrice: 40,
    quantity: 3,
    choices: [{ groupId: "ice", groupName: "冰量", optionId: "less", optionName: "少冰", unitPrice: 0, quantity: 1 }],
  }],
  ...overrides,
});

describe("掛單並單", () => {
  it("合併同類內用單、桌號與備註，並避免品項 ID 衝突", () => {
    const first = makeOrder();
    const second = makeOrder({ id: "held-2", tableName: "A02", note: "去糖" });
    const merged = mergeHeldOrders([first, second], "2026-12-05T01:00:00.000Z", () => "line-new");
    expect(merged.id).toBe(first.id);
    expect(merged.tableName).toBe("A01＋A02");
    expect(merged.lines).toHaveLength(2);
    expect(merged.lines.map((line) => line.id)).toEqual(["line-1", "line-new"]);
    expect(merged.lines[1]?.choices).toEqual(first.lines[0]?.choices);
    expect(merged.note).toContain("少冰");
    expect(merged.note).toContain("去糖");
  });

  it("拒絕不同用餐方式及不同電話號碼並單", () => {
    expect(() => mergeHeldOrders([makeOrder(), makeOrder({ id: "takeout", mode: "外帶" })], "now", () => "new"))
      .toThrow("不同用餐方式的掛單不能並單");
    expect(() => mergeHeldOrders([
      makeOrder({ mode: "電話", phoneNumber: "0911111111" }),
      makeOrder({ id: "held-2", mode: "電話", phoneNumber: "0922222222" }),
    ], "now", () => "new")).toThrow("相同電話號碼");
  });
});

describe("掛單分單", () => {
  it("可拆出部分數量並完整保留兩邊的客製化資料", () => {
    const original = makeOrder();
    const result = splitHeldOrder(original, { "line-1": 1 }, "held-split", "2026-12-05T02:00:00.000Z", () => "line-split");
    expect(result.remaining.lines[0]).toMatchObject({ id: "line-1", quantity: 2 });
    expect(result.split.lines[0]).toMatchObject({ id: "line-split", quantity: 1 });
    expect(result.remaining.lines[0]?.choices).toEqual(original.lines[0]?.choices);
    expect(result.split.lines[0]?.choices).toEqual(original.lines[0]?.choices);
    expect(result.split.tableName).toBe("A01");
    expect(result.split.note).toBe("少冰");
  });

  it("拒絕空分單、把全部品項分走或超出數量", () => {
    const original = makeOrder();
    expect(() => splitHeldOrder(original, {}, "held-split", "now", () => "line-split"))
      .toThrow("請先選擇要分出的品項數量");
    expect(() => splitHeldOrder(original, { "line-1": 3 }, "held-split", "now", () => "line-split"))
      .toThrow("原掛單不可為空");
    expect(() => splitHeldOrder(original, { "line-1": 4 }, "held-split", "now", () => "line-split"))
      .toThrow("分單數量無效");
  });
});

describe("掛單列印資料", () => {
  it("計算應收並保留桌號、電話、備註及客製品項", () => {
    const printOrder = heldOrderToPrintOrder(makeOrder({ mode: "電話", tableName: undefined, phoneNumber: "0912345678" }));
    expect(printOrder).toMatchObject({ mode: "電話", phoneNumber: "0912345678", subtotal: 120, received: 0, change: 0, note: "少冰" });
    expect(printOrder.lines[0]?.choices[0]?.optionName).toBe("少冰");
    expect(printOrder.payments).toEqual([]);
  });
});
