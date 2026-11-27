import { describe, expect, it } from "vitest";
import { sendEpsonEposXml, sendRawPrinterBytes } from "../lib/pos/printer-transport.web";
import type { PrinterDevice } from "../lib/pos/types";

const device = {} as PrinterDevice;

describe("Web Preview printer transport", () => {
  it("exports raw transport and reports that physical raw printing is unavailable", async () => {
    expect(sendRawPrinterBytes).toBeTypeOf("function");
    await expect(sendRawPrinterBytes(device, new Uint8Array([27, 64]))).rejects.toThrow(
      "Web Preview 不支援 USB／Bluetooth Classic／TCP Raw 實體列印；未送出資料。",
    );
  });

  it("reports that ePOS physical printing is unavailable", async () => {
    await expect(sendEpsonEposXml(device, "<epos-print />")).rejects.toThrow(
      "Web Preview 不支援向區域網路印表機送出實體列印資料；請在 Android 原生 App 中測試。",
    );
  });
});
