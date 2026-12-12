import { requireNativeModule } from "expo-modules-core";
import { Platform } from "react-native";

type OrangePosToneModule = {
  playNewOrder(): void;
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
