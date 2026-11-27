import { requireOptionalNativeModule } from "expo-modules-core";
import { Buffer } from "buffer";
import type { PrinterDevice } from "./types";
import { requireUsbNativeMethod } from "./usb-native-module-method";

export type UsbBulkOutEndpoint = { interfaceId: number; endpointAddress: number; maxPacketSize: number };
export type DiscoveredUsbDevice = {
  deviceName: string;
  vendorId: number;
  productId: number;
  manufacturerName: string;
  productName: string;
  serialNumber?: string;
  printerClass: boolean;
  bulkOutEndpoints: UsbBulkOutEndpoint[];
};

type UsbPrinterModule = {
  getDevices(): Promise<DiscoveredUsbDevice[]>;
  requestPermission(deviceName: string): Promise<boolean>;
  writeRaw(deviceName: string, interfaceId: number, endpointAddress: number, base64Data: string): Promise<number>;
};

const MODULE_NAME = "OrangePosUsbPrinter";
function getModule(): UsbPrinterModule {
  const module = requireOptionalNativeModule<UsbPrinterModule>(MODULE_NAME);
  if (!module) throw new Error("目前 App 未包含 USB Host 原生模組；請使用加入 USB 印表機功能的 Android 自訂建置，Expo Go／Web Preview 不支援。");
  return module;
}

export async function discoverUsbPrinters(): Promise<DiscoveredUsbDevice[]> {
  const module = getModule();
  return requireUsbNativeMethod<UsbPrinterModule["getDevices"]>(module, "getDevices")();
}

export async function requestUsbPrinterPermission(deviceName: string): Promise<boolean> {
  const module = getModule();
  return requireUsbNativeMethod<UsbPrinterModule["requestPermission"]>(module, "requestPermission")(deviceName);
}

function matchUsbDevice(device: PrinterDevice, candidates: DiscoveredUsbDevice[]): DiscoveredUsbDevice {
  const identityMatches = candidates.filter((candidate) =>
    device.usbVendorId === candidate.vendorId && device.usbProductId === candidate.productId,
  );
  if (device.usbSerialNumber) {
    const serialMatch = identityMatches.find((candidate) => candidate.serialNumber === device.usbSerialNumber);
    if (serialMatch) return serialMatch;
  }
  if (device.usbDeviceName) {
    const pathMatch = candidates.find((candidate) => candidate.deviceName === device.usbDeviceName);
    if (pathMatch) return pathMatch;
  }
  if (identityMatches.length === 1) return identityMatches[0];
  if (identityMatches.length > 1) throw new Error("接上了多台相同 USB 型號，請重新搜尋並選取要使用的印表機。");
  throw new Error("找不到已設定的 USB 印表機。請確認 OTG 線已接妥、印表機已開機，再重新搜尋並選取設備。");
}

export async function prepareUsbPrinterForSdk(device: PrinterDevice): Promise<string> {
  const candidate = matchUsbDevice(device, await discoverUsbPrinters());
  const permitted = await requestUsbPrinterPermission(candidate.deviceName);
  if (!permitted) throw new Error("未獲 Android USB 裝置授權，芯烨 SDK 尚未送出列印資料。");
  return candidate.deviceName;
}

export async function sendUsbPrinterBytes(device: PrinterDevice, bytes: Uint8Array): Promise<number> {
  const module = getModule();
  const getDevices = requireUsbNativeMethod<UsbPrinterModule["getDevices"]>(module, "getDevices");
  const requestPermission = requireUsbNativeMethod<UsbPrinterModule["requestPermission"]>(module, "requestPermission");
  const writeRaw = requireUsbNativeMethod<UsbPrinterModule["writeRaw"]>(module, "writeRaw");
  const candidates = await getDevices();
  const candidate = matchUsbDevice(device, candidates);
  if (!candidate.bulkOutEndpoints.length) throw new Error("USB 裝置沒有可用的 Bulk OUT 傳輸端點；尚未送出列印資料。");
  const permitted = await requestPermission(candidate.deviceName);
  if (!permitted) throw new Error("未獲 Android USB 裝置授權，尚未送出列印資料。");
  const endpoint = candidate.bulkOutEndpoints[0];
  const encoded = Buffer.from(bytes).toString("base64");
  const written = await writeRaw(candidate.deviceName, endpoint.interfaceId, endpoint.endpointAddress, encoded);
  if (written !== bytes.byteLength) throw new Error(`USB 只寫入 ${written}/${bytes.byteLength} bytes；列印資料未完整傳送。`);
  return written;
}
