import { describe, expect, it } from "vitest";
import { toNativePrinterBatchJobs, type FormattedPrinterBatchJob } from "../modules/orangepos-printer/src/bridge-payload";

describe("native printer raster bridge payload", () => {
  it("passes formatter text when Kotlin will rasterize a non-TSPL profile", () => {
    const job = {
      id: "kitchen-1", payload: "@珍珠奶茶", payloadBytes: new TextEncoder().encode("@珍珠奶茶"),
      profile: { connection: "usb", mode: "escpos", fontMode: "raster", paperWidth: 80 },
    } as unknown as FormattedPrinterBatchJob;
    const [native] = toNativePrinterBatchJobs([job]);
    expect(native.payload).toBe(job.payload);
    expect(native.payloadBase64).toBeUndefined();
  });

  it("keeps TSPL on the encoded-byte path even when an irrelevant raster flag exists", () => {
    const job = {
      id: "label-1", payload: "SIZE 40 mm,30 mm\r\nPRINT 1,1\r\n", payloadBytes: new TextEncoder().encode("SIZE 40 mm,30 mm\r\nPRINT 1,1\r\n"),
      profile: { connection: "usb", mode: "tspl", fontMode: "raster" },
    } as unknown as FormattedPrinterBatchJob;
    const [native] = toNativePrinterBatchJobs([job]);
    expect(native.payload).toBeUndefined();
    expect(native.payloadBase64).toBeTruthy();
  });
});
