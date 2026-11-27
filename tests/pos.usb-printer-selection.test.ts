import { describe, expect, it } from "vitest";
import { hasUsbPrinterSelectionChanged } from "../lib/pos/usb-printer-selection";

const candidate = {
  deviceName: "/dev/bus/usb/001/002",
  vendorId: 1046,
  productId: 20497,
  serialNumber: "serial-123",
};

const selected = {
  connection: "usb" as const,
  usbDeviceName: candidate.deviceName,
  usbVendorId: candidate.vendorId,
  usbProductId: candidate.productId,
  usbSerialNumber: candidate.serialNumber,
};

describe("USB 自動偵測設定去重", () => {
  it("輪詢再次找到相同設備時不要求保存設定", () => {
    expect(hasUsbPrinterSelectionChanged(selected, candidate)).toBe(false);
  });

  it("第一次選取或設備身分改變時要求更新設定", () => {
    expect(hasUsbPrinterSelectionChanged({ connection: "unset" }, candidate)).toBe(true);
    expect(hasUsbPrinterSelectionChanged(selected, { ...candidate, deviceName: "/dev/bus/usb/001/003" })).toBe(true);
    expect(hasUsbPrinterSelectionChanged(selected, { ...candidate, productId: 999 })).toBe(true);
  });
});
