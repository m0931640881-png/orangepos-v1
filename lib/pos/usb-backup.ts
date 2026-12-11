import * as Crypto from "expo-crypto";
import * as DocumentPicker from "expo-document-picker";
import { createPosBackupJsonPayload, restorePosBackup } from "./backup-files";
import { MAX_BACKUP_CHARACTERS, parsePosBackup } from "./backup";
import { exportEmployeeCredentialRecords, type EmployeeCredentialRecord } from "./credentials";
import type { PosState } from "./types";
import { createSalesReportCsv, createSalesReportFileName } from "./usb-sales-report";
import {
  createFullBackupFileName,
  createUsbPosBackupEnvelope,
  getFullBackupTimestamp,
  parseUsbPosBackup,
  selectLatestFullBackupEntry,
  type UsbBackupDirectoryEntry,
  type UsbPosBackup,
} from "./usb-backup-format";
import {
  getUsbBackupDirectoryUri,
  listLocalStorageDirectory,
  readLocalStorageTextFile,
  requestLocalStorageDirectory,
  writeBackupFilesToBoundDirectoryOrLocal,
  type BackupTextFile,
} from "./usb-storage";
import { getRemoteOrderDirectoryUri, writeRemoteSharedBackupFiles } from "./remote-order-storage";

export { parseUsbPosBackup } from "./usb-backup-format";
export type { UsbPosBackup } from "./usb-backup-format";

export type SelectedUsbPosBackup = { backup: UsbPosBackup; fileName: string };
export type UsbBackupFileSet = {
  backup: { fileName: string; json: string };
  csvFileName: string;
  csvContent: string;
  files: BackupTextFile[];
};

export async function createUsbPosBackupJson(state: PosState, sourceMachineCode: string): Promise<{ fileName: string; json: string }> {
  if (!/^\d{4}$/.test(sourceMachineCode)) throw new Error("裝置申請碼無效，備份未建立。");
  const payload = parsePosBackup(await createPosBackupJsonPayload(state));
  const backupId = Array.from(await Crypto.getRandomBytesAsync(16), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const createdAt = new Date();
  const employeeIds = (payload.state.employees ?? []).map((employee) => employee.id);
  const employeeCredentials: Record<string, EmployeeCredentialRecord> = await exportEmployeeCredentialRecords(employeeIds);
  const json = createUsbPosBackupEnvelope(payload, backupId, sourceMachineCode, createdAt.toISOString(), employeeCredentials);
  return { fileName: createFullBackupFileName(createdAt), json };
}

export async function createUsbPosBackupFileSet(state: PosState, sourceMachineCode: string): Promise<UsbBackupFileSet> {
  const backup = await createUsbPosBackupJson(state, sourceMachineCode);
  const dateCode = /_(\d{8})\.json$/u.exec(backup.fileName)?.[1];
  if (!dateCode) throw new Error("全機備份檔名日期無效，備份檔未建立。");
  const csvFileName = createSalesReportFileName(new Date(Number(dateCode.slice(0, 4)), Number(dateCode.slice(4, 6)) - 1, Number(dateCode.slice(6, 8))));
  const csvContent = createSalesReportCsv(state.orders);
  const files: BackupTextFile[] = [
    { fileName: backup.fileName, content: backup.json, mimeType: "application/json" },
    { fileName: csvFileName, content: csvContent, mimeType: "text/csv" },
  ];
  return { backup, csvFileName, csvContent, files };
}

export async function writeUsbPosBackupFileSet(files: readonly BackupTextFile[]): Promise<string> {
  const primaryResult = await writeBackupFilesToBoundDirectoryOrLocal([...files]);
  let notice = primaryResult.destination === "usb"
    ? `全機 JSON 與營業 CSV 已寫入 USB：${primaryResult.fileNames.join("、")}`
    : primaryResult.notice;
  try {
    const [remoteDirectoryUri, usbDirectoryUri] = await Promise.all([getRemoteOrderDirectoryUri(), getUsbBackupDirectoryUri()]);
    if (remoteDirectoryUri && remoteDirectoryUri !== usbDirectoryUri) {
      const written = await writeRemoteSharedBackupFiles(files);
      if (written) notice += "；亦已同步保存至 OrangePOS 共享資料夾";
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    notice += `；OrangePOS 共享目錄備份失敗：${detail}`;
  }
  return notice;
}

export async function saveUsbPosBackup(state: PosState, machineCode: string): Promise<string> {
  const fileSet = await createUsbPosBackupFileSet(state, machineCode);
  return writeUsbPosBackupFileSet(fileSet.files);
}

function leafNameFromSafUri(uri: string): string {
  let decoded = uri;
  try { decoded = decodeURIComponent(uri); } catch { /* Preserve raw URI for providers using nonstandard escapes. */ }
  const finalSegment = decoded.split("/").pop() ?? "";
  return finalSegment.split(":").pop() ?? "";
}

function enforceBackupSize(text: string, size?: number): void {
  if ((typeof size === "number" && size > MAX_BACKUP_CHARACTERS) || text.length > MAX_BACKUP_CHARACTERS) {
    throw new Error("備份檔超過 64 MB，無法匯入。");
  }
}

async function readAndParse(uri: string, fileName: string, size?: number): Promise<SelectedUsbPosBackup> {
  if (!getFullBackupTimestamp(fileName)) throw new Error("檔名不符合 OrangePOS_全機備份_YYYYMMDD.json 格式；尚未讀取或還原。");
  if (typeof size === "number" && size > MAX_BACKUP_CHARACTERS) throw new Error("備份檔超過 64 MB，無法匯入。");
  const text = await readLocalStorageTextFile(uri, MAX_BACKUP_CHARACTERS);
  enforceBackupSize(text, size);
  return { backup: parseUsbPosBackup(text), fileName };
}

export async function scanLatestUsbPosBackup(): Promise<SelectedUsbPosBackup | null> {
  const directoryUri = await requestLocalStorageDirectory();
  if (!directoryUri) return null;
  const uris = await listLocalStorageDirectory(directoryUri);
  const entries: UsbBackupDirectoryEntry[] = uris.map((uri) => ({ uri, name: leafNameFromSafUri(uri) }));
  const latest = selectLatestFullBackupEntry(entries);
  if (!latest) throw new Error("所選 USB／本機資料夾中找不到 OrangePOS_全機備份_YYYYMMDD.json。");
  return readAndParse(latest.uri, latest.name);
}

export async function selectUsbPosBackupManually(): Promise<SelectedUsbPosBackup | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: ["application/json", "text/json"],
    copyToCacheDirectory: false,
    multiple: false,
  });
  if (result.canceled || !result.assets[0]) return null;
  const asset = result.assets[0];
  if (!getFullBackupTimestamp(asset.name)) throw new Error("請選取 OrangePOS_全機備份_YYYYMMDD.json 格式的本機／USB JSON 檔案（亦支援舊格式）。");
  return readAndParse(asset.uri, asset.name, asset.size);
}

export { restorePosBackup };
