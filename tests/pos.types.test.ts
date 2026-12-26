import { describe, expect, it } from "vitest";
import { calculateModifierUnitPrice, cartTotal, createDefaultDeliverySmartRoutingSettings, createDefaultPrinterLineFontWeights, createDefaultPrinterLineVisibility, lineTotal, lineUnitTotal, normalizePosState } from "../lib/pos/types";
import type { CartLine, HeldOrder, PosState } from "../lib/pos/types";
import { seedState } from "../lib/pos/seed";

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

  it("多個單選群組、免費選項與複選加料份數會精確加總", () => {
    const combo: CartLine = {
      ...line,
      unitPrice: 260,
      quantity: 3,
      choices: [
        { groupId: "spice", groupName: "辣度", optionId: "medium", optionName: "中辣", unitPrice: 0, quantity: 1 },
        { groupId: "size", groupName: "尺寸", optionId: "large", optionName: "大份", unitPrice: 35, quantity: 1 },
        { groupId: "ice", groupName: "冰塊", optionId: "less", optionName: "少冰", unitPrice: 0, quantity: 1 },
        { groupId: "extra", groupName: "加料", optionId: "cheese", optionName: "加起司", unitPrice: 20, quantity: 2 },
        { groupId: "extra", groupName: "加料", optionId: "meat", optionName: "加肉片", unitPrice: 50, quantity: 1 },
        { groupId: "extra", groupName: "加料", optionId: "egg", optionName: "加蛋", unitPrice: 15, quantity: 1 },
      ],
    };
    expect(calculateModifierUnitPrice(combo.unitPrice, combo.choices)).toBe(400);
    expect(lineUnitTotal(combo)).toBe(400);
    expect(lineTotal(combo)).toBe(1200);
    expect(cartTotal([combo])).toBe(1200);
  });

  it("時價商品以輸入本體價格為基礎，免費選項不加價且多份加料照份數計算", () => {
    const choices: CartLine["choices"] = [
      { groupId: "sugar", groupName: "甜度", optionId: "none", optionName: "無糖", unitPrice: 0, quantity: 1 },
      { groupId: "extra", groupName: "加料", optionId: "syrup", optionName: "加糖漿", unitPrice: 22, quantity: 2 },
      { groupId: "extra", groupName: "加料", optionId: "pudding", optionName: "加布丁", unitPrice: 15, quantity: 1 },
    ];
    expect(calculateModifierUnitPrice(187, choices)).toBe(246);
    expect(lineTotal({ ...line, unitPrice: 187, quantity: 2, choices })).toBe(492);
  });

  it("贈送時只折抵商品本體，多組加料仍依選取份數計價", () => {
    const giftedLine: CartLine = {
      id: "gifted-combo",
      productId: "hotpot-1",
      name: "[贈]梅花豬鍋",
      unitPrice: 0,
      baseUnitPrice: 260,
      gifted: true,
      quantity: 2,
      choices: [
        { groupId: "extra", groupName: "加料", optionId: "cheese", optionName: "加起司", unitPrice: 20, quantity: 2 },
        { groupId: "extra", groupName: "加料", optionId: "egg", optionName: "加蛋", unitPrice: 15, quantity: 1 },
      ],
    };
    expect(calculateModifierUnitPrice(260, giftedLine.choices, true)).toBe(55);
    expect(lineUnitTotal(giftedLine)).toBe(55);
    expect(lineTotal(giftedLine)).toBe(110);
    expect(cartTotal([giftedLine])).toBe(110);
  });

  it("編輯購物車多份品項時，即時計價函式回傳單件價格而非整列小計", () => {
    const existingLine: CartLine = { ...line, quantity: 4 };
    expect(calculateModifierUnitPrice(existingLine.unitPrice, existingLine.choices)).toBe(315);
    expect(lineTotal(existingLine)).toBe(1260);
  });

  it("以同一購物車多筆明細加總應收", () => {
    expect(cartTotal([line, { ...line, id: "line-2", quantity: 1, choices: [] }])).toBe(890);
  });

  it("空購物車的應收為零", () => {
    expect(cartTotal([])).toBe(0);
  });
});

