import { describe, expect, it } from "vitest";
import type { PrinterBatchJob } from "../lib/pos/types";
import { toNativePrinterBatchJobs } from "../modules/orangepos-printer/src/bridge-payload";

const exactPrinterBytes = Uint8Array.from([0x1b, 0x40, 0xd5, 0x5c, 0x78, 0x20, 0x31]);

const job = (
  connection: PrinterBatchJob["profile"]["connection"],
  connectionFields: Record<string, unknown>,
) =>
  ({
    id: `job-${connection}`,
    payload: "ESC/POS payload",
    payloadBytes: exactPrinterBytes,
    profile: {
      id: "printer-1",
      name: "Test printer",
      mode: "escpos",
      connection,
      host: undefined,
      port: undefined,
      bluetoothAddress: undefined,
      usbDeviceId: undefined,
      paperWidth: undefined,
      ...connectionFields,
    },
  }) as unknown as Parameters<typeof toNativePrinterBatchJobs>[0][number];

const expectNoUndefined = (value: unknown): void => {
  if (Array.isArray(value)) {
    value.forEach(expectNoUndefined);
    return;
  }
  if (value && typeof value === "object") {
    for (const nested of Object.values(value)) {
      expect(nested).not.toBeUndefined();
      expectNoUndefined(nested);
    }
  }
};

const decodeBase64 = (value: string) =>
  Uint8Array.from(globalThis.atob(value), (character) => character.charCodeAt(0));

describe("原生列印橋接 payload", () => {
  it("只傳網路印表機必要欄位，並原樣傳遞完整 Big5／ESC/POS bytes", () => {
    const [nativeJob] = toNativePrinterBatchJobs([
      job("network", { host: "10.150.113.54", port: 9100 }),
    ]);

    expect(nativeJob).toEqual({
      id: "job-network",
      payloadBase64: expect.any(String),
      profile: {
        connection: "network",
        mode: "escpos",
        host: "10.150.113.54",
        port: 9100,
      },
    });
    expect(Array.from(decodeBase64(nativeJob.payloadBase64!))).toEqual(Array.from(exactPrinterBytes));
    expect(nativeJob).not.toHaveProperty("payload");
    expectNoUndefined(nativeJob);
  });

  it("只傳藍牙或 USB 端點欄位，不將整份 profile 送進 Kotlin", () => {
    const [bluetooth, usb] = toNativePrinterBatchJobs([
      job("bluetooth-spp", { bluetoothAddress: "AA:BB:CC:DD:EE:FF" }),
      job("usb", { usbDeviceId: "7" }),
    ]);

    expect(bluetooth.profile).toEqual({
      connection: "bluetooth-spp",
      mode: "escpos",
      bluetoothAddress: "AA:BB:CC:DD:EE:FF",
    });
    expect(usb.profile).toEqual({
      connection: "usb",
      mode: "escpos",
      usbDeviceId: "7",
    });
    expect(Array.from(decodeBase64(bluetooth.payloadBase64!))).toEqual(Array.from(exactPrinterBytes));
    expectNoUndefined([bluetooth, usb]);
  });

  it("點陣模式保留 Unicode 文字供 Android 原生點陣化，不重複送 Base64 bytes", () => {
    const [rasterJob] = toNativePrinterBatchJobs([
      job("network", { host: "10.150.113.54", fontMode: "raster" }),
    ]);

    expect(rasterJob.payload).toBe("ESC/POS payload");
    expect(rasterJob).not.toHaveProperty("payloadBase64");
    expect(rasterJob.profile.fontMode).toBe("raster");
    expectNoUndefined(rasterJob);
  });
});
