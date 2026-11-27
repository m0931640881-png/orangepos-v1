const { withAndroidManifest } = require("@expo/config-plugins");

function addPermission(manifest, name, attributes = {}) {
  const permissions = manifest["uses-permission"] ?? [];
  const existing = permissions.find((entry) => entry.$?.["android:name"] === name);
  if (existing) Object.assign(existing.$, attributes);
  else permissions.push({ $: { "android:name": name, ...attributes } });
  manifest["uses-permission"] = permissions;
}

function addFeature(manifest, name) {
  const features = manifest["uses-feature"] ?? [];
  if (!features.some((entry) => entry.$?.["android:name"] === name)) {
    features.push({ $: { "android:name": name, "android:required": "false" } });
  }
  manifest["uses-feature"] = features;
}

module.exports = function withOrangePosPrinter(config) {
  return withAndroidManifest(config, (modConfig) => {
    const manifest = modConfig.modResults.manifest;
    addPermission(manifest, "android.permission.BLUETOOTH", { "android:maxSdkVersion": "30" });
    addPermission(manifest, "android.permission.BLUETOOTH_ADMIN", { "android:maxSdkVersion": "30" });
    addPermission(manifest, "android.permission.BLUETOOTH_SCAN", { "android:usesPermissionFlags": "neverForLocation" });
    addPermission(manifest, "android.permission.BLUETOOTH_CONNECT");
    addPermission(manifest, "android.permission.ACCESS_FINE_LOCATION", { "android:maxSdkVersion": "30" });
    addFeature(manifest, "android.hardware.bluetooth");
    addFeature(manifest, "android.hardware.usb.host");
    return modConfig;
  });
};
