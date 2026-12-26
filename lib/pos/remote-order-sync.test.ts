import { describe, expect, it } from "vitest";
import { buildHostMenuSyncSnapshot, buildRemoteMenuSnapshot, getMenuInputUpdatedAt, getRemoteOrderIds, isHelperMenuSnapshotCandidate, isRemoteScanHeldOrder, mergeIncomingHeldOrder, normalizeMenuUpdatedAt, parseHelperMenuSnapshot, parseIncomingMenuUpdate, parseIncomingRemoteOrder, reconcileHelperMenuSnapshot, remoteOrderToHeldOrder } from "./remote-order-sync";
import { cartTotal, emptyPosState, type Category, type ModifierGroup, type Product } from "./types";

const categories: Category[] = [
  { id: "cat-late", name: "飲品", color: "blue", sort: 2 },
  { id: "cat-first", name: "主餐", color: "orange", sort: 1 },
];
const products: Product[] = [
  { id: "fixed", name: "固定價商品", subtitle: "", price: 80, categoryId: "cat-first", groupIds: ["required", "extras"], active: true },
  { id: "variable", name: "時價商品", subtitle: "", price: 0, categoryId: "cat-late", groupIds: [], active: false, isVariablePrice: true },
];
const groups: ModifierGroup[] = [
  { id: "required", name: "辣度", required: true, multi: false, options: [{ id: "mild", name: "微辣", price: 0 }] },
  { id: "extras", name: "加料", required: false, multi: true, maxSelect: 2, options: [{ id: "egg", name: "加蛋", price: 10 }, { id: "cheese", name: "加起司", price: 15 }] },
];
const state = { categories, products, groups, tables: ["A1", "A2", "B1"] };

function item(productId: string, choices: unknown[] = [], extra: Record<string, unknown> = {}) {
  return { productId, quantity: 1, choices, ...extra };
}

function rawOrder(orderType: string, items: unknown[], extra: Record<string, unknown> = {}) {
  return { orderId: "web-001", orderType, items, note: "少冰", ...extra };
}

