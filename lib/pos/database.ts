import * as SQLite from "expo-sqlite";
import { normalizePosState, type PosState } from "./types";
import { seedState } from "./seed";
import { createAsyncTaskQueue } from "./async-task-queue";

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;
let schemaPromise: Promise<void> | null = null;
const enqueueDatabaseWrite = createAsyncTaskQueue();
const DB_NAME = "orangepos-local.db";

async function getDb() {
  if (!dbPromise) dbPromise = SQLite.openDatabaseAsync(DB_NAME);
  return dbPromise;
}

async function ensureSchema() {
  if (!schemaPromise) {
    schemaPromise = (async () => {
      const db = await getDb();
      await db.execAsync(`PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS pos_data (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS pos_orders (id TEXT PRIMARY KEY NOT NULL, created_at TEXT NOT NULL, value TEXT NOT NULL);`);
    })().catch((error) => {
      schemaPromise = null;
      throw error;
    });
  }
  await schemaPromise;
}

export async function initLocalDatabase(): Promise<PosState> {
  await ensureSchema();
  const db = await getDb();
  const stored = await db.getFirstAsync<{ value: string }>("SELECT value FROM pos_data WHERE key = 'state'");
  if (stored?.value) {
    const state = JSON.parse(stored.value) as PosState;
    const orders = await db.getAllAsync<{ value: string }>("SELECT value FROM pos_orders ORDER BY created_at DESC");
    const combined = { ...state, orders: orders.map((row) => JSON.parse(row.value)) };
    const normalized = normalizePosState(combined);
    const raw = state as PosState & Record<string, unknown>;
    const needsLegacyCleanup = "printerSettings" in raw || "cashDrawerCommandCount" in raw || "cashDrawerOperations" in raw
      || state.products.some((product) => "printLabel" in (product as object))
      || !state.einvoiceSettings && Boolean((raw.printerSettings as { invoice?: unknown } | undefined)?.invoice);
    if (needsLegacyCleanup) await saveLocalState(normalized);
    return normalized;
  }
  await saveLocalState(seedState);
  return seedState;
}

export async function saveLocalState(state: PosState) {
  const stateValue = JSON.stringify({ ...state, orders: [] });
  const orders = state.orders.map((order) => ({
    id: order.id,
    createdAt: order.createdAt,
    value: JSON.stringify(order),
  }));
  return enqueueDatabaseWrite(async () => {
    const db = await getDb();
    await db.withTransactionAsync(async () => {
      await db.runAsync("INSERT INTO pos_data(key, value) VALUES('state', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", stateValue);
      await db.runAsync("DELETE FROM pos_orders");
      for (const order of orders) {
        await db.runAsync("INSERT INTO pos_orders(id, created_at, value) VALUES(?, ?, ?)", order.id, order.createdAt, order.value);
      }
    });
  });
}
