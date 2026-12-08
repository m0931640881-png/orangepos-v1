import * as SQLite from "expo-sqlite";
import { normalizePosState, type AttendanceRecord, type Order, type OrderStatus, type PosState } from "./types";
import { seedState } from "./seed";
import { createAsyncTaskQueue } from "./async-task-queue";

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;
let schemaPromise: Promise<void> | null = null;
let activeStoreId: string | null = null;
const enqueueDatabaseWrite = createAsyncTaskQueue();
const DB_NAME = "orangepos-local.db";
function storeDatabaseName(storeId: string | null = activeStoreId): string {
  return storeId ? `orangepos-local-store-${encodeURIComponent(storeId.trim().toLowerCase())}.db` : DB_NAME;
}
export function setActiveLocalBranchId(storeId: string, _migrateLegacy = false): void {
  const normalized = storeId.trim().toLowerCase();
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(normalized)) throw new Error("商家 ID 格式無效，無法切換本機資料空間。");
  if (activeStoreId !== normalized) { activeStoreId = normalized; dbPromise = null; schemaPromise = null; }
}
export function getActiveLocalBranchId(): string | null { return activeStoreId; }
const OPEN_QR_STATUSES = ["待接單", "已接單"] as const;
const ORDER_STATUS_SQL = "COALESCE(json_extract(value, '$.status'), json_extract(value, '$.statusHistory[#-1].status'), '已結帳')";

export type LocalAccessState = {
  employees: NonNullable<PosState["employees"]>;
  attendanceRecords: NonNullable<PosState["attendanceRecords"]>;
};

export type LocalOrderQuery = {
  startAt: string;
  endBefore: string;
  status?: OrderStatus | "全部";
  offset?: number;
  limit?: number;
  includeOpenQr?: boolean;
};

export type LocalOrderQueryResult = { orders: Order[]; total: number };
type SaveLocalStateOptions = { replaceOrders?: boolean; shouldCommit?: () => boolean };

function accessStateFrom(state: Partial<PosState>): LocalAccessState {
  const employees = Array.isArray(state.employees)
    ? state.employees.filter((employee) => employee && typeof employee.id === "string" && typeof employee.employeeNumber === "string" && typeof employee.name === "string")
    : [];
  const attendanceRecords = Array.isArray(state.attendanceRecords)
    ? state.attendanceRecords.filter((record) => record && typeof record.id === "string" && typeof record.employeeId === "string" && typeof record.clockIn === "string")
    : [];
  return { employees, attendanceRecords };
}

function normalizeAccessState(state: Partial<PosState>): LocalAccessState {
  const accessState = accessStateFrom(state);
  const owner = accessState.employees.find((employee) => employee.role === "owner") ?? accessState.employees[0];
  if (!owner || (owner.role === "owner" && owner.employeeNumber === "0000")) return accessState;
  return {
    ...accessState,
    employees: accessState.employees.map((employee) => employee.id === owner.id
      ? { ...employee, role: "owner", employeeNumber: "0000" }
      : employee),
  };
}

function mergeAttendanceRecords(incoming: AttendanceRecord[], latest: AttendanceRecord[]): AttendanceRecord[] {
  const merged = new Map(latest.map((record) => [record.id, record]));
  for (const record of incoming) {
    const existing = merged.get(record.id);
    if (!existing || record.clockOut || !existing.clockOut) merged.set(record.id, record);
  }
  return [...merged.values()].sort((left, right) => left.clockIn.localeCompare(right.clockIn));
}

async function getDb() {
  if (!dbPromise) dbPromise = SQLite.openDatabaseAsync(storeDatabaseName());
  return dbPromise;
}

async function ensureSchema() {
  if (!schemaPromise) {
    schemaPromise = (async () => {
      const db = await getDb();
      await db.execAsync(`PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS pos_data (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS pos_access (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS pos_orders (id TEXT PRIMARY KEY NOT NULL, created_at TEXT NOT NULL, value TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS pos_orders_created_at_idx ON pos_orders(created_at DESC);`);
    })().catch((error) => {
      schemaPromise = null;
      throw error;
    });
  }
  await schemaPromise;
}

