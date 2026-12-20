import { beforeEach, describe, expect, it, vi } from "vitest";

const storage = vi.hoisted(() => new Map<string, string>());
const platform = vi.hoisted(() => ({ os: "android" }));
const storageFailure = vi.hoisted(() => ({ readError: false }));
vi.mock("react-native", () => ({ Platform: { get OS() { return platform.os; } } }));
vi.mock("@react-native-async-storage/async-storage", () => ({ default: {
  getItem: vi.fn(async (key: string) => { if (storageFailure.readError) throw new Error("storage unavailable"); return storage.get(key) ?? null; }),
  setItem: vi.fn(async (key: string, value: string) => { storage.set(key, value); }),
  multiSet: vi.fn(async (entries: [string, string][]) => { for (const [key, value] of entries) storage.set(key, value); }),
  multiRemove: vi.fn(async (keys: string[]) => { for (const key of keys) storage.delete(key); }),
} }));

describe("local activation lifecycle", () => {
  beforeEach(() => { vi.resetModules(); storage.clear(); platform.os = "android"; storageFailure.readError = false; });

  it("授權永久保存；冷啟動略過授權 gate，首次 PIN 初始化仍保持待完成", async () => {
    const license = await import("../lib/pos/license");
    await license.saveLocalActivation("4826");
    expect(storage.get("orangepos_activated")).toBe("true");
    expect(storage.get("orangepos_initial_setup_done")).toBeUndefined();
    expect(storage.get("orangepos_machine_code")).toBe("4826");
    expect(storage.get("orangepos_activated_at")).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(await license.hasLocalActivation()).toBe(true);
    expect(license.hasPendingActivationSession()).toBe(true);
    vi.resetModules();
    const relaunchedLicense = await import("../lib/pos/license");
    expect(await relaunchedLicense.readLocalActivation()).toBe(true);
    expect(await relaunchedLicense.readInitialSetupDone()).toBe(false);
    expect(relaunchedLicense.hasPendingActivationSession()).toBe(false);
    expect(await relaunchedLicense.clearTemporaryLocalActivation()).toBe(false);
    expect(storage.get("orangepos_activated")).toBe("true");
    await relaunchedLicense.markInitialSetupDone();
    vi.resetModules();
    const configuredLicense = await import("../lib/pos/license");
    expect(await configuredLicense.readLocalActivation()).toBe(true);
    expect(await configuredLicense.clearTemporaryLocalActivation()).toBe(false);
    expect(storage.get("orangepos_activated")).toBe("true");
  });

  it("以獨立永久旗標判斷首次店主設定，不受授權與舊店家設定標記影響", async () => {
    const license = await import("../lib/pos/license");
    storage.set("orangepos_activated", "true");
    storage.set("orangepos-store-setup-complete-v1", "complete");
    expect(await license.readInitialSetupDone()).toBe(false);
    await license.markInitialSetupDone();
    expect(storage.get("orangepos_initial_setup_done")).toBe("true");
    vi.resetModules();
    const relaunchedLicense = await import("../lib/pos/license");
    expect(await relaunchedLicense.readInitialSetupDone()).toBe(true);
  });

  it("migrates legacy activation and recognizes a previously completed PIN setup", async () => {
    const license = await import("../lib/pos/license");
    storage.set("orangepos-license-activated-v1", "activated");
    storage.set("orangepos-store-setup-complete-v1", "complete");
    expect(await license.hasLocalActivation()).toBe(true);
    expect(storage.get("orangepos_activated")).toBe("true");
    expect(storage.get("orangepos_initial_setup_done")).toBe("true");
    expect(await license.readInitialSetupDone()).toBe(true);
    expect(storage.get("orangepos-license-activation-mode-v1")).toBe("configured");
  });

  it("migrates legacy activation even when first owner PIN setup is still pending", async () => {
    const license = await import("../lib/pos/license");
    storage.set("orangepos-license-activated-v1", "activated");
    expect(await license.readLocalActivation()).toBe(true);
    expect(storage.get("orangepos_activated")).toBe("true");
    expect(await license.readInitialSetupDone()).toBe(false);
    expect(await license.clearTemporaryLocalActivation()).toBe(false);
    expect(storage.get("orangepos_activated")).toBe("true");
  });

  it("交接班前後均不會清除首次授權狀態", async () => {
    const license = await import("../lib/pos/license");
    await license.saveLocalActivation("4826");
    expect(await license.clearTemporaryLocalActivation()).toBe(false);
    expect(storage.get("orangepos_activated")).toBe("true");
    vi.resetModules();
    const relaunchedLicense = await import("../lib/pos/license");
    expect(await relaunchedLicense.readLocalActivation()).toBe(true);
    expect(await relaunchedLicense.readInitialSetupDone()).toBe(false);
  });

  it("surfaces storage read failures separately instead of treating them as an unactivated device", async () => {
    const license = await import("../lib/pos/license");
    storageFailure.readError = true;
    await expect(license.readLocalActivation()).rejects.toThrow("storage unavailable");
    await expect(license.hasLocalActivation()).resolves.toBe(false);
  });
});
