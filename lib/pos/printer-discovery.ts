export type DiscoveredBluetoothDevice = { name: string; address: string };

export async function discoverBluetoothPrinters(): Promise<DiscoveredBluetoothDevice[]> {
  throw new Error("目前平台不支援 Bluetooth Classic 搜尋。 ");
}
