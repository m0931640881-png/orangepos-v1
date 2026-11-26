import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";

export { getAuthorizationDateLabel, getDateAuthorizationCode } from "./license-code";

const ACTIVATION_KEY = "orangepos-license-activated-v1";

export async function hasLocalActivation(): Promise<boolean> {
  try {
    const value = Platform.OS === "web"
      ? globalThis.localStorage?.getItem(ACTIVATION_KEY)
      : await SecureStore.getItemAsync(ACTIVATION_KEY);
    return value === "activated";
  } catch {
    return false;
  }
}

export async function saveLocalActivation(): Promise<void> {
  if (Platform.OS === "web") {
    globalThis.localStorage?.setItem(ACTIVATION_KEY, "activated");
    return;
  }
  await SecureStore.setItemAsync(ACTIVATION_KEY, "activated");
}
