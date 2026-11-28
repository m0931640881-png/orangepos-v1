import { Buffer } from "buffer";
import { Platform, PermissionsAndroid } from "react-native";
import { requireNativeModule } from "expo-modules-core";

export type PrinterConnection = "usb" | "bluetooth-spp" | "network";
export type PrinterTextEncoding = "UTF-8" | "Big5" | "GB18030";

export type UsbPrinterDevice = {
  deviceName: string;
  manufacturerName?: string;
  productName?: string;
  vendorId: number;
  productId: number;
  interfaceCount: number;
};

export type BluetoothPrinterDevice = {
  name: string;
  address: string;
  bonded: boolean;
};

export type PrinterSendResult = {
  transport: PrinterConnection;
  bytesWritten: number;
  message: string;
};

type NativePrinterModule = {
  getCapabilities(): { platform: string; transports: PrinterConnection[]; encodings: PrinterTextEncoding[] };
  listUsbDevices(): UsbPrinterDevice[];
  listBluetoothPairedDevices(): Promise<BluetoothPrinterDevice[]>;
  scanBluetooth(durationMs: number): Promise<BluetoothPrinterDevice[]>;
  printUsb(deviceName: string, payloadBase64: string): Promise<PrinterSendResult>;
  printBluetooth(address: string, payloadBase64: string): Promise<PrinterSendResult>;
  testNetwork(host: string, port: number, timeoutMs: number): Promise<{ reachable: boolean; message: string }>;
  printNetwork(host: string, port: number, payloadBase64: string, timeoutMs: number): Promise<PrinterSendResult>;
  encodeText(text: string, encoding: PrinterTextEncoding): Promise<string>;
};

const native = (() => {
  if (Platform.OS !== "android") return null;
  try {
    return requireNativeModule<NativePrinterModule>("OrangePosPrinter");
  } catch {
    return null;
  }
})();

function getNative(): NativePrinterModule {
  if (!native) {
    if (Platform.OS === "android") throw new Error("找不到橘點 POS 原生打印模組；請使用包含此模組的自訂 Android APK，而非 Expo Go。");
    throw new Error("原生打印目前只支援 Android，iOS／Web 尚未提供傳輸模組。");
  }
  return native;
}

async function ensureBluetoothPermission(scan: boolean): Promise<void> {
  if (Platform.OS !== "android") throw new Error("藍牙打印目前只支援 Android。");
  if (Platform.Version >= 31) {
    const requested = scan
      ? ["android.permission.BLUETOOTH_SCAN", "android.permission.BLUETOOTH_CONNECT"]
      : ["android.permission.BLUETOOTH_CONNECT"];
    const result = await PermissionsAndroid.requestMultiple(requested as never[]);
    const denied = requested.filter((permission) => result[permission as keyof typeof result] !== PermissionsAndroid.RESULTS.GRANTED);
    if (denied.length) throw new Error("未授予藍牙權限，請到 Android 設定允許附近裝置權限後重試。");
  } else if (scan) {
    const permission = PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION;
    const result = await PermissionsAndroid.request(permission);
    if (result !== PermissionsAndroid.RESULTS.GRANTED) {
      throw new Error("Android 12 以下掃描藍牙需授予位置權限；橘點 POS 不會讀取或保存位置。");
    }
  }
}

function encodeBase64(bytes: Uint8Array | number[]): string {
  const view = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes);
  return Buffer.from(view).toString("base64");
}

export const nativePrinter = {
  getCapabilities() {
    return getNative().getCapabilities();
  },
  listUsbDevices() {
    return getNative().listUsbDevices();
  },
  async listBluetoothPairedDevices() {
    await ensureBluetoothPermission(false);
    return getNative().listBluetoothPairedDevices();
  },
  async scanBluetooth(durationMs = 12_000) {
    await ensureBluetoothPermission(true);
    return getNative().scanBluetooth(Math.max(3_000, Math.min(30_000, Math.trunc(durationMs))));
  },
  async printUsb(deviceName: string, bytes: Uint8Array | number[]) {
    if (!deviceName.trim()) throw new Error("請先選擇 USB 印表機。");
    if (!bytes.length) throw new Error("列印資料不可為空。");
    return getNative().printUsb(deviceName, encodeBase64(bytes));
  },
  async printBluetooth(address: string, bytes: Uint8Array | number[]) {
    await ensureBluetoothPermission(false);
    if (!address.trim()) throw new Error("請先選擇藍牙印表機。");
    if (!bytes.length) throw new Error("列印資料不可為空。");
    return getNative().printBluetooth(address, encodeBase64(bytes));
  },
  testNetwork(host: string, port = 9100, timeoutMs = 5_000) {
    return getNative().testNetwork(host.trim(), port, timeoutMs);
  },
  async printNetwork(host: string, port: number, bytes: Uint8Array | number[], timeoutMs = 5_000) {
    if (!host.trim()) throw new Error("請輸入印表機 IP 位址或主機名稱。");
    if (!bytes.length) throw new Error("列印資料不可為空。");
    return getNative().printNetwork(host.trim(), port, encodeBase64(bytes), timeoutMs);
  },
  encodeText(text: string, encoding: PrinterTextEncoding = "Big5") {
    return getNative().encodeText(text, encoding);
  },
};
