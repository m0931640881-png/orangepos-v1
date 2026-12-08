import { describe, expect, it, vi } from "vitest";

vi.mock("expo-crypto", () => ({ getRandomBytesAsync: vi.fn(async (size: number) => new Uint8Array(size).fill(171)) }));
vi.mock("expo-document-picker", () => ({ getDocumentAsync: vi.fn() }));
vi.mock("expo-file-system", () => ({ File: class {}, Paths: { cache: "cache" } }));
vi.mock("expo-file-system/legacy", () => ({ StorageAccessFramework: {}, EncodingType: { UTF8: "utf8" } }));
vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("../lib/pos/backup-files", () => ({ createPosBackupJsonPayload: vi.fn() }));
vi.mock("../lib/pos/credentials", () => ({ exportEmployeeCredentialRecords: vi.fn(async () => ({})) }));

import { parseUsbPosBackup } from "../lib/pos/usb-backup";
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
  it("validates the envelope and keeps activation state and machine code outside the POS payload", () => {
    const parsed = parseUsbPosBackup(JSON.stringify(envelope()));
    expect(parsed.sourceMachineCode).toBe("4321");
    expect(parsed.backupId).toBe("a".repeat(32));
    expect(parsed.payload.state).not.toHaveProperty("activation");
    expect(parsed.payload.state).not.toHaveProperty("machineCode");
    expect(parsed.payload.state).not.toHaveProperty("sourceMachineCode");
    expect(() => parseUsbPosBackup(JSON.stringify({ ...envelope(), sourceMachineCode: "12" }))).toThrow("格式或欄位無效");
  });

});
