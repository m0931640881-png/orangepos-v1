import { describe, expect, it } from "vitest";
import {
  DEFAULT_NETWORK_PRINTER_PORT,
  isValidIpv4Address,
  isValidPrinterPort,
  PRINTER_MODEL_PRESETS,
  validateNetworkPrinterAddress,
} from "../lib/pos/printer-catalog";
import { removePrinterDevice } from "../lib/pos/printer-settings";
import { createDefaultPrinterSettings, normalizePrinterSettings } from "../lib/pos/types";

describe("印表機型號選項", () => {
  it("提供手動標記 ESC/POS、使用者設備及手動型號入口", () => {
    expect(PRINTER_MODEL_PRESETS.some((preset) => preset.id === "manual-escpos" && preset.protocol === "escpos")).toBe(true);
    expect(PRINTER_MODEL_PRESETS.find((preset) => preset.id === "manual-escpos")?.label).toContain("需自行核對");
    expect(PRINTER_MODEL_PRESETS.some((preset) => preset.id === "epson-tm-m30")).toBe(true);
    expect(PRINTER_MODEL_PRESETS.some((preset) => preset.id === "ck-710")).toBe(true);
    expect(PRINTER_MODEL_PRESETS.some((preset) => preset.id === "gprinter-custom" && preset.model === "")).toBe(true);
    expect(PRINTER_MODEL_PRESETS.some((preset) => preset.id === "xprinter-custom" && preset.model === "")).toBe(true);
    expect(new Set(PRINTER_MODEL_PRESETS.map((preset) => preset.id)).size).toBe(PRINTER_MODEL_PRESETS.length);
  });
});

describe("網口印表機 IPv4 與 TCP 埠驗證", () => {
  it("預設使用常見 RAW 埠 9100", () => {
    expect(DEFAULT_NETWORK_PRINTER_PORT).toBe(9100);
  });

  it("接受四段且各段介於 0 到 255 的 IPv4 位址", () => {
    expect(isValidIpv4Address("192.168.1.50")).toBe(true);
    expect(isValidIpv4Address("10.0.0.3")).toBe(true);
    expect(isValidIpv4Address("192.168.1")).toBe(false);
    expect(isValidIpv4Address("192.168.1.256")).toBe(false);
    expect(isValidIpv4Address("192.168.001.50")).toBe(false);
    expect(isValidIpv4Address("printer.local")).toBe(false);
    expect(isValidIpv4Address("192.168..50")).toBe(false);
  });

  it("接受 1 到 65535 的整數埠，拒絕小數或超界值", () => {
    expect(isValidPrinterPort(9100)).toBe(true);
    expect(isValidPrinterPort(1)).toBe(true);
    expect(isValidPrinterPort(65535)).toBe(true);
    expect(isValidPrinterPort(0)).toBe(false);
    expect(isValidPrinterPort(65536)).toBe(false);
    expect(isValidPrinterPort(9100.5)).toBe(false);
    expect(isValidPrinterPort(null)).toBe(false);
  });

  it("回報錯誤 IPv4 或 TCP 埠，正確組合則沒有錯誤", () => {
    expect(validateNetworkPrinterAddress("192.168.1.50", 9100)).toBeNull();
    expect(validateNetworkPrinterAddress("192.168.1.256", 9100)).toContain("IPv4");
    expect(validateNetworkPrinterAddress("192.168.1.50", 70000)).toContain("TCP 埠");
  });
});

describe("RS-232 串口印表機設定", () => {
  it("選擇串口時保留空白參數，不替未知設備猜測鮑率或 8N1", () => {
    const settings = createDefaultPrinterSettings();
    settings.devices[0].connection = "serial";
    const normalized = normalizePrinterSettings(settings);
    expect(normalized.devices[0].serialSettings).toEqual({ portName: "", baudRate: "", dataBits: "", parity: "", stopBits: "", flowControl: "" });
  });

  it("保存已輸入的串口欄位", () => {
    const settings = createDefaultPrinterSettings();
    settings.devices[0].connection = "serial";
    settings.devices[0].serialSettings = { portName: "COM3", baudRate: "19200", dataBits: "8", parity: "even", stopBits: "1", flowControl: "RTS/CTS" };
    const normalized = normalizePrinterSettings(settings);
    expect(normalized.devices[0].connection).toBe("serial");
    expect(normalized.devices[0].serialSettings).toEqual(settings.devices[0].serialSettings);
  });
});

describe("刪除本機打印機", () => {
  it("解除小票與標籤指派、移除該機廚房路由，不改派其他設備", () => {
    const settings = createDefaultPrinterSettings();
    settings.label.deviceId = "printer-tm-m30";
    settings.kitchen.routes.push({ id: "kitchen-ck", deviceId: "printer-ck710", categoryIds: ["food"], productIds: [] });

    const result = removePrinterDevice(settings, "printer-tm-m30");
    expect(result.devices.map((device) => device.id)).toEqual(["printer-ck710"]);
    expect(result.receipt.deviceId).toBeNull();
    expect(result.label.deviceId).toBeNull();
    expect(result.kitchen.routes.map((route) => route.id)).toEqual(["kitchen-ck"]);
    expect(normalizePrinterSettings(result).receipt.deviceId).toBeNull();
  });

  it("允許刪除最後一台打印機，正規化後仍維持空設備清單", () => {
    const settings = createDefaultPrinterSettings();
    const withoutReceipt = removePrinterDevice(settings, "printer-tm-m30");
    const empty = removePrinterDevice(withoutReceipt, "printer-ck710");
    const normalized = normalizePrinterSettings(empty);
    expect(normalized.devices).toEqual([]);
    expect(normalized.receipt.deviceId).toBeNull();
    expect(normalized.kitchen.routes).toEqual([]);
  });
});
