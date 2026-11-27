import { describe, expect, it } from "vitest";
import { cartTotal, lineTotal, normalizePosState } from "../lib/pos/types";
import type { CartLine } from "../lib/pos/types";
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

  it("無效字級會回復中字級預設", () => {
    const state = { ...structuredClone(seedState), productDisplay: { showImages: false, fontSize: "huge" as "medium" } };
    expect(normalizePosState(state).productDisplay).toEqual({ showImages: false, fontSize: "medium" });
  });
});

describe("POS 全畫面密度偏好", () => {
  it("舊本機資料缺少密度時使用標準設定", () => {
    const legacyState = structuredClone(seedState);
    delete legacyState.screenDisplay;
    expect(normalizePosState(legacyState).screenDisplay).toEqual({ density: "standard", orientation: "landscape" });
  });

  it("保存較精簡與較寬鬆設定", () => {
    for (const density of ["compact", "comfortable"] as const) {
      const state = { ...structuredClone(seedState), screenDisplay: { density, orientation: "landscape" as const } };
      expect(normalizePosState(state).screenDisplay).toEqual({ density, orientation: "landscape" });
    }
  });

  it("無效密度回復標準設定", () => {
    const state = { ...structuredClone(seedState), screenDisplay: { density: "huge" as "standard", orientation: "landscape" as const } };
    expect(normalizePosState(state).screenDisplay).toEqual({ density: "standard", orientation: "landscape" });
  });

  it("保存選擇的直向並將未知方向正規化為橫向", () => {
    const portraitState = { ...structuredClone(seedState), screenDisplay: { density: "standard" as const, orientation: "portrait" as const } };
    expect(normalizePosState(portraitState).screenDisplay).toEqual({ density: "standard", orientation: "portrait" });
    const invalidState = { ...structuredClone(seedState), screenDisplay: { density: "standard" as const, orientation: "diagonal" as "landscape" } };
    expect(normalizePosState(invalidState).screenDisplay?.orientation).toBe("landscape");
  });
});

describe("印表機紙張寬度本機設定", () => {
  const stateWithTwoPrinters = () => {
    const state = structuredClone(seedState);
    const firstDevice = state.printerSettings!.devices[0];
    state.printerSettings!.devices.push({ ...firstDevice, id: "printer-test-2", name: "測試印表機 2" });
    return state;
  };

  it("舊設備缺少紙寬欄位時預設為 80 毫米", () => {
    const state = stateWithTwoPrinters();
    for (const device of state.printerSettings!.devices) delete (device as Partial<typeof device>).paperWidth;
    expect(normalizePosState(state).printerSettings?.devices.map((device) => device.paperWidth)).toEqual(["80", "80"]);
  });

  it("保留 58 毫米與 80 毫米設備紙寬", () => {
    const state = stateWithTwoPrinters();
    state.printerSettings!.devices[0].paperWidth = "58";
    state.printerSettings!.devices[1].paperWidth = "80";
    expect(normalizePosState(state).printerSettings?.devices.map((device) => device.paperWidth)).toEqual(["58", "80"]);
  });

  it("保存 BLE 連線模式與列印服務／特徵值 UUID", () => {
    const state = structuredClone(seedState);
    const device = state.printerSettings!.devices[0];
    device.connection = "bluetooth-ble";
    device.address = "ble-printer-id";
    device.bleServiceUuid = "000018f0-0000-1000-8000-00805f9b34fb";
    device.bleCharacteristicUuid = "00002af1-0000-1000-8000-00805f9b34fb";
    const normalized = normalizePosState(state).printerSettings!.devices[0];
    expect(normalized).toMatchObject({
      connection: "bluetooth-ble",
      address: "ble-printer-id",
      bleServiceUuid: device.bleServiceUuid,
      bleCharacteristicUuid: device.bleCharacteristicUuid,
    });
  });
});
