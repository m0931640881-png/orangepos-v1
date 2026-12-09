import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

export { getAuthorizationDateLabel, getDateAuthorizationCode } from "./license-code";

const ACTIVATION_KEY = "orangepos_activated";
const LEGACY_ACTIVATION_KEY = "orangepos-license-activated-v1";
const ACTIVATION_MODE_KEY = "orangepos-license-activation-mode-v1";
const STORE_SETUP_KEY = "orangepos-store-setup-complete-v1";
const MACHINE_CODE_KEY = "orangepos_machine_code";
const ACTIVATED_AT_KEY = "orangepos_activated_at";
const ACTIVATION_RECORD_KEY = "orangepos_activation_record_v1";
let activationGrantedForCurrentProcess = false;
type LocalActivationListener = (active: boolean) => void;
const localActivationListeners = new Set<LocalActivationListener>();
type ActivationValue = [string, string];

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

async function getStoredValue(key: string): Promise<string | null> {
  if (Platform.OS === "web") {
    const storage = browserStorage();
    if (!storage) throw new Error("目前無法讀取瀏覽器本機儲存。");
    return storage.getItem(key);
  }
  return AsyncStorage.getItem(key);
}

async function setStoredValues(entries: ActivationValue[]): Promise<void> {
  if (Platform.OS === "web") {
    const storage = browserStorage();
    if (!storage) throw new Error("目前無法使用瀏覽器本機儲存。");
    for (const [key, value] of entries) storage.setItem(key, value);
    return;
  }
  await AsyncStorage.multiSet(entries);
}

/** Reads the permanent local marker and propagates storage failures to startup gates. */
export async function readLocalActivation(): Promise<boolean> {
  const value = await getStoredValue(ACTIVATION_KEY);
  if (value === "true") {
    activationGrantedForCurrentProcess = true;
    return true;
  }

  // Upgrade installations that stored only the original activation marker.
  const legacyValue = await getStoredValue(LEGACY_ACTIVATION_KEY);
  if (legacyValue !== "activated") return false;
  await setStoredValues([[ACTIVATION_KEY, "true"], [ACTIVATION_MODE_KEY, "configured"]]);
  activationGrantedForCurrentProcess = true;
  return true;
}

/** Best-effort compatibility helper for non-gating callers; startup gates use readLocalActivation. */
export async function hasLocalActivation(): Promise<boolean> {
  try {
    return await readLocalActivation();
  } catch {
    return false;
  }
}

/** Persist a successful primary-code activation before the gate is dismissed. */
export async function saveLocalActivation(machineCode: string): Promise<void> {
  const normalizedMachineCode = machineCode.trim();
  if (!normalizedMachineCode) throw new Error("無法保存空白申請碼。");
  const activatedAt = new Date().toISOString();
  const activationRecord = JSON.stringify({ machineCode: normalizedMachineCode, activatedAt });
  await setStoredValues([
    [ACTIVATION_KEY, "true"],
    [MACHINE_CODE_KEY, normalizedMachineCode],
    [ACTIVATED_AT_KEY, activatedAt],
    [ACTIVATION_RECORD_KEY, activationRecord],
    // Keep the old marker for downgrade compatibility; current reads use the permanent key above.
    [LEGACY_ACTIVATION_KEY, "activated"],
    [ACTIVATION_MODE_KEY, "configured"],
  ]);
  activationGrantedForCurrentProcess = true;
  publishLocalActivation(true);
}

/** A permanently activated installation cannot be revoked by temporary-session cleanup. */
export async function clearTemporaryLocalActivation(): Promise<boolean> {
  try {
    if (await getStoredValue(ACTIVATION_KEY) === "true") return false;
    const [setup, legacyValue, mode] = await Promise.all([
      getStoredValue(STORE_SETUP_KEY),
      getStoredValue(LEGACY_ACTIVATION_KEY),
      getStoredValue(ACTIVATION_MODE_KEY),
    ]);
    if (setup === "complete" || legacyValue !== "activated" || mode === null) return false;
    if (Platform.OS === "web") {
      const storage = browserStorage();
      if (!storage) return false;
      storage.removeItem(LEGACY_ACTIVATION_KEY);
      storage.removeItem(ACTIVATION_MODE_KEY);
    } else {
      await AsyncStorage.multiRemove([LEGACY_ACTIVATION_KEY, ACTIVATION_MODE_KEY]);
    }
    activationGrantedForCurrentProcess = false;
    publishLocalActivation(false);
    return true;
  } catch {
    return false;
  }
}

export async function markLocalStoreSetupComplete(): Promise<void> {
  await setStoredValues([[STORE_SETUP_KEY, "complete"], [ACTIVATION_MODE_KEY, "configured"]]);
  activationGrantedForCurrentProcess = true;
  publishLocalActivation(true);
}
