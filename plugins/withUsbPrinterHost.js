const { withAndroidManifest } = require("@expo/config-plugins");

const USB_HOST_FEATURE = "android.hardware.usb.host";

module.exports = function withUsbPrinterHost(config) {
  return withAndroidManifest(config, (modConfig) => {
    const manifest = modConfig.modResults.manifest;
    const features = manifest["uses-feature"] ?? [];
    const existing = features.find((feature) => feature.$?.["android:name"] === USB_HOST_FEATURE);

    if (existing) {
      existing.$ = existing.$ ?? {};
      existing.$["android:required"] = "false";
    } else {
      features.push({
        $: {
          "android:name": USB_HOST_FEATURE,
          "android:required": "false",
        },
      });
    }

    manifest["uses-feature"] = features;
    return modConfig;
  });
};
