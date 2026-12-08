import { describe, expect, it } from "vitest";
import { seedState } from "../lib/pos/seed";
import { serializePosBackup } from "../lib/pos/backup";
import {
  createFullBackupFileName,
  getFullBackupTimestamp,
  parseUsbPosBackup,
  selectLatestFullBackupEntry,
} from "../lib/pos/usb-backup-format";

function validEnvelope() {
  return {
    format: "orangepos-usb-backup",
    version: 1,
    backupId: "a".repeat(32),
    sourceMachineCode: "1234",
    createdAt: "2026-12-08T05:00:00.000Z",
    payload: JSON.parse(serializePosBackup(structuredClone(seedState), {})),
    employeeCredentials: {},
  };
}

describe("USB full backup format", () => {
  it("creates the required local-time file name", () => {
    expect(createFullBackupFileName(new Date(2026, 11, 8, 13, 57))).toBe("OrangePOS_FullBackup_20261208_1357.json");
  });

  it("accepts only valid full-backup names and timestamps", () => {
    expect(getFullBackupTimestamp("OrangePOS_FullBackup_20261208_1357.json")).toBe("20261208_1357");
    expect(getFullBackupTimestamp("OrangePOS_Backup_20261208_1357.json")).toBeNull();
    expect(getFullBackupTimestamp("OrangePOS_FullBackup_20261308_1357.json")).toBeNull();
    expect(getFullBackupTimestamp("OrangePOS_FullBackup_20261208_2560.json")).toBeNull();
  });

  it("selects the newest valid backup and ignores unrelated or malformed files", () => {
    const selected = selectLatestFullBackupEntry([
      { name: "notes.json", uri: "old" },
      { name: "OrangePOS_FullBackup_20261201_1000.json", uri: "older" },
      { name: "OrangePOS_FullBackup_20261208_1357.json", uri: "latest" },
      { name: "OrangePOS_FullBackup_20261308_1357.json", uri: "invalid" },
    ]);
    expect(selected?.uri).toBe("latest");
    expect(selectLatestFullBackupEntry([])).toBeNull();
  });

  it("validates a complete envelope and rejects invalid schema or authorization extras", () => {
    const parsed = parseUsbPosBackup(JSON.stringify(validEnvelope()));
    expect(parsed.sourceMachineCode).toBe("1234");
    expect(parsed.backupId).toBe("a".repeat(32));
    const invalidCode = { ...validEnvelope(), sourceMachineCode: "12345" };
    expect(() => parseUsbPosBackup(JSON.stringify(invalidCode))).toThrow("USB 備份格式或欄位無效");
    const withDeviceLicense = { ...validEnvelope(), localAuthorizationCode: "should-not-exist" };
    expect(() => parseUsbPosBackup(JSON.stringify(withDeviceLicense))).toThrow("USB 備份格式或欄位無效");
  });
});
