import * as XLSX from "xlsx";
import { MAX_BACKUP_CHARACTERS, POS_BACKUP_FORMAT, parsePosBackup, type PosBackup } from "./backup";

export const POS_BACKUP_XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const MAX_BACKUP_BYTES = 64 * 1024 * 1024;
const CELL_CHUNK_SIZE = 30_000;
const META_SHEET = "備份資訊";
const STATE_SHEET = "POS資料";
const IMAGE_SHEET = "商品圖片資料";

type CellRow = unknown[];

function chunkText(value: string): string[] {
  const chunks: string[] = [];
  for (let offset = 0; offset < value.length; offset += CELL_CHUNK_SIZE) {
    chunks.push(value.slice(offset, offset + CELL_CHUNK_SIZE));
  }
  return chunks.length ? chunks : [""];
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function readSheet(workbook: XLSX.WorkBook, sheetName: string): CellRow[] {
  const worksheet = workbook.Sheets[sheetName];
  if (!worksheet) throw new Error("Excel 備份缺少必要工作表，尚未變更本機資料。");
  return XLSX.utils.sheet_to_json<CellRow>(worksheet, { header: 1, raw: true, defval: "" });
}

function getText(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function getInteger(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) ? value : null;
}

function getChunkedText(rows: CellRow[], header: string[], keyColumn: number, indexColumn: number, totalColumn: number, valueColumn: number): Map<string, string> {
  const groups = new Map<string, { total: number; chunks: Map<number, string> }>();
  for (const row of rows.slice(1)) {
    if (row.every((value) => value === "" || value === undefined || value === null)) continue;
    const key = getText(row[keyColumn]);
    const index = getInteger(row[indexColumn]);
    const total = getInteger(row[totalColumn]);
    const value = getText(row[valueColumn]);
    if (!key || index === null || total === null || index < 1 || total < 1 || index > total || value === null || value.length > CELL_CHUNK_SIZE) {
      throw new Error(`Excel 備份「${header[0]}」資料區塊格式錯誤，尚未變更本機資料。`);
    }
    const group = groups.get(key) ?? { total, chunks: new Map<number, string>() };
    if (group.total !== total || group.chunks.has(index)) throw new Error("Excel 備份資料區塊重複或數量不一致，尚未變更本機資料。");
    group.chunks.set(index, value);
    groups.set(key, group);
  }
  const result = new Map<string, string>();
  for (const [key, group] of groups) {
    if (group.chunks.size !== group.total) throw new Error("Excel 備份資料區塊不完整，尚未變更本機資料。");
    let value = "";
    for (let index = 1; index <= group.total; index += 1) {
      const chunk = group.chunks.get(index);
      if (chunk === undefined) throw new Error("Excel 備份資料區塊不完整，尚未變更本機資料。");
      value += chunk;
    }
    result.set(key, value);
  }
  return result;
}

export function buildPosBackupWorkbook(backup: PosBackup): Uint8Array {
  const workbook = XLSX.utils.book_new();
  workbook.Props = {
    Title: "橘點 POS 本機還原備份",
    Subject: "包含本機 POS 資料與商品圖片的 Excel 備份",
    Author: "橘點 POS",
    CreatedDate: new Date(backup.exportedAt),
  };
  const info = XLSX.utils.aoa_to_sheet([
    ["項目", "內容"],
    ["備份格式", POS_BACKUP_FORMAT],
    ["備份版本", backup.version],
    ["匯出時間", backup.exportedAt],
    ["還原說明", "請勿手動修改此活頁簿資料；橘點 POS 會在匯入前檢查內容。"],
  ]);
  info["!cols"] = [{ wch: 18 }, { wch: 64 }];
  XLSX.utils.book_append_sheet(workbook, info, META_SHEET);

  const stateRows: (string | number)[][] = [["資料項目", "區塊", "區塊總數", "資料內容"]];
  for (const [field, value] of Object.entries(backup.state)) {
    const chunks = chunkText(JSON.stringify(value));
    chunks.forEach((chunk, index) => stateRows.push([field, index + 1, chunks.length, chunk]));
  }
  const stateSheet = XLSX.utils.aoa_to_sheet(stateRows);
  stateSheet["!cols"] = [{ wch: 26 }, { wch: 10 }, { wch: 12 }, { wch: 80 }];
  XLSX.utils.book_append_sheet(workbook, stateSheet, STATE_SHEET);

  const imageRows: (string | number)[][] = [["圖片路徑識別", "MIME 類型", "區塊", "區塊總數", "Base64 圖片資料"]];
  for (const [uri, dataUri] of Object.entries(backup.images)) {
    const match = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/]*={0,2})$/.exec(dataUri);
    if (!match) throw new Error("備份內含無效的商品圖片，無法建立 Excel 備份。");
    const chunks = chunkText(match[2]);
    chunks.forEach((chunk, index) => imageRows.push([uri, match[1], index + 1, chunks.length, chunk]));
  }
  const imageSheet = XLSX.utils.aoa_to_sheet(imageRows);
  imageSheet["!cols"] = [{ wch: 48 }, { wch: 22 }, { wch: 10 }, { wch: 12 }, { wch: 80 }];
  XLSX.utils.book_append_sheet(workbook, imageSheet, IMAGE_SHEET);

  const output = XLSX.write(workbook, { bookType: "xlsx", type: "array", compression: true });
  const bytes = output instanceof ArrayBuffer ? new Uint8Array(output) : new Uint8Array(output as Uint8Array);
  if (bytes.byteLength > MAX_BACKUP_BYTES) throw new Error("Excel 備份檔超過 64 MB，請減少商品圖片或訂單資料後再匯出。");
  return bytes;
}

