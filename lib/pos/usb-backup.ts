import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Crypto from "expo-crypto";
import * as DocumentPicker from "expo-document-picker";
import { File, Paths } from "expo-file-system";
import * as LegacyFileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { Platform } from "react-native";
import { z } from "zod";
import { createPosBackupJsonFile } from "./backup-files";
import { MAX_BACKUP_CHARACTERS, parsePosBackup, type PosBackup } from "./backup";
import { exportEmployeeCredentialRecords, type EmployeeCredentialRecord } from "./credentials";
import type { PosState } from "./types";

const FORMAT = "orangepos-usb-backup";
const FORMAT_VERSION = 1;
const USED_IDS_KEY = "orangepos.usb-backup.used-ids.v1";
const USED_ID_PREFIX = "orangepos.usb-backup.used-id.v1.";
let usedIdWriteQueue: Promise<void> = Promise.resolve();
const credentialSchema = z.object({ version: z.literal(2), kind: z.literal("pin"), salt: z.string().regex(/^[a-f0-9]{32}$/i), verifier: z.string().regex(/^[a-f0-9]{64}$/i) }).strict();
const envelopeSchema = z.object({
  format: z.literal(FORMAT),
  version: z.literal(FORMAT_VERSION),
  backupId: z.string().regex(/^[a-f0-9]{32}$/i),
  sourceMachineCode: z.string().regex(/^\d{4}$/),
  createdAt: z.string().datetime(),
  payload: z.unknown(),
  employeeCredentials: z.record(z.string().min(1).max(200), credentialSchema),
}).strict();
export type UsbPosBackup = { backupId: string; sourceMachineCode: string; createdAt: string; payload: PosBackup; employeeCredentials: Record<string, EmployeeCredentialRecord> };

function localStamp(date: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}_${p(date.getHours())}${p(date.getMinutes())}`;
}

export function parseUsbPosBackup(text: string): UsbPosBackup {
  if (text.length > MAX_BACKUP_CHARACTERS) throw new Error("備份檔超過 64 MB，無法匯入。");
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new Error("檔案不是有效的 USB JSON 備份。"); }
  const parsed = envelopeSchema.safeParse(raw);
  if (!parsed.success) throw new Error("USB 備份格式或欄位無效；尚未變更本機資料。");
  const payload = parsePosBackup(JSON.stringify(parsed.data.payload));
  const employeeIds = new Set((payload.state.employees ?? []).map((employee) => employee.id));
  for (const employeeId of Object.keys(parsed.data.employeeCredentials)) {
    if (!employeeIds.has(employeeId)) throw new Error("備份內的 PIN 憑證無法對應員工；還原已拒絕。");
  }
  return { ...parsed.data, payload } as UsbPosBackup;
}

export async function createUsbPosBackupJson(state: PosState, sourceMachineCode: string): Promise<{ fileName: string; json: string }> {
  if (!/^\d{4}$/.test(sourceMachineCode)) throw new Error("裝置申請碼無效，備份未建立。");
  const core = await createPosBackupJsonFile(state);
  const payload = JSON.parse(core.json) as PosBackup;
  const employeeIds = (payload.state.employees ?? []).map((employee) => employee.id);
  const employeeCredentials = await exportEmployeeCredentialRecords(employeeIds);
  const envelope = {
    format: FORMAT,
    version: FORMAT_VERSION,
    backupId: await Crypto.getRandomBytesAsync(16).then((bytes) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")),
    sourceMachineCode,
    createdAt: new Date().toISOString(),
    payload,
    employeeCredentials,
  };
  const json = JSON.stringify(envelope, null, 2);
  if (json.length > MAX_BACKUP_CHARACTERS) throw new Error("備份檔超過 64 MB，無法建立。");
  parseUsbPosBackup(json);
  return { fileName: `OrangePOS_Backup_${localStamp(new Date())}.json`, json };
}

export async function saveUsbPosBackup(state: PosState, machineCode: string): Promise<string> {
  const backup = await createUsbPosBackupJson(state, machineCode);
  if (Platform.OS === "android") {
    try {
      const saf = LegacyFileSystem.StorageAccessFramework;
      if (typeof saf.requestDirectoryPermissionsAsync !== "function") throw new Error("SAF_UNAVAILABLE");
      const permission = await saf.requestDirectoryPermissionsAsync();
      if (!permission.granted) throw new Error("未選擇資料夾，備份未寫入。");
      const uri = await saf.createFileAsync(permission.directoryUri, backup.fileName, "application/json");
      await saf.writeAsStringAsync(uri, backup.json, { encoding: LegacyFileSystem.EncodingType.UTF8 });
      return `已保存 ${backup.fileName}`;
    } catch (error) {
      if (error instanceof Error && error.message === "未選擇資料夾，備份未寫入。") throw error;
      // SAF is unavailable or the selected target cannot be written: fall back to the system share sheet.
    }
  }
  const file = new File(Paths.cache, backup.fileName);
  file.write(backup.json);
  if (!(await Sharing.isAvailableAsync())) throw new Error("此裝置不支援 USB 資料夾存取或系統分享。");
  await Sharing.shareAsync(file.uri, { mimeType: "application/json", dialogTitle: "保存 OrangePOS JSON 備份", UTI: "public.json" });
  return `已分享 ${backup.fileName}`;
}

export async function selectUsbPosBackup(): Promise<UsbPosBackup | null> {
  const result = await DocumentPicker.getDocumentAsync({ type: ["application/json", "text/json", "text/plain", "application/octet-stream"], copyToCacheDirectory: true, multiple: false });
  if (result.canceled || !result.assets[0]) return null;
  const asset = result.assets[0];
  if (asset.size !== undefined && asset.size > MAX_BACKUP_CHARACTERS) throw new Error("備份檔超過 64 MB，無法匯入。");
  const text = asset.file ? await asset.file.text() : await new File(asset.uri).text();
  return parseUsbPosBackup(text);
}

export async function isUsbBackupAlreadyUsed(backupId: string): Promise<boolean> {
  if (!/^[a-f0-9]{32}$/i.test(backupId)) throw new Error("備份識別碼無效，還原已拒絕。");
  if (await AsyncStorage.getItem(`${USED_ID_PREFIX}${backupId}`)) return true;
  const raw = await AsyncStorage.getItem(USED_IDS_KEY);
  if (!raw) return false;
  let ids: unknown;
  try { ids = JSON.parse(raw); } catch { throw new Error("本機備份還原紀錄損毀，為避免重複還原已停止操作。"); }
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== "string")) throw new Error("本機備份還原紀錄無效，為避免重複還原已停止操作。");
  return ids.includes(backupId);
}

export function markUsbBackupUsed(backupId: string): Promise<void> {
  const task = usedIdWriteQueue.then(async () => {
    if (!/^[a-f0-9]{32}$/i.test(backupId)) throw new Error("備份識別碼無效，還原已拒絕。");
    if (await isUsbBackupAlreadyUsed(backupId)) throw new Error("此備份已在本機還原過，拒絕重複還原。");
    await AsyncStorage.setItem(`${USED_ID_PREFIX}${backupId}`, "used");
  });
  usedIdWriteQueue = task.catch(() => undefined);
  return task;
}
