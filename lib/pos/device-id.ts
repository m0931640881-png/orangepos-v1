import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";

const DEVICE_ID_KEY = "orangepos.device-id.v1";
const DEVICE_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function getOrCreateDeviceId(): Promise<string> {
  try {
    const saved = await SecureStore.getItemAsync(DEVICE_ID_KEY);
    if (saved && DEVICE_ID_PATTERN.test(saved)) return saved;
    const deviceId = Crypto.randomUUID();
    await SecureStore.setItemAsync(DEVICE_ID_KEY, deviceId);
    return deviceId;
  } catch {
    throw new Error("無法在本機安全保存裝置識別碼，請確認裝置儲存空間後再試。" );
  }
}