/** Clears only the specified merchant's isolated POS/access/order database. */
export async function resetLocalDatabaseForStore(storeId: string): Promise<void> {
  setActiveLocalBranchId(storeId, false);
  await ensureSchema();
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    await db.runAsync("DELETE FROM pos_data");
    await db.runAsync("DELETE FROM pos_access");
    await db.runAsync("DELETE FROM pos_orders");
  });
}

async function readStoredAccessState(db: SQLite.SQLiteDatabase): Promise<LocalAccessState | null> {
  const stored = await db.getFirstAsync<{ value: string }>("SELECT value FROM pos_access WHERE key = 'state'");
  if (!stored?.value) return null;
  const parsed = JSON.parse(stored.value) as Partial<PosState>;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("本機登入資料格式無效。");
  if (parsed.employees !== undefined && !Array.isArray(parsed.employees)) throw new Error("本機員工資料格式無效，無法登入。");
  if (parsed.attendanceRecords !== undefined && !Array.isArray(parsed.attendanceRecords)) throw new Error("本機考勤資料格式無效，無法登入。");
  return normalizeAccessState(parsed);
}

async function readLegacyAccessState(db: SQLite.SQLiteDatabase): Promise<LocalAccessState | null> {
  const legacy = await db.getFirstAsync<{ employees: string | null; attendanceRecords: string | null }>(
    "SELECT json_extract(value, '$.employees') AS employees, json_extract(value, '$.attendanceRecords') AS attendanceRecords FROM pos_data WHERE key = 'state'",
  );
  if (!legacy) return null;
  const employees: unknown = legacy.employees ? JSON.parse(legacy.employees) : [];
  const attendanceRecords: unknown = legacy.attendanceRecords ? JSON.parse(legacy.attendanceRecords) : [];
  if (!Array.isArray(employees)) throw new Error("本機員工資料格式無效，無法登入。");
  if (!Array.isArray(attendanceRecords)) throw new Error("本機考勤資料格式無效，無法登入。");
  return normalizeAccessState({ employees: employees as PosState["employees"], attendanceRecords: attendanceRecords as PosState["attendanceRecords"] });
}

async function loadOperationalOrders(db: SQLite.SQLiteDatabase, activeQrOrderId?: string): Promise<Order[]> {
  const values: (string | number)[] = [];
  let where = `COALESCE(json_extract(value, '$.source'), 'pos') = 'qr' AND ${ORDER_STATUS_SQL} IN (?, ?)`;
  values.push(...OPEN_QR_STATUSES);
  if (activeQrOrderId) {
    where = `id = ? OR (${where})`;
    values.unshift(activeQrOrderId);
  }
  const rows = await db.getAllAsync<{ value: string }>(`SELECT value FROM pos_orders WHERE ${where} ORDER BY created_at DESC`, ...values);
  return rows.map((row) => JSON.parse(row.value) as Order);
}

async function getOrderCountsByMode(db: SQLite.SQLiteDatabase): Promise<Record<string, number>> {
  const rows = await db.getAllAsync<{ mode: string | null; count: number }>(
    "SELECT json_extract(value, '$.mode') AS mode, COUNT(*) AS count FROM pos_orders GROUP BY json_extract(value, '$.mode')",
  );
  return Object.fromEntries(rows.filter((row) => row.mode).map((row) => [row.mode as string, Number(row.count) || 0]));
}

