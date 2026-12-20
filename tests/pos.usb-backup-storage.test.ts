import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  storageGet: vi.fn(),
  storageSet: vi.fn(),
  requestDirectoryPermissionsAsync: vi.fn(),
  safReadDirectoryAsync: vi.fn(),
  localReadDirectoryAsync: vi.fn(),
  getInfoAsync: vi.fn(),
  deleteAsync: vi.fn(),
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
    readDirectoryAsync: mocks.safReadDirectoryAsync,
    deleteAsync: mocks.deleteAsync,
    createFileAsync: mocks.createFileAsync,
    writeAsStringAsync: mocks.writeAsStringAsync,
  },
  EncodingType: { UTF8: "utf8", Base64: "base64" },
  documentDirectory: "file:///app-documents/",
  readDirectoryAsync: mocks.localReadDirectoryAsync,
  getInfoAsync: mocks.getInfoAsync,
  deleteAsync: mocks.deleteAsync,
  writeAsStringAsync: mocks.writeAsStringAsync,
}));

vi.mock("react-native", () => ({ Platform: mocks.platform }));
vi.mock("../lib/pos/backup", () => ({ isDeviceLocalBackupTreeUri: () => true }));

import {
  USB_BACKUP_DIRECTORY_URI_KEY,
  writeFilesToBoundDirectoryOrLocal,
  writeBinaryFileToAppDocuments,
  writeBackupFilesToBoundDirectoryOrLocal,
} from "../lib/pos/usb-storage";

const DIRECTORY_URI = "content://com.android.externalstorage.documents/tree/ABCD-1234%3ABackups";
const backupFile = { fileName: "OrangePOS_全機備份_20261210.json", content: "{\"ok\":true}", mimeType: "application/json" };
let storedValues: Map<string, string>;

beforeEach(() => {
  vi.clearAllMocks();
  storedValues = new Map();
  mocks.platform.OS = "android";
  mocks.storageGet.mockImplementation(async (key: string) => storedValues.get(key) ?? null);
  mocks.storageSet.mockImplementation(async (key: string, value: string) => { storedValues.set(key, value); });
  mocks.requestDirectoryPermissionsAsync.mockResolvedValue({ granted: true, directoryUri: DIRECTORY_URI });
  mocks.safReadDirectoryAsync.mockResolvedValue([]);
  mocks.localReadDirectoryAsync.mockResolvedValue([]);
  mocks.getInfoAsync.mockResolvedValue({ exists: false, isDirectory: false });
  mocks.deleteAsync.mockResolvedValue(undefined);
  mocks.createFileAsync.mockImplementation(async (_parent: string, baseName: string, mimeType: string) => {
    const extension = mimeType === "application/json" ? "json" : mimeType === "text/csv" ? "csv" : "xlsx";
    const displayName = encodeURIComponent(`${baseName}.${extension}`);
    return `content://com.android.externalstorage.documents/document/ABCD-1234%3ABackups%2F${displayName}`;
  });
  mocks.writeAsStringAsync.mockResolvedValue(undefined);
});

describe("USB automatic backup storage", () => {
  it("uses a saved SAF directory silently without reopening the picker", async () => {
    storedValues.set(USB_BACKUP_DIRECTORY_URI_KEY, DIRECTORY_URI);

    const result = await writeBackupFilesToBoundDirectoryOrLocal([backupFile]);

    expect(result.destination).toBe("usb");
    expect(mocks.requestDirectoryPermissionsAsync).not.toHaveBeenCalled();
    expect(mocks.createFileAsync).toHaveBeenCalledWith(DIRECTORY_URI, "OrangePOS_全機備份_20261210", "application/json");
    expect(mocks.writeAsStringAsync).toHaveBeenCalledWith(result.files[0]?.uri, backupFile.content, { encoding: "utf8" });
    expect(result.filePaths).toEqual(result.files.map((file) => file.uri));
    expect(result.notice).toContain(result.files[0]?.uri);
  });

  it("prompts once, stores a first-time folder grant, and writes the backup", async () => {
    const result = await writeBackupFilesToBoundDirectoryOrLocal([backupFile]);

    expect(result.destination).toBe("usb");
    expect(mocks.requestDirectoryPermissionsAsync).toHaveBeenCalledOnce();
    expect(mocks.storageSet).toHaveBeenCalledWith(USB_BACKUP_DIRECTORY_URI_KEY, DIRECTORY_URI);
    expect(mocks.createFileAsync).toHaveBeenCalledWith(DIRECTORY_URI, "OrangePOS_全機備份_20261210", "application/json");
  });

  it("preserves older user backups when writing today's dated file", async () => {
    storedValues.set(USB_BACKUP_DIRECTORY_URI_KEY, DIRECTORY_URI);
    const oldBackupUri = "content://com.android.externalstorage.documents/document/ABCD-1234%3ABackups%2FOrangePOS_%E5%85%A8%E6%A9%9F%E5%82%99%E4%BB%BD_20261209.json";
    mocks.safReadDirectoryAsync.mockResolvedValueOnce([oldBackupUri]);

    await writeBackupFilesToBoundDirectoryOrLocal([backupFile]);

    expect(mocks.deleteAsync).not.toHaveBeenCalled();
    expect(mocks.safReadDirectoryAsync).not.toHaveBeenCalled();
  });

  it("falls back to the app document directory when the USB is unavailable", async () => {
    storedValues.set(USB_BACKUP_DIRECTORY_URI_KEY, DIRECTORY_URI);
    mocks.createFileAsync.mockRejectedValueOnce(new Error("USB removed"));

    const result = await writeBackupFilesToBoundDirectoryOrLocal([backupFile]);

    expect(result.destination).toBe("local");
    expect(result.notice).toContain("已保存至 App Documents");
    expect(result.notice).toContain(result.files[0]?.uri);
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

  it("stores CSV/XLSX through the bound directory and reports the resulting URI", async () => {
    storedValues.set(USB_BACKUP_DIRECTORY_URI_KEY, DIRECTORY_URI);
    const csv = { fileName: "OrangePOS_Revenue_20261210.csv", content: "\uFEFF日期\r\n2026-12-10", mimeType: "text/csv" };
    const xlsx = { fileName: "orangepos-products-2026-12-10.xlsx", content: new Uint8Array([80, 75, 3, 4]), mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };

    const result = await writeFilesToBoundDirectoryOrLocal([csv, xlsx]);

    expect(result.destination).toBe("usb");
    expect(mocks.createFileAsync).toHaveBeenNthCalledWith(1, DIRECTORY_URI, "OrangePOS_Revenue_20261210", "text/csv");
    expect(mocks.createFileAsync).toHaveBeenNthCalledWith(2, DIRECTORY_URI, "orangepos-products-2026-12-10", xlsx.mimeType);
    expect(result.files).toHaveLength(2);
    expect(result.notice).toContain(result.files[1]?.uri);
  });

  it("saves an app Documents XLSX beside an existing file instead of overwriting it", async () => {
    mocks.getInfoAsync.mockImplementation(async (uri: string) => ({ exists: uri.endsWith("report.xlsx"), isDirectory: false }));

    const saved = await writeBinaryFileToAppDocuments("report.xlsx", new Uint8Array([80, 75]), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");

    expect(saved.fileName).toBe("report (2).xlsx");
    expect(saved.uri).toBe("file:///app-documents/report (2).xlsx");
    expect(mocks.writeAsStringAsync).toHaveBeenCalledWith(saved.uri, "UEs=", { encoding: "base64" });
  });
});
