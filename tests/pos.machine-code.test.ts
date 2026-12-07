import { beforeEach, describe, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({
  os: "android",
  androidId: null as string | null,
  randomCalls: 0,
  storage: new Map<string, string>(),
}));
vi.mock("expo-application", () => ({ getAndroidId: vi.fn(() => mock.androidId) }));
vi.mock("react-native", () => ({ Platform: { get OS() { return mock.os; } } }));
vi.mock("@react-native-async-storage/async-storage", () => ({ default: {
  getItem: vi.fn(async (key: string) => mock.storage.get(key) ?? null),
  setItem: vi.fn(async (key: string, value: string) => { mock.storage.set(key, value); }),
} }));
vi.mock("expo-crypto", () => ({ getRandomBytesAsync: vi.fn(async (size: number) => { mock.randomCalls += 1; return new Uint8Array(size).fill(17); }) }));

import { getMachineCode } from "../lib/pos/machine-code";

describe("device application code", () => {
  beforeEach(() => { mock.os = "android"; mock.androidId = null; mock.randomCalls = 0; mock.storage.clear(); });

  it("derives a fixed four-digit code from the Android ID when available", async () => {
    mock.androidId = "android-id-1";
    const first = await getMachineCode();
    expect(first).toMatch(/^\d{4}$/);
    expect(Number(first)).toBeGreaterThanOrEqual(1000);
    expect(Number(first)).toBeLessThanOrEqual(9999);
    expect(await getMachineCode()).toBe(first);
    expect(mock.randomCalls).toBe(0);
  });

  it("persists one random seed and reuses it if Android ID is unavailable", async () => {
    const first = await getMachineCode();
    const second = await getMachineCode();
    expect(first).toMatch(/^\d{4}$/);
    expect(second).toBe(first);
    expect(mock.randomCalls).toBe(1);
    expect(mock.storage.has("orangepos.machine-code-seed.v1")).toBe(true);
  });
});
