import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const connectivity = read("../lib/pos/firebase-realtime.ts");
const storeGate = read("../components/pos/FirebaseStoreGate.shared.tsx");
const rootLayout = read("../app/_layout.tsx");
const boundary = read("../components/pos/StartupErrorBoundary.tsx");
const application = read("../android/app/src/main/java/space/manus/orangepos/t124655953013903/MainApplication.kt");
const browserRuntime = read("../lib/pos/browser-runtime.ts");
const licenseGate = read("../components/pos/LicenseGate.tsx");
const oauth = read("../constants/oauth.ts");

describe("Android 啟動錯誤保護", () => {
  it("只有在瀏覽器事件方法存在時才安裝或移除 online/offline 監聽器", () => {
    expect(connectivity).toContain('typeof window.addEventListener === "function"');
    expect(connectivity).toContain('typeof window.removeEventListener === "function"');
  });

  it("Android 不讀取 window.location；Web query/path 存取有安全預設", () => {
    expect(storeGate).toContain('Platform.OS !== "web" || typeof window === "undefined"');
    expect(storeGate).toContain('typeof window.location?.search === "string"');
    expect(storeGate).toContain('typeof window.location?.pathname === "string"');
    expect(licenseGate).toContain('Platform.OS !== "web" || typeof window === "undefined"');
    expect(licenseGate).toContain('window.location?.search');
    expect(oauth).toContain('window.location?.protocol');
  });

  it("共用 browser runtime 僅在 window/document/URL DOM 能力齊備時提供下載 API", () => {
    expect(browserRuntime).toContain('typeof window === "undefined"');
    expect(browserRuntime).toContain('typeof document === "undefined"');
    expect(browserRuntime).toContain('typeof browserDocument.createElement !== "function"');
    expect(storeGate).toContain('window.localStorage?.');
  });

  it("在最外層以 Error Boundary 包住 Root Layout 內容並呈現錯誤堆疊", () => {
    expect(rootLayout).toContain("<StartupErrorBoundary>");
    expect(rootLayout).toContain("<RootLayoutContent />");
    expect(boundary).toContain("ErrorUtils");
    expect(boundary).toContain("error.stack");
  });

  it("原生 uncaught exception 先複製堆疊，然後委派給先前 handler", () => {
    expect(application).toContain("installCrashClipboardHandler()");
    expect(application).toContain("ClipData.newPlainText");
    expect(application).toContain("previousHandler.uncaughtException(thread, error)");
  });
});
