import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  loadLocalAccessState,
  saveLocalAccessState,
  setActiveLocalBranchId,
} from "../lib/pos/database.web";

const values = new Map<string, string>();
const localStorageMock: Storage = {
  get length() { return values.size; },
  clear: () => values.clear(),
  getItem: (key) => values.get(key) ?? null,
  key: (index) => [...values.keys()][index] ?? null,
  removeItem: (key) => { values.delete(key); },
  setItem: (key, value) => { values.set(key, String(value)); },
};

describe("Web local access state", () => {
  let previousStorage: PropertyDescriptor | undefined;

  beforeEach(() => {
    values.clear();
    previousStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: localStorageMock,
    });
    setActiveLocalBranchId("pos-v42-test");
  });

  afterEach(() => {
    if (previousStorage) {
      Object.defineProperty(globalThis, "localStorage", previousStorage);
    } else {
      Reflect.deleteProperty(globalThis, "localStorage");
    }
  });

  it("persists and reloads the first owner independently in the branch access key", async () => {
    const owner = {
      id: "owner-v42-test",
      name: "測試店主",
      employeeNumber: "0000",
      active: true,
      role: "owner" as const,
    };
    const access = { employees: [owner], attendanceRecords: [] };

    const saved = await saveLocalAccessState(access);

    expect(saved.employees).toEqual([owner]);
    expect(await loadLocalAccessState()).toEqual(saved);
    expect([...values.keys()].some((key) => key.includes("pos-v42-test") && key.endsWith("-access"))).toBe(true);
    expect([...values.keys()].some((key) => key.endsWith("-state"))).toBe(false);
  });
});
