import { beforeEach, describe, expect, it, vi } from "vitest";

const storage = vi.hoisted(() => new Map<string, string>());
const platform = vi.hoisted(() => ({ os: "android" }));
vi.mock("react-native", () => ({ Platform: { get OS() { return platform.os; } } }));
vi.mock("@react-native-async-storage/async-storage", () => ({ default: {
  getItem: vi.fn(async (key: string) => storage.get(key) ?? null),
  setItem: vi.fn(async (key: string, value: string) => { storage.set(key, value); }),
  multiSet: vi.fn(async (entries: [string, string][]) => { for (const [key, value] of entries) storage.set(key, value); }),
} }));

describe("local activation lifecycle", () => {
  beforeEach(() => { vi.resetModules(); storage.clear(); platform.os = "android"; });

  it("requires the main code again after a temporary activation until store and owner setup is completed", async () => {
    const license = await import("../lib/pos/license");
    await license.saveLocalActivation();
    expect(await license.hasLocalActivation()).toBe(true);
    vi.resetModules();
    const relaunchedLicense = await import("../lib/pos/license");
    expect(await relaunchedLicense.hasLocalActivation()).toBe(false);
    await relaunchedLicense.markLocalStoreSetupComplete();
    expect(await relaunchedLicense.hasLocalActivation()).toBe(true);
  });

  it("migrates existing activation markers without forcing existing users through setup again", async () => {
    const license = await import("../lib/pos/license");
    storage.set("orangepos-license-activated-v1", "activated");
    expect(await license.hasLocalActivation()).toBe(true);
    expect(storage.get("orangepos-license-activation-mode-v1")).toBe("configured");
  });
});
