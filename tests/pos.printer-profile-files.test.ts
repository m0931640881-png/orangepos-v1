import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { buildPrinterProfilesWorkbook, parsePrinterProfilesWorkbook } from "../lib/pos/printer-profile-xlsx";
import type { Category, PrinterProfile } from "../lib/pos/types";

const categories: Category[] = [
  { id: "drink-local", name: "飲料", color: "#F15A24", sort: 1 },
  { id: "tea-local", name: "茶飲", color: "#F15A24", sort: 2 },
  { id: "hot-food-local", name: "熱食", color: "#F15A24", sort: 3 },
];
const profiles: PrinterProfile[] = [
  { id: "counter", name: "櫃檯總單機", enabled: true, printFullOrder: true, categoryIds: [], mode: "escpos", connection: "network", host: "192.168.1.22", port: 9100, paperWidth: 80 },
  { id: "bar", name: "吧台貼紙機", enabled: true, printFullOrder: false, categoryIds: ["drink-source", "tea-source"], mode: "tspl", connection: "bluetooth-spp", bluetoothName: "Xprinter", bluetoothAddress: "00:11:22:33:44:55", labelWidthMm: 40, labelHeightMm: 30, labelGapMm: 2 },
  { id: "kitchen", name: "廚房 USB 機", enabled: false, printFullOrder: false, categoryIds: ["hot-food-source"], mode: "escpos", connection: "usb", usbDeviceId: "usb-1", usbDeviceName: "USB Printer", paperWidth: 58 },
];

function writeWorkbook(workbook: XLSX.WorkBook): Uint8Array {
  const result = XLSX.write(workbook, { bookType: "xlsx", type: "array" });
  return result instanceof ArrayBuffer ? new Uint8Array(result) : new Uint8Array(result as Uint8Array);
}

describe("分店出單機 Excel 設定檔", () => {
  it("保存所有設備欄位，並以分類名稱映射至新分店分類 ID", () => {
    const bytes = buildPrinterProfilesWorkbook(profiles, [
      { id: "drink-source", name: "飲料", color: "#F15A24", sort: 1 }, { id: "tea-source", name: "茶飲", color: "#F15A24", sort: 2 }, { id: "hot-food-source", name: "熱食", color: "#F15A24", sort: 3 },
    ]);
    const restored = parsePrinterProfilesWorkbook(bytes, categories);
    expect(restored).toEqual([
      profiles[0],
      { ...profiles[1], categoryIds: ["drink-local", "tea-local"] },
      { ...profiles[2], categoryIds: ["hot-food-local"] },
    ]);
  });

  it("在缺少同名分類時拒絕匯入，避免導致分單無聲失效", () => {
    const bytes = buildPrinterProfilesWorkbook(profiles, [
      { id: "drink-source", name: "飲料", color: "#F15A24", sort: 1 }, { id: "tea-source", name: "茶飲", color: "#F15A24", sort: 2 }, { id: "hot-food-source", name: "熱食", color: "#F15A24", sort: 3 },
    ]);
    expect(() => parsePrinterProfilesWorkbook(bytes, [])).toThrow("缺少設定檔中的分類名稱");
  });

  it("阻擋錯誤檔案與未支援格式版本", () => {
    expect(() => parsePrinterProfilesWorkbook(new Uint8Array([1, 2, 3]))).toThrow();
    const workbook = XLSX.read(buildPrinterProfilesWorkbook(profiles), { type: "array" });
    workbook.Sheets["出單機設定"]["B2"] = { t: "n", v: 99 };
    expect(() => parsePrinterProfilesWorkbook(writeWorkbook(workbook))).toThrow("設定檔格式或版本不支援");
  });
});
