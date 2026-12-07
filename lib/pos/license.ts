import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

export { getAuthorizationDateLabel, getDateAuthorizationCode } from "./license-code";

const ACTIVATION_KEY = "orangepos-license-activated-v1";

function browserStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try { return window.localStorage ?? null; } catch { return null; }
}

export async function hasLocalActivation(): Promise<boolean> {
  try {
    const value = Platform.OS === "web"
      ? browserStorage()?.getItem(ACTIVATION_KEY)
      : await AsyncStorage.getItem(ACTIVATION_KEY);
    return value === "activated";
  } catch {
    return false;
  }
}

export async function saveLocalActivation(): Promise<void> {
  if (Platform.OS === "web") {
    const storage = browserStorage();
    if (!storage) throw new Error("目前無法使用瀏覽器本機儲存。");
    storage.setItem(ACTIVATION_KEY, "activated");
    return;
  }
  await AsyncStorage.setItem(ACTIVATION_KEY, "activated");
}
