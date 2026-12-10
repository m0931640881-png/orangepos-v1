import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  storageGet: vi.fn(),
  storageSet: vi.fn(),
  requestDirectoryPermissionsAsync: vi.fn(),
  createFileAsync: vi.fn(),
  writeAsStringAsync: vi.fn(),
  platform: { OS: "android" as string },
}));

vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: mocks.storageGet,
    setItem: mocks.storageSet,
  },
}));

vi.mock("expo-file-system/legacy", () => ({
  StorageAccessFramework: {
    requestDirectoryPermissionsAsync: mocks.requestDirectoryPermissionsAsync,
    createFileAsync: mocks.createFileAsync,
  },
  EncodingType: { UTF8: "utf8", Base64: "base64" },
  documentDirectory: "file:///app-documents/",
  writeAsStringAsync: mocks.writeAsStringAsync,
}));

vi.mock("react-native", () => ({ Platform: mocks.platform }));
vi.mock("../lib/pos/backup", () => ({ isDeviceLocalBackupTreeUri: () => true }));

import {
  USB_BACKUP_DIRECTORY_URI_KEY,
  writeBackupFilesToBoundDirectoryOrLocal,
} from "../lib/pos/usb-storage";

const DIRECTORY_URI = "content://com.android.externalstorage.documents/tree/ABCD-1234%3ABackups";
const FILE_URI = "content://com.android.externalstorage.documents/document/ABCD-1234%3ABackups%2Fbackup.json";
const backupFile = { fileName: "OrangePOS_FullBackup_20261210_0730.json", content: "{\"ok\":true}", mimeType: "application/json" };
let storedValues: Map<string, string>;

beforeEach(() => {
  vi.clearAllMocks();
  storedValues = new Map();
  mocks.platform.OS = "android";
  mocks.storageGet.mockImplementation(async (key: string) => storedValues.get(key) ?? null);
  mocks.storageSet.mockImplementation(async (key: string, value: string) => { storedValues.set(key, value); });
  mocks.requestDirectoryPermissionsAsync.mockResolvedValue({ granted: true, directoryUri: DIRECTORY_URI });
  mocks.createFileAsync.mockResolvedValue(FILE_URI);
  mocks.writeAsStringAsync.mockResolvedValue(undefined);
});

describe("USB automatic backup storage", () => {
  it("uses a saved SAF directory silently without reopening the picker", async () => {
    storedValues.set(USB_BACKUP_DIRECTORY_URI_KEY, DIRECTORY_URI);

    const result = await writeBackupFilesToBoundDirectoryOrLocal([backupFile]);

    expect(result.destination).toBe("usb");
    expect(mocks.requestDirectoryPermissionsAsync).not.toHaveBeenCalled();
    expect(mocks.createFileAsync).toHaveBeenCalledWith(DIRECTORY_URI, backupFile.fileName, "application/json");
    expect(mocks.writeAsStringAsync).toHaveBeenCalledWith(FILE_URI, backupFile.content, { encoding: "utf8" });
  });

  it("prompts once, stores a first-time folder grant, and writes the backup", async () => {
    const result = await writeBackupFilesToBoundDirectoryOrLocal([backupFile]);

    expect(result.destination).toBe("usb");
    expect(mocks.requestDirectoryPermissionsAsync).toHaveBeenCalledOnce();
    expect(mocks.storageSet).toHaveBeenCalledWith(USB_BACKUP_DIRECTORY_URI_KEY, DIRECTORY_URI);
    expect(mocks.createFileAsync).toHaveBeenCalledWith(DIRECTORY_URI, backupFile.fileName, "application/json");
  });

  it("falls back to the app document directory when the USB is unavailable", async () => {
    storedValues.set(USB_BACKUP_DIRECTORY_URI_KEY, DIRECTORY_URI);
    mocks.createFileAsync.mockRejectedValueOnce(new Error("USB removed"));

    const result = await writeBackupFilesToBoundDirectoryOrLocal([backupFile]);

    expect(result.destination).toBe("local");
    expect(result.notice).toContain("USB 寫入失敗（請確認隨身碟已插入或重新綁定資料夾），已先備份至本機");
    expect(mocks.writeAsStringAsync).toHaveBeenCalledWith(
      `file:///app-documents/${backupFile.fileName}`,
      backupFile.content,
      { encoding: "utf8" },
    );
  });

  it("falls back locally if the folder chooser is cancelled", async () => {
    mocks.requestDirectoryPermissionsAsync.mockResolvedValueOnce({ granted: false, directoryUri: "" });

    const result = await writeBackupFilesToBoundDirectoryOrLocal([backupFile]);

    expect(result.destination).toBe("local");
    expect(mocks.writeAsStringAsync).toHaveBeenCalledWith(
      `file:///app-documents/${backupFile.fileName}`,
      backupFile.content,
      { encoding: "utf8" },
    );
  });

  it("rejects only when both USB and local fallback writes fail", async () => {
    storedValues.set(USB_BACKUP_DIRECTORY_URI_KEY, DIRECTORY_URI);
    mocks.createFileAsync.mockRejectedValueOnce(new Error("USB removed"));
    mocks.writeAsStringAsync.mockRejectedValueOnce(new Error("local disk full"));

    await expect(writeBackupFilesToBoundDirectoryOrLocal([backupFile])).rejects.toThrow("local disk full");
  });
});
