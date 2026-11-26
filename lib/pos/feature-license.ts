import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import { FEATURE_ACTIVATION_STORAGE_KEYS, type FeatureAuthorizationId } from "./feature-authorization";

export async function hasLocalFeatureActivation(feature: FeatureAuthorizationId): Promise<boolean> {
  try {
    const key = FEATURE_ACTIVATION_STORAGE_KEYS[feature];
    const value = Platform.OS === "web"
      ? globalThis.localStorage?.getItem(key)
      : await SecureStore.getItemAsync(key);
    return value === "activated";
  } catch {
    return false;
  }
}

export async function saveLocalFeatureActivation(feature: FeatureAuthorizationId): Promise<void> {
  const key = FEATURE_ACTIVATION_STORAGE_KEYS[feature];
  if (Platform.OS === "web") {
    const storage = globalThis.localStorage;
    if (!storage) throw new Error("此瀏覽器無法保存功能啟用狀態，請允許本機儲存後重試。");
    storage.setItem(key, "activated");
    return;
  }
  await SecureStore.setItemAsync(key, "activated");
}