export async function initLocalDatabase(): Promise<PosState> {
  await ensureSchema();
  const db = await getDb();
  const stored = await db.getFirstAsync<{ value: string }>("SELECT value FROM pos_data WHERE key = 'state'");
  if (stored?.value) {
    const state = JSON.parse(stored.value) as PosState;
    // Import rows written by older versions that kept orders inside the state JSON.
    if (Array.isArray(state.orders) && state.orders.length) await saveLocalState(state);
    const accessState = await loadLocalAccessState();
    const operationalOrders = await loadOperationalOrders(db, state.activeQrOrderId);
    const orderCounts = await getOrderCountsByMode(db);
    const savedNext = state.pickupNumberNext;
    const nextPickupNumber = (mode: "內用" | "外帶" | "電話") => {
      const saved = savedNext?.[mode];
      return typeof saved === "number" && Number.isSafeInteger(saved) && saved >= 1 ? saved : (orderCounts[mode] ?? 0) + 1;
    };
    const pickupNumberNext = {
      "內用": nextPickupNumber("內用"),
      "外帶": nextPickupNumber("外帶"),
      "電話": nextPickupNumber("電話"),
    };
    const combined = { ...state, ...accessState, pickupNumberNext, orders: operationalOrders };
    const normalized = normalizePosState(combined);
    const raw = state as PosState & Record<string, unknown>;
    const needsLegacyCleanup = "printerSettings" in raw || "cashDrawerCommandCount" in raw || "cashDrawerOperations" in raw
      || state.products.some((product) => "printLabel" in (product as object))
      || (Array.isArray(raw.pendingPrinterJobs) && raw.pendingPrinterJobs.length > 0)
      || !state.einvoiceSettings && Boolean((raw.printerSettings as { invoice?: unknown } | undefined)?.invoice);
    if (needsLegacyCleanup) await saveLocalState(normalized);
    return normalized;
  }
  await saveLocalState(seedState);
  return seedState;
}

/** Reads only the small employee/attendance snapshot required before login. */
export async function loadLocalAccessState(): Promise<LocalAccessState> {
  await ensureSchema();
  const db = await getDb();
  const accessState = await readStoredAccessState(db);
  if (accessState) return accessState;

  // One-time migration for databases created before the access snapshot existed.
  const migrated = await readLegacyAccessState(db) ?? normalizeAccessState(seedState);
  await enqueueDatabaseWrite(async () => {
    await db.runAsync("INSERT OR IGNORE INTO pos_access(key, value) VALUES('state', ?)", JSON.stringify(migrated));
  });
  return migrated;
}

/** Updates only the local employee/attendance access snapshot; it never reads or writes POS orders or revenue. */
export async function saveLocalAccessState(state: LocalAccessState): Promise<LocalAccessState> {
  return enqueueDatabaseWrite(async () => {
    await ensureSchema();
    const db = await getDb();
    const normalized = normalizeAccessState(state);
    await db.runAsync(
      "INSERT INTO pos_access(key, value) VALUES('state', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      JSON.stringify(normalized),
    );
    return normalized;
  });
}

/** Writes a clock-in to the small access snapshot, without reading or rewriting POS data or orders. */
export async function recordLocalAttendanceClockIn(employeeId: string, record: AttendanceRecord): Promise<LocalAccessState> {
  return enqueueDatabaseWrite(async () => {
    await ensureSchema();
    const db = await getDb();
    let updatedAccessState: LocalAccessState | null = null;
    await db.withTransactionAsync(async () => {
      const stored = await db.getFirstAsync<{ value: string }>("SELECT value FROM pos_access WHERE key = 'state'");
      let accessState: LocalAccessState;
      if (stored?.value) {
        accessState = normalizeAccessState(JSON.parse(stored.value) as Partial<PosState>);
      } else {
        accessState = await readLegacyAccessState(db) ?? normalizeAccessState(seedState);
      }
      const employee = accessState.employees.find((item) => item.id === employeeId && item.active !== false);
      if (!employee) throw new Error("找不到有效員工，請重新選擇。");
      if (accessState.attendanceRecords.some((item) => item.employeeId === employeeId && !item.clockOut)) {
        throw new Error("此員工已有未完成的上班打卡，請先下班打卡。");
      }
      const attendanceRecords = [...accessState.attendanceRecords, record];
      updatedAccessState = { employees: accessState.employees, attendanceRecords };
      await db.runAsync(
        "INSERT INTO pos_access(key, value) VALUES('state', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        JSON.stringify(updatedAccessState),
      );
    });
    if (!updatedAccessState) throw new Error("上班打卡未能保存。");
    return updatedAccessState;
  });
}

