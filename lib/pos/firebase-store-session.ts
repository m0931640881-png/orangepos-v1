import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";

const LOCAL_STORE_INFO_KEY = "orangepos.firebase-store-info.v1";
export type LocalFirebaseStoreInfo = {
  storeId: string;
  storeName: string;
  isActive: boolean;
  enableScan: boolean;
  maxDevices: number;
  expiryDate?: string;
};

export async function saveLocalFirebaseStoreInfo(info: LocalFirebaseStoreInfo): Promise<void> {
  const safeInfo: LocalFirebaseStoreInfo = {
    storeId: info.storeId,
    storeName: info.storeName,
    isActive: info.isActive,
    enableScan: info.enableScan,
    maxDevices: info.maxDevices,
    ...(info.expiryDate ? { expiryDate: info.expiryDate } : {}),
  };
  const serialized = JSON.stringify(safeInfo);
  if (Platform.OS === "web") {
    if (typeof localStorage === "undefined") throw new Error("本機瀏覽器儲存不可用，分店資訊未能保存。");
    localStorage.setItem(LOCAL_STORE_INFO_KEY, serialized);
    return;
  }
  await SecureStore.setItemAsync(LOCAL_STORE_INFO_KEY, serialized);
}

export async function clearLocalFirebaseStoreInfo(): Promise<void> {
  try {
    if (Platform.OS === "web") {
      if (typeof localStorage !== "undefined") localStorage.removeItem(LOCAL_STORE_INFO_KEY);
      return;
    }
    await SecureStore.deleteItemAsync(LOCAL_STORE_INFO_KEY);
  } catch {
    // A stale, non-sensitive branch display snapshot never grants POS authorization.
  }
}
