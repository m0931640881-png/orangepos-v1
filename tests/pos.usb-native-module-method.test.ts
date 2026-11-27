import { describe, expect, it } from "vitest";
import { requireUsbNativeMethod } from "../lib/pos/usb-native-module-method";

describe("USB native module methods", () => {
  it("reports an actionable message when an installed APK lacks a native method", () => {
    expect(() => requireUsbNativeMethod({ getDevices: () => [] }, "writeRaw")).toThrow(
      "目前安裝的 Android App USB 模組缺少「writeRaw」功能；請以最新 Mobile 版本重新建置並安裝 APK 後再測試。",
    );
  });

  it("returns the native method bound to its module receiver", () => {
    const module = {
      prefix: "USB",
      getLabel(this: { prefix: string }) {
        return this.prefix;
      },
    };

    const getLabel = requireUsbNativeMethod<() => string>(module, "getLabel");
    expect(getLabel()).toBe("USB");
  });
});
