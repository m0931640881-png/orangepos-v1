import {
  encodePrinterPayload,
  sendPrinterBytes,
  type PrinterTarget,
  type SendResult,
} from "@/modules/orangepos-printer/src";
import type { PrinterProfile } from "./types";
import { ensureBluetoothPermissions } from "./bluetooth-permissions";

function targetFor(profile: PrinterProfile): PrinterTarget {
  if (profile.connection === "network") {
    const host = profile.host?.trim();
    if (!host) throw new Error(`出單機「${profile.name}」尚未設定 IP 位址。`);
    return { connection: "network", host, port: profile.port ?? 9100 };
  }
  if (profile.connection === "bluetooth-spp") {
    const address = profile.bluetoothAddress?.trim();
    if (!address) throw new Error(`出單機「${profile.name}」尚未選擇藍牙設備。`);
    return { connection: "bluetooth-spp", address };
  }
  const deviceId = profile.usbDeviceId?.trim();
  if (!deviceId) throw new Error(`出單機「${profile.name}」尚未選擇 USB 設備。`);
  return { connection: "usb", deviceId };
}

/** Send already-formatted ESC/POS bytes through the same native raw-byte bridge used by printer jobs. */
export async function sendRawBytesToBridge(
  profile: PrinterProfile,
  bytes: Uint8Array,
): Promise<SendResult> {
  if (profile.mode !== "escpos") throw new Error("交接班報表只支援 ESC/POS 連續紙出單機。");
  if (bytes.length === 0) throw new Error("交接班報表沒有可列印的 bytes。");
  if (profile.connection === "bluetooth-spp" && !(await ensureBluetoothPermissions())) {
    throw new Error("需要開啟藍牙與鄰近裝置權限才能連接出單機。");
  }
  return sendPrinterBytes(targetFor(profile), encodePrinterPayload(bytes));
}
