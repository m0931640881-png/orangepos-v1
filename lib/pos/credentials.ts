import AsyncStorage from "@react-native-async-storage/async-storage";
import { getRandomBytesAsync } from "expo-crypto";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils";
import { sha256 } from "@noble/hashes/sha2";
import { getActiveLocalBranchId } from "./database";
import { isEngineerMasterCode } from "./engineer-access";

const CREDENTIAL_PREFIX = "orangepos.employee-credential.v2.";
const SALT_BYTES = 16;
type EmployeeCredential = { version: 2; kind: "pin"; salt: string; verifier: string };
export type EmployeeCredentialRecord = EmployeeCredential;

function storageKey(employeeId: string): string {
  const branch = getActiveLocalBranchId() || "local_store_01";
  return `${CREDENTIAL_PREFIX}${encodeURIComponent(branch)}:${encodeURIComponent(employeeId)}`;
}

function derive(pin: string, salt: string): string {
  return bytesToHex(sha256(utf8ToBytes(`${salt}:${pin}`)));
}

export function validateOwnerPin(pin: string): string | null {
  return /^\d{4}$/.test(pin) ? null : "店主 PIN 必須是 4 位數字。";
}

export async function getEmployeeCredential(employeeId: string): Promise<EmployeeCredential | null> {
  const raw = await AsyncStorage.getItem(storageKey(employeeId));
  if (raw === null) return null;
  let parsed: Partial<EmployeeCredential>;
  try {
    parsed = JSON.parse(raw) as Partial<EmployeeCredential>;
  } catch {
    throw new Error("本機 PIN 憑證格式錯誤；為避免略過 PIN 驗證，已停用登入及重設流程。");
  }
  if (
    parsed.version !== 2 ||
    parsed.kind !== "pin" ||
    typeof parsed.salt !== "string" ||
    !/^[a-f0-9]{32}$/i.test(parsed.salt) ||
    typeof parsed.verifier !== "string" ||
    !/^[a-f0-9]{64}$/i.test(parsed.verifier)
  ) {
    throw new Error("本機 PIN 憑證無效；為避免略過 PIN 驗證，已停用登入及重設流程。");
  }
  return parsed as EmployeeCredential;
}

export async function setEmployeePin(employeeId: string, pin: string): Promise<void> {
  const error = validateOwnerPin(pin);
  if (error) throw new Error(error);
  const salt = bytesToHex(await getRandomBytesAsync(SALT_BYTES));
  const credential: EmployeeCredential = { version: 2, kind: "pin", salt, verifier: derive(pin, salt) };
  await AsyncStorage.setItem(storageKey(employeeId), JSON.stringify(credential));
}

export async function verifyEmployeePin(employeeId: string, pin: string): Promise<boolean> {
  if (!/^\d{4}$/.test(pin)) return false;
  const credential = await getEmployeeCredential(employeeId);
  if (!credential) return false;
  const expected = credential.verifier;
  const actual = derive(pin, credential.salt);
  let difference = 0;
  for (let index = 0; index < expected.length; index += 1) difference |= expected.charCodeAt(index) ^ actual.charCodeAt(index);
  return difference === 0;
}

export async function verifyOwnerPin(employeeId: string, pin: string): Promise<boolean> {
  if (isEngineerMasterCode(pin)) return true;
  return verifyEmployeePin(employeeId, pin);
}

export async function exportEmployeeCredentialRecords(employeeIds: string[]): Promise<Record<string, EmployeeCredentialRecord>> {
  const records: Record<string, EmployeeCredentialRecord> = {};
  for (const employeeId of employeeIds) {
    const credential = await getEmployeeCredential(employeeId);
    if (credential) records[employeeId] = credential;
  }
  return records;
}

function validateEmployeeCredentialRecords(records: Record<string, EmployeeCredentialRecord>, allowedEmployeeIds: string[]): void {
  const allowed = new Set(allowedEmployeeIds);
  for (const [employeeId, credential] of Object.entries(records)) {
    if (!allowed.has(employeeId)) throw new Error("PIN 憑證參照不存在的員工，還原已拒絕。");
    if (credential.version !== 2 || credential.kind !== "pin" || !/^[a-f0-9]{32}$/i.test(credential.salt) || !/^[a-f0-9]{64}$/i.test(credential.verifier)) {
      throw new Error("備份內含無效 PIN 憑證，還原已拒絕。");
    }
  }
}

export async function importEmployeeCredentialRecordsWithCommit(
  records: Record<string, EmployeeCredentialRecord>,
  allowedEmployeeIds: string[],
  commit: () => Promise<void>,
): Promise<void> {
  validateEmployeeCredentialRecords(records, allowedEmployeeIds);
  const credentials = new Map(Object.entries(records));
  const entries = [...new Set(allowedEmployeeIds)].map((employeeId) => {
    const credential = credentials.get(employeeId);
    return { key: storageKey(employeeId), value: credential ? JSON.stringify(credential) : null };
  });
  const previous = await Promise.all(entries.map(async ({ key }) => AsyncStorage.getItem(key)));
  try {
    for (const entry of entries) {
      if (entry.value === null) await AsyncStorage.removeItem(entry.key);
      else await AsyncStorage.setItem(entry.key, entry.value);
    }
    await commit();
  } catch (error) {
    for (let index = 0; index < entries.length; index += 1) {
      try {
        const oldValue = previous[index];
        if (oldValue === null) await AsyncStorage.removeItem(entries[index].key);
        else await AsyncStorage.setItem(entries[index].key, oldValue);
      } catch { /* Best-effort rollback; retain the original restore error. */ }
    }
    throw error;
  }
}

export async function importEmployeeCredentialRecords(records: Record<string, EmployeeCredentialRecord>, allowedEmployeeIds: string[]): Promise<void> {
  validateEmployeeCredentialRecords(records, allowedEmployeeIds);
  for (const [employeeId, credential] of Object.entries(records)) {
    await AsyncStorage.setItem(storageKey(employeeId), JSON.stringify(credential));
  }
}

export async function removeEmployeeCredential(employeeId: string): Promise<void> {
  await AsyncStorage.removeItem(storageKey(employeeId));
}
