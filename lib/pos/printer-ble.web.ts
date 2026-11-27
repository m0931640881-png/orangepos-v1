export type DiscoveredBlePrinter = { address: string; name: string; rssi: number | null };
export type BlePrinterCharacteristic = {
  serviceUuid: string;
  characteristicUuid: string;
  withResponse: boolean;
  withoutResponse: boolean;
};

const unavailable = (): never => {
  throw new Error("Web 預覽及 Expo Go 不包含 BLE 原生模組；請用已加入 react-native-ble-plx 的 Android 自訂建置操作。");
};

export async function scanBlePrinters(): Promise<DiscoveredBlePrinter[]> { return unavailable(); }
export async function connectBlePrinter(_address: string): Promise<BlePrinterCharacteristic[]> { return unavailable(); }
export async function isBlePrinterConnected(_address: string): Promise<boolean> { return unavailable(); }
export async function disconnectBlePrinter(_address: string): Promise<void> { return unavailable(); }
export async function writeBlePrinterBytes(_address: string, _serviceUuid: string, _characteristicUuid: string, _bytes: Uint8Array): Promise<number> { return unavailable(); }
export function subscribeBlePrinterDisconnected(_address: string, _listener: () => void): { remove: () => void } { return { remove: () => undefined }; }
export function isBlePrinterNativeSupported(): boolean { return false; }
