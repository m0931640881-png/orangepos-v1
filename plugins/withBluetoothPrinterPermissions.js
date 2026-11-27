const { withAndroidManifest } = require("@expo/config-plugins");

const permissionRules = [
  ["android.permission.BLUETOOTH", { "android:maxSdkVersion": "30" }],
  ["android.permission.BLUETOOTH_ADMIN", { "android:maxSdkVersion": "30" }],
  ["android.permission.BLUETOOTH_SCAN", { "android:usesPermissionFlags": "neverForLocation" }],
  ["android.permission.BLUETOOTH_CONNECT", {}],
  ["android.permission.ACCESS_FINE_LOCATION", { "android:maxSdkVersion": "30" }],
];

function ensurePermission(manifest, name, attributes) {
  const permissions = manifest["uses-permission"] ?? [];
  const existing = permissions.find((permission) => permission.$?.["android:name"] === name);
  if (existing) Object.assign(existing.$, attributes);
  else permissions.push({ $: { "android:name": name, ...attributes } });
  manifest["uses-permission"] = permissions;
}

module.exports = function withBluetoothPrinterPermissions(config) {
  return withAndroidManifest(config, (config) => {
    const manifest = config.modResults.manifest;
    permissionRules.forEach(([name, attributes]) => ensurePermission(manifest, name, attributes));
    const features = manifest["uses-feature"] ?? [];
    if (!features.some((feature) => feature.$?.["android:name"] === "android.hardware.bluetooth")) {
      features.push({ $: { "android:name": "android.hardware.bluetooth", "android:required": "false" } });
    }
    if (!features.some((feature) => feature.$?.["android:name"] === "android.hardware.bluetooth_le")) {
      features.push({ $: { "android:name": "android.hardware.bluetooth_le", "android:required": "false" } });
    }
    manifest["uses-feature"] = features;
    return config;
  });
};
