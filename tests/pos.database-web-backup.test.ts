import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { queryAllLocalOrders, resetLocalDatabaseForStore, saveLocalState, setActiveLocalBranchId } from "../lib/pos/database.web";
import { seedState } from "../lib/pos/seed";
import type { Order } from "../lib/pos/types";

const values = new Map<string, string>();
const localStorageMock: Storage = {
  get length() { return values.size; },
  clear: () => values.clear(),
  getItem: (key) => values.get(key) ?? null,
  key: (index) => [...values.keys()][index] ?? null,
  removeItem: (key) => { values.delete(key); },
  setItem: (key, value) => { values.set(key, String(value)); },
};

const branchId = "usb-backup-history-test";
function makeOrder(id: string, createdAt: string, overrides: Partial<Order> = {}): Order {
  return {
    id,
    number: id,
    createdAt,
    mode: "外帶",
    lines: [],
    subtotal: 0,
    payments: [],
    received: 0,
    change: 0,
    note: "",
    status: "已結帳",
    ...overrides,
  };
}

describe("Web full-order backup source", () => {
  let previousStorage: PropertyDescriptor | undefined;

  beforeEach(async () => {
    values.clear();
    previousStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: localStorageMock });
    setActiveLocalBranchId(branchId);
    await resetLocalDatabaseForStore(branchId);
  });

  afterEach(() => {
    if (previousStorage) Object.defineProperty(globalThis, "localStorage", previousStorage);
    else Reflect.deleteProperty(globalThis, "localStorage");
  });

  it("完整讀回已結帳歷史及未結 QR 訂單，不受日常操作快照限制", async () => {
    const older = makeOrder("history-older", "2025-01-01T00:00:00.000Z");
    const openQr = makeOrder("qr-open", "2026-06-01T00:00:00.000Z", { source: "qr", status: "已接單" });
    const recent = makeOrder("history-recent", "2026-12-01T00:00:00.000Z");
    await saveLocalState({ ...structuredClone(seedState), orders: [older, openQr, recent] }, { replaceOrders: true });

    const allOrders = await queryAllLocalOrders();
    expect(allOrders.map((order) => order.id)).toEqual(["history-recent", "qr-open", "history-older"]);
  });

  it("若本機訂單索引指向缺失明細，拒絕產生看似完整的備份資料", async () => {
    const missing = makeOrder("history-missing", "2026-10-01T00:00:00.000Z");
    await saveLocalState({ ...structuredClone(seedState), orders: [missing] }, { replaceOrders: true });
    const detailKey = [...values.keys()].find((key) => key.endsWith("-order:history-missing"));
    expect(detailKey).toBeDefined();
    values.delete(detailKey!);

    await expect(queryAllLocalOrders()).rejects.toThrow("備份已中止以避免遺漏訂單");
  });
});
