import { describe, expect, it } from "vitest";
import { buildLanMenuSyncSnapshot, parseLanIncomingOrder, parseLanMenuSyncSnapshot, reconcileLanMenu } from "./lan-sync-schema";
import { emptyPosState } from "./types";

const remote = {
  updatedAt: 1_800_000_000_000,
  updatedBy: "hq",
  tables: ["A1"],
  kitchenPrinters: ["熱廚房"],
  categories: [{ id: "c1", name: "主餐", sortOrder: 0 }],
  items: [{ id: "p1", categoryId: "c1", name: "雞腿飯新版", price: 130, isMarketPrice: false, kitchenPrinter: "熱廚房", printLabel: true, available: true, modifierGroupIds: [] }],
  modifierGroups: [],
  addons: [{ id: "a1", name: "加蛋", price: 15 }],
};

describe("POS LAN unified schema", () => {
  it("exports the fixed menu_sync.json key dictionary and POS authority", () => {
    const snapshot = buildLanMenuSyncSnapshot({
      ...emptyPosState,
      tables: ["A1"],
      categories: [{ id: "c1", name: "主餐", color: "orange", sort: 0 }],
      products: [{ id: "p1", categoryId: "c1", name: "雞腿飯", subtitle: "", price: 120, isVariablePrice: true, active: false, groupIds: [], printLabel: true }],
    }, 1234);
    expect(Object.keys(snapshot).sort()).toEqual(["addons", "categories", "items", "kitchenPrinters", "modifierGroups", "tables", "updatedAt", "updatedBy"]);
    expect(snapshot).toMatchObject({ updatedAt: 1234, updatedBy: "pos", tables: ["A1"], categories: [{ id: "c1", name: "主餐", sortOrder: 0 }], items: [{ id: "p1", isMarketPrice: true, available: false, printLabel: true, kitchenPrinter: "" }] });
  });

  it("validates HQ snapshots and preserves local availability, market-price and kitchen route on apply", () => {
    const local = {
      ...emptyPosState,
      tables: ["LOCAL-1"],
      categories: [{ id: "c1", name: "舊分類", color: "blue", sort: 0 }],
      products: [{ id: "p1", categoryId: "c1", name: "舊商品", subtitle: "本機描述", price: 100, isVariablePrice: true, active: false, groupIds: [], kitchenPrinterIds: ["local-kitchen"], printLabel: false }],
      addons: [],
    };
    const parsed = parseLanMenuSyncSnapshot(remote);
    expect(parsed).not.toBeNull();
    const applied = reconcileLanMenu(local, parsed!);
    expect(applied.tables).toEqual(["LOCAL-1"]);
    expect(applied.products[0]).toMatchObject({ name: "雞腿飯新版", price: 130, active: false, isVariablePrice: true, kitchenPrinterIds: ["local-kitchen"], printLabel: true });
    expect(applied.addons).toEqual([{ id: "a1", name: "加蛋", price: 15 }]);
    expect(parseLanMenuSyncSnapshot({ ...remote, updatedBy: "pos" })).toBeNull();
    expect(parseLanMenuSyncSnapshot({ ...remote, items: [{ ...remote.items[0], available: "yes" }] })).toBeNull();
  });

  it("parses the whitelisted incoming-order fields and resolves modifier names to local choices", () => {
    const state = {
      products: [{ id: "p1", categoryId: "c1", name: "飯", subtitle: "", price: 90, active: true, groupIds: ["g1"] }],
      groups: [{ id: "g1", name: "辣度", required: true, multi: false, options: [{ id: "o1", name: "微辣", price: 0 }] }],
    } as typeof emptyPosState;
    const order = parseLanIncomingOrder({
      id: "lan-1", orderType: "dine_in", tableNumber: "A1", createdAt: 1_800_000_000_000, totalAmount: 90, note: "少飯",
      items: [{ itemId: "p1", name: "飯", quantity: 1, unitPrice: 90, subtotal: 90, modifiers: ["辣度：微辣"] }],
      ignored: "not used",
    }, state);
    expect(order).toMatchObject({ orderId: "lan-1", orderType: "DINE_IN", sourceType: "dine_in", tableNumber: "A1", items: [{ productId: "p1", choices: [{ groupId: "g1", optionId: "o1", externalText: "辣度：微辣" }] }] });
    const unmatched = parseLanIncomingOrder({
      id: "lan-free-text", orderType: "takeout", createdAt: 1_800_000_000_000, totalAmount: 90, note: "",
      items: [{ itemId: "p1", name: "飯", quantity: 1, unitPrice: 90, subtotal: 90, modifiers: ["甜度:無糖"] }],
    }, state);
    expect(unmatched.items[0]?.choices).toMatchObject([{ groupId: "__external_text_modifier__", externalText: "甜度:無糖" }]);
    expect(() => parseLanIncomingOrder({ id: "bad", orderType: "other", createdAt: 1, totalAmount: 0, note: "", items: [] }, state)).toThrow("指定 JSON");
  });
});
