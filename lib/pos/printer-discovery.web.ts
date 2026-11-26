export type DiscoveredBluetoothDevice = { name: string; address: string };

export async function discoverBluetoothPrinters(): Promise<DiscoveredBluetoothDevice[]> {
  throw new Error("Web Preview 無法搜尋藍牙印表機；請使用含 Bluetooth Classic 原生模組的 Android 自訂建置。 ");
}