describe("POS 掛單資料", () => {
  it("舊資料缺少掛單時預設為空清單", () => {
    const legacyState = structuredClone(seedState);
    delete legacyState.heldOrders;
    expect(normalizePosState(legacyState).heldOrders).toEqual([]);
  });

  it("保留電話掛單電話號碼、備註與完整客製品項", () => {
    const heldOrder: HeldOrder = {
      id: "held-phone-1",
      heldAt: "2026-12-05T00:00:00.000Z",
      mode: "電話",
      phoneNumber: "0912345678",
      note: "少辣",
      lines: [line],
    };
    const state = { ...structuredClone(seedState), heldOrders: [heldOrder] };
    expect(normalizePosState(state).heldOrders).toEqual([heldOrder]);
  });
});

describe("POS 點餐顯示偏好", () => {
  it("舊本機資料缺少偏好時預設顯示圖片及中字級", () => {
    const legacyState = structuredClone(seedState);
    delete legacyState.productDisplay;
    expect(normalizePosState(legacyState).productDisplay).toEqual({ showImages: true, fontSize: "medium" });
  });

  it("保留隱藏圖片與大字級設定", () => {
    const state = { ...structuredClone(seedState), productDisplay: { showImages: false, fontSize: "large" as const } };
    expect(normalizePosState(state).productDisplay).toEqual({ showImages: false, fontSize: "large" });
  });

  it("保留新增的特大與超大商品卡字級", () => {
    for (const fontSize of ["extraLarge", "xxLarge"] as const) {
      const state = { ...structuredClone(seedState), productDisplay: { showImages: true, fontSize } };
      expect(normalizePosState(state).productDisplay).toEqual({ showImages: true, fontSize });
    }
  });

  it("無效字級會回復中字級預設", () => {
    const state = { ...structuredClone(seedState), productDisplay: { showImages: false, fontSize: "huge" as "medium" } };
    expect(normalizePosState(state).productDisplay).toEqual({ showImages: false, fontSize: "medium" });
  });
});

describe("POS 全畫面密度偏好", () => {
  it("舊本機資料缺少密度時使用標準設定", () => {
    const legacyState = structuredClone(seedState);
    delete legacyState.screenDisplay;
    expect(normalizePosState(legacyState).screenDisplay).toEqual({ density: "standard", orientation: "landscape", cashierFontSize: "medium" });
  });

  it("保存較精簡與較寬鬆設定", () => {
    for (const density of ["compact", "comfortable"] as const) {
      const state = { ...structuredClone(seedState), screenDisplay: { density, orientation: "landscape" as const, cashierFontSize: "medium" as const } };
      expect(normalizePosState(state).screenDisplay).toEqual({ density, orientation: "landscape", cashierFontSize: "medium" });
    }
  });

  it("保留五級收銀字級並將無效值預設為中字級", () => {
    const state = { ...structuredClone(seedState), screenDisplay: { density: "standard" as const, orientation: "portrait" as const, cashierFontSize: "xxLarge" as const } };
    expect(normalizePosState(state).screenDisplay?.cashierFontSize).toBe("xxLarge");
    const invalid = { ...state, screenDisplay: { ...state.screenDisplay, cashierFontSize: "huge" as "medium" } };
    expect(normalizePosState(invalid).screenDisplay?.cashierFontSize).toBe("medium");
  });

  it("無效密度回復標準設定", () => {
    const state = { ...structuredClone(seedState), screenDisplay: { density: "huge" as "standard", orientation: "landscape" as const, cashierFontSize: "medium" as const } };
    expect(normalizePosState(state).screenDisplay).toEqual({ density: "standard", orientation: "landscape", cashierFontSize: "medium" });
  });

  it("保存選擇的直向並將未知方向正規化為橫向", () => {
    const portraitState = { ...structuredClone(seedState), screenDisplay: { density: "standard" as const, orientation: "portrait" as const, cashierFontSize: "xxLarge" as const } };
    expect(normalizePosState(portraitState).screenDisplay).toEqual({ density: "standard", orientation: "portrait", cashierFontSize: "xxLarge" });
    const invalidState = { ...structuredClone(seedState), screenDisplay: { density: "standard" as const, orientation: "diagonal" as "landscape", cashierFontSize: "medium" as const } };
    expect(normalizePosState(invalidState).screenDisplay?.orientation).toBe("landscape");
  });
});

