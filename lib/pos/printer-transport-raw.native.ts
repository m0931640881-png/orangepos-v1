import { Buffer } from "buffer";
import TcpSocket from "react-native-tcp-socket";
import RNBluetoothClassic from "react-native-bluetooth-classic";
import { Platform } from "react-native";
import type { PrinterDevice } from "./types";
import { createKeyedAsyncTaskQueue } from "./async-task-queue";
import { sendPrinterTcpRawBytes } from "./printer-tcp-raw";
import { sendUsbPrinterBytes } from "./printer-usb.native";
import { sendXprinterSdkBytes } from "./printer-xprinter-sdk.native";
import { getXprinterSdkConnection, shouldUseXprinterOfficialSdk } from "./printer-xprinter-sdk-routing";
import { writeBlePrinterBytes } from "./printer-ble";

const RAW_TIMEOUT_MS = 10000;
const enqueuePrinterSend = createKeyedAsyncTaskQueue<string>();

function sendTcpBytes(device: PrinterDevice, bytes: Uint8Array): Promise<number> {
  return sendPrinterTcpRawBytes(
    device,
    bytes,
    (options, onConnected) => TcpSocket.createConnection(options, onConnected),
    RAW_TIMEOUT_MS,
  );
}

async function sendBluetoothBytes(address: string, bytes: Uint8Array): Promise<number> {
  if (!address.trim()) throw new Error("請搜尋並選擇已配對的 Bluetooth Classic SPP 裝置。");
  const device = await RNBluetoothClassic.connectToDevice(address);
  try {
    if (!(await device.isConnected())) throw new Error("Bluetooth Classic SPP 尚未建立連線。");
    if (!(await device.write(Buffer.from(bytes)))) throw new Error("藍牙連線沒有接受原始資料寫入。");
    return bytes.byteLength;
  } finally {
    try { await device.disconnect(); } catch { /* Preserve the write outcome. */ }
  }
}

function getPhysicalPrinterKey(device: PrinterDevice): string {
  if (device.connection === "network") {
    return `network:${device.address}:${device.port ?? 9100}`;
  }
  if (device.connection === "bluetooth" || device.connection === "bluetooth-ble") {
    return `${device.connection}:${device.address}`;
  }
  if (device.connection === "usb") {
    return `usb:${device.usbDeviceName ?? `${device.usbVendorId ?? ""}:${device.usbProductId ?? ""}`}`;
  }
  return `${device.connection}:${device.id}`;
}

/** Reports bytes accepted by the OS transport, not proof of printer interpretation or physical output. */
export function sendRawPrinterBytes(device: PrinterDevice, bytes: Uint8Array): Promise<number> {
  if (device.protocol !== "escpos" && device.protocol !== "tspl") {
    return Promise.reject(new Error("此列印工作需要先明確選擇 ESC/POS 或 TSPL 指令集；未送出資料。"));
  }
  const key = getPhysicalPrinterKey(device);
  return enqueuePrinterSend(key, async () => {
    if (shouldUseXprinterOfficialSdk(device, Platform.OS)) {
      const connection = getXprinterSdkConnection(device);
      if (!connection) throw new Error("芯烨官方 SDK 不處理 Bluetooth LE；請確認 BLE GATT 服務設定。未送出列印資料。");
      return sendXprinterSdkBytes(device, connection, bytes);
    }
    if (device.connection === "usb") return sendUsbPrinterBytes(device, bytes);
    if (device.connection === "network") return sendTcpBytes(device, bytes);
    if (device.connection === "bluetooth") return sendBluetoothBytes(device.address, bytes);
    if (device.connection === "bluetooth-ble") {
      return writeBlePrinterBytes(device.address, device.bleServiceUuid ?? "", device.bleCharacteristicUuid ?? "", bytes);
    }
    throw new Error("此傳輸方式尚不支援原始列印資料；未送出資料。");
  });
}
