import { requireOptionalNativeModule } from "expo-modules-core";
import type { PrinterBatchJob } from "@/lib/pos/types";

export type PrinterDevice = { id: string; name: string; address?: string; vendorId?: number; productId?: number };
export type DeviceResult = { devices: PrinterDevice[] };
export type SendResult = { bytesWritten: number; message: string };
export type PrinterBatchResult = { id: string; success: boolean; bytesWritten?: number; error?: string };
export type PrinterTarget = { connection: "network"; host: string; port?: number } | { connection: "bluetooth-spp"; address: string } | { connection: "usb"; deviceId: string };
type PrinterNative = {
  getPairedBluetoothDevices(): Promise<DeviceResult>;
  scanUsbDevices(): Promise<DeviceResult>;
  requestUsbPermission(deviceId: string): Promise<boolean>;
  send(target: PrinterTarget, payloadBase64: string): Promise<SendResult>;
  testPrint(target: PrinterTarget, mode: "escpos" | "tspl", printerName: string): Promise<SendResult>;
  printBatch(jobs: PrinterBatchJob[]): Promise<PrinterBatchResult[]>;
};

const Native = requireOptionalNativeModule<PrinterNative>("OrangePosPrinter");
const getNative = () => {
  if (!Native) throw new Error("原生出單模組未載入；請安裝含自訂原生模組的 Android build，Expo Go 不支援設備連線。");
  return Native;
};
export const getPairedBluetoothDevices = () => getNative().getPairedBluetoothDevices();
export const scanUsbDevices = () => getNative().scanUsbDevices();
export const requestUsbPermission = (deviceId: string) => getNative().requestUsbPermission(deviceId);
export const sendPrinterBytes = (target: PrinterTarget, payloadBase64: string) => getNative().send(target, payloadBase64);
export const testPrinter = (target: PrinterTarget, mode: "escpos" | "tspl", printerName: string) => getNative().testPrint(target, mode, printerName);
export const printPrinterBatch = (jobs: PrinterBatchJob[]) => getNative().printBatch(jobs);
export const encodePrinterPayload = (bytes: Uint8Array) => {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return globalThis.btoa(binary);
};
