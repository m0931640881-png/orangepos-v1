import { Platform } from "react-native";
import { requireNativeModule } from "expo-modules-core";

type OrangePosBootNative = {
  getBootLaunchEnabled(): boolean;
  setBootLaunchEnabled(enabled: boolean): boolean;
  openHomeAppSettings(): boolean;
};

function nativeModule(): OrangePosBootNative {
  if (Platform.OS !== "android") {
    throw new Error("Android 開機自啟與預設主畫面設定僅支援 Android。");
  }
  return requireNativeModule<OrangePosBootNative>("OrangePosBoot");
}

/** Reads the durable, opt-in boot-launch preference (false until explicitly enabled). */
export function getBootLaunchEnabled(): boolean {
  return nativeModule().getBootLaunchEnabled();
}

/** Persists the user's explicit boot-launch preference in Android SharedPreferences. */
export function setBootLaunchEnabled(enabled: boolean): boolean {
  return nativeModule().setBootLaunchEnabled(enabled);
}

/** Opens Android's system UI for selecting the default Home/launcher app. */
export function openHomeAppSettings(): boolean {
  return nativeModule().openHomeAppSettings();
}
