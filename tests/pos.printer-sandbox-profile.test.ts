import { describe, expect, it } from "vitest";
import { createPrinterSandboxProfile } from "../lib/pos/printer-sandbox-profile";

describe("獨立 ESC/POS 沙盒 profile", () => {
  it("預覽字級只套用在樣張，不帶入任何實體出單機或轉派端點", () => {
    const profile = createPrinterSandboxProfile("1x2", "2x2");

    expect(profile).toMatchObject({
      id: "sandbox-preview",
      name: "沙盒預覽",
      enabled: false,
      mode: "escpos",
      paperWidth: 80,
      receiptTitleSize: "doubleHeight",
      receiptItemSize: "doubleWidthHeight",
      lineFontSizes: {
        receipt: { storeName: "doubleHeight", items: "doubleWidthHeight" },
        kitchen: { printerName: "doubleHeight", items: "doubleWidthHeight" },
      },
    });
    expect(profile.host).toBeUndefined();
    expect(profile.port).toBeUndefined();
    expect(profile.bluetoothAddress).toBeUndefined();
    expect(profile.usbDeviceId).toBeUndefined();
    expect(profile.temporaryDelegateToId).toBeUndefined();
  });
});
