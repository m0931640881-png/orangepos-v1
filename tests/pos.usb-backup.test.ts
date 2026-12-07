import { beforeEach, describe, expect, it, vi } from "vitest";

const storage = vi.hoisted(() => new Map<string, string>());
vi.mock("@react-native-async-storage/async-storage", () => ({ default: {
  getItem: vi.fn(async (key: string) => storage.get(key) ?? null),
  setItem: vi.fn(async (key: string, value: string) => { storage.set(key, value); }),
  removeItem: vi.fn(async (key: string) => { storage.delete(key); }),
} }));
vi.mock("expo-crypto", () => ({ getRandomBytesAsync: vi.fn(async (size: number) => new Uint8Array(size).fill(171)) }));
vi.mock("expo-document-picker", () => ({ getDocumentAsync: vi.fn() }));
vi.mock("expo-file-system", () => ({ File: class {}, Paths: { cache: "cache" } }));
vi.mock("expo-file-system/legacy", () => ({ StorageAccessFramework: {}, EncodingType: { UTF8: "utf8" } }));
vi.mock("expo-sharing", () => ({ isAvailableAsync: vi.fn(async () => true), shareAsync: vi.fn() }));
vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("../lib/pos/backup-files", () => ({ createPosBackupJsonFile: vi.fn() }));
vi.mock("../lib/pos/credentials", () => ({ exportEmployeeCredentialRecords: vi.fn(async () => ({})) }));

import { parseUsbPosBackup, isUsbBackupAlreadyUsed, markUsbBackupUsed } from "../lib/pos/usb-backup";
import { serializePosBackup } from "../lib/pos/backup";
import { seedState } from "../lib/pos/seed";

function envelope(backupId = "a".repeat(32)) {
  return {
    format: "orangepos-usb-backup",
    version: 1,
    backupId,
    sourceMachineCode: "4321",
    createdAt: "2026-12-07T10:00:00.000Z",
    payload: JSON.parse(serializePosBackup(structuredClone(seedState), {})),
    employeeCredentials: {},
  };
}

describe("USB POS JSON backup", () => {
  beforeEach(() => storage.clear());

  it("validates the envelope and keeps activation state and machine code outside the POS payload", () => {
    const parsed = parseUsbPosBackup(JSON.stringify(envelope()));
    expect(parsed.sourceMachineCode).toBe("4321");
    expect(parsed.backupId).toBe("a".repeat(32));
    expect(parsed.payload.state).not.toHaveProperty("activation");
    expect(parsed.payload.state).not.toHaveProperty("machineCode");
    expect(parsed.payload.state).not.toHaveProperty("sourceMachineCode");
    expect(() => parseUsbPosBackup(JSON.stringify({ ...envelope(), sourceMachineCode: "12" }))).toThrow("格式或欄位無效");
  });

  it("permanently remembers used backup IDs and rejects sequential duplicate restores", async () => {
    const backupId = "b".repeat(32);
    expect(await isUsbBackupAlreadyUsed(backupId)).toBe(false);
    await markUsbBackupUsed(backupId);
    expect(await isUsbBackupAlreadyUsed(backupId)).toBe(true);
    await expect(markUsbBackupUsed(backupId)).rejects.toThrow("拒絕重複還原");
    await expect(isUsbBackupAlreadyUsed("not-an-id")).rejects.toThrow("識別碼無效");
  });
});
