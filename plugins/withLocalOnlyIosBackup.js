const { withAppDelegate } = require("@expo/config-plugins");

const MARKER = "OrangePOS: exclude local POS documents from iCloud backup";

module.exports = function withLocalOnlyIosBackup(config) {
  return withAppDelegate(config, (config) => {
    const { language, contents } = config.modResults;
    if (language !== "swift") {
      throw new Error("OrangePOS local-only backup configuration expects a Swift AppDelegate.");
    }
    if (contents.includes(MARKER)) return config;

    const methodIndex = contents.indexOf("didFinishLaunchingWithOptions");
    if (methodIndex < 0) {
      throw new Error("Could not find application(_:didFinishLaunchingWithOptions:) in AppDelegate.swift.");
    }
    const bodyIndex = contents.indexOf("{", methodIndex);
    if (bodyIndex < 0) {
      throw new Error("Could not locate the AppDelegate launch method body.");
    }

    const exclusion = `\n    // ${MARKER}\n    if var documentsURL = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first {\n      var resourceValues = URLResourceValues()\n      resourceValues.isExcludedFromBackup = true\n      try? documentsURL.setResourceValues(resourceValues)\n    }\n`;
    config.modResults.contents =
      contents.slice(0, bodyIndex + 1) + exclusion + contents.slice(bodyIndex + 1);
    return config;
  });
};
