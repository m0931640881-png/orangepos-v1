import * as Crypto from "expo-crypto";
import * as DocumentPicker from "expo-document-picker";
import { createPosBackupJsonPayload, restorePosBackup } from "./backup-files";
import { MAX_BACKUP_CHARACTERS, parsePosBackup } from "./backup";
import { exportEmployeeCredentialRecords, type EmployeeCredentialRecord } from "./credentials";
import type { PosState } from "./types";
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
  listLocalStorageDirectory,
  readLocalStorageTextFile,
  requestLocalStorageDirectory,
  writeTextFileToLocalStorageDirectory,
} from "./usb-storage";

export { parseUsbPosBackup } from "./usb-backup-format";
export type { UsbPosBackup } from "./usb-backup-format";

export type SelectedUsbPosBackup = { backup: UsbPosBackup; fileName: string };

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

export async function saveUsbPosBackup(state: PosState, machineCode: string): Promise<string> {
  const backup = await createUsbPosBackupJson(state, machineCode);
  const directoryUri = await requestLocalStorageDirectory();
  if (!directoryUri) throw new Error("未選擇 USB／本機資料夾，備份未寫入。");
  await writeTextFileToLocalStorageDirectory(directoryUri, backup.fileName, backup.json, "application/json");
  return `整機 JSON 備份已保存：${backup.fileName}`;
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
  if (!getFullBackupTimestamp(fileName)) throw new Error("檔名不符合 OrangePOS_FullBackup_YYYYMMDD_HHmm.json 格式；尚未讀取或還原。");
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
  if (!latest) throw new Error("所選 USB／本機資料夾中找不到 OrangePOS_FullBackup_YYYYMMDD_HHmm.json。");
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
  if (!getFullBackupTimestamp(asset.name)) throw new Error("請選取 OrangePOS_FullBackup_YYYYMMDD_HHmm.json 格式的本機／USB JSON 檔案。");
  return readAndParse(asset.uri, asset.name, asset.size);
}

export { restorePosBackup };
