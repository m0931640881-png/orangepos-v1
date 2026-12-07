import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { FEATURE_ACTIVATION_STORAGE_KEYS, type FeatureAuthorizationId } from "./feature-authorization";

function browserStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try { return window.localStorage ?? null; } catch { return null; }
}

export async function hasLocalFeatureActivation(feature: FeatureAuthorizationId): Promise<boolean> {
  try {
    const key = FEATURE_ACTIVATION_STORAGE_KEYS[feature];
    const value = Platform.OS === "web"
      ? browserStorage()?.getItem(key)
      : await AsyncStorage.getItem(key);
    return value === "activated";
  } catch {
    return false;
  }
}

export async function saveLocalFeatureActivation(feature: FeatureAuthorizationId): Promise<void> {
  const key = FEATURE_ACTIVATION_STORAGE_KEYS[feature];
  if (Platform.OS === "web") {
    const storage = browserStorage();
    if (!storage) throw new Error("此瀏覽器無法保存功能啟用狀態，請允許本機儲存後重試。");
    storage.setItem(key, "activated");
    return;
  }
  await AsyncStorage.setItem(key, "activated");
}
