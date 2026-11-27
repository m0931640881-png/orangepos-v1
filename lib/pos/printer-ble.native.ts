import { Buffer } from "buffer";
import { BleManager, State, type Subscription } from "react-native-ble-plx";
import { PermissionsAndroid, Platform } from "react-native";
import { splitBlePrinterBytes } from "./printer-ble-bytes";
import { createKeyedSingleFlight, createSingleFlight } from "./async-task-queue";

type WritableBleCharacteristic = {
  serviceUuid: string;
  characteristicUuid: string;
  withResponse: boolean;
  withoutResponse: boolean;
};

export type DiscoveredBlePrinter = { address: string; name: string; rssi: number | null };
export type BlePrinterCharacteristic = WritableBleCharacteristic;

const SCAN_DURATION_MS = 8000;
const manager = new BleManager();
const knownWritableCharacteristics = new Map<string, WritableBleCharacteristic[]>();
const disconnectionSubscriptions = new Map<string, Subscription>();
const disconnectionListeners = new Map<string, Set<() => void>>();
const runBleScan = createSingleFlight<DiscoveredBlePrinter[]>();
const runBleConnection = createKeyedSingleFlight<string, BlePrinterCharacteristic[]>();

async function requestBleScanPermissions(): Promise<void> {
  if (Platform.OS !== "android") throw new Error("BLE 印表機搜尋目前只支援 Android 原生建置。");
  const permissions = Number(Platform.Version) >= 31
    ? [PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN, PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT]
    : [PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION];
  const result = await PermissionsAndroid.requestMultiple(permissions);
  const denied = permissions.filter((permission) => result[permission] !== PermissionsAndroid.RESULTS.GRANTED);
  if (denied.length) throw new Error(Number(Platform.Version) >= 31
    ? "未授予附近裝置的藍牙掃描／連線權限。"
    : "Android 7–11 掃描 BLE 需允許位置權限；本 App 不會使用掃描結果推算位置。");
}

function registerDisconnectListener(address: string): void {
  if (disconnectionSubscriptions.has(address)) return;
  let subscription: Subscription | undefined;
  subscription = manager.onDeviceDisconnected(address, () => {
    subscription?.remove();
    knownWritableCharacteristics.delete(address);
    disconnectionSubscriptions.delete(address);
    for (const listener of disconnectionListeners.get(address) ?? []) listener();
  });
  disconnectionSubscriptions.set(address, subscription);
}

export function subscribeBlePrinterDisconnected(address: string, listener: () => void): { remove: () => void } {
  const listeners = disconnectionListeners.get(address) ?? new Set<() => void>();
  listeners.add(listener);
  disconnectionListeners.set(address, listeners);
  return { remove: () => {
    listeners.delete(listener);
    if (!listeners.size) disconnectionListeners.delete(address);
  } };
}

async function scanBlePrintersOnce(): Promise<DiscoveredBlePrinter[]> {
  await requestBleScanPermissions();
  if (await manager.state() !== State.PoweredOn) throw new Error("藍牙尚未開啟；請先開啟平板藍牙後再搜尋。");

  return new Promise<DiscoveredBlePrinter[]>((resolve, reject) => {
    const found = new Map<string, DiscoveredBlePrinter>();
    let finished = false;
    const finish = (error?: Error) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      void manager.stopDeviceScan().catch(() => undefined);
      if (error) reject(error);
      else resolve([...found.values()].sort((a, b) => (b.rssi ?? -999) - (a.rssi ?? -999)));
    };
    const timer = setTimeout(() => finish(), SCAN_DURATION_MS);
    void manager.startDeviceScan(null, { allowDuplicates: false }, (error, device) => {
      if (error) { finish(new Error(`BLE 掃描失敗：${error.message}`)); return; }
      if (!device?.id) return;
      const item: DiscoveredBlePrinter = {
        address: device.id,
        name: device.name?.trim() || device.localName?.trim() || "未命名 BLE 裝置",
        rssi: device.rssi ?? null,
      };
      found.set(item.address, item);
    }).catch((error: unknown) => finish(new Error(error instanceof Error ? error.message : "BLE 掃描無法啟動。")));
  });
}

export function scanBlePrinters(): Promise<DiscoveredBlePrinter[]> {
  return runBleScan(scanBlePrintersOnce);
}

