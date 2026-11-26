const { withAndroidManifest } = require("@expo/config-plugins");

module.exports = function withLocalPrinterCleartext(config) {
  return withAndroidManifest(config, (mod) => {
    const application = mod.modResults.manifest.application?.[0];
    if (!application) throw new Error("Android Manifest 缺少 application 節點，無法設定本機 ePOS HTTP 列印。");
    application.$ = application.$ ?? {};
    application.$["android:usesCleartextTraffic"] = "true";
    return mod;
  });
};
