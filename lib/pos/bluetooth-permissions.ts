import { Alert, Linking, PermissionsAndroid, Platform } from "react-native";

const PERMISSION_TITLE = "需要藍牙與鄰近裝置權限";
const PERMISSION_MESSAGE = "需要開啟藍牙與鄰近裝置權限才能連接出單機。請允許藍牙掃描、藍牙連線及定位權限後再試。";

function showPermissionAlert(neverAskAgain: boolean): void {
  const detail = neverAskAgain
    ? `${PERMISSION_MESSAGE}\n\n此權限已設為永遠拒絕，請前往應用程式設定手動開啟。`
    : PERMISSION_MESSAGE;
  Alert.alert(PERMISSION_TITLE, detail, [
    { text: "取消", style: "cancel" },
    {
      text: "前往設定",
      onPress: () => {
        void Linking.openSettings().catch(() => {
          Alert.alert(PERMISSION_TITLE, "無法自動開啟設定，請至 Android「應用程式資訊」手動開啟藍牙與鄰近裝置權限。", [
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
  const permissions = isAndroid12OrNewer
    ? [
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
      ]
    : [PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION];

  try {
    const results = await PermissionsAndroid.requestMultiple(permissions);
    const allGranted = permissions.every(
      (permission) => results[permission] === PermissionsAndroid.RESULTS.GRANTED,
    );
    if (allGranted) return true;

    const neverAskAgain = permissions.some(
      (permission) => results[permission] === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN,
    );
    showPermissionAlert(neverAskAgain);
    return false;
  } catch {
    showPermissionAlert(false);
    return false;
  }
}
