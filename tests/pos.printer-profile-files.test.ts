import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import {
  buildPrinterProfilesWorkbook,
  parsePrinterProfilesWorkbook,
} from "../lib/pos/printer-profile-xlsx";
import { createDefaultPrinterLineFontSizes, createDefaultPrinterLineFontWeights, createDefaultPrinterLineVisibility, normalizePosState, type Category, type PrinterProfile } from "../lib/pos/types";
import { seedState } from "../lib/pos/seed";

const categories: Category[] = [
  { id: "drink-local", name: "飲料", color: "#F15A24", sort: 1 },
  { id: "tea-local", name: "茶飲", color: "#F15A24", sort: 2 },
  { id: "hot-food-local", name: "熱食", color: "#F15A24", sort: 3 },
];
const counterFontWeights = createDefaultPrinterLineFontWeights("regular", "bold");
counterFontWeights.receipt.time = "bold";
counterFontWeights.kitchen.choices = "bold";
const profiles: PrinterProfile[] = [
  {
    id: "counter",
    name: "櫃檯總單機",
    enabled: true,
    printFullOrder: true,
    printHandoverReport: true,
    categoryIds: [],
    mode: "escpos",
    connection: "network",
    host: "192.168.1.22",
    port: 9100,
    paperWidth: 80,
    receiptTitleSize: "doubleWidthHeight",
    receiptItemSize: "doubleHeight",
    receiptTitleWeight: "regular",
    receiptItemWeight: "bold",
    receiptLeftMarginSpaces: 2,
    receiptTopFeedLines: 1,
    lineSpacingDots: 26,
    lineVisibility: {
      ...createDefaultPrinterLineVisibility(),
      receipt: { ...createDefaultPrinterLineVisibility().receipt, choices: false },
    },
    lineFontSizes: {
      ...createDefaultPrinterLineFontSizes(),
      receipt: { ...createDefaultPrinterLineFontSizes().receipt, choices: "doubleHeight", time: "doubleWidthHeight" },
    },
    lineFontWeights: counterFontWeights,
  },
  {
    id: "bar",
    name: "吧台貼紙機",
    enabled: true,
    printFullOrder: false,
    printHandoverReport: false,
    categoryIds: ["drink-source", "tea-source"],
    mode: "tspl",
    connection: "bluetooth-spp",
    bluetoothName: "Xprinter",
    bluetoothAddress: "00:11:22:33:44:55",
    labelWidthMm: 40,
    labelHeightMm: 30,
    labelGapMm: 2,
    labelXOffsetMm: -1,
    labelYOffsetMm: 2,
    labelStoreNameScale: "1x2",
    labelPickupScale: "2x2",
    labelProductScale: "1x2",
    labelChoicesScale: "1x",
    labelFooterScale: "1x2",
    lineVisibility: createDefaultPrinterLineVisibility(),
  },
  {
    id: "kitchen",
    name: "廚房 USB 機",
    enabled: false,
    printFullOrder: false,
    printHandoverReport: false,
    categoryIds: ["hot-food-source"],
    temporaryDelegateToId: "counter",
    mode: "escpos",
    connection: "usb",
    usbDeviceId: "usb-1",
    usbDeviceName: "USB Printer",
    paperWidth: 58,
    receiptTitleWeight: "bold",
    receiptItemWeight: "regular",
    lineVisibility: createDefaultPrinterLineVisibility(),
  },
];

function expectedFontSizes(profile: PrinterProfile) {
  const defaults = createDefaultPrinterLineFontSizes(profile.paperWidth === 58 ? 58 : 80);
  return profile.lineFontSizes ?? {
    ...defaults,
    receipt: { ...defaults.receipt, storeName: profile.receiptTitleSize ?? "doubleWidthHeight", items: profile.receiptItemSize ?? "standard" },
    kitchen: { ...defaults.kitchen, printerName: profile.receiptTitleSize ?? "doubleWidthHeight", items: profile.receiptItemSize ?? "standard" },
  };
}

