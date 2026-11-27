import { Buffer } from "buffer";
import { requireOptionalNativeModule } from "expo-modules-core";
import { Platform } from "react-native";
import type { PrinterDevice } from "./types";
import type { XprinterSdkConnection } from "./printer-xprinter-sdk-routing";
import { prepareUsbPrinterForSdk } from "./printer-usb.native";

export type XprinterSdkNativeModule = {
  sendRaw(
    connectionType: XprinterSdkConnection["connectionType"],
    address: string,
    port: number,
    baudRate: string,
    base64Data: string,
  ): Promise<number>;
};

export async function sendXprinterSdkBytes(
  device: PrinterDevice,
  connection: XprinterSdkConnection,
  bytes: Uint8Array,
): Promise<number> {
  if (Platform.OS !== "android") {
    throw new Error("芯烨官方 Android SDK 仅能在 Android 自訂建置中使用；尚未送出列印資料。");
  }
  if (bytes.byteLength === 0) throw new Error("列印資料是空的；未送出列印資料。");

  const module = requireOptionalNativeModule<XprinterSdkNativeModule>("OrangePosXprinterSdk");
  if (!module || typeof module.sendRaw !== "function") {
    throw new Error("目前 APK 尚未包含芯烨官方 Android 列印 SDK 原生模組；請從 Mobile 建置面板重新建置 APK。未送出列印資料。");
  }

  const address = connection.connectionType === "usb"
    ? await prepareUsbPrinterForSdk(device)
    : connection.address;
  const base64Data = Buffer.from(bytes).toString("base64");
  const written = await module.sendRaw(
    connection.connectionType,
    address,
    connection.port,
    connection.baudRate,
    base64Data,
  );
  if (written !== bytes.byteLength) {
    throw new Error(`芯烨 SDK 回報只傳送 ${written}/${bytes.byteLength} bytes；資料未完整傳送。`);
  }
  return written;
}
