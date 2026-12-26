import { describe, expect, it } from "vitest";
import { buildLanMenuSyncSnapshot, parseLanIncomingOrder, parseLanMenuSyncSnapshot, reconcileIncomingHqMenu, reconcileLanMenu } from "./lan-sync-schema";
import { emptyPosState } from "./types";

const remote = {
  updatedAt: 1_800_000_000_000,
  updatedBy: "hq",
  tables: ["A1"],
  kitchenPrinters: ["熱廚房"],
  categories: [{ id: "c1", name: "主餐", color: "#1166AA", sortOrder: 0 }],
  items: [{ id: "p1", categoryId: "c1", name: "雞腿飯新版", price: 130, isMarketPrice: false, kitchenPrinter: "熱廚房", printLabel: true, available: true, modifierGroupIds: [] }],
  modifierGroups: [{ id: "g1", name: "折扣選項", required: false, maxSelect: 1, options: [{ id: "o1", name: "員工折抵", price: -20 }] }],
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
    expect(snapshot).toMatchObject({ updatedAt: 1234, updatedBy: "pos", tables: ["A1"], categories: [{ id: "c1", name: "主餐", color: "orange", sortOrder: 0 }], items: [{ id: "p1", isMarketPrice: true, available: false, printLabel: true, kitchenPrinter: "" }] });
  });

  it("validates HQ snapshots and applies full menu fields and configured kitchen routes", () => {
    const local = {
      ...emptyPosState,
      tables: ["LOCAL-1"],
      categories: [{ id: "c1", name: "舊分類", color: "blue", sort: 0 }],
      products: [{ id: "p1", categoryId: "c1", name: "舊商品", subtitle: "本機描述", price: 100, isVariablePrice: true, active: false, groupIds: [], kitchenPrinterIds: ["local-kitchen"], printLabel: false }],
      printerProfiles: [{ id: "local-kitchen", name: "熱廚房", purpose: "kitchen" as const, enabled: true, mode: "escpos" as const, connection: "network" as const }],
      addons: [],
    };
    const parsed = parseLanMenuSyncSnapshot(remote);
    expect(parsed).not.toBeNull();
    const applied = reconcileLanMenu(local, parsed!);
    expect(applied.tables).toEqual(["A1"]);
    expect(applied.categories[0]).toMatchObject({ color: "#1166AA" });
    expect(applied.groups[0]?.options[0]).toMatchObject({ name: "員工折抵", price: -20 });
    expect(applied.products[0]).toMatchObject({ name: "雞腿飯新版", price: 130, active: true, isVariablePrice: false, kitchenPrinterIds: ["local-kitchen"], printLabel: false });
    expect(applied.addons).toEqual([{ id: "a1", name: "加蛋", price: 15 }]);
    expect(parsed?.kitchenPrinters).toEqual(["熱廚房"]);
    expect(parseLanMenuSyncSnapshot({ ...remote, updatedBy: "pos" })).toBeNull();
    expect(parseLanMenuSyncSnapshot({ ...remote, items: [{ ...remote.items[0], available: "yes" }] })).toBeNull();
  });

  it("接受HQ products/groups欄位別名並使用active、available、soldOut三條件決定上架", () => {
    const parsed = parseLanMenuSyncSnapshot({
      ...remote,
      items: undefined,
      modifierGroups: undefined,
      products: [
        { id: "p1", categoryId: "c1", name: "active關閉", price: 20, active: false },
        { id: "p2", categoryId: "c1", name: "available關閉", price: 20, active: true, available: false },
        { id: "p3", categoryId: "c1", name: "soldOut開啟", price: 20, active: true, available: true, soldOut: true },
        { id: "p4", categoryId: "c1", name: "正常上架", price: 20, active: true, available: true, soldOut: false },
      ],
      groups: [{ id: "g1", name: "加料", required: false, maxSelect: null, options: [{ id: "o1", name: "加蛋", price: 10 }] }],
    });
    expect(parsed?.snapshot.products.map((product) => product.active)).toEqual([false, false, false, true]);
    expect(parsed?.snapshot.modifierGroups[0]?.id).toBe("g1");
  });

  it("LAN輕量更新保留缺省時價/路由/設定，並解析包裝層ISO時間與模板", () => {
    const local = {
      ...emptyPosState,
      menuUpdatedAt: Date.parse("2026-12-01T00:00:00.000Z"),
      categories: [{ id: "c1", name: "舊分類", color: "blue", sort: 0, kitchenKeywords: ["本機分類詞"], kitchenPrinterProfileId: "local-category-printer" }],
      products: [{ id: "p1", categoryId: "c1", name: "舊商品", subtitle: "", price: 100, isVariablePrice: true, active: true, groupIds: [], kitchenKeywords: ["本機商品詞"], kitchenPrinterProfileId: "local-product-printer" }],
      addons: [{ id: "local-addon", name: "本機加料", price: 5 }],
      orderNoteGroups: [{ id: "local-note", name: "本機備註", multi: false, options: [{ id: "n1", name: "少冰" }] }],
    };
    const parsed = parseLanMenuSyncSnapshot({
      type: "MENU_UPDATE",
      payload: { data: {
        updatedAt: "2026-12-02T00:00:00.000Z", updatedBy: "hq",
        categories: [{ id: "c1", name: "新分類", sortOrder: 0 }],
        items: [{ id: "p1", categoryId: "c1", name: "新商品", price: 120 }],
        groups: [], printTemplates: { templates: { receipt: { enabled: true } } },
      } },
    });
    expect(parsed?.snapshot.updatedAt).toBe(Date.parse("2026-12-02T00:00:00.000Z"));
    expect(parsed?.snapshot.printTemplates).toEqual({ templates: { receipt: { enabled: true } } });
    const applied = reconcileLanMenu(local, parsed!);
    expect(applied.products[0]).toMatchObject({ isVariablePrice: true, kitchenKeywords: ["本機商品詞"], kitchenPrinterProfileId: "local-product-printer" });
    expect(applied.categories[0]).toMatchObject({ kitchenKeywords: ["本機分類詞"], kitchenPrinterProfileId: "local-category-printer" });
    expect(applied.addons).toEqual(local.addons);
    expect(applied.orderNoteGroups).toEqual(local.orderNoteGroups);
    const hqApplied = reconcileIncomingHqMenu(local, parsed!.snapshot, parsed!);
    expect(hqApplied.products[0]).toMatchObject({ isVariablePrice: true, kitchenKeywords: ["本機商品詞"], kitchenPrinterProfileId: "local-product-printer" });
  });

  it("自動套用 HQ 菜單時同步 tables 與售完狀態並保留本機商品圖片", () => {
    const local = {
      ...emptyPosState,
      tables: ["LOCAL-1"],
      categories: [{ id: "c1", name: "舊分類", color: "blue", sort: 0 }],
      products: [{ id: "p1", categoryId: "c1", name: "舊商品", subtitle: "本機描述", price: 100, isVariablePrice: true, active: false, imageUri: "file://host-product.jpg", groupIds: [], kitchenPrinterIds: ["local-kitchen"], printLabel: false }],
      printerProfiles: [{ id: "local-kitchen", name: "熱廚房", purpose: "kitchen" as const, enabled: true, mode: "escpos" as const, connection: "network" as const }],
      addons: [],
    };
    const parsed = parseLanMenuSyncSnapshot({
      ...remote,
      tables: ["HQ-01", "HQ-02"],
      items: [{ ...remote.items[0], available: false }],
    }, true);
    expect(parsed).not.toBeNull();
    const applied = reconcileIncomingHqMenu(local, parsed!.snapshot, parsed!);
    expect(applied.tables).toEqual(["HQ-01", "HQ-02"]);
    expect(applied.categories[0]).toMatchObject({ color: "#1166AA" });
    expect(applied.addons).toEqual([{ id: "a1", name: "加蛋", price: 15 }]);
    expect(applied.products[0]).toMatchObject({
      name: "雞腿飯新版", active: false, isVariablePrice: false,
      imageUri: "file://host-product.jpg", kitchenPrinterIds: ["local-kitchen"], printLabel: false,
    });
    expect(applied.groups[0]?.options[0]).toMatchObject({ price: -20 });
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