function expectedFontWeights(profile: PrinterProfile) {
  return profile.lineFontWeights ?? createDefaultPrinterLineFontWeights(profile.receiptTitleWeight ?? "bold", profile.receiptItemWeight ?? "bold");
}

function writeWorkbook(workbook: XLSX.WorkBook): Uint8Array {
  const result = XLSX.write(workbook, { bookType: "xlsx", type: "array" });
  return result instanceof ArrayBuffer
    ? new Uint8Array(result)
    : new Uint8Array(result as Uint8Array);
}

describe("分店出單機 Excel 設定檔", () => {
  it("保存所有設備欄位，並以分類名稱映射至新分店分類 ID", () => {
    const bytes = buildPrinterProfilesWorkbook(profiles, [
      { id: "drink-source", name: "飲料", color: "#F15A24", sort: 1 },
      { id: "tea-source", name: "茶飲", color: "#F15A24", sort: 2 },
      { id: "hot-food-source", name: "熱食", color: "#F15A24", sort: 3 },
    ]);
    const restored = parsePrinterProfilesWorkbook(bytes, categories);
    expect(restored).toEqual([
      { ...profiles[0], lineFontSizes: expectedFontSizes(profiles[0]!), lineFontWeights: expectedFontWeights(profiles[0]!) },
      { ...profiles[1], categoryIds: ["drink-local", "tea-local"], lineFontSizes: expectedFontSizes(profiles[1]!), lineFontWeights: expectedFontWeights(profiles[1]!) },
      { ...profiles[2], categoryIds: ["hot-food-local"], lineFontSizes: expectedFontSizes(profiles[2]!), lineFontWeights: expectedFontWeights(profiles[2]!) },
    ]);
  });

  it("在缺少同名分類時拒絕匯入，避免導致分單無聲失效", () => {
    const bytes = buildPrinterProfilesWorkbook(profiles, [
      { id: "drink-source", name: "飲料", color: "#F15A24", sort: 1 },
      { id: "tea-source", name: "茶飲", color: "#F15A24", sort: 2 },
      { id: "hot-food-source", name: "熱食", color: "#F15A24", sort: 3 },
    ]);
    expect(() => parsePrinterProfilesWorkbook(bytes, [])).toThrow(
      "缺少設定檔中的分類名稱",
    );
  });

  it("保存字型粗細，並相容匯入 v1、v2 舊設定檔", () => {
    const workbook = XLSX.read(buildPrinterProfilesWorkbook(profiles), {
      type: "array",
    });
    const sheet = workbook.Sheets["出單機設定"]!;
    sheet["B2"] = { t: "n", v: 1 };
    for (let column = 19; column <= 31; column++) {
      const letters = XLSX.utils.encode_col(column - 1);
      for (let row = 5; row <= 8; row++) delete sheet[`${letters}${row}`];
    }
    sheet["!ref"] = "A1:R8";
    const legacy = parsePrinterProfilesWorkbook(writeWorkbook(workbook));
    expect(legacy).toHaveLength(3);
    expect(legacy[0]).not.toHaveProperty("receiptTitleSize");

    const v2Workbook = XLSX.read(buildPrinterProfilesWorkbook(profiles), {
      type: "array",
    });
    const v2Sheet = v2Workbook.Sheets["出單機設定"]!;
    v2Sheet["B2"] = { t: "n", v: 2 };
    for (let column = 30; column <= 31; column++) {
      const letters = XLSX.utils.encode_col(column - 1);
      for (let row = 5; row <= 8; row++) delete v2Sheet[`${letters}${row}`];
    }
    v2Sheet["!ref"] = "A1:AC8";
    const v2Profiles = parsePrinterProfilesWorkbook(writeWorkbook(v2Workbook));
    expect(v2Profiles).toHaveLength(3);
    expect(v2Profiles[0]).not.toHaveProperty("receiptTitleWeight");

    const restored = parsePrinterProfilesWorkbook(
      buildPrinterProfilesWorkbook(profiles, [
        { id: "drink-source", name: "飲料", color: "#F15A24", sort: 1 },
        { id: "tea-source", name: "茶飲", color: "#F15A24", sort: 2 },
        { id: "hot-food-source", name: "熱食", color: "#F15A24", sort: 3 },
      ]),
      categories,
    );
    expect(restored[0]).toMatchObject({
      receiptTitleSize: "doubleWidthHeight",
      receiptItemSize: "doubleHeight",
      receiptTitleWeight: "regular",
      receiptItemWeight: "bold",
      receiptLeftMarginSpaces: 2,
      receiptTopFeedLines: 1,
      lineSpacingDots: 26,
    });
    expect(restored[1]).toMatchObject({
      labelXOffsetMm: -1,
      labelYOffsetMm: 2,
      labelStoreNameScale: "1x2",
      labelPickupScale: "2x2",
      labelFooterScale: "1x2",
    });
    expect(restored[2]?.temporaryDelegateToId).toBe("counter");
  });

  it("v6 Excel 保存行距與逐行開關，舊 v5/v4 設定仍可匯入", () => {
    const bytes = buildPrinterProfilesWorkbook(profiles);
    const restored = parsePrinterProfilesWorkbook(bytes, categories);
    expect(restored[0]?.lineVisibility?.receipt.choices).toBe(false);
    expect(restored[0]?.lineVisibility?.kitchen.note).toBe(true);
    expect(restored[0]?.lineFontSizes?.receipt.choices).toBe("doubleHeight");
    expect(restored[0]?.lineFontSizes?.receipt.time).toBe("doubleWidthHeight");
    expect(restored[0]?.lineFontWeights?.receipt.time).toBe("bold");
    expect(restored[0]?.lineFontWeights?.kitchen.choices).toBe("bold");
    expect(restored[0]?.lineSpacingDots).toBe(26);

    const v5Workbook = XLSX.read(bytes, { type: "array" });
    const v5Sheet = v5Workbook.Sheets["出單機設定"]!;
    v5Sheet["B2"] = { t: "n", v: 5 };
    for (let row = 5; row <= 8; row++) delete v5Sheet[`AH${row}`];
    v5Sheet["!ref"] = "A1:AG8";
    const v5Profiles = parsePrinterProfilesWorkbook(writeWorkbook(v5Workbook), categories);
    expect(v5Profiles[0]?.lineVisibility?.receipt.choices).toBe(false);
    expect(v5Profiles[0]).not.toHaveProperty("lineSpacingDots");

    const workbook = XLSX.read(bytes, { type: "array" });
    const sheet = workbook.Sheets["出單機設定"]!;
    sheet["B2"] = { t: "n", v: 4 };
    for (let row = 5; row <= 8; row++) delete sheet[`AG${row}`];
    sheet["!ref"] = "A1:AF8";
    const legacy = parsePrinterProfilesWorkbook(writeWorkbook(workbook), categories);
    expect(legacy[0]).not.toHaveProperty("lineVisibility");
    const state = structuredClone(seedState);
    state.printerProfiles = legacy;
    expect(normalizePosState(state).printerProfiles?.[0]?.lineVisibility)
      .toEqual(createDefaultPrinterLineVisibility());
  });

  it("拒絕 Excel 中不在 24–60 點範圍內的 ESC/POS 行距", () => {
    const workbook = XLSX.read(buildPrinterProfilesWorkbook(profiles), { type: "array" });
    const sheet = workbook.Sheets["出單機設定"]!;
    sheet["AH6"] = { t: "n", v: 23 };
    expect(() => parsePrinterProfilesWorkbook(writeWorkbook(workbook), categories)).toThrow();
  });

  it("阻擋錯誤檔案與未支援格式版本", () => {
    expect(() =>
      parsePrinterProfilesWorkbook(new Uint8Array([1, 2, 3])),
    ).toThrow();
    const workbook = XLSX.read(buildPrinterProfilesWorkbook(profiles), {
      type: "array",
    });
    workbook.Sheets["出單機設定"]["B2"] = { t: "n", v: 99 };
    expect(() => parsePrinterProfilesWorkbook(writeWorkbook(workbook))).toThrow(
      "設定檔格式或版本不支援",
    );
  });
});
