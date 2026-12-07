import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import { getRandomBytesAsync } from "expo-crypto";
import { pbkdf2Async } from "@noble/hashes/pbkdf2";
import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex, hexToBytes, utf8ToBytes } from "@noble/hashes/utils";
import { getActiveLocalBranchId } from "./database";

const CREDENTIAL_PREFIX = "orangepos.employee-credential.v1.";
const ITERATIONS = 310_000;
const KEY_BYTES = 32;
const SALT_BYTES = 16;

type EmployeeCredential = { version: 1; kind: "pin"; iterations: number; salt: string; verifier: string };

function browserStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try { return window.localStorage ?? null; } catch { return null; }
}

export function sanitizeSecureStoreKey(value: string): string {
  return value.replace(/[^A-Za-z0-9._-]/g, "_") || "default_key";
}

function storageKey(employeeId: string) {
  const storeId = getActiveLocalBranchId();
  const key = storeId
    ? `${CREDENTIAL_PREFIX}store:${encodeURIComponent(storeId)}:${employeeId}`
    : `${CREDENTIAL_PREFIX}${employeeId}`;
  return Platform.OS === "web" ? key : sanitizeSecureStoreKey(key);
}

async function readValue(key: string): Promise<string | null> {
  if (Platform.OS === "web") {
    try { return browserStorage()?.getItem(key) ?? null; } catch { return null; }
  }
  return SecureStore.getItemAsync(key);
}

async function writeValue(key: string, value: string): Promise<void> {
  if (Platform.OS === "web") {
    const storage = browserStorage();
    if (!storage) throw new Error("目前無法使用本機安全儲存。");
    storage.setItem(key, value);
    return;
  }
  await SecureStore.setItemAsync(key, value, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
}

export async function getEmployeeCredential(employeeId: string): Promise<EmployeeCredential | null> {
  const raw = await readValue(storageKey(employeeId));
  if (raw === null) return null;
  let parsed: Partial<EmployeeCredential>;
  try {
    parsed = JSON.parse(raw) as Partial<EmployeeCredential>;
  } catch {
    throw new Error("店主 PIN 憑證資料格式錯誤；為避免繞過原 PIN 驗證，已停用 PIN 重設流程。");
  }
  if (parsed.version !== 1 || parsed.kind !== "pin" || parsed.iterations !== ITERATIONS || typeof parsed.salt !== "string" || typeof parsed.verifier !== "string") {
    throw new Error("店主 PIN 憑證資料無效；為避免繞過原 PIN 驗證，已停用 PIN 重設流程。");
  }
  if (!/^[a-f0-9]{32}$/i.test(parsed.salt) || !/^[a-f0-9]{64}$/i.test(parsed.verifier)) {
    throw new Error("店主 PIN 憑證內容毀損；為避免繞過原 PIN 驗證，已停用 PIN 重設流程。");
  }
  return parsed as EmployeeCredential;
}

export async function hasEmployeeCredential(employeeId: string): Promise<boolean> {
  return (await getEmployeeCredential(employeeId)) !== null;
}

async function derive(password: string, saltHex: string, iterations = ITERATIONS): Promise<Uint8Array> {
  const salt = Uint8Array.from(hexToBytes(saltHex));
  if (Platform.OS === "web" && typeof globalThis.crypto?.subtle !== "undefined") {
    try {
      const key = await globalThis.crypto.subtle.importKey(
        "raw",
        Uint8Array.from(utf8ToBytes(password)),
        "PBKDF2",
        false,
        ["deriveBits"],
      );
      const bits = await globalThis.crypto.subtle.deriveBits(
        { name: "PBKDF2", hash: "SHA-256", salt, iterations },
        key,
        KEY_BYTES * 8,
      );
      return new Uint8Array(bits);
    } catch {
      // Fall back to the same algorithm when a browser crypto provider is unavailable.
    }
  }
  return pbkdf2Async(sha256, utf8ToBytes(password), salt, {
    c: iterations,
    dkLen: KEY_BYTES,
    asyncTick: 10,
  });
}

function constantTimeEqual(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let i = 0; i < left.length; i += 1) difference |= left[i] ^ right[i];
  return difference === 0;
}

export function validateOwnerPin(pin: string): string | null {
  return /^\d{4}$/.test(pin) ? null : "店主 PIN 必須是 4 位數字。";
}

export async function setEmployeePin(employeeId: string, pin: string): Promise<void> {
  const error = validateOwnerPin(pin);
  if (error) throw new Error(error);
  const salt = bytesToHex(await getRandomBytesAsync(SALT_BYTES));
  const credential: EmployeeCredential = { version: 1, kind: "pin", iterations: ITERATIONS, salt, verifier: bytesToHex(await derive(pin, salt)) };
  await writeValue(storageKey(employeeId), JSON.stringify(credential));
}

export async function verifyOwnerPin(employeeId: string, pin: string): Promise<boolean> {
  const credential = await getEmployeeCredential(employeeId);
  if (!credential) return false;
  try {
    const actual = await derive(pin, credential.salt, credential.iterations);
    return constantTimeEqual(actual, hexToBytes(credential.verifier));
  } catch {
    return false;
  }
}

export async function removeEmployeeCredential(employeeId: string): Promise<void> {
  const key = storageKey(employeeId);
  if (Platform.OS === "web") {
    browserStorage()?.removeItem(key);
    return;
  }
  await SecureStore.deleteItemAsync(key);
}
