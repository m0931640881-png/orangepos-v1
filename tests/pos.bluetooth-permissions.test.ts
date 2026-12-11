import { beforeEach, describe, expect, it, vi } from "vitest";

const permissionMocks = vi.hoisted(() => ({
  alert: vi.fn(),
  openSettings: vi.fn(),
  check: vi.fn(),
  request: vi.fn(),
  requestMultiple: vi.fn(),
  platform: { OS: "android" as string, Version: 35 as number },
}));

vi.mock("react-native", () => ({
  Alert: { alert: permissionMocks.alert },
  Linking: { openSettings: permissionMocks.openSettings },
  PermissionsAndroid: {
    PERMISSIONS: {
      ACCESS_FINE_LOCATION: "android.permission.ACCESS_FINE_LOCATION",
      BLUETOOTH_CONNECT: "android.permission.BLUETOOTH_CONNECT",
      BLUETOOTH_SCAN: "android.permission.BLUETOOTH_SCAN",
    },
    RESULTS: {
      GRANTED: "granted",
      DENIED: "denied",
      NEVER_ASK_AGAIN: "never_ask_again",
    },
    check: permissionMocks.check,
    request: permissionMocks.request,
    requestMultiple: permissionMocks.requestMultiple,
  },
  Platform: permissionMocks.platform,
}));

import { ensureBluetoothPermissions } from "../lib/pos/bluetooth-permissions";

beforeEach(() => {
  vi.clearAllMocks();
  permissionMocks.platform.OS = "android";
  permissionMocks.platform.Version = 35;
  permissionMocks.check.mockResolvedValue(false);
  permissionMocks.request.mockResolvedValue("granted");
  permissionMocks.openSettings.mockResolvedValue(undefined);
});

describe("ensureBluetoothPermissions", () => {
  it("Android 12+ 一次請求掃描、連線及定位權限", async () => {
    permissionMocks.requestMultiple.mockResolvedValue({
      "android.permission.BLUETOOTH_SCAN": "granted",
      "android.permission.BLUETOOTH_CONNECT": "granted",
      "android.permission.ACCESS_FINE_LOCATION": "granted",
    });

    await expect(ensureBluetoothPermissions()).resolves.toBe(true);
    expect(permissionMocks.requestMultiple).toHaveBeenCalledWith([
      "android.permission.BLUETOOTH_SCAN",
      "android.permission.BLUETOOTH_CONNECT",
      "android.permission.ACCESS_FINE_LOCATION",
    ]);
    expect(permissionMocks.alert).not.toHaveBeenCalled();
  });

  it("Android 11 位置已授權時直接放行，不再請求權限", async () => {
    permissionMocks.platform.Version = 30;
    permissionMocks.check.mockResolvedValue(true);

    await expect(ensureBluetoothPermissions()).resolves.toBe(true);
    expect(permissionMocks.check).toHaveBeenCalledWith(
      "android.permission.ACCESS_FINE_LOCATION",
    );
    expect(permissionMocks.request).not.toHaveBeenCalled();
    expect(permissionMocks.requestMultiple).not.toHaveBeenCalled();
    expect(permissionMocks.alert).not.toHaveBeenCalled();
  });

  it("Android 11 位置未授權時只單獨請求位置權限", async () => {
    permissionMocks.platform.Version = 30;

    await expect(ensureBluetoothPermissions()).resolves.toBe(true);
    expect(permissionMocks.check).toHaveBeenCalledWith(
      "android.permission.ACCESS_FINE_LOCATION",
    );
    expect(permissionMocks.request).toHaveBeenCalledWith(
      "android.permission.ACCESS_FINE_LOCATION",
    );
    expect(permissionMocks.requestMultiple).not.toHaveBeenCalled();
    expect(permissionMocks.alert).not.toHaveBeenCalled();
  });

  it("Android 11 位置權限被永遠拒絕時提供位置設定提示", async () => {
    permissionMocks.platform.Version = 30;
    permissionMocks.request.mockResolvedValue("never_ask_again");

    await expect(ensureBluetoothPermissions()).resolves.toBe(false);
    expect(permissionMocks.request).toHaveBeenCalledWith(
      "android.permission.ACCESS_FINE_LOCATION",
    );
    expect(permissionMocks.requestMultiple).not.toHaveBeenCalled();
    expect(permissionMocks.alert).toHaveBeenCalledWith(
      "需要位置資訊權限",
      expect.stringContaining("Android 11 及以下版本需要開啟位置資訊權限"),
      expect.any(Array),
    );
  });

  it("權限未授予時提示前往設定，且永遠拒絕時說明手動開啟", async () => {
    permissionMocks.requestMultiple.mockResolvedValue({
      "android.permission.BLUETOOTH_SCAN": "never_ask_again",
      "android.permission.BLUETOOTH_CONNECT": "granted",
      "android.permission.ACCESS_FINE_LOCATION": "granted",
    });

    await expect(ensureBluetoothPermissions()).resolves.toBe(false);
    expect(permissionMocks.alert).toHaveBeenCalledWith(
      "需要藍牙與鄰近裝置權限",
      expect.stringContaining("需要開啟藍牙與鄰近裝置權限才能連接出單機"),
      expect.arrayContaining([
        expect.objectContaining({ text: "前往設定", onPress: expect.any(Function) }),
      ]),
    );
    const buttons = permissionMocks.alert.mock.calls[0]?.[2] as Array<{ text: string; onPress?: () => void }>;
    buttons.find((button) => button.text === "前往設定")?.onPress?.();
    await Promise.resolve();
    expect(permissionMocks.openSettings).toHaveBeenCalledOnce();
  });

  it("非 Android 平台不請求 Android 權限", async () => {
    permissionMocks.platform.OS = "ios";

    await expect(ensureBluetoothPermissions()).resolves.toBe(true);
    expect(permissionMocks.requestMultiple).not.toHaveBeenCalled();
    expect(permissionMocks.alert).not.toHaveBeenCalled();
  });
});