describe("遠端菜單與訂單同步", () => {
  it("匯出排序後的分類、價格、時價/販售狀態與客製選項 ID", () => {
    const snapshot = buildRemoteMenuSnapshot(state, "2026-12-01T00:00:00.000Z");
    expect(snapshot.categories.map((category) => category.id)).toEqual(["cat-first", "cat-late"]);
    expect(snapshot.products[0]).toMatchObject({ id: "fixed", price: 80, isVariablePrice: false, active: true, modifierGroupIds: ["required", "extras"] });
    expect(snapshot.products[0]?.modifierGroups[0]?.options[0]).toEqual({ id: "mild", name: "微辣", price: 0 });
    expect(snapshot.products[1]).toMatchObject({ id: "variable", isVariablePrice: true, active: false });
    expect(snapshot.modifierGroups[1]).toMatchObject({ id: "extras", maxSelect: 2 });
    expect(snapshot.tables).toEqual(["A1", "A2", "B1"]);
  });

  it("保留舊helper完整snapshot解析並拒絕明確POS來源", () => {
    const snapshot = { ...buildRemoteMenuSnapshot(state, "2026-12-01T00:00:00.000Z"), updatedBy: "helper" };
    const parsed = parseHelperMenuSnapshot(snapshot);
    expect(parsed).toMatchObject({ updatedBy: "helper", modifierGroups: groups });
    expect(parsed?.categories.map(({ id }) => id)).toEqual(["cat-first", "cat-late"]);
    expect(parseHelperMenuSnapshot({ ...snapshot, updatedBy: "pos" })).toBeNull();
    expect(parseHelperMenuSnapshot({ ...snapshot, modifierGroups: undefined })).not.toBeNull();
    expect(parseHelperMenuSnapshot({ ...snapshot, schemaVersion: 2 })).not.toBeNull();
  });

  it("接受未標記、未帶版本字串及多層data/menu包裝的分類與商品陣列", () => {
    const input = {
      data: { menu: {
        categories: [{ id: "c1", name: "主餐" }],
        items: [{ id: "p1", name: "雞腿飯", categoryId: "c1", price: 120, soldOut: true }],
      } },
    };
    const parsed = parseHelperMenuSnapshot(input);
    expect(parsed).toMatchObject({ categories: [{ id: "c1", name: "主餐" }], products: [{ id: "p1", active: false, modifierGroupIds: [] }] });
    expect(isHelperMenuSnapshotCandidate(input)).toBe(true);
    expect(isHelperMenuSnapshotCandidate({ ...input, updatedBy: "pos" })).toBe(false);
    expect(parseHelperMenuSnapshot({ format: "new-helper-v9", schemaVersion: 23, ...input })).not.toBeNull();
  });

  it("支援商品內嵌groups並保留廚房機與標籤欄位", () => {
    const parsed = parseHelperMenuSnapshot({
      payload: {
        categories: [{ id: "c1", name: "主餐" }],
        products: [{
          id: "p1", name: "雞腿飯", categoryId: "c1", price: 120, active: true,
          groups: [{ id: "g1", name: "飯量", required: false, multi: false, options: [{ id: "o1", name: "加飯", price: 10 }] }],
          kitchenPrinter: ["廚房一", "廚房二"], printLabel: true,
        }],
      },
    });
    expect(parsed?.products[0]).toMatchObject({ modifierGroupIds: ["g1"], kitchenPrinter: ["廚房一", "廚房二"], printLabel: true });
    expect(parsed?.modifierGroups).toMatchObject([{ id: "g1", options: [{ id: "o1", price: 10 }] }]);
  });

  it("接受並保留有界的負數客製選項價格", () => {
    const discountedGroups: ModifierGroup[] = [{
      id: "discount", name: "折抵", required: false, multi: false,
      options: [{ id: "employee", name: "員工折抵", price: -25 }],
    }];
    const discountedState = {
      ...state,
      groups: discountedGroups,
      products: state.products.map((product) => product.id === "fixed" ? { ...product, groupIds: ["discount"] } : product),
    };
    const snapshot = buildRemoteMenuSnapshot(discountedState, "2026-12-01T00:00:00.000Z");
    const parsed = parseHelperMenuSnapshot({ ...snapshot, updatedBy: "helper" });
    expect(parsed?.modifierGroups[0]?.options[0]).toEqual({ id: "employee", name: "員工折抵", price: -25 });
    expect(parseHelperMenuSnapshot({
      ...snapshot,
      updatedBy: "helper",
      modifierGroups: snapshot.modifierGroups.map((group) => ({ ...group, options: [{ id: "employee", name: "超限折抵", price: -100_000_001 }] })),
      products: snapshot.products.map((product) => ({
        ...product,
        modifierGroups: product.modifierGroups.map((group) => ({ ...group, options: [{ id: "employee", name: "超限折抵", price: -100_000_001 }] })),
      })),
    })).toBeNull();
  });

  it("拒絕重複或空 ID、無效關聯與不一致的商品內嵌群組", () => {
    const snapshot = { ...buildRemoteMenuSnapshot(state, "2026-12-01T00:00:00.000Z"), updatedBy: "helper" };
    expect(parseHelperMenuSnapshot({ ...snapshot, categories: [...snapshot.categories, snapshot.categories[0]] })).toBeNull();
    expect(parseHelperMenuSnapshot({ ...snapshot, products: snapshot.products.map((product) => product.id === "fixed" ? { ...product, categoryId: "missing" } : product) })).toBeNull();
    expect(parseHelperMenuSnapshot({ ...snapshot, products: snapshot.products.map((product) => product.id === "fixed" ? { ...product, modifierGroupIds: ["missing"] } : product) })).toBeNull();
    expect(parseHelperMenuSnapshot({ ...snapshot, modifierGroups: snapshot.modifierGroups.map((group) => group.id === "required" ? { ...group, options: [{ id: "", name: "壞選項", price: 0 }] } : group) })).toBeNull();
  });

  it("解析小助手 MENU_UPDATE/menuData 的跨 App 欄位別名", () => {
    const packet = {
      type: "MENU_UPDATE",
      updateId: "hq-menu-7",
      menuData: {
        categories: [{ categoryId: "c1", categoryName: "主餐", sortOrder: 1 }],
        products: [{ productId: "p1", productName: "雞腿飯", categoryId: "c1", price: 120, isActive: true, groupIds: ["g1"] }],
        customizationGroups: [{ groupId: "g1", groupName: "飯量", isRequired: false, multiple: false, maxSelection: 1, options: [{ optionId: "o1", optionName: "加飯", additionalPrice: 10 }] }],
      },
    };
    const parsed = parseIncomingMenuUpdate(packet);
    expect(parsed?.updateId).toBe("hq-menu-7");
    expect(parsed?.snapshot.categories).toMatchObject([{ id: "c1", name: "主餐", sort: 1 }]);
    expect(parsed?.snapshot.products).toMatchObject([{ id: "p1", name: "雞腿飯", categoryId: "c1", modifierGroupIds: ["g1"] }]);
    expect(parsed?.snapshot.modifierGroups).toMatchObject([{ id: "g1", name: "飯量", options: [{ id: "o1", name: "加飯", price: 10 }] }]);
    expect(parseIncomingMenuUpdate({ type: "MENU_UPDATE", menuData: { categories: [], products: [] } })).toBeNull();
  });

  it("接受items/products與modifierGroups/groups別名並按active、available、soldOut精準判斷上架", () => {
    const productsAlias = {
      type: "MENU_UPDATE",
      menuData: {
        categories: [{ id: "c1", name: "主餐" }],
        items: [
          { id: "a", name: "停用", categoryId: "c1", price: 10, active: false },
          { id: "b", name: "不可用", categoryId: "c1", price: 10, active: true, available: false },
          { id: "c", name: "售完", categoryId: "c1", price: 10, active: true, available: true, soldOut: true },
          { id: "d", name: "販售中", categoryId: "c1", price: 10, active: true, available: true, soldOut: false },
        ],
        groups: [{ id: "g1", name: "客製", options: [{ id: "o1", name: "正常" }] }],
      },
    };
    const parsed = parseIncomingMenuUpdate(productsAlias);
    expect(parsed?.snapshot.products.map((product) => product.active)).toEqual([false, false, false, true]);
    expect(parsed?.snapshot.modifierGroups[0]?.id).toBe("g1");

    const reverseAliases = parseIncomingMenuUpdate({
      type: "MENU_UPDATE",
      menuData: { categories: [{ id: "c1", name: "主餐" }], products: [{ id: "p1", name: "上架", categoryId: "c1", price: 20 }], modifierGroups: [] },
    });
    expect(reverseAliases?.snapshot.products).toMatchObject([{ id: "p1", active: true }]);
  });

  it("解析payload.data中的MENU_UPDATE及orangepos_menu_sync最外層欄位，統一數字和ISO更新戳", () => {
    const packet = {
      type: "MENU_UPDATE",
      payload: { data: {
        format: "orangepos_menu_sync", schemaVersion: 1, updatedBy: "hq", updatedAt: "2026-12-03T04:05:06.000Z",
        categories: [{ id: "c1", name: "主餐" }],
        items: [{ id: "preferred", name: "採用items", categoryId: "c1", price: 10 }],
        products: [{ id: "ignored", name: "不覆蓋items", categoryId: "c1", price: 20 }],
        groups: [], modifierGroups: [{ id: "ignored-group", name: "不覆蓋groups", options: [] }],
      } },
    };
    const parsed = parseIncomingMenuUpdate(packet);
    expect(parsed?.snapshot.updatedAt).toBe(Date.parse("2026-12-03T04:05:06.000Z"));
    expect(parsed?.snapshot.products.map((product) => product.id)).toEqual(["preferred"]);
    expect(parsed?.snapshot.modifierGroups).toEqual([]);
    expect(normalizeMenuUpdatedAt("1796270706000")).toBe(1_796_270_706_000);
    expect(getMenuInputUpdatedAt({ updatedAt: 123, payload: { data: { updatedAt: "2026-12-03T04:05:06.000Z" } } }))
      .toBe(Date.parse("2026-12-03T04:05:06.000Z"));
    expect(isHelperMenuSnapshotCandidate({
      format: "orangepos_menu_sync", updatedBy: "host", categories: [{ id: "c1", name: "主餐" }], items: [],
    })).toBe(false);
    expect(parseIncomingMenuUpdate({ type: "MENU_UPDATE", payload: { data: { ...packet.payload.data, updatedBy: "host" } } })).toBeNull();
  });

  it("主機完整雙寫serializer輸出host格式、停售三狀態與完整共享欄位", () => {
    const snapshot = buildHostMenuSyncSnapshot({
      ...emptyPosState,
      ...state,
      addons: [{ id: "addon", name: "加料", price: 15 }],
      orderNoteGroups: [{ id: "note-group", name: "備註選擇", multi: false, options: [{ id: "no-onion", name: "不要蔥" }] }],
    }, { templates: { receipt: { enabled: true } } }, 1_796_270_706_000);
    expect(snapshot).toMatchObject({
      format: "orangepos_menu_sync", schemaVersion: 1, updatedBy: "host", updatedAt: 1_796_270_706_000,
      categories: [{ id: "cat-first", sort: 1 }, { id: "cat-late", sort: 2 }], tables: ["A1", "A2", "B1"],
      addons: [{ id: "addon" }], orderNoteGroups: [{ id: "note-group" }],
      printTemplates: { templates: { receipt: { enabled: true } } },
    });
    expect(snapshot.items.map((product) => [product.active, product.available, product.soldOut, product.isMarketPrice, product.isVariablePrice]))
      .toEqual([[true, true, false, false, false], [false, false, true, true, true]]);
    expect(snapshot.products).toEqual(snapshot.items);
    expect(snapshot.groups).toEqual(snapshot.modifierGroups);
    expect(snapshot).toHaveProperty("kitchenPrinters");
    expect(snapshot).toHaveProperty("orderNotes");
  });

  it("輕量推播缺少附加陣列或路由欄位時保留同ID本機資料及更新時間", () => {
    const local = {
      ...emptyPosState,
      ...state,
      menuUpdatedAt: 100,
      addons: [{ id: "local-addon", name: "本機加料", price: 5 }],
      orderNoteGroups: [{ id: "local-notes", name: "本機備註", multi: false, options: [{ id: "n1", name: "少冰" }] }],
      categories: [{ ...categories[0]!, kitchenKeywords: ["飯"], kitchenPrinterProfileId: "printer-cat" }, categories[1]!],
      products: [{ ...products[0]!, isVariablePrice: true, kitchenKeywords: ["雞"], kitchenPrinterProfileId: "printer-product" }, products[1]!],
    };
    const parsed = parseHelperMenuSnapshot({
      type: "MENU_UPDATE", updatedAt: 200,
      payload: { data: {
        categories: [{ id: "cat-late", name: "飲品", sort: 2 }, { id: "cat-first", name: "主餐", sort: 1 }],
        items: [{ id: "fixed", name: "更新品名", categoryId: "cat-first", price: 90 }],
        groups: [],
      } },
    });
    expect(parsed?.updatedAt).toBe(200);
    const merged = reconcileHelperMenuSnapshot(local, parsed!);
    expect(merged.menuUpdatedAt).toBe(200);
    expect(merged.addons).toEqual(local.addons);
    expect(merged.orderNoteGroups).toEqual(local.orderNoteGroups);
    expect(merged.categories.find((category) => category.id === "cat-late")).toMatchObject({ kitchenKeywords: ["飯"], kitchenPrinterProfileId: "printer-cat" });
    expect(merged.products[0]).toMatchObject({ isVariablePrice: true, kitchenKeywords: ["雞"], kitchenPrinterProfileId: "printer-product" });
  });

  it("全量替換遠端菜單但保留同 ID 商品本機圖片/印表機綁定及其他POS狀態", () => {
    const localProducts: Product[] = [
      { ...products[0]!, imageUri: "file://local.jpg", kitchenPrinterIds: ["kitchen-1"] },
      products[1]!,
    ];
    const localState = { ...emptyPosState, ...state, products: localProducts };
    const remoteMenu = buildRemoteMenuSnapshot({
      categories: [{ id: "remote-category", name: "新分類", color: "green", sort: 1 }],
      products: [{ ...products[0]!, name: "遠端商品名", categoryId: "remote-category", groupIds: ["remote-group"] }],
      groups: [{ id: "remote-group", name: "新群組", required: false, multi: true, options: [{ id: "remote-option", name: "新選項", price: 5 }] }],
      tables: ["REMOTE-TABLE"],
    }, "2026-12-02T00:00:00.000Z");
    const parsed = parseHelperMenuSnapshot({
      ...remoteMenu, updatedBy: "helper",
      products: remoteMenu.products.map((product) => ({ ...product, printLabel: true, kitchenPrinter: "remote-kitchen" })),
    });
    expect(parsed).not.toBeNull();
    const reconciled = reconcileHelperMenuSnapshot(localState, parsed!);

    expect(reconciled.categories.map(({ id }) => id)).toEqual(["remote-category"]);
    expect(reconciled.products).toHaveLength(1);
    expect(reconciled.products[0]).toMatchObject({
      id: "fixed", name: "遠端商品名", categoryId: "remote-category", groupIds: ["remote-group"],
      imageUri: "file://local.jpg", kitchenPrinterIds: ["kitchen-1"], printLabel: true,
    });
    expect(reconciled.groups.map(({ id }) => id)).toEqual(["remote-group"]);
    expect(reconciled.tables).toBe(localState.tables);
    expect(reconciled.orders).toBe(localState.orders);
  });

  it("只在三個完整空集合明確存在時將菜單清空", () => {
    const emptySnapshot = parseHelperMenuSnapshot({
      format: "orangepos.remote-menu", schemaVersion: 1, updatedBy: "helper",
      generatedAt: "2026-12-01T00:00:00.000Z", categories: [], products: [], modifierGroups: [],
    });
    expect(emptySnapshot).not.toBeNull();
    const localState = { ...emptyPosState, ...state };
    const reconciled = reconcileHelperMenuSnapshot(localState, emptySnapshot!);
    expect(reconciled.categories).toEqual([]);
    expect(reconciled.products).toEqual([]);
    expect(reconciled.groups).toEqual([]);
    expect(reconciled.tables).toBe(localState.tables);
    expect(parseHelperMenuSnapshot({
      format: "orangepos.remote-menu", schemaVersion: 1, updatedBy: "helper",
      generatedAt: "2026-12-01T00:00:00.000Z", categories: [], products: [],
    })).toBeNull();
    expect(parseHelperMenuSnapshot("not JSON")).toBeNull();
  });

  it.each([
    ["DINE_IN", "內用"],
    ["TAKEOUT", "外帶"],
    ["REMOTE", "外帶"],
  ] as const)("%s 訂單轉成對應本機掛單並保留聯絡/取餐資料", (orderType, mode) => {
    const remote = parseIncomingRemoteOrder(rawOrder(orderType, [item("fixed", [{ groupId: "required", optionId: "mild" }])], {
      tableNumber: "A3", customerName: "王小明", phoneNumber: "0912000000", estimatedPickupTime: "18:30",
    }));
    const held = remoteOrderToHeldOrder(remote, state, "local-held", "2026-12-01T00:00:00.000Z");
    expect(held).toMatchObject({ id: "local-held", mode, sourceType: orderType === "DINE_IN" ? "dine_in" : orderType === "TAKEOUT" ? "takeout" : "remote", remoteOrderId: "web-001", note: "少冰", customerName: "王小明", phoneNumber: "0912000000", pickupTime: "18:30" });
    expect(held.tableName).toBe(orderType === "DINE_IN" ? "A3" : undefined);
    expect(held.lines[0]).toMatchObject({ productId: "fixed", unitPrice: 80, baseUnitPrice: 80, choices: [{ groupId: "required", optionId: "mild", unitPrice: 0 }] });
  });


  it("讀取小助手 type ORDER 外層 envelope 的巢狀訂單", () => {
    const parsed = parseIncomingRemoteOrder({
      type: "ORDER",
      orderId: "assistant-001",
      payload: { orderType: "REMOTE", phoneNumber: "0912000000", items: [item("fixed")] },
    });
    expect(parsed).toMatchObject({ orderId: "assistant-001", orderType: "REMOTE", sourceType: "remote", phoneNumber: "0912000000" });
    expect(parsed.items[0]).toMatchObject({ productId: "fixed", quantity: 1 });
  });

  it("以 sourceType 對映新格式，保留舊 orderType，並保存有效載具", () => {
    const fromSourceType = parseIncomingRemoteOrder({
      orderId: "scan-001", sourceType: "remote", items: [item("fixed", [{ groupId: "required", optionId: "mild" }])],
      carrierId: "ab123cd", phoneNumber: "0912000000", pickupTime: "18:30",
    });
    expect(fromSourceType).toMatchObject({ orderType: "REMOTE", sourceType: "remote", carrierId: "/AB123CD" });
    const held = remoteOrderToHeldOrder(fromSourceType, state, "held-scan");
    expect(held).toMatchObject({ sourceType: "remote", carrierId: "/AB123CD" });
    expect(isRemoteScanHeldOrder(held)).toBe(true);
    expect(isRemoteScanHeldOrder({ remoteOrderId: "old-import" })).toBe(true);
    expect(isRemoteScanHeldOrder({ sourceType: "takeout", remoteOrderId: "shared-takeout" })).toBe(false);
    const legacy = parseIncomingRemoteOrder(rawOrder("DINE_IN", [item("fixed", [{ groupId: "required", optionId: "mild" }])], { tableNumber: "A1" }));
    expect(legacy).toMatchObject({ orderType: "DINE_IN", sourceType: "dine_in" });
  });

  it("解析線上點餐牌號並保留為遠端掛單資料", () => {
    const incoming = parseIncomingRemoteOrder(rawOrder("REMOTE", [item("fixed")], {
      pickupNumber: "線上點餐 001號",
    }));
    expect(incoming.pickupNumber).toBe("001");
    expect(remoteOrderToHeldOrder(incoming, state, "held-online-1")).toMatchObject({
      sourceType: "remote", pickupNumber: "001", remoteOrderId: "web-001",
    });
  });

  it("拒絕格式不正確的掃碼載具，不把無效內容寫入掛單", () => {
    expect(() => parseIncomingRemoteOrder(rawOrder("REMOTE", [item("fixed")], { carrierId: "BAD" }))).toThrow("有效手機條碼");
  });

  it("接受 lines 與客製化別名、選項 ID 及數量，固定價格使用本機價", () => {
    const remote = parseIncomingRemoteOrder({
      orderId: "web-002", orderType: "TAKEOUT", orderNote: "分開包裝",
      lines: [item("fixed", [
        { groupId: "required", optionId: "mild" },
        { groupId: "extras", optionId: "egg", quantity: 2 },
      ], { unitPrice: 1 })],
    });
    const held = remoteOrderToHeldOrder(remote, state, "held-2");
    expect(held.note).toBe("分開包裝");
    expect(held.lines[0]?.unitPrice).toBe(80);
    expect(held.lines[0]?.choices[1]).toMatchObject({ optionId: "egg", quantity: 2, unitPrice: 10 });
  });

  it("接受 incoming_orders 的純字串 modifiers，即使未映射到本機必選群組也保存原文", () => {
    const remote = parseIncomingRemoteOrder(rawOrder("TAKEOUT", [item("fixed", [], { modifiers: ["甜度：無糖", "冰塊：去冰"] })]));
    const held = remoteOrderToHeldOrder(remote, state, "held-text-modifiers");
    expect(held.lines[0]?.choices).toMatchObject([
      { groupId: "__external_text_modifier__", groupName: "", optionName: "甜度：無糖", displayText: "甜度：無糖", unitPrice: 0 },
      { groupId: "__external_text_modifier__", groupName: "", optionName: "冰塊：去冰", displayText: "冰塊：去冰", unitPrice: 0 },
    ]);
  });

  it("外送商品沒有本機productId時以名稱建立外部品項；精準同名商品優先沿用本機綁定與價格", () => {
    const incoming = parseIncomingRemoteOrder({
      orderId: "delivery-name-only", sourceType: "remote",
      items: [
        { name: "固定價商品", quantity: 1, unitPrice: 999, choices: ["少冰"] },
        { name: "平台限定排骨飯", quantity: 2, unitPrice: 135, choices: ["加辣"] },
      ],
    });
    expect(incoming.items[0]).toMatchObject({ productId: "__delivery__1", name: "固定價商品" });
    const held = remoteOrderToHeldOrder(incoming, state, "held-delivery-name");
    expect(held.lines[0]).toMatchObject({ productId: "fixed", name: "固定價商品", unitPrice: 80, choices: [{ displayText: "少冰" }] });
    expect(held.lines[1]).toMatchObject({ productId: "__delivery__2", name: "平台限定排骨飯", unitPrice: 135, quantity: 2, choices: [{ displayText: "加辣" }] });
  });

  it("只允許時價商品從外部指定合法 unitPrice", () => {
    const withoutPrice = parseIncomingRemoteOrder(rawOrder("REMOTE", [item("variable")]));
    expect(() => remoteOrderToHeldOrder(withoutPrice, state, "held-v")).toThrow("時價商品");
    const withPrice = parseIncomingRemoteOrder(rawOrder("REMOTE", [item("variable", [], { unitPrice: 135 })]));
    expect(remoteOrderToHeldOrder(withPrice, state, "held-v").lines[0]?.unitPrice).toBe(135);
  });

  it("拒絕不存在商品/客製化 ID、非適用群組與超過限選，但外部匯入免卡必選", () => {
    const parse = (entry: unknown) => parseIncomingRemoteOrder(rawOrder("TAKEOUT", [entry]));
    expect(() => remoteOrderToHeldOrder(parse(item("missing")), state, "held-x")).toThrow("不存在於本機菜單");
    expect(() => remoteOrderToHeldOrder(parse(item("fixed", [{ groupId: "required", optionId: "deleted" }])), state, "held-x")).toThrow("客製化選項");
    expect(() => remoteOrderToHeldOrder(parse(item("fixed", [{ groupId: "other", optionId: "mild" }])), state, "held-x")).toThrow("沒有客製化群組");
    expect(remoteOrderToHeldOrder(parse(item("fixed")), state, "held-no-required").lines[0]?.choices).toEqual([]);
    expect(() => remoteOrderToHeldOrder(parse(item("fixed", [
      { groupId: "required", optionId: "mild" },
      { groupId: "extras", optionId: "egg", quantity: 2 },
      { groupId: "extras", optionId: "cheese" },
    ])), state, "held-x")).toThrow("超過限選 2 項");
  });

  it("拒絕缺桌號的內用單及不合法外部訂單識別碼", () => {
    expect(() => parseIncomingRemoteOrder(rawOrder("DINE_IN", [item("fixed")]))).toThrow("缺少 tableNumber");
    expect(() => parseIncomingRemoteOrder(rawOrder("REMOTE", [item("fixed")], { orderId: "../unsafe" }))).toThrow("orderId");
  });

  it("同電話遠端追加單合併至第一筆未結帳掛單，補載具並保存不重複的原始 ID", () => {
    const choices = [{ groupId: "required", optionId: "mild" }];
    const first = remoteOrderToHeldOrder(parseIncomingRemoteOrder(rawOrder("REMOTE", [item("fixed", choices)], {
      orderId: "web-remote-1", phoneNumber: "0912000000",
    })), state, "held-first", "2026-12-01T00:00:00.000Z");
    const additional = remoteOrderToHeldOrder(parseIncomingRemoteOrder(rawOrder("REMOTE", [item("fixed", choices)], {
      orderId: "web-remote-2", phoneNumber: "0912000000", carrierId: "AB123CD", note: "加辣",
    })), state, "held-second", "2026-12-01T00:01:00.000Z");

    const collidingAdditional = { ...additional, lines: additional.lines.map((line) => ({ ...line, id: first.lines[0]!.id })) };
    const merged = mergeIncomingHeldOrder([first], collidingAdditional, "2026-12-01T00:02:00.000Z", () => "replacement-line");
    expect(merged).toMatchObject({
      id: "held-first", heldAt: "2026-12-01T00:02:00.000Z", remoteOrderId: "web-remote-1",
      mergedOrderIds: ["web-remote-2"], carrierId: "/AB123CD", phoneNumber: "0912000000",
    });
    expect(merged?.lines).toHaveLength(2);
    expect(merged?.lines[1]).toMatchObject({ id: "replacement-line", name: "[追加] 固定價商品", quantity: 1 });
    expect(new Set(merged?.lines.map((line) => line.id)).size).toBe(2);
    expect(merged ? cartTotal(merged.lines) : 0).toBe(160);
    expect(merged?.note).toContain("加辣");
    expect(getRemoteOrderIds({ remoteOrderId: "web-remote-1", mergedOrderIds: ["web-remote-2", "web-remote-2"] }))
      .toEqual(["web-remote-1", "web-remote-2"]);
  });

  it("同桌內用追加單合併，但不同桌號、不同電話、外帶或已通知掛單不合併", () => {
    const choices = [{ groupId: "required", optionId: "mild" }];
    const dineIn = (orderId: string, tableNumber: string) => remoteOrderToHeldOrder(
      parseIncomingRemoteOrder(rawOrder("DINE_IN", [item("fixed", choices)], { orderId, tableNumber })),
      state,
      `held-${orderId}`,
    );
    const dineA1 = dineIn("dine-a1", "A1");
    expect(mergeIncomingHeldOrder([dineA1], dineIn("dine-a1-add", "A1"), "2026-12-01T00:02:00.000Z", () => "line"))
      .toMatchObject({ remoteOrderId: "dine-a1", mergedOrderIds: ["dine-a1-add"] });
    expect(mergeIncomingHeldOrder([dineA1], dineIn("dine-a2", "A2"), "2026-12-01T00:02:00.000Z", () => "line"))
      .toBeNull();

    const remote = (orderId: string, phoneNumber: string, carrierId?: string) => remoteOrderToHeldOrder(
      parseIncomingRemoteOrder(rawOrder("REMOTE", [item("fixed", choices)], { orderId, phoneNumber, ...(carrierId ? { carrierId } : {}) })),
      state,
      `held-${orderId}`,
    );
    const phoneOne = remote("phone-1", "0912000000", "AB123CD");
    expect(mergeIncomingHeldOrder([phoneOne], remote("phone-2", "0912000001"), "2026-12-01T00:02:00.000Z", () => "line"))
      .toBeNull();
    expect(mergeIncomingHeldOrder([phoneOne], remote("phone-3", "0912000000", "CD456EF"), "2026-12-01T00:02:00.000Z", () => "line"))
      .toBeNull();
    expect(mergeIncomingHeldOrder([{ ...phoneOne, readyNotifiedAt: "2026-12-01T00:00:00.000Z" }], remote("phone-4", "0912000000"), "2026-12-01T00:02:00.000Z", () => "line"))
      .toBeNull();
    expect(mergeIncomingHeldOrder([phoneOne], dineIn("not-remote", "A1"), "2026-12-01T00:02:00.000Z", () => "line"))
      .toBeNull();
  });
});