async function connectBlePrinterOnce(address: string): Promise<BlePrinterCharacteristic[]> {
  if (Platform.OS !== "android") throw new Error("BLE 印表機連線目前只支援 Android 原生建置。");
  if (!address.trim()) throw new Error("請先搜尋並選取 BLE 印表機。");
  if (Number(Platform.Version) >= 31) {
    const permission = PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT;
    const result = await PermissionsAndroid.request(permission);
    if (result !== PermissionsAndroid.RESULTS.GRANTED) throw new Error("未授予附近裝置連線權限。");
  }
  if (await manager.state() !== State.PoweredOn) throw new Error("藍牙尚未開啟。");

  try {
    if (!(await manager.isDeviceConnected(address))) {
      await manager.connectToDevice(address, { timeout: 15000 });
    }
    await manager.discoverAllServicesAndCharacteristicsForDevice(address);
    const services = await manager.servicesForDevice(address);
    const writable: WritableBleCharacteristic[] = [];
    for (const service of services) {
      const characteristics = await manager.characteristicsForDevice(address, service.uuid);
      for (const characteristic of characteristics) {
        if (!characteristic.isWritableWithResponse && !characteristic.isWritableWithoutResponse) continue;
        writable.push({
          serviceUuid: service.uuid,
          characteristicUuid: characteristic.uuid,
          withResponse: characteristic.isWritableWithResponse,
          withoutResponse: characteristic.isWritableWithoutResponse,
        });
      }
    }
    knownWritableCharacteristics.set(address, writable);
    registerDisconnectListener(address);
    return writable;
  } catch (error) {
    try { await manager.cancelDeviceConnection(address); } catch { /* Keep the original connection error. */ }
    throw new Error(`BLE 連線失敗：${error instanceof Error ? error.message : "無法連接裝置。"}`);
  }
}

export function connectBlePrinter(address: string): Promise<BlePrinterCharacteristic[]> {
  return runBleConnection(address, () => connectBlePrinterOnce(address));
}

export async function isBlePrinterConnected(address: string): Promise<boolean> {
  if (!address.trim()) return false;
  try { return await manager.isDeviceConnected(address); } catch { return false; }
}

export async function disconnectBlePrinter(address: string): Promise<void> {
  if (!address.trim()) return;
  try {
    if (await manager.isDeviceConnected(address)) await manager.cancelDeviceConnection(address);
  } finally {
    knownWritableCharacteristics.delete(address);
    disconnectionSubscriptions.get(address)?.remove();
    disconnectionSubscriptions.delete(address);
  }
}

export async function writeBlePrinterBytes(
  address: string,
  serviceUuid: string,
  characteristicUuid: string,
  bytes: Uint8Array,
): Promise<number> {
  if (!address.trim() || !serviceUuid.trim() || !characteristicUuid.trim()) {
    throw new Error("請先連線 BLE 印表機，並選擇可寫入的 GATT 服務與特徵值 UUID。");
  }
  if (!(await isBlePrinterConnected(address))) await connectBlePrinter(address);
  const characteristic = (knownWritableCharacteristics.get(address) ?? []).find((candidate) =>
    candidate.serviceUuid.toLowerCase() === serviceUuid.toLowerCase()
    && candidate.characteristicUuid.toLowerCase() === characteristicUuid.toLowerCase());
  if (!characteristic) throw new Error("所選 GATT 特徵值不在目前裝置可寫入清單內；請重新連線並選擇特徵值。");
  if (!characteristic.withResponse && !characteristic.withoutResponse) throw new Error("此 BLE 特徵值不支援寫入。");

  const chunks = splitBlePrinterBytes(bytes);
  for (const [index, chunk] of chunks.entries()) {
    const base64 = Buffer.from(chunk).toString("base64");
    if (characteristic.withResponse) {
      await manager.writeCharacteristicWithResponseForDevice(address, serviceUuid, characteristicUuid, base64);
    } else {
      await manager.writeCharacteristicWithoutResponseForDevice(address, serviceUuid, characteristicUuid, base64);
      if (index < chunks.length - 1) await new Promise((resolve) => setTimeout(resolve, 15));
    }
  }
  return bytes.byteLength;
}

export function isBlePrinterNativeSupported(): boolean {
  return Platform.OS === "android";
}
