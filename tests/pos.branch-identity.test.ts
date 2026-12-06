import { describe, expect, it, vi } from "vitest";
import { buildPeerCustomerUrl, createBranchBindingCode, createMerchantPeerIdentity, formatPeerRegistrationError, parseBranchBindingCode, resolvePeerRoute, validateBranchId } from "../lib/pos/branch-identity";

const HQ_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef";

class MemoryStorage implements Storage {
  private values = new Map<string, string>();
  get length() { return this.values.size; }
  clear() { this.values.clear(); }
  getItem(key: string) { return this.values.get(String(key)) ?? null; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  removeItem(key: string) { this.values.delete(String(key)); }
  setItem(key: string, value: string) { this.values.set(String(key), String(value)); }
}

async function withStorage<T>(storage: Storage, task: () => Promise<T>): Promise<T> {
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
  await vi.resetModules();
  try { return await task(); }
  finally {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else Reflect.deleteProperty(globalThis, "localStorage");
    await vi.resetModules();
  }
}

describe("多分店本機帳號與模式路由", () => {
  it("uses the current merchant identity and only preserves a matching merchant pairing key", () => {
    const matching = createMerchantPeerIdentity("0931640881", "小平", { branchId: "0931640881", displayName: "舊名稱", hqKey: HQ_KEY });
    expect(matching).toEqual({ branchId: "0931640881", displayName: "小平", hqKey: HQ_KEY });
    const otherMerchant = createMerchantPeerIdentity("0931640881", "小平", { branchId: "other-store", displayName: "其他店", hqKey: HQ_KEY });
    expect(otherMerchant).toEqual({ branchId: "0931640881", displayName: "小平" });
  });

  it("builds customer QR URLs from the configured Cloudflare base domain", () => {
    expect(buildPeerCustomerUrl("op-a-001")).toBe("https://orangepos.m0931640881.workers.dev/?host=op-a-001");
    expect(buildPeerCustomerUrl("op-a-001", "台中一中店 POS")).toBe("https://orangepos.m0931640881.workers.dev/?host=op-a-001&name=%E5%8F%B0%E4%B8%AD%E4%B8%80%E4%B8%AD%E5%BA%97%20POS");
    expect(() => buildPeerCustomerUrl("op-a-001+test")).toThrow();
  });

  it("accepts business-prefixed IDs and rejects unsafe host query values", () => {
    expect(validateBranchId(" OP-A-001 ")).toBe("op-a-001");
    expect(resolvePeerRoute({ host: "op-b-001" })).toEqual({ mode: "customer", branchId: "op-b-001" });
    expect(resolvePeerRoute({ mode: "hq", host: "invalid host" })).toEqual({ mode: "hq" });
    expect(resolvePeerRoute({})).toEqual({ mode: "pos" });
    expect(() => validateBranchId("../op-a-001")).toThrow("分店 ID");
    expect(formatPeerRegistrationError({ type: "unavailable-id", message: "ID taken" }, "op-a-001"))
      .toContain("固定分店 Peer ID「op-a-001」已被另一台在線主機占用");
    expect(formatPeerRegistrationError({ type: "network", message: "offline" }, "op-a-001"))
      .toBe("PeerJS 主機錯誤：offline");
  });

  it("round-trips an HQ binding code with matching fixed Peer ID and pairing key", () => {
    const code = createBranchBindingCode({ branchId: "op-a-001", displayName: "橘點 POS - 台中一中店", hqKey: HQ_KEY });
    expect(code).toMatchObject({ branchId: "op-a-001", peerId: "op-a-001", displayName: "橘點 POS - 台中一中店", hqKey: HQ_KEY });
    expect(parseBranchBindingCode(JSON.stringify(code))).toEqual({ branchId: "op-a-001", displayName: "橘點 POS - 台中一中店", hqKey: HQ_KEY });
    expect(() => parseBranchBindingCode(JSON.stringify({ ...code, peerId: "other-id" }))).toThrow("不一致");
    expect(() => parseBranchBindingCode(JSON.stringify({ ...code, hqKey: "short" }))).toThrow("HQ 配對金鑰");
    expect(() => createBranchBindingCode({ branchId: "op-a-001", displayName: "測試店" })).toThrow("配對金鑰");
  });

  it("copies old single-store Web data only into the first configured branch and isolates later branches", async () => {
    const storage = new MemoryStorage();
    const legacyKey = "orangepos-local-pos-state-v2";
    storage.setItem(legacyKey, JSON.stringify({ legacy: true }));
    await withStorage(storage, async () => {
      const database = await import("../lib/pos/database.web");
      const { seedState } = await import("../lib/pos/seed");
      const branchAKey = `${legacyKey}-branch:op-a-001`;
      const branchBKey = `${legacyKey}-branch:op-b-001`;
      database.setActiveLocalBranchId("op-a-001", true);
      expect(storage.getItem(branchAKey)).toBe(JSON.stringify({ legacy: true }));
      expect(storage.getItem(`${legacyKey}-branch-migration-v1`)).toBe("op-a-001");

      const branchAState = structuredClone(seedState);
      branchAState.categories = branchAState.categories.map((category, index) => index === 0 ? { ...category, name: "A 分店專屬分類" } : category);
      branchAState.employees = (branchAState.employees ?? []).map((employee, index) => index === 0 ? { ...employee, name: "A 分店店主" } : employee);
      await database.saveLocalState(branchAState);

      database.setActiveLocalBranchId("op-b-001");
      expect(storage.getItem(branchBKey)).toBeNull();
      const branchBState = await database.initLocalDatabase();
      expect(branchBState.categories.some((category) => category.name === "A 分店專屬分類")).toBe(false);
      expect(branchBState.employees?.some((employee) => employee.name === "A 分店店主")).toBe(false);
      branchBState.categories = branchBState.categories.map((category, index) => index === 0 ? { ...category, name: "B 分店專屬分類" } : category);
      await database.saveLocalState(branchBState);

      database.setActiveLocalBranchId("op-a-001");
      const reloadedA = await database.initLocalDatabase();
      expect(reloadedA.categories.some((category) => category.name === "A 分店專屬分類")).toBe(true);
      expect(reloadedA.categories.some((category) => category.name === "B 分店專屬分類")).toBe(false);
      expect(storage.getItem(legacyKey)).toBe(JSON.stringify({ legacy: true }));
    });
  });

  it("migrates a legacy employee credential only to the first branch and never shares it with later branches", async () => {
    const storage = new MemoryStorage();
    const credentialPrefix = "orangepos.employee-credential.v1.";
    const legacyCredentialKey = `${credentialPrefix}employee-123`;
    const credentialMarker = "legacy-credential-placeholder";
    storage.setItem(legacyCredentialKey, credentialMarker);
    await withStorage(storage, async () => {
      const { saveBranchIdentity } = await import("../lib/pos/branch-identity-store.web");
      const branchAKey = `${credentialPrefix}branch:op-a-001:employee-123`;
      const branchBKey = `${credentialPrefix}branch:op-b-001:employee-123`;

      saveBranchIdentity({ branchId: "op-a-001", displayName: "A 分店", hqKey: HQ_KEY });
      expect(storage.getItem(branchAKey)).toBe(credentialMarker);
      expect(storage.getItem("orangepos-employee-credentials-branch-migration-v1")).toBe("op-a-001");

      saveBranchIdentity({ branchId: "op-b-001", displayName: "B 分店", hqKey: HQ_KEY });
      expect(storage.getItem(branchBKey)).toBeNull();
      expect(storage.getItem(branchAKey)).toBe(credentialMarker);
      expect(storage.getItem(legacyCredentialKey)).toBe(credentialMarker);
    });
  });
});
