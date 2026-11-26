import * as SQLite from "expo-sqlite";
import { normalizeEmailGroups, type PosState } from "./types";
import { seedState } from "./seed";

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;
const DB_NAME = "orangepos-local.db";

async function getDb() {
  if (!dbPromise) dbPromise = SQLite.openDatabaseAsync(DB_NAME);
  return dbPromise;
}

export async function initLocalDatabase(): Promise<PosState> {
  const db = await getDb();
  await db.execAsync(`PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS pos_data (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS pos_orders (id TEXT PRIMARY KEY NOT NULL, created_at TEXT NOT NULL, value TEXT NOT NULL);`);
  const stored = await db.getFirstAsync<{ value: string }>("SELECT value FROM pos_data WHERE key = 'state'");
  if (stored?.value) {
    const state = JSON.parse(stored.value) as PosState;
    const orders = await db.getAllAsync<{ value: string }>("SELECT value FROM pos_orders ORDER BY created_at DESC");
    return normalizeEmailGroups({ ...state, orders: orders.map((row) => JSON.parse(row.value)) });
  }
  await saveLocalState(seedState);
  return seedState;
}

export async function saveLocalState(state: PosState) {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    await db.runAsync("INSERT INTO pos_data(key, value) VALUES('state', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", JSON.stringify({ ...state, orders: [] }));
    await db.runAsync("DELETE FROM pos_orders");
    for (const order of state.orders) {
      await db.runAsync("INSERT INTO pos_orders(id, created_at, value) VALUES(?, ?, ?)", order.id, order.createdAt, JSON.stringify(order));
    }
  });
}
