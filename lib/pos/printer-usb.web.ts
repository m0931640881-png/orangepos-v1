import type { PrinterDevice } from "./types";
import type { DiscoveredUsbDevice } from "./printer-usb.native";

export async function discoverUsbPrinters(): Promise<DiscoveredUsbDevice[]> {
  throw new Error("Web Preview 無法存取平板 USB Host；請在加入 USB 原生模組的 Android App 中搜尋印表機。");
}

export async function requestUsbPrinterPermission(_deviceName: string): Promise<boolean> {
  throw new Error("Web Preview 無法要求 Android USB 裝置授權。");
}

export async function sendUsbPrinterBytes(_device: PrinterDevice, _bytes: Uint8Array): Promise<number> {
  throw new Error("Web Preview 不支援 USB 實體列印；未送出資料。");
}