/** Reads matching rows from SQLite; it never materializes the full order table on login. */
export async function queryLocalOrders(query: LocalOrderQuery): Promise<LocalOrderQueryResult> {
  const startAt = Date.parse(query.startAt);
  const endBefore = Date.parse(query.endBefore);
  if (!Number.isFinite(startAt) || !Number.isFinite(endBefore) || startAt >= endBefore) {
    throw new Error("訂單查詢日期無效，請重新選擇起訖日期。");
  }
  await ensureSchema();
  const db = await getDb();
  const clauses = ["created_at >= ?", "created_at < ?"];
  const params: (string | number)[] = [query.startAt, query.endBefore];
  if (!query.includeOpenQr) {
    clauses.push(`NOT (COALESCE(json_extract(value, '$.source'), 'pos') = 'qr' AND ${ORDER_STATUS_SQL} IN (?, ?))`);
    params.push(...OPEN_QR_STATUSES);
  }
  if (query.status && query.status !== "全部") {
    clauses.push(`${ORDER_STATUS_SQL} = ?`);
    params.push(query.status);
  }
  const where = clauses.join(" AND ");
  const count = await db.getFirstAsync<{ total: number }>(`SELECT COUNT(*) AS total FROM pos_orders WHERE ${where}`, ...params);
  let selectSql = `SELECT value FROM pos_orders WHERE ${where} ORDER BY created_at DESC`;
  const selectParams = [...params];
  if (Number.isInteger(query.limit) && (query.limit as number) >= 0) {
    selectSql += " LIMIT ? OFFSET ?";
    selectParams.push(query.limit as number, Math.max(0, Math.floor(query.offset ?? 0)));
  } else if (Number.isInteger(query.offset) && (query.offset as number) > 0) {
    selectSql += " LIMIT -1 OFFSET ?";
    selectParams.push(Math.floor(query.offset as number));
  }
  const rows = await db.getAllAsync<{ value: string }>(selectSql, ...selectParams);
  return { orders: rows.map((row) => JSON.parse(row.value) as Order), total: Number(count?.total) || 0 };
}

/** Reads every persisted order for a complete USB backup, including history and open QR orders. */
export async function queryAllLocalOrders(): Promise<Order[]> {
  await ensureSchema();
  const db = await getDb();
  const rows = await db.getAllAsync<{ value: string }>("SELECT value FROM pos_orders ORDER BY created_at DESC");
  return rows.map((row) => JSON.parse(row.value) as Order);
}

export async function getLocalOrderById(orderId: string): Promise<Order | null> {
  await ensureSchema();
  const db = await getDb();
  const row = await db.getFirstAsync<{ value: string }>("SELECT value FROM pos_orders WHERE id = ?", orderId);
  return row?.value ? JSON.parse(row.value) as Order : null;
}

/** Persists state metadata and upserts only supplied orders; partial lists never erase history. */
export async function saveLocalState(state: PosState, options: SaveLocalStateOptions = {}) {
  return enqueueDatabaseWrite(async () => {
    await ensureSchema();
    const db = await getDb();
    const orders = state.orders.map((order) => ({ id: order.id, createdAt: order.createdAt, value: JSON.stringify(order) }));
    await db.withTransactionAsync(async () => {
      if (options.shouldCommit && !options.shouldCommit()) throw new Error("登入工作階段已變更，未保存 POS 資料。");
      const existingAccess = await readStoredAccessState(db);
      const incomingAccess = accessStateFrom(state);
      const accessState = {
        employees: incomingAccess.employees,
        attendanceRecords: mergeAttendanceRecords(incomingAccess.attendanceRecords, existingAccess?.attendanceRecords ?? []),
      };
      const stateValue = JSON.stringify({ ...state, ...accessState, orders: [] });
      const accessValue = JSON.stringify(accessState);
      await db.runAsync("INSERT INTO pos_data(key, value) VALUES('state', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", stateValue);
      await db.runAsync("INSERT INTO pos_access(key, value) VALUES('state', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", accessValue);
      if (options.replaceOrders) await db.runAsync("DELETE FROM pos_orders");
      for (const order of orders) {
        await db.runAsync(
          "INSERT INTO pos_orders(id, created_at, value) VALUES(?, ?, ?) ON CONFLICT(id) DO UPDATE SET created_at = excluded.created_at, value = excluded.value",
          order.id,
          order.createdAt,
          order.value,
        );
      }
      if (options.shouldCommit && !options.shouldCommit()) throw new Error("登入工作階段已變更，未保存 POS 資料。");
    });
  });
}
