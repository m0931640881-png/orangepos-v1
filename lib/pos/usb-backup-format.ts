import { z } from "zod";
import { MAX_BACKUP_CHARACTERS, parsePosBackup, type PosBackup } from "./backup";
import type { EmployeeCredentialRecord } from "./credentials";

export const FULL_BACKUP_PREFIX = "OrangePOS_全機備份_";
export const LEGACY_FULL_BACKUP_PREFIX = "OrangePOS_FullBackup_";
const FORMAT = "orangepos-usb-backup";
const FORMAT_VERSION = 1;
const BACKUP_FILE_PATTERN = /^OrangePOS_全機備份_(\d{8})(?: \(\d+\))?\.json$/u;
const LEGACY_BACKUP_FILE_PATTERN = /^OrangePOS_FullBackup_(\d{8})_(\d{4})\.json$/;

const credentialSchema = z.object({
  version: z.literal(2),
  kind: z.literal("pin"),
  salt: z.string().regex(/^[a-f0-9]{32}$/i),
  verifier: z.string().regex(/^[a-f0-9]{64}$/i),
}).strict();
const envelopeSchema = z.object({
  format: z.literal(FORMAT),
  version: z.literal(FORMAT_VERSION),
  backupId: z.string().regex(/^[a-f0-9]{32}$/i),
  sourceMachineCode: z.string().regex(/^\d{4}$/),
  createdAt: z.string().datetime(),
  payload: z.unknown(),
  employeeCredentials: z.record(z.string().min(1).max(200), credentialSchema),
}).strict();

export type UsbPosBackup = {
  backupId: string;
  sourceMachineCode: string;
  createdAt: string;
  payload: PosBackup;
  employeeCredentials: Record<string, EmployeeCredentialRecord>;
};
export type UsbBackupDirectoryEntry = { name: string; uri: string };

export function createFullBackupFileName(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${FULL_BACKUP_PREFIX}${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}.json`;
}

export function getFullBackupTimestamp(fileName: string): string | null {
  const currentMatch = BACKUP_FILE_PATTERN.exec(fileName);
  const legacyMatch = LEGACY_BACKUP_FILE_PATTERN.exec(fileName);
  if (!currentMatch && !legacyMatch) return null;
  const datePart = (currentMatch ?? legacyMatch)![1];
  const timePart = currentMatch ? "2359" : legacyMatch![2];
  const year = Number(datePart.slice(0, 4));
  const month = Number(datePart.slice(4, 6));
  const day = Number(datePart.slice(6, 8));
  const hour = Number(timePart.slice(0, 2));
  const minute = Number(timePart.slice(2, 4));
  const parsed = new Date(year, month - 1, day, hour, minute);
  if (parsed.getFullYear() !== year || parsed.getMonth() !== month - 1 || parsed.getDate() !== day || parsed.getHours() !== hour || parsed.getMinutes() !== minute) return null;
  return `${datePart}_${timePart}`;
}

export function selectLatestFullBackupEntry(entries: readonly UsbBackupDirectoryEntry[]): UsbBackupDirectoryEntry | null {
  const duplicateOrdinal = (name: string) => Number(/ \((\d+)\)\.json$/u.exec(name)?.[1] ?? 1);
  return entries
    .filter((entry) => getFullBackupTimestamp(entry.name) !== null)
    .slice()
    .sort((left, right) => (getFullBackupTimestamp(right.name) ?? "").localeCompare(getFullBackupTimestamp(left.name) ?? "") || duplicateOrdinal(right.name) - duplicateOrdinal(left.name))[0] ?? null;
}

export function parseUsbPosBackup(text: string): UsbPosBackup {
  if (text.length > MAX_BACKUP_CHARACTERS) throw new Error("備份檔超過 64 MB，無法匯入。");
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("檔案不是有效的 USB JSON 備份。");
  }
  const parsed = envelopeSchema.safeParse(raw);
  if (!parsed.success) throw new Error("USB 備份格式或欄位無效；尚未變更本機資料。");
  const payload = parsePosBackup(JSON.stringify(parsed.data.payload));
  const employeeIds = new Set((payload.state.employees ?? []).map((employee) => employee.id));
  for (const employeeId of Object.keys(parsed.data.employeeCredentials)) {
    if (!employeeIds.has(employeeId)) throw new Error("備份內的 PIN 憑證無法對應員工；還原已拒絕。");
  }
  return { ...parsed.data, payload } as UsbPosBackup;
}

export function createUsbPosBackupEnvelope(
  payload: PosBackup,
  backupId: string,
  sourceMachineCode: string,
  createdAt: string,
  employeeCredentials: Record<string, EmployeeCredentialRecord>,
): string {
  const envelope = {
    format: FORMAT,
    version: FORMAT_VERSION,
    backupId,
    sourceMachineCode,
    createdAt,
    payload,
    employeeCredentials,
  };
  const json = JSON.stringify(envelope, null, 2);
  if (json.length > MAX_BACKUP_CHARACTERS) throw new Error("備份檔超過 64 MB，無法建立。");
  parseUsbPosBackup(json);
  return json;
}
