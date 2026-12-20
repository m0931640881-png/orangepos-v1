import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const connectivity = read("../lib/pos/firebase-realtime.ts");
const storeGate = read("../components/pos/FirebaseStoreGate.shared.tsx");
const nativeBrowserRoute = read("../lib/pos/browser-route.ts");
const webBrowserRoute = read("../lib/pos/browser-route.web.ts");
const rootLayout = read("../app/_layout.tsx");
const boundary = read("../components/pos/StartupErrorBoundary.tsx");
const application = read("../android/app/src/main/java/space/manus/orangepos/t124655953013903/MainApplication.kt");
const browserRuntime = read("../lib/pos/browser-runtime.ts");
const licenseGate = read("../components/pos/LicenseGate.tsx");
const employeeGate = read("../components/pos/EmployeeAccessGate.tsx");
const posEntry = read("../app/(tabs)/index.tsx");
const oauth = read("../constants/oauth.ts");

describe("Android 啟動錯誤保護", () => {
  it("只有在瀏覽器事件方法存在時才安裝或移除 online/offline 監聽器", () => {
    expect(connectivity).toContain('typeof window.addEventListener === "function"');
    expect(connectivity).toContain('typeof window.removeEventListener === "function"');
  });

  it("Android 不讀取 window.location；Web query/path 存取有安全預設", () => {
    expect(storeGate).toContain('from "@/lib/pos/browser-route"');
    expect(nativeBrowserRoute).not.toMatch(/\b(?:window|document|location)\b/);
    expect(licenseGate).not.toMatch(/\b(?:window|document|location)\b/);
    expect(webBrowserRoute).toContain('typeof window === "undefined"');
    expect(webBrowserRoute).toContain('typeof location?.search === "string"');
    expect(webBrowserRoute).toContain('typeof location?.pathname === "string"');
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

  it("授權狀態讀取錯誤不降級成未授權，且商家閘門訂閱啟用變更", () => {
    expect(licenseGate).toContain("readLocalActivation()");
    expect(licenseGate).toContain("setActivationReadError");
    expect(licenseGate).not.toContain("catch(() => { if (mounted) setActive(false); })");
    expect(storeGate).toContain("subscribeLocalActivation");
  });

  it("一次授權永久保存；首次進入需設定店主 PIN，完成後進員工 PIN gate", () => {
    expect(licenseGate).toContain("await saveLocalActivation(machineCode)");
    expect(licenseGate).toContain("輸入本機授權碼以啟用 OrangePOS。");
    expect(licenseGate).not.toContain("PIN 設定");
    expect(licenseGate).toContain("if (active === true) return <>{children}</>");
    expect(employeeGate).not.toContain("hasPendingActivationSession");
    expect(employeeGate).toContain("const initialSetup = setupDone !== true");
    expect(employeeGate).toContain("await markInitialSetupDone()");
    expect(employeeGate).toContain("readInitialSetupDone()");
    expect(employeeGate).toContain("const ownerSetup = !initialSetup && !!owner && ownerCredentialState === \"missing\"");
    expect(employeeGate).toContain("activeEmployees.map");
    expect(employeeGate).toContain("verifyEmployeePin");
    expect(employeeGate).not.toContain("isEngineerMasterCode");
    expect(employeeGate).toContain("觸控數字鍵盤（不叫出系統鍵盤）");
    expect(posEntry).toContain("if ((!loggedInEmployeeId || (data !== null && !currentEmployee)) && !temporaryLocalSession)");
  });

  it("交接班只清除當前登入 session，不刪授權狀態、員工名冊或 PIN 憑證", () => {
    const handover = posEntry.match(/const handleHandoverComplete = \(\) => \{([\s\S]*?)\n  \};/)?.[1] ?? "";
    expect(handover).toContain("hasLocalSessionRef.current = false");
    expect(handover).toContain("setLoggedInEmployeeId(null)");
    expect(handover).not.toContain("clearTemporaryLocalActivation");
    expect(handover).not.toMatch(/AsyncStorage\.(?:clear|removeItem)|removeEmployeeCredential|setEmployeePin/);
  });
});
