import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import { getRandomBytesAsync } from "expo-crypto";
import { pbkdf2 } from "@noble/hashes/pbkdf2";
import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex, hexToBytes, utf8ToBytes } from "@noble/hashes/utils";

const CREDENTIAL_PREFIX = "orangepos.employee-credential.v1.";
const ITERATIONS = 310_000;
const KEY_BYTES = 32;
const SALT_BYTES = 16;

type EmployeeCredential = { version: 1; kind: "pin"; iterations: number; salt: string; verifier: string };

function storageKey(employeeId: string) {
  return `${CREDENTIAL_PREFIX}${employeeId}`;
}

async function readValue(key: string): Promise<string | null> {
  if (Platform.OS === "web") {
    if (typeof window === "undefined") return null;
    return window.localStorage.getItem(key);
  }
  return SecureStore.getItemAsync(key);
}

async function writeValue(key: string, value: string): Promise<void> {
  if (Platform.OS === "web") {
    if (typeof window === "undefined") throw new Error("目前無法使用本機安全儲存。");
    window.localStorage.setItem(key, value);
    return;
  }
  await SecureStore.setItemAsync(key, value, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
}

export async function getEmployeeCredential(employeeId: string): Promise<EmployeeCredential | null> {
  const raw = await readValue(storageKey(employeeId));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<EmployeeCredential>;
    if (parsed.version !== 1 || parsed.kind !== "pin" || parsed.iterations !== ITERATIONS || typeof parsed.salt !== "string" || typeof parsed.verifier !== "string") return null;
    if (!/^[a-f0-9]{32}$/i.test(parsed.salt) || !/^[a-f0-9]{64}$/i.test(parsed.verifier)) return null;
    return parsed as EmployeeCredential;
  } catch {
    return null;
  }
}

export async function hasEmployeeCredential(employeeId: string): Promise<boolean> {
  return (await getEmployeeCredential(employeeId)) !== null;
}

function derive(password: string, saltHex: string, iterations = ITERATIONS): Uint8Array {
  return pbkdf2(sha256, utf8ToBytes(password), hexToBytes(saltHex), { c: iterations, dkLen: KEY_BYTES });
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
  const credential: EmployeeCredential = { version: 1, kind: "pin", iterations: ITERATIONS, salt, verifier: bytesToHex(derive(pin, salt)) };
  await writeValue(storageKey(employeeId), JSON.stringify(credential));
}

export async function verifyOwnerPin(employeeId: string, pin: string): Promise<boolean> {
  const credential = await getEmployeeCredential(employeeId);
  if (!credential) return false;
  try {
    const actual = derive(pin, credential.salt, credential.iterations);
    return constantTimeEqual(actual, hexToBytes(credential.verifier));
  } catch {
    return false;
  }
}

export async function removeEmployeeCredential(employeeId: string): Promise<void> {
  const key = storageKey(employeeId);
  if (Platform.OS === "web") {
    if (typeof window !== "undefined") window.localStorage.removeItem(key);
    return;
  }
  await SecureStore.deleteItemAsync(key);
}
