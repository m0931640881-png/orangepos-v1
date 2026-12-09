import { beforeEach, describe, expect, it, vi } from "vitest";

const storage = vi.hoisted(() => new Map<string, string>());
const platform = vi.hoisted(() => ({ os: "android" }));
const storageFailure = vi.hoisted(() => ({ readError: false }));
vi.mock("react-native", () => ({ Platform: { get OS() { return platform.os; } } }));
vi.mock("@react-native-async-storage/async-storage", () => ({ default: {
  getItem: vi.fn(async (key: string) => { if (storageFailure.readError) throw new Error("storage unavailable"); return storage.get(key) ?? null; }),
  setItem: vi.fn(async (key: string, value: string) => { storage.set(key, value); }),
  multiSet: vi.fn(async (entries: [string, string][]) => { for (const [key, value] of entries) storage.set(key, value); }),
} }));

describe("local activation lifecycle", () => {
  beforeEach(() => { vi.resetModules(); storage.clear(); platform.os = "android"; storageFailure.readError = false; });

  it("keeps a successful activation after a cold relaunch and stores the machine code and activation time", async () => {
    const license = await import("../lib/pos/license");
    await license.saveLocalActivation("4826");
    expect(storage.get("orangepos_activated")).toBe("true");
    expect(storage.get("orangepos_machine_code")).toBe("4826");
    expect(storage.get("orangepos_activated_at")).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(await license.hasLocalActivation()).toBe(true);
    vi.resetModules();
    const relaunchedLicense = await import("../lib/pos/license");
    expect(await relaunchedLicense.hasLocalActivation()).toBe(true);
    expect(await relaunchedLicense.clearTemporaryLocalActivation()).toBe(false);
    expect(storage.get("orangepos_activated")).toBe("true");
  });

  it("migrates existing activation markers without forcing existing users through setup again", async () => {
    const license = await import("../lib/pos/license");
    storage.set("orangepos-license-activated-v1", "activated");
    expect(await license.hasLocalActivation()).toBe(true);
    expect(storage.get("orangepos_activated")).toBe("true");
    expect(storage.get("orangepos-license-activation-mode-v1")).toBe("configured");
  });

  it("surfaces storage read failures separately instead of treating them as an unactivated device", async () => {
    const license = await import("../lib/pos/license");
    storageFailure.readError = true;
    await expect(license.readLocalActivation()).rejects.toThrow("storage unavailable");
    await expect(license.hasLocalActivation()).resolves.toBe(false);
  });
});
