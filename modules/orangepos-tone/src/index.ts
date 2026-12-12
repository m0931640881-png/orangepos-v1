import { requireNativeModule } from "expo-modules-core";
import { Platform } from "react-native";
import type { ScanOrderAlertSoundMode } from "@/lib/pos/types";

type OrangePosToneModule = {
  playNewOrder(): void;
  playNewOrderWithMode?: (mode: ScanOrderAlertSoundMode) => void;
  stopNewOrderAlert?: () => void;
};

/** Play an offline Android-native double tone; returns false when unsupported or unavailable. */
export function playNewOrderTone(): boolean {
  if (Platform.OS !== "android") return false;
  try {
    requireNativeModule<OrangePosToneModule>("OrangePosTone").playNewOrder();
    return true;
  } catch {
    return false;
  }
}

/** Play the selected native new-order voice/tone; returns false outside Android or if unavailable. */
export function playNewOrderAlert(mode: ScanOrderAlertSoundMode = "voice1"): boolean {
  if (Platform.OS !== "android") return false;
  try {
    const module = requireNativeModule<OrangePosToneModule>("OrangePosTone");
    if (typeof module.playNewOrderWithMode === "function") {
      module.playNewOrderWithMode(mode);
    } else {
      // An older installed native module still supports the original method.
      module.playNewOrder();
    }
    return true;
  } catch {
    return false;
  }
}

/** Stop any active native voice or tone; safe when an older native module lacks this method. */
export function stopNewOrderAlert(): void {
  if (Platform.OS !== "android") return;
  try {
    const module = requireNativeModule<OrangePosToneModule>("OrangePosTone");
    module.stopNewOrderAlert?.();
  } catch {
    // Native audio teardown is best-effort; a missing module must not interrupt app flows.
  }
}
