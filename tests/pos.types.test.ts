import { describe, expect, it } from "vitest";
import { cartTotal, lineTotal, normalizePosState } from "../lib/pos/types";
import type { CartLine, PosState } from "../lib/pos/types";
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

  it("以同一購物車多筆明細加總應收", () => {
    expect(cartTotal([line, { ...line, id: "line-2", quantity: 1, choices: [] }])).toBe(890);
  });

  it("空購物車的應收為零", () => {
    expect(cartTotal([])).toBe(0);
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
    expect(normalized.einvoiceSettings).toEqual({ integrationMode: "service-center", providerName: "舊服務商", environment: "production", donationCodes: [] });
    expect(normalized).not.toHaveProperty("printerSettings");
    expect(normalized.cashDrawerCommandCount).toBe(4);
    expect(normalized).not.toHaveProperty("cashDrawerOperations");
    expect(normalized.products[0]).not.toHaveProperty("printLabel");
  });

  it("非法舊開箱計數正規化為零", () => {
    const legacy = { ...structuredClone(seedState), cashDrawerCommandCount: -1 };
    expect(normalizePosState(legacy).cashDrawerCommandCount).toBe(0);
  });

  it("缺少電子發票偏好時使用未設定預設", () => {
    expect(normalizePosState(structuredClone(seedState)).einvoiceSettings).toEqual({
      integrationMode: "none", providerName: "", environment: "test", donationCodes: [],
    });
  });
});

describe("出單機版型設定正規化", () => {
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
  });
});
