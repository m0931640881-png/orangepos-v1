import type { PrinterDevice } from "./types";

export async function testPrinterNetworkConnection(_device: PrinterDevice): Promise<string> {
  throw new Error("目前只支援 Android 原生 TCP 連線測試；Web 預覽不會探測區網印表機。");
}