describe("POS 牌號起始號設定", () => {
  it("舊資料預設從 001 開始，並以各模式既有訂單數推算下一號", () => {
    const legacy = structuredClone(seedState);
    delete legacy.pickupNumberStart;
    delete legacy.pickupNumberNext;
    legacy.orders.push(
      { id: "t1", number: "T001", createdAt: new Date().toISOString(), mode: "外帶", lines: [], subtotal: 0, payments: [], received: 0, change: 0, note: "" },
      { id: "t2", number: "T002", createdAt: new Date().toISOString(), mode: "外帶", lines: [], subtotal: 0, payments: [], received: 0, change: 0, note: "" },
      { id: "d1", number: "D001", createdAt: new Date().toISOString(), mode: "內用", lines: [], subtotal: 0, payments: [], received: 0, change: 0, note: "" },
    );
    const normalized = normalizePosState(legacy);
    expect(normalized.pickupNumberStart).toBe(1);
    expect(normalized.pickupNumberNext).toEqual({ "內用": 2, "外帶": 3, "電話": 1 });
  });

  it("保留設定值，並將無效設定正規化為預設值", () => {
    const configured = { ...structuredClone(seedState), pickupNumberStart: 88, pickupNumberNext: { "內用": 88, "外帶": 91, "電話": 88 } };
    expect(normalizePosState(configured).pickupNumberStart).toBe(88);
    expect(normalizePosState(configured).pickupNumberNext).toEqual({ "內用": 88, "外帶": 91, "電話": 88 });
    const invalid = { ...configured, pickupNumberStart: 0, pickupNumberNext: { "內用": -1, "外帶": 2.5, "電話": 0 } };
    expect(normalizePosState(invalid).pickupNumberStart).toBe(1);
    expect(normalizePosState(invalid).pickupNumberNext).toEqual({ "內用": 1, "外帶": 1, "電話": 1 });
  });
});

describe("收據自動列印偏好", () => {
  it("舊本機狀態預設開啟，並保留店家關閉設定", () => {
    const legacy = structuredClone(seedState);
    delete legacy.autoPrintReceipt;
    expect(normalizePosState(legacy).autoPrintReceipt).toBe(true);
    expect(normalizePosState({ ...legacy, autoPrintReceipt: false }).autoPrintReceipt).toBe(false);
  });
});

describe("舊版打印狀態移除與電子發票遷移", () => {
  it("移除舊設備與錢箱操作清單、保留開箱計數，並遷移電子發票偏好", () => {
    const legacy = {
      ...structuredClone(seedState),
      printerSettings: {
        invoice: { integrationMode: "service-center", providerName: "舊服務商", environment: "production" },
      },
      cashDrawerCommandCount: 4,
      cashDrawerOperations: [{ id: "legacy-drawer" }],
    } as unknown as PosState;
    delete legacy.einvoiceSettings;
    (legacy.products[0] as typeof legacy.products[number] & { printLabel?: boolean }).printLabel = true;

    const normalized = normalizePosState(legacy);
    expect(normalized.einvoiceSettings).toEqual({ integrationMode: "none", providerName: "", environment: "production", donationCodes: [], invoiceRangeEndNumber: "", invoiceLowWatermark: 50 });
    expect(normalizePosState({ ...legacy, printerSettings: { invoice: { integrationMode: "service-center", providerName: "ECPay 綠界", environment: "test" } } } as unknown as PosState).einvoiceSettings?.integrationMode).toBe("ecpay");
    expect(normalizePosState({ ...legacy, printerSettings: { invoice: { integrationMode: "turnkey", providerName: "AMEGO 光貿", environment: "test" } } } as unknown as PosState).einvoiceSettings?.integrationMode).toBe("amego");
    expect(normalized).not.toHaveProperty("printerSettings");
    expect(normalized.cashDrawerCommandCount).toBe(4);
    expect(normalized).not.toHaveProperty("cashDrawerOperations");
    expect(normalized.products[0]?.printLabel).toBe(true);
  });

  it("非法舊開箱計數正規化為零", () => {
    const legacy = { ...structuredClone(seedState), cashDrawerCommandCount: -1 };
    expect(normalizePosState(legacy).cashDrawerCommandCount).toBe(0);
  });

  it("缺少電子發票偏好時使用未設定預設", () => {
    expect(normalizePosState(structuredClone(seedState)).einvoiceSettings).toEqual({
      integrationMode: "none", providerName: "", environment: "test", donationCodes: [], invoiceRangeEndNumber: "", invoiceLowWatermark: 50,
    });
  });
});

