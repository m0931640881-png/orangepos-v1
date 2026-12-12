import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  platform: { OS: "android" },
  requireNativeModule: vi.fn(),
}));

vi.mock("expo-modules-core", () => ({ requireNativeModule: mocks.requireNativeModule }));
vi.mock("react-native", () => ({ Platform: mocks.platform }));

import { playNewOrderAlert, playNewOrderTone, stopNewOrderAlert } from "./index";

describe("OrangePosTone JS API", () => {
  const nativeModule = {
    playNewOrder: vi.fn(),
    playNewOrderWithMode: vi.fn(),
    stopNewOrderAlert: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.platform.OS = "android";
    mocks.requireNativeModule.mockReturnValue(nativeModule);
  });

  it.each(["voice1", "voice2", "doorbell", "kitchen"] as const)("forwards %s to the mode-aware native method", (mode) => {
    expect(playNewOrderAlert(mode)).toBe(true);
    expect(nativeModule.playNewOrderWithMode).toHaveBeenCalledWith(mode);
    expect(nativeModule.playNewOrder).not.toHaveBeenCalled();
  });

  it("uses the legacy no-argument method when the installed native module is older", () => {
    mocks.requireNativeModule.mockReturnValue({ playNewOrder: nativeModule.playNewOrder });
    expect(playNewOrderAlert("voice2")).toBe(true);
    expect(nativeModule.playNewOrder).toHaveBeenCalledOnce();
  });

  it("preserves the original double-tone wrapper", () => {
    expect(playNewOrderTone()).toBe(true);
    expect(nativeModule.playNewOrder).toHaveBeenCalledOnce();
    expect(nativeModule.playNewOrderWithMode).not.toHaveBeenCalled();
  });

  it("stops an active alert when supported and quietly tolerates an older module", () => {
    stopNewOrderAlert();
    expect(nativeModule.stopNewOrderAlert).toHaveBeenCalledOnce();

    mocks.requireNativeModule.mockReturnValue({ playNewOrder: nativeModule.playNewOrder });
    expect(() => stopNewOrderAlert()).not.toThrow();
  });

  it("returns false and does not load native code off Android", () => {
    mocks.platform.OS = "ios";
    expect(playNewOrderAlert()).toBe(false);
    expect(playNewOrderTone()).toBe(false);
    expect(mocks.requireNativeModule).not.toHaveBeenCalled();
  });
});
