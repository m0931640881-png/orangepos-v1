import * as Application from "expo-application";
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Crypto from "expo-crypto";
import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils";

const STORAGE_KEY = "orangepos.machine-code-seed.v1";
function toCode(identity: string): string {
  const digest = sha256(utf8ToBytes(identity));
  const number = ((digest[0] * 256 + digest[1]) % 9000) + 1000;
  return String(number);
}

export async function getMachineCode(): Promise<string> {
  if (Platform.OS === "android") {
    try {
      const androidId = Application.getAndroidId();
      if (androidId?.trim()) return toCode(`android:${androidId.trim()}`);
    } catch { /* fall through to the locally saved seed */ }
  }
  const existing = await AsyncStorage.getItem(STORAGE_KEY);
  if (existing && /^[a-f0-9]{32,}$/i.test(existing)) return toCode(`seed:${existing}`);
  const seed = bytesToHex(await Crypto.getRandomBytesAsync(24));
  await AsyncStorage.setItem(STORAGE_KEY, seed);
  return toCode(`seed:${seed}`);
}
