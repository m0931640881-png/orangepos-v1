const { withAndroidManifest } = require("@expo/config-plugins");

const permissions = [
  "android.permission.FOREGROUND_SERVICE",
  "android.permission.FOREGROUND_SERVICE_CONNECTED_DEVICE",
  "android.permission.FOREGROUND_SERVICE_DATA_SYNC",
  "android.permission.WAKE_LOCK",
  "android.permission.CHANGE_NETWORK_STATE",
];

function ensurePermission(manifest, name) {
  const entries = manifest["uses-permission"] ?? [];
  if (!entries.some((permission) => permission.$?.["android:name"] === name)) {
    entries.push({ $: { "android:name": name } });
  }
  manifest["uses-permission"] = entries;
}

module.exports = function withLanOrderForegroundService(config) {
  return withAndroidManifest(config, (modConfig) => {
    const manifest = modConfig.modResults.manifest;
    permissions.forEach((permission) => ensurePermission(manifest, permission));
    const application = manifest.application?.[0];
    if (!application) throw new Error("AndroidManifest.xml 缺少 application，無法設定掃碼背景服務。");
    const services = application.service ?? [];
    const serviceName = "com.asterinet.react.bgactions.RNBackgroundActionsTask";
    const service = services.find((entry) => entry.$?.["android:name"] === serviceName);
    const attributes = {
      "android:name": serviceName,
      "android:exported": "false",
      "android:foregroundServiceType": "connectedDevice|dataSync",
    };
    if (service) Object.assign(service.$, attributes);
    else services.push({ $: attributes });
    application.service = services;
    return modConfig;
  });
};
