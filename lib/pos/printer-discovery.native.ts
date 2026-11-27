import { NativeModules, PermissionsAndroid, Platform } from "react-native";
import RNBluetoothClassic from "react-native-bluetooth-classic";
import { createSingleFlight } from "./async-task-queue";

export type DiscoveredBluetoothDevice = { name: string; address: string };
const runClassicDiscovery = createSingleFlight<DiscoveredBluetoothDevice[]>();

async function requestBluetoothPermissions(): Promise<void> {
  if (Platform.OS !== "android") throw new Error("目前藍牙搜尋只支援 Android Bluetooth Classic。 ");
  const permissions = Platform.Version >= 31
    ? [PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN, PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT]
    : [PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION];
  const result = await PermissionsAndroid.requestMultiple(permissions);
  const denied = permissions.filter((permission) => result[permission] !== PermissionsAndroid.RESULTS.GRANTED);
  if (denied.length) throw new Error("未授予藍牙搜尋權限，請允許附近裝置權限後再試。 ");
}

function toDiscoveredDevice(value: { name?: string | null; address?: string | null }): DiscoveredBluetoothDevice | null {
  const address = value.address?.trim();
  if (!address) return null;
  return { name: value.name?.trim() || "未命名藍牙裝置", address };
}

async function discoverBluetoothPrintersOnce(): Promise<DiscoveredBluetoothDevice[]> {
  if (Platform.OS !== "android") throw new Error("藍牙 Classic 搜尋僅支援 Android 裝置。 ");
  if (!NativeModules.RNBluetoothClassic) {
    throw new Error("目前 App 未包含藍牙原生模組；請使用已加入藍牙功能的 Android 自訂建置，不支援在 Expo Go 或 Web Preview 掃描。 ");
  }

  await requestBluetoothPermissions();
  if (!(await RNBluetoothClassic.isBluetoothAvailable())) throw new Error("此 Android 裝置沒有可用的藍牙硬體。 ");
  if (!(await RNBluetoothClassic.isBluetoothEnabled())) {
    const enabled = await RNBluetoothClassic.requestBluetoothEnabled();
    if (!enabled) throw new Error("藍牙尚未開啟，請開啟藍牙後再搜尋。 ");
  }

  const discovered = await RNBluetoothClassic.startDiscovery();
  const unique = new Map<string, DiscoveredBluetoothDevice>();
  for (const candidate of discovered) {
    const device = toDiscoveredDevice(candidate);
    if (device) unique.set(device.address.toUpperCase(), device);
  }
  return [...unique.values()];
}

export function discoverBluetoothPrinters(): Promise<DiscoveredBluetoothDevice[]> {
  return runClassicDiscovery(discoverBluetoothPrintersOnce);
}
