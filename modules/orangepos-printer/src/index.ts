import { requireOptionalNativeModule } from "expo-modules-core";
import type { PrinterBatchJob } from "@/lib/pos/types";
import { preparePrinterBatch } from "@/lib/pos/printer-formatter";
import {
  toNativePrinterBatchJobs,
  type NativePrinterBatchJob,
  type PrinterFontMode,
} from "./bridge-payload";
export type { PrinterFontMode } from "./bridge-payload";

export type PrinterDevice = {
  id: string;
  name: string;
  address?: string;
  vendorId?: number;
  productId?: number;
};
export type DeviceResult = { devices: PrinterDevice[] };
export type SendResult = { bytesWritten: number; message: string };
export type TcpProbeResult = {
  success: boolean;
  elapsedMs: number;
  error?: string;
};
export type PrinterBatchResult = {
  id: string;
  success: boolean;
  bytesWritten?: number;
  error?: string;
};
export type PrinterTarget =
  | { connection: "network"; host: string; port?: number }
  | { connection: "bluetooth-spp"; address: string }
  | { connection: "usb"; deviceId: string };
type PrinterNative = {
  getPairedBluetoothDevices(): Promise<DeviceResult>;
  scanUsbDevices(): Promise<DeviceResult>;
  checkTcp(host: string, port: number): Promise<TcpProbeResult>;
  checkUsb(deviceId: string): Promise<TcpProbeResult>;
  checkBluetooth(address: string): Promise<TcpProbeResult>;
  requestUsbPermission(deviceId: string): Promise<boolean>;
  send(target: PrinterTarget, payloadBase64: string): Promise<SendResult>;
  printBatch(
    jobs: NativePrinterBatchJob[],
  ): Promise<PrinterBatchResult[]>;
  previewEscPosRaster(payload: string, paperWidth: number): Promise<string>;
};

const Native = requireOptionalNativeModule<PrinterNative>("OrangePosPrinter");
const getNative = () => {
  if (!Native)
    throw new Error(
      "原生出單模組未載入；請安裝含自訂原生模組的 Android build，Expo Go 不支援設備連線。",
    );
  return Native;
};
export const getPairedBluetoothDevices = () =>
  getNative().getPairedBluetoothDevices();
export const scanUsbDevices = () => getNative().scanUsbDevices();
export const checkTcpPrinter = (host: string, port = 9100) =>
  getNative().checkTcp(host, port);
export const checkUsbPrinter = (deviceId: string) =>
  getNative().checkUsb(deviceId);
export const checkBluetoothPrinter = (address: string) =>
  getNative().checkBluetooth(address);
export const requestUsbPermission = (deviceId: string) =>
  getNative().requestUsbPermission(deviceId);
export const sendPrinterBytes = (
  target: PrinterTarget,
  payloadBase64: string,
) => getNative().send(target, payloadBase64);
export const previewEscPosRaster = (payload: string, paperWidth: number) =>
  getNative().previewEscPosRaster(payload, paperWidth);
export const printPrinterBatch = async (
  jobs: PrinterBatchJob[],
): Promise<PrinterBatchResult[]> => {
  const native = getNative();
  const { formatted, failures } = preparePrinterBatch(jobs);
  const transported = formatted.length
    ? await native.printBatch(toNativePrinterBatchJobs(formatted))
    : [];
  const resultsById = new Map(transported.map((result) => [result.id, result]));
  const failuresById = new Map(
    failures.map((failure) => [failure.id, failure.error]),
  );
  return jobs.map((job) => {
    const result = resultsById.get(job.id);
    if (result) return result;
    return {
      id: job.id,
      success: false,
      error: failuresById.get(job.id) ?? "原生出單模組未回報此工作結果。",
    };
  });
};
export const encodePrinterPayload = (bytes: Uint8Array) => {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return globalThis.btoa(binary);
};
