import { Alert, Linking, PermissionsAndroid, Platform } from "react-native";

const PERMISSION_TITLE = "需要藍牙與鄰近裝置權限";
const PERMISSION_MESSAGE = "需要開啟藍牙與鄰近裝置權限才能連接出單機。請允許藍牙掃描、藍牙連線及定位權限後再試。";
const LEGACY_PERMISSION_TITLE = "需要位置資訊權限";
const LEGACY_PERMISSION_MESSAGE = "Android 11 及以下版本需要開啟位置資訊權限才能搜尋藍牙出單機。";

function showPermissionAlert(neverAskAgain: boolean, isAndroid12OrNewer: boolean): void {
  const title = isAndroid12OrNewer ? PERMISSION_TITLE : LEGACY_PERMISSION_TITLE;
  const message = isAndroid12OrNewer ? PERMISSION_MESSAGE : LEGACY_PERMISSION_MESSAGE;
  const detail = neverAskAgain
    ? `${message}\n\n此權限已設為永遠拒絕，請前往應用程式設定手動開啟。`
    : message;
  Alert.alert(title, detail, [
    { text: "取消", style: "cancel" },
    {
      text: "前往設定",
      onPress: () => {
        void Linking.openSettings().catch(() => {
          const requiredPermission = isAndroid12OrNewer ? "藍牙與鄰近裝置權限" : "位置資訊權限";
          Alert.alert(title, `無法自動開啟設定，請至 Android「應用程式資訊」手動開啟${requiredPermission}。`, [
            { text: "確定", style: "default" },
          ]);
        });
      },
    },
  ]);
}

/** Request the runtime permissions required before Android Bluetooth discovery or printing. */
export async function ensureBluetoothPermissions(): Promise<boolean> {
  if (Platform.OS !== "android") return true;

  const isAndroid12OrNewer = Number(Platform.Version) >= 31;

  try {
    if (!isAndroid12OrNewer) {
      const locationPermission = PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION;
      if (await PermissionsAndroid.check(locationPermission)) return true;

      const result = await PermissionsAndroid.request(locationPermission);
      if (result === PermissionsAndroid.RESULTS.GRANTED) return true;
      showPermissionAlert(result === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN, false);
      return false;
    }

    const permissions = [
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
      PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
    ];
    const results = await PermissionsAndroid.requestMultiple(permissions);
    const allGranted = permissions.every(
      (permission) => results[permission] === PermissionsAndroid.RESULTS.GRANTED,
    );
    if (allGranted) return true;

    const neverAskAgain = permissions.some(
      (permission) => results[permission] === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN,
    );
    showPermissionAlert(neverAskAgain, true);
    return false;
  } catch {
    showPermissionAlert(false, isAndroid12OrNewer);
    return false;
  }
}