describe("出單機版型設定正規化", () => {
  it("保留 ESC/POS 行距 24–60 dots，缺值與超界值預設 34，並忽略 TSPL 行距", () => {
    const state = {
      ...structuredClone(seedState),
      printerProfiles: [
        { id: "receipt", name: "收據機", mode: "escpos" as const, connection: "network" as const, lineSpacingDots: 26 },
        { id: "legacy", name: "舊收據機", mode: "escpos" as const, connection: "usb" as const },
        { id: "maximum", name: "最大行距收據機", mode: "escpos" as const, connection: "usb" as const, lineSpacingDots: 60 },
        { id: "invalid", name: "超界收據機", mode: "escpos" as const, connection: "usb" as const, lineSpacingDots: 61 },
        { id: "label", name: "標籤機", mode: "tspl" as const, connection: "usb" as const, lineSpacingDots: 30 },
      ],
    };
    const profiles = normalizePosState(state).printerProfiles ?? [];
    expect(profiles[0]).toHaveProperty("lineSpacingDots", 26);
    expect(profiles[1]).toHaveProperty("lineSpacingDots", 34);
    expect(profiles[2]).toHaveProperty("lineSpacingDots", 60);
    expect(profiles[3]).toHaveProperty("lineSpacingDots", 34);
    expect(profiles[4]).not.toHaveProperty("lineSpacingDots");
  });

  it("舊出單機各列預設可印，並保留店家關閉的單一列", () => {
    const legacy = { ...structuredClone(seedState), printerProfiles: [
      { id: "receipt", name: "收據機", mode: "escpos" as const, connection: "network" as const },
    ] };
    const defaults = createDefaultPrinterLineVisibility();
    expect(normalizePosState(legacy).printerProfiles?.[0]?.lineVisibility).toEqual(defaults);
    expect(normalizePosState(legacy).printerProfiles?.[0]?.lineFontWeights).toEqual(createDefaultPrinterLineFontWeights());

    const custom = normalizePosState(legacy);
    const customProfile = custom.printerProfiles?.[0];
    if (!customProfile) throw new Error("expected a normalized printer profile");
    customProfile.lineVisibility = {
      ...defaults,
      receipt: { ...defaults.receipt, choices: false },
    };
    const normalizedCustom = normalizePosState({ ...custom, printerProfiles: [customProfile] });
    expect(normalizedCustom.printerProfiles?.[0]?.lineVisibility?.receipt.choices).toBe(false);
    expect(normalizedCustom.printerProfiles?.[0]?.lineVisibility?.receipt.items).toBe(true);
  });

  it("舊出單機預設為 35×25 mm，並限制偏移與 ESC/POS 邊距", () => {
    const state = { ...structuredClone(seedState), printerProfiles: [
      { id: "label", name: "標籤機", mode: "tspl" as const, connection: "usb" as const, labelWidthMm: 40, labelHeightMm: 30, labelXOffsetMm: 99, labelYOffsetMm: -9 },
      { id: "receipt", name: "收據機", mode: "escpos" as const, connection: "network" as const, receiptTitleWeight: "regular" as const, receiptLeftMarginSpaces: 20, receiptTopFeedLines: -2 },
      { id: "old-label", name: "舊標籤機", mode: "tspl" as const, connection: "usb" as const },
    ] };
    const profiles = normalizePosState(state).printerProfiles ?? [];
    expect(profiles[0]).toMatchObject({ labelWidthMm: 40, labelHeightMm: 30, labelXOffsetMm: 0, labelYOffsetMm: 0 });
    expect(profiles[1]).toMatchObject({ receiptTitleWeight: "regular", receiptItemWeight: "bold", receiptLeftMarginSpaces: 6, receiptTopFeedLines: 0 });
    expect(profiles[2]).toMatchObject({ labelWidthMm: 35, labelHeightMm: 25, labelGapMm: 2, labelPickupScale: "1x2" });
    expect(profiles[1]?.lineFontWeights).toMatchObject({
      receipt: { storeName: "regular", items: "bold" },
      kitchen: { printerName: "regular", items: "bold" },
    });
  });

  it("保留每列粗體／細體設定，並將無效值回復為既有預設", () => {
    const legacyWeights = createDefaultPrinterLineFontWeights("regular", "regular");
    legacyWeights.receipt.time = "bold";
    legacyWeights.kitchen.choices = "bold";
    const normalized = normalizePosState({
      ...structuredClone(seedState),
      printerProfiles: [{
        id: "weight-test", name: "字重測試機", mode: "escpos" as const, connection: "network" as const,
        receiptTitleWeight: "regular" as const, receiptItemWeight: "regular" as const, lineFontWeights: legacyWeights,
      }],
    });
    expect(normalized.printerProfiles?.[0]?.lineFontWeights).toEqual(legacyWeights);

    const invalid = normalizePosState({
      ...structuredClone(seedState),
      printerProfiles: [{
        id: "invalid-weight", name: "字重錯誤機", mode: "escpos" as const, connection: "usb" as const,
        lineFontWeights: { ...legacyWeights, receipt: { ...legacyWeights.receipt, time: "heavy" } } as unknown as typeof legacyWeights,
      }],
    });
    expect(invalid.printerProfiles?.[0]?.lineFontWeights?.receipt.time).toBe("regular");
  });
});


