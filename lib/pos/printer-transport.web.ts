import type { PrinterDevice } from "./types";

export { sendRawPrinterBytes } from "./printer-transport-raw.web";

export async function sendEpsonEposXml(_device: PrinterDevice, _printDocument: string): Promise<string> {
  throw new Error("Web Preview 不支援向區域網路印表機送出實體列印資料；請在 Android 原生 App 中測試。");
}
