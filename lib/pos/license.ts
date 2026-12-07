import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

export { getAuthorizationDateLabel, getDateAuthorizationCode } from "./license-code";

const ACTIVATION_KEY = "orangepos-license-activated-v1";
const ACTIVATION_MODE_KEY = "orangepos-license-activation-mode-v1";
const STORE_SETUP_KEY = "orangepos-store-setup-complete-v1";
let activationGrantedForCurrentProcess = false;
type LocalActivationListener = (active: boolean) => void;
const localActivationListeners = new Set<LocalActivationListener>();

export function subscribeLocalActivation(listener: LocalActivationListener): () => void {
  localActivationListeners.add(listener);
  return () => localActivationListeners.delete(listener);
}

function publishLocalActivation(active: boolean): void {
  for (const listener of localActivationListeners) listener(active);
}

function browserStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try { return window.localStorage ?? null; } catch { return null; }
}

export async function hasLocalActivation(): Promise<boolean> {
  try {
    const value = Platform.OS === "web"
      ? browserStorage()?.getItem(ACTIVATION_KEY)
      : await AsyncStorage.getItem(ACTIVATION_KEY);
    if (value !== "activated") return false;
    const storage = browserStorage();
    const [setup, mode] = Platform.OS === "web"
      ? [storage?.getItem(STORE_SETUP_KEY) ?? null, storage?.getItem(ACTIVATION_MODE_KEY) ?? null]
      : await Promise.all([AsyncStorage.getItem(STORE_SETUP_KEY), AsyncStorage.getItem(ACTIVATION_MODE_KEY)]);
    if (setup === "complete" || mode === "configured") {
      activationGrantedForCurrentProcess = true;
      return true;
    }
    if (mode === "temporary") return activationGrantedForCurrentProcess;
    // Preserve existing installations that predate the temporary-session marker.
    if (Platform.OS === "web") storage?.setItem(ACTIVATION_MODE_KEY, "configured");
    else await AsyncStorage.setItem(ACTIVATION_MODE_KEY, "configured");
    activationGrantedForCurrentProcess = true;
    return true;
  } catch {
    return false;
  }
}

export async function saveLocalActivation(): Promise<void> {
  if (Platform.OS === "web") {
    const storage = browserStorage();
    if (!storage) throw new Error("目前無法使用瀏覽器本機儲存。");
    storage.setItem(ACTIVATION_KEY, "activated");
    storage.setItem(ACTIVATION_MODE_KEY, storage.getItem(STORE_SETUP_KEY) === "complete" ? "configured" : "temporary");
    activationGrantedForCurrentProcess = true;
    publishLocalActivation(true);
    return;
  }
  const setup = await AsyncStorage.getItem(STORE_SETUP_KEY);
  await AsyncStorage.multiSet([[ACTIVATION_KEY, "activated"], [ACTIVATION_MODE_KEY, setup === "complete" ? "configured" : "temporary"]]);
  activationGrantedForCurrentProcess = true;
  publishLocalActivation(true);
}

/** Revoke only an unfinished, temporary authorization session; configured stores stay activated. */
export async function clearTemporaryLocalActivation(): Promise<boolean> {
  if (Platform.OS === "web") {
    const storage = browserStorage();
    if (!storage || storage.getItem(STORE_SETUP_KEY) === "complete" || storage.getItem(ACTIVATION_KEY) !== "activated") return false;
    storage.removeItem(ACTIVATION_KEY);
    storage.removeItem(ACTIVATION_MODE_KEY);
  } else {
    const [setup, mode] = await Promise.all([AsyncStorage.getItem(STORE_SETUP_KEY), AsyncStorage.getItem(ACTIVATION_MODE_KEY)]);
    if (setup === "complete" || mode === null) return false;
    await AsyncStorage.multiRemove([ACTIVATION_KEY, ACTIVATION_MODE_KEY]);
  }
  activationGrantedForCurrentProcess = false;
  publishLocalActivation(false);
  return true;
}

export async function markLocalStoreSetupComplete(): Promise<void> {
  if (Platform.OS === "web") {
    const storage = browserStorage();
    if (!storage) throw new Error("本機設定無法保存。");
    storage.setItem(STORE_SETUP_KEY, "complete");
    storage.setItem(ACTIVATION_MODE_KEY, "configured");
    activationGrantedForCurrentProcess = true;
    publishLocalActivation(true);
    return;
  }
  await AsyncStorage.multiSet([[STORE_SETUP_KEY, "complete"], [ACTIVATION_MODE_KEY, "configured"]]);
  activationGrantedForCurrentProcess = true;
  publishLocalActivation(true);
}
