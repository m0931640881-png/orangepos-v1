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
      ACCESS_COARSE_LOCATION: "android.permission.ACCESS_COARSE_LOCATION",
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

import {
  ensureBluetoothPermissions,
  showBluetoothSecurityExceptionAlert,
} from "../lib/pos/bluetooth-permissions";

beforeEach(() => {
  vi.clearAllMocks();
  permissionMocks.platform.OS = "android";
  permissionMocks.platform.Version = 35;
  permissionMocks.check.mockResolvedValue(false);
  permissionMocks.request.mockResolvedValue("granted");
  permissionMocks.requestMultiple.mockResolvedValue({
    "android.permission.BLUETOOTH_SCAN": "granted",
    "android.permission.BLUETOOTH_CONNECT": "granted",
  });
  permissionMocks.openSettings.mockResolvedValue(undefined);
});

describe("ensureBluetoothPermissions", () => {
  it("Android 12+ 只請求 Bluetooth Scan 與 Connect，不檢查或請求定位", async () => {
    await expect(ensureBluetoothPermissions()).resolves.toBe(true);
    expect(permissionMocks.requestMultiple).toHaveBeenCalledWith([
      "android.permission.BLUETOOTH_SCAN",
      "android.permission.BLUETOOTH_CONNECT",
    ]);
    expect(permissionMocks.check).not.toHaveBeenCalled();
    expect(permissionMocks.request).not.toHaveBeenCalled();
    expect(permissionMocks.alert).not.toHaveBeenCalled();
  });

  it("Android 12+ 權限請求被拒絕時仍放行底層呼叫且不跳 app 警告", async () => {
    permissionMocks.requestMultiple.mockResolvedValue({
      "android.permission.BLUETOOTH_SCAN": "never_ask_again",
      "android.permission.BLUETOOTH_CONNECT": "denied",
    });

    await expect(ensureBluetoothPermissions()).resolves.toBe(true);
    expect(permissionMocks.alert).not.toHaveBeenCalled();
  });

  it("Android 11 位置已授權時直接放行且不請求 Bluetooth Scan/Connect", async () => {
    permissionMocks.platform.Version = 30;
    permissionMocks.check.mockImplementation(async (permission: string) =>
      permission === "android.permission.ACCESS_FINE_LOCATION",
    );

    await expect(ensureBluetoothPermissions()).resolves.toBe(true);
    expect(permissionMocks.check).toHaveBeenCalledWith(
      "android.permission.ACCESS_FINE_LOCATION",
    );
    expect(permissionMocks.request).not.toHaveBeenCalled();
    expect(permissionMocks.requestMultiple).not.toHaveBeenCalled();
    expect(permissionMocks.alert).not.toHaveBeenCalled();
  });

  it("Android 11 無 fine/coarse location 時只請求 fine location，拒絕後仍放行", async () => {
    permissionMocks.platform.Version = 30;
    permissionMocks.request.mockResolvedValue("never_ask_again");

    await expect(ensureBluetoothPermissions()).resolves.toBe(true);
    expect(permissionMocks.check).toHaveBeenNthCalledWith(
      1,
      "android.permission.ACCESS_FINE_LOCATION",
    );
    expect(permissionMocks.check).toHaveBeenNthCalledWith(
      2,
      "android.permission.ACCESS_COARSE_LOCATION",
    );
    expect(permissionMocks.request).toHaveBeenCalledWith(
      "android.permission.ACCESS_FINE_LOCATION",
    );
    expect(permissionMocks.requestMultiple).not.toHaveBeenCalled();
    expect(permissionMocks.alert).not.toHaveBeenCalled();
  });

  it("Android 11 已授予 coarse location 時不需再請求 fine location", async () => {
    permissionMocks.platform.Version = 30;
    permissionMocks.check.mockImplementation(async (permission: string) =>
      permission === "android.permission.ACCESS_COARSE_LOCATION",
    );

    await expect(ensureBluetoothPermissions()).resolves.toBe(true);
    expect(permissionMocks.request).not.toHaveBeenCalled();
    expect(permissionMocks.requestMultiple).not.toHaveBeenCalled();
  });

  it("OEM 權限 API 例外不阻擋原生讀取", async () => {
    permissionMocks.platform.Version = 30;
    permissionMocks.check.mockRejectedValue(new Error("OEM permission status error"));

    await expect(ensureBluetoothPermissions()).resolves.toBe(true);
    expect(permissionMocks.alert).not.toHaveBeenCalled();
  });

  it("只在原生 SecurityException 時顯示設定提示", async () => {
    expect(showBluetoothSecurityExceptionAlert(new Error("java.lang.SecurityException: denied"))).toBe(true);
    expect(permissionMocks.alert).toHaveBeenCalledWith(
      "藍牙權限不足",
      expect.stringContaining("SecurityException"),
      expect.arrayContaining([
        expect.objectContaining({ text: "前往設定", onPress: expect.any(Function) }),
      ]),
    );
    const buttons = permissionMocks.alert.mock.calls[0]?.[2] as Array<{ text: string; onPress?: () => void }>;
    buttons.find((button) => button.text === "前往設定")?.onPress?.();
    await Promise.resolve();
    expect(permissionMocks.openSettings).toHaveBeenCalledOnce();
  });

  it("一般 permission denied 不是 SecurityException，不跳設定警告", () => {
    expect(showBluetoothSecurityExceptionAlert(new Error("permission denied"))).toBe(false);
    expect(permissionMocks.alert).not.toHaveBeenCalled();
  });

  it("非 Android 平台不請求 Android 權限", async () => {
    permissionMocks.platform.OS = "ios";

    await expect(ensureBluetoothPermissions()).resolves.toBe(true);
    expect(permissionMocks.requestMultiple).not.toHaveBeenCalled();
    expect(permissionMocks.alert).not.toHaveBeenCalled();
  });
});
