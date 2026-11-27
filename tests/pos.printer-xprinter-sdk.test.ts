import { describe, expect, it } from "vitest";
import type { PrinterDevice } from "../lib/pos/types";
import { getXprinterSdkConnection, isXprinterOfficialSdkBrand, shouldUseXprinterOfficialSdk } from "../lib/pos/printer-xprinter-sdk-routing";

const device = (patch: Partial<PrinterDevice> = {}): PrinterDevice => ({
  id: "xp-200b",
  name: "XP-200B",
  brand: "芯烨／Xprinter",
  model: "XP-200B",
  paperWidth: "58",
  connection: "usb",
  protocol: "unknown",
  address: "",
  port: null,
  ...patch,
});

describe("Xprinter official SDK transport routing", () => {
  it("recognizes Xprinter brand names but does not assume a Caysn device is Xprinter", () => {
    expect(isXprinterOfficialSdkBrand(device())).toBe(true);
    expect(isXprinterOfficialSdkBrand(device({ brand: "XPrinter" }))).toBe(true);
    expect(isXprinterOfficialSdkBrand(device({ brand: "芯燁" }))).toBe(true);
    expect(isXprinterOfficialSdkBrand(device({ brand: "Caysn Thermal Printer" }))).toBe(false);
  });

  it("routes only Android Xprinter devices and leaves BLE on the existing GATT transport", () => {
    expect(shouldUseXprinterOfficialSdk(device(), "android")).toBe(true);
    expect(shouldUseXprinterOfficialSdk(device(), "ios")).toBe(false);
    expect(shouldUseXprinterOfficialSdk(device({ brand: "Epson" }), "android")).toBe(false);
    expect(shouldUseXprinterOfficialSdk(device({ connection: "bluetooth-ble" }), "android")).toBe(false);
    expect(getXprinterSdkConnection(device({ connection: "bluetooth-ble" }))).toBeNull();
  });

  it("maps USB by Android path and falls back to the SDK VID,PID connection form", () => {
    expect(getXprinterSdkConnection(device({ usbDeviceName: "/dev/bus/usb/001/004" }))).toEqual({
      connectionType: "usb", address: "/dev/bus/usb/001/004", port: 9100, baudRate: "",
    });
    expect(getXprinterSdkConnection(device({ usbVendorId: 1234, usbProductId: 5678 }))).toEqual({
      connectionType: "usb", address: "1234,5678", port: 9100, baudRate: "",
    });
    expect(() => getXprinterSdkConnection(device())).toThrow("重新搜尋並選取");
  });

  it("uses the configured network port or the SDK's documented 9100 default", () => {
    expect(getXprinterSdkConnection(device({ connection: "network", address: "192.168.1.88", port: 9200 }))).toEqual({
      connectionType: "network", address: "192.168.1.88", port: 9200, baudRate: "",
    });
    expect(getXprinterSdkConnection(device({ connection: "network", address: "192.168.1.88" }))).toEqual({
      connectionType: "network", address: "192.168.1.88", port: 9100, baudRate: "",
    });
  });

  it("passes a paired Bluetooth MAC and serial path/baud rate to the SDK", () => {
    expect(getXprinterSdkConnection(device({ connection: "bluetooth", address: "00:11:22:33:44:55" }))).toEqual({
      connectionType: "bluetooth", address: "00:11:22:33:44:55", port: 0, baudRate: "",
    });
    expect(getXprinterSdkConnection(device({
      connection: "serial",
      serialSettings: { portName: "/dev/ttyS4", baudRate: "38400", dataBits: "8", parity: "None", stopBits: "1", flowControl: "None" },
    }))).toEqual({
      connectionType: "serial", address: "/dev/ttyS4", port: 0, baudRate: "38400",
    });
    expect(() => getXprinterSdkConnection(device({ connection: "serial" }))).toThrow("串口名稱與有效波特率");
  });
});
