import type { PrinterDevice } from "./types";

export async function sendRawPrinterBytes(_device: PrinterDevice, _bytes: Uint8Array): Promise<number> {
  throw new Error("Web Preview 不支援 USB／Bluetooth Classic／TCP Raw 實體列印；未送出資料。");
}