describe("整單備註狀態正規化", () => {
  it("舊狀態預設開啟結帳前視窗，並清理備註群組欄位", () => {
    const normalized = normalizePosState({
      ...structuredClone(seedState),
      orderNoteGroups: [{
        id: "  service  ", name: " 出餐備註 ", multi: true, maxSelect: 2,
        options: [{ id: "early", name: " 先上 " }, { id: "invalid", name: "   " }],
      }],
    });
    expect(normalized.checkoutOrderNotesEnabled).toBe(true);
    expect(normalized.orderNoteGroups).toEqual([{
      id: "service", name: "出餐備註", multi: true, maxSelect: 2,
      options: [{ id: "early", name: "先上" }],
    }]);
  });

  it("保留店家明確關閉結帳前視窗的設定", () => {
    expect(normalizePosState({ ...structuredClone(seedState), checkoutOrderNotesEnabled: false }).checkoutOrderNotesEnabled).toBe(false);
  });

  it("保留非負整數選項價格，並將舊值、零值與無效值按免費處理", () => {
    const normalized = normalizePosState({
      ...structuredClone(seedState),
      orderNoteGroups: [{
        id: "price-test", name: "加料", multi: true,
        options: [
          { id: "paid", name: "加起司", price: 25 },
          { id: "zero", name: "不加價", price: 0 },
          { id: "negative", name: "負數", price: -1 },
          { id: "fraction", name: "小數", price: 1.5 },
          { id: "legacy", name: "舊資料" },
        ],
      }],
    });
    const options = normalized.orderNoteGroups?.[0]?.options ?? [];
    expect(options[0]).toEqual({ id: "paid", name: "加起司", price: 25 });
    expect(options.slice(1).map((option) => option.price ?? 0)).toEqual([0, 0, 0, 0]);
  });
});

describe("外送智慧字尾設定正規化", () => {
  it("舊狀態預設啟用套餐拆解並建立六類通用分類", () => {
    const normalized = normalizePosState({ ...structuredClone(seedState), deliverySmartRouting: undefined });
    expect(normalized.deliverySmartRouting?.autoSplitBundles).toBe(true);
    expect(normalized.deliverySmartRouting?.rules.map((rule) => rule.name)).toEqual(["湯／鍋", "飯／主食", "麵", "炸物／點心", "飲品", "小菜／青菜"]);
  });

  it("保留明確關閉的套餐拆解及分類印表機綁定，並清理重複ID", () => {
    const defaults = createDefaultDeliverySmartRoutingSettings();
    const first = defaults.rules[0]!;
    const normalized = normalizePosState({ ...structuredClone(seedState), deliverySmartRouting: {
      autoSplitBundles: false,
      rules: [{ ...first, kitchenPrinterIds: ["k1", "k1"], labelPrinterIds: ["l1"], printLabel: true, excludeSuffixes: ["湯"] }],
    } });
    expect(normalized.deliverySmartRouting).toMatchObject({
      autoSplitBundles: false,
      rules: [{ id: first.id, kitchenPrinterIds: ["k1"], labelPrinterIds: ["l1"], printLabel: true, excludeSuffixes: ["湯"] }],
    });
  });
});