export function parsePosBackupWorkbook(bytes: Uint8Array): PosBackup {
  if (bytes.byteLength > MAX_BACKUP_BYTES) throw new Error("備份檔超過 64 MB，無法匯入。");
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(bytes, { type: "array", cellDates: false });
  } catch {
    throw new Error("檔案不是有效的橘點 POS Excel 備份，尚未變更本機資料。");
  }
  const infoRows = readSheet(workbook, META_SHEET);
  const metadata = new Map<string, unknown>();
  for (const row of infoRows.slice(1)) {
    const key = getText(row[0]);
    if (!key) continue;
    if (metadata.has(key)) throw new Error("Excel 備份資訊重複，尚未變更本機資料。");
    metadata.set(key, row[1]);
  }
  if (metadata.get("備份格式") !== POS_BACKUP_FORMAT) throw new Error("檔案不是橘點 POS Excel 備份，尚未變更本機資料。");
  const version = getInteger(metadata.get("備份版本"));
  const exportedAt = getText(metadata.get("匯出時間"));
  if (version === null || !exportedAt) throw new Error("Excel 備份資訊不完整，尚未變更本機資料。");

  const stateParts = getChunkedText(readSheet(workbook, STATE_SHEET), ["資料項目"], 0, 1, 2, 3);
  const state: Record<string, unknown> = {};
  let totalCharacters = 0;
  for (const [field, text] of stateParts) {
    totalCharacters += text.length;
    if (totalCharacters > MAX_BACKUP_CHARACTERS) throw new Error("備份檔展開後超過 64 MB，無法匯入。");
    try {
      state[field] = JSON.parse(text);
    } catch {
      throw new Error("Excel 備份的 POS 資料無法解析，尚未變更本機資料。");
    }
  }

  const imageRows = readSheet(workbook, IMAGE_SHEET);
  const imageInput = new Map<string, { mime: string; total: number; chunks: Map<number, string> }>();
  for (const row of imageRows.slice(1)) {
    if (row.every((value) => value === "" || value === undefined || value === null)) continue;
    const uri = getText(row[0]);
    const mime = getText(row[1]);
    const index = getInteger(row[2]);
    const total = getInteger(row[3]);
    const chunk = getText(row[4]);
    if (!uri || !mime || !/^image\/(?:jpeg|png|webp|gif)$/.test(mime) || index === null || total === null || index < 1 || total < 1 || index > total || chunk === null || chunk.length > CELL_CHUNK_SIZE) {
      throw new Error("Excel 備份的商品圖片區塊格式錯誤，尚未變更本機資料。");
    }
    const item = imageInput.get(uri) ?? { mime, total, chunks: new Map<number, string>() };
    if (item.mime !== mime || item.total !== total || item.chunks.has(index)) throw new Error("Excel 備份的商品圖片區塊重複或不一致，尚未變更本機資料。");
    item.chunks.set(index, chunk);
    imageInput.set(uri, item);
  }
  const images: Record<string, string> = {};
  for (const [uri, item] of imageInput) {
    if (item.chunks.size !== item.total) throw new Error("Excel 備份的商品圖片不完整，尚未變更本機資料。");
    let base64 = "";
    for (let index = 1; index <= item.total; index += 1) {
      const chunk = item.chunks.get(index);
      if (chunk === undefined) throw new Error("Excel 備份的商品圖片不完整，尚未變更本機資料。");
      base64 += chunk;
    }
    totalCharacters += base64.length;
    if (totalCharacters > MAX_BACKUP_CHARACTERS) throw new Error("備份檔展開後超過 64 MB，無法匯入。");
    images[uri] = `data:${item.mime};base64,${base64}`;
  }
  return parsePosBackup(JSON.stringify({ format: POS_BACKUP_FORMAT, version, exportedAt, state, images }));
}

export function isPosBackupWorkbook(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;
}

export function bytesAsArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return toArrayBuffer(bytes);
}
