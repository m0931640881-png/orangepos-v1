import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pbkdf2 } from "@noble/hashes/pbkdf2";
import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex, hexToBytes, utf8ToBytes } from "@noble/hashes/utils";

const activeStore = vi.hoisted(() => ({ id: null as string | null }));
vi.mock("../lib/pos/database", () => ({ getActiveLocalBranchId: () => activeStore.id }));
vi.mock("react-native", () => ({ Platform: { OS: "web" } }));
vi.mock("expo-crypto", () => ({
  getRandomBytesAsync: vi.fn(async (size: number) => new Uint8Array(size).fill(7)),
}));
vi.mock("expo-secure-store", () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: "WHEN_UNLOCKED_THIS_DEVICE_ONLY",
  getItemAsync: vi.fn(),
  setItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(),
}));

import {
  getEmployeeCredential,
  setEmployeePin,
  verifyOwnerPin,
} from "../lib/pos/credentials";

const records = new Map<string, string>();
const localStorageMock = {
  getItem: (key: string) => records.get(key) ?? null,
  setItem: (key: string, value: string) => records.set(key, value),
  removeItem: (key: string) => records.delete(key),
};

const storageKey = (employeeId: string) => `orangepos.employee-credential.v1.${employeeId}`;

describe("employee PIN credentials", () => {
  let previousWindow: PropertyDescriptor | undefined;

  beforeEach(() => {
    records.clear();
    activeStore.id = null;
    previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: { localStorage: localStorageMock },
    });
  });

  afterEach(() => {
    if (previousWindow) {
      Object.defineProperty(globalThis, "window", previousWindow);
    } else {
      Reflect.deleteProperty(globalThis, "window");
    }
  });

  it("keeps the v1, 310,000-iteration PBKDF2 record compatible with existing verifiers", async () => {
    const pin = "2468";
    const salt = "00112233445566778899aabbccddeeff";
    const verifier = pbkdf2(sha256, utf8ToBytes(pin), hexToBytes(salt), {
      c: 310_000,
      dkLen: 32,
    });
    records.set(
      storageKey("0000"),
      JSON.stringify({
        version: 1,
        kind: "pin",
        iterations: 310_000,
        salt,
        verifier: bytesToHex(verifier),
      }),
    );

    expect(await getEmployeeCredential("0000")).toMatchObject({
      version: 1,
      kind: "pin",
      iterations: 310_000,
      salt,
      verifier: bytesToHex(verifier),
    });
    expect(await verifyOwnerPin("0000", pin)).toBe(true);
    expect(await verifyOwnerPin("0000", "9999")).toBe(false);
  });

  it("stores new PINs using the unchanged PBKDF2 parameters and verifies them", async () => {
    await setEmployeePin("0000", "1357");
    const credential = await getEmployeeCredential("0000");

    expect(credential).not.toBeNull();
    expect(credential).toMatchObject({
      version: 1,
      kind: "pin",
      iterations: 310_000,
      salt: "07070707070707070707070707070707",
    });
    expect(credential?.verifier).toBe(
      bytesToHex(
        pbkdf2(
          sha256,
          utf8ToBytes("1357"),
          hexToBytes(credential!.salt),
          { c: 310_000, dkLen: 32 },
        ),
      ),
    );
    expect(await verifyOwnerPin("0000", "1357")).toBe(true);
    expect(await verifyOwnerPin("0000", "0000")).toBe(false);
  });

  it("stores identical employee numbers under separate merchant namespaces", async () => {
    activeStore.id = "0931440577";
    await setEmployeePin("0000", "0000");
    expect(records.has("orangepos.employee-credential.v1.store:0931440577:0000")).toBe(true);

    activeStore.id = "pos31a01";
    expect(await getEmployeeCredential("0000")).toBeNull();
    await setEmployeePin("0000", "1234");
    expect(records.has("orangepos.employee-credential.v1.store:pos31a01:0000")).toBe(true);
    expect(records.size).toBe(2);
  });

  it("accepts 0000 as a valid four-digit employee or owner PIN", async () => {
    await setEmployeePin("owner-id", "0000");
    await setEmployeePin("manager-id", "0000");

    expect(await verifyOwnerPin("owner-id", "0000")).toBe(true);
    expect(await verifyOwnerPin("manager-id", "0000")).toBe(true);
  });

  it("returns missing only for an absent key and fails closed for corrupt or unreadable credentials", async () => {
    expect(await getEmployeeCredential("0000")).toBeNull();

    records.set(storageKey("0000"), "{");
    await expect(getEmployeeCredential("0000")).rejects.toThrow("停用 PIN 重設流程");
    await expect(verifyOwnerPin("0000", "2468")).rejects.toThrow("停用 PIN 重設流程");

    records.set(storageKey("0000"), JSON.stringify({ version: 1, kind: "pin", iterations: 310_000, salt: "bad", verifier: "bad" }));
    await expect(getEmployeeCredential("0000")).rejects.toThrow("停用 PIN 重設流程");

    records.delete(storageKey("0000"));
    const readSpy = vi.spyOn(localStorageMock, "getItem").mockImplementation(() => { throw new Error("secure storage unavailable"); });
    await expect(getEmployeeCredential("0000")).rejects.toThrow("secure storage unavailable");
    readSpy.mockRestore();
  });
});
