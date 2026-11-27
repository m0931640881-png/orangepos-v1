import { Buffer } from "buffer";
import TcpSocket from "react-native-tcp-socket";
import RNBluetoothClassic from "react-native-bluetooth-classic";
import type { PrinterDevice } from "./types";
import { validateNetworkPrinterAddress } from "./printer-catalog";
import { sendUsbPrinterBytes } from "./printer-usb.native";
import { writeBlePrinterBytes } from "./printer-ble";

const RAW_TIMEOUT_MS = 10000;

function sendTcpBytes(device: PrinterDevice, bytes: Uint8Array): Promise<number> {
  const port = device.port ?? 9100;
  const addressError = validateNetworkPrinterAddress(device.address, port);
  if (addressError) return Promise.reject(new Error(addressError));
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout>;
    const socket = TcpSocket.createConnection({ host: device.address, port, connectTimeout: RAW_TIMEOUT_MS }, () => {
      socket.write(Buffer.from(bytes), "binary", (error?: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        socket.destroy();
        if (error) reject(new Error(`TCP raw 寫入失敗：${error.message}`));
        else resolve(bytes.byteLength);
      });
    });
    timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      socket.destroy();
      reject(new Error("TCP Raw 傳輸逾時；資料是否由印表機處理或出紙仍未確認。"));
    }, RAW_TIMEOUT_MS);
    socket.on("error", (error: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error(`TCP Raw 連線／傳輸失敗：${error.message}`));
    });
  });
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

/** Reports bytes accepted by the OS transport, not proof of printer interpretation or physical output. */
export async function sendRawPrinterBytes(device: PrinterDevice, bytes: Uint8Array): Promise<number> {
  if (device.protocol !== "escpos" && device.protocol !== "tspl") throw new Error("此列印工作需要先明確選擇 ESC/POS 或 TSPL 指令集；未送出資料。");
  if (device.connection === "usb") return sendUsbPrinterBytes(device, bytes);
  if (device.connection === "network") return sendTcpBytes(device, bytes);
  if (device.connection === "bluetooth") return sendBluetoothBytes(device.address, bytes);
  if (device.connection === "bluetooth-ble") return writeBlePrinterBytes(device.address, device.bleServiceUuid ?? "", device.bleCharacteristicUuid ?? "", bytes);
  throw new Error("此傳輸方式尚不支援原始列印資料；未送出資料。");
}
