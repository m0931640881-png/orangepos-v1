import { Alert, Linking, PermissionsAndroid, Platform } from "react-native";

/**
 * Ask for the permissions expected by this Android generation, but do not treat
 * a denied/never-ask-again result as proof that the native operation cannot run.
 * The native printer module remains the source of truth for actual access.
 */
export async function ensureBluetoothPermissions(): Promise<boolean> {
  if (Platform.OS !== "android") return true;

  const isAndroid12OrNewer = Number(Platform.Version) >= 31;
  try {
    if (isAndroid12OrNewer) {
      await PermissionsAndroid.requestMultiple([
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
      ]);
      return true;
    }

    const fineLocation = PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION;
    const coarseLocation = PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION;
    const locationGranted =
      (await PermissionsAndroid.check(fineLocation)) ||
      (await PermissionsAndroid.check(coarseLocation));
    if (!locationGranted) {
      // Android 7–11 discovery may use location permission; a denied request
      // must not prevent attempting the paired-device/native operation.
      await PermissionsAndroid.request(fineLocation);
    }
  } catch {
    // Some OEM Android builds report permission state inconsistently. Continue
    // and let the native call report a real SecurityException if access fails.
  }

  return true;
}

/** Show Settings guidance only when the native Bluetooth call actually failed with SecurityException. */
export function showBluetoothSecurityExceptionAlert(error: unknown): boolean {
  if (Platform.OS !== "android") return false;

  const errorText = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  if (!/SecurityException/i.test(errorText)) return false;

  const isAndroid12OrNewer = Number(Platform.Version) >= 31;
  const title = "藍牙權限不足";
  const permissionName = isAndroid12OrNewer ? "藍牙／鄰近裝置權限" : "位置資訊或藍牙權限";
  Alert.alert(
    title,
    `Android 原生藍牙操作回報 SecurityException。請確認已開啟${permissionName}後再試。`,
    [
      { text: "取消", style: "cancel" },
      {
        text: "前往設定",
        onPress: () => {
          void Linking.openSettings().catch(() => {
            Alert.alert(title, `無法自動開啟設定，請至 Android「應用程式資訊」手動開啟${permissionName}。`, [
              { text: "確定", style: "default" },
            ]);
          });
        },
      },
    ],
  );
  return true;
}
