import { describe, expect, it } from "vitest";
import type { PrinterBatchJob } from "../lib/pos/types";
import { toNativePrinterBatchJobs } from "../modules/orangepos-printer/src/bridge-payload";

const job = (
  connection: PrinterBatchJob["profile"]["connection"],
  connectionFields: Record<string, unknown>,
) =>
  ({
    id: `job-${connection}`,
    payload: "ESC/POS payload",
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

describe("原生列印橋接 payload", () => {
  it("只傳網路印表機必要欄位，移除設定物件中的 undefined 欄位", () => {
    const [nativeJob] = toNativePrinterBatchJobs([
      job("network", { host: "10.150.113.54", port: 9100 }),
    ]);

    expect(nativeJob).toEqual({
      id: "job-network",
      payload: "ESC/POS payload",
      profile: {
        connection: "network",
        mode: "escpos",
        host: "10.150.113.54",
        port: 9100,
      },
    });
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
    expectNoUndefined([bluetooth, usb]);
  });
});
