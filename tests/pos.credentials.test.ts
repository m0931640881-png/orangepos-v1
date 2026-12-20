import { beforeEach, describe, expect, it, vi } from "vitest";
const activeStore = vi.hoisted(() => ({ id: null as string | null }));
const storage = vi.hoisted(() => new Map<string, string>());
const legacyStorage = vi.hoisted(() => new Map<string, string>());
vi.mock("../lib/pos/database", () => ({ getActiveLocalBranchId: () => activeStore.id }));
vi.mock("@react-native-async-storage/async-storage", () => ({ default: {
  getItem: vi.fn(async (key: string) => storage.get(key) ?? null),
  setItem: vi.fn(async (key: string, value: string) => { storage.set(key, value); }),
  removeItem: vi.fn(async (key: string) => { storage.delete(key); }),
} }));
vi.mock("expo-crypto", () => ({ getRandomBytesAsync: vi.fn(async (size: number) => new Uint8Array(size).fill(7)) }));
vi.mock("expo-secure-store", () => ({
  getItemAsync: vi.fn(async (key: string) => legacyStorage.get(key) ?? null),
  deleteItemAsync: vi.fn(async (key: string) => { legacyStorage.delete(key); }),
  setItemAsync: vi.fn(async (key: string, value: string) => { legacyStorage.set(key, value); }),
}));
import { getEmployeeCredential, importEmployeeCredentialRecordsWithCommit, removeEmployeeCredential, setEmployeePin, verifyEmployeePin, verifyOwnerPin } from "../lib/pos/credentials";
const key = (employeeId: string) => `orangepos.employee-credential.v2.${encodeURIComponent(activeStore.id || "local_store_01")}:${encodeURIComponent(employeeId)}`;
describe("local employee PIN credentials", () => {
  beforeEach(() => { storage.clear(); legacyStorage.clear(); activeStore.id = null; });
  it("stores a fast v2 salted SHA-256 verifier and verifies PIN locally", async () => {
    await setEmployeePin("0000", "1357");
    const credential = await getEmployeeCredential("0000");
    expect(credential).toMatchObject({ version: 2, kind: "pin", salt: "07070707070707070707070707070707" });
    expect(credential?.verifier).toMatch(/^[a-f0-9]{64}$/);
    expect(await verifyOwnerPin("0000", "1357")).toBe(true);
    expect(await verifyOwnerPin("0000", "0000")).toBe(false);
  });
  it("accepts the engineer recovery code as owner approval", async () => {
    expect(await verifyOwnerPin("owner", "8899" + "6688")).toBe(true);
  });
  it("does not accept the engineer recovery code as an employee's personal login PIN", async () => {
    await setEmployeePin("employee-1", "1357");
    expect(await verifyEmployeePin("employee-1", "1357")).toBe(true);
    expect(await verifyEmployeePin("employee-1", "88996688")).toBe(false);
  });
  it("separates store namespaces and removes credentials", async () => {
    activeStore.id = "0931440577";
    await setEmployeePin("0000", "0000");
    expect(storage.has(key("0000"))).toBe(true);
    activeStore.id = "pos31a01";
    expect(await getEmployeeCredential("0000")).toBeNull();
    await setEmployeePin("0000", "1234");
    expect(storage.size).toBe(2);
    await removeEmployeeCredential("0000");
    expect(storage.size).toBe(1);
  });
  it("accepts 0000, rejects invalid PIN lengths, and fails closed on corrupt records", async () => {
    await expect(setEmployeePin("owner", "123")).rejects.toThrow("4 位數字");
    await setEmployeePin("owner", "0000");
    expect(await verifyOwnerPin("owner", "0000")).toBe(true);
    storage.set(key("owner"), "{");
    await expect(getEmployeeCredential("owner")).rejects.toThrow("格式錯誤");
    await expect(verifyOwnerPin("owner", "0000")).rejects.toThrow("格式錯誤");
  });

  it("rolls back imported PIN verifiers when the POS-state commit fails", async () => {
    await setEmployeePin("employee-1", "1234");
    const previous = await getEmployeeCredential("employee-1");
    const incoming = { version: 2 as const, kind: "pin" as const, salt: "11".repeat(16), verifier: "22".repeat(32) };
    await expect(importEmployeeCredentialRecordsWithCommit({ "employee-1": incoming }, ["employee-1"], async () => { throw new Error("database write failed"); }))
      .rejects.toThrow("database write failed");
    expect(await getEmployeeCredential("employee-1")).toEqual(previous);
  });

  it("clears stale employee credentials when a backup contains no verifier for that employee", async () => {
    await setEmployeePin("employee-1", "1234");
    await importEmployeeCredentialRecordsWithCommit({}, ["employee-1"], async () => undefined);
    expect(await getEmployeeCredential("employee-1")).toBeNull();
  });
});
