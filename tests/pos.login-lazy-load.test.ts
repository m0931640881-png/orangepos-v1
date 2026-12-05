import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const databaseSource = readFileSync(new URL("../lib/pos/database.ts", import.meta.url), "utf8");
const rootSource = readFileSync(new URL("../app/(tabs)/index.tsx", import.meta.url), "utf8");
const gateSource = readFileSync(new URL("../components/pos/EmployeeAccessGate.tsx", import.meta.url), "utf8");
const webDatabaseSource = readFileSync(new URL("../lib/pos/database.web.ts", import.meta.url), "utf8");
const salesDocumentsSource = readFileSync(new URL("../components/pos/SalesDocuments.tsx", import.meta.url), "utf8");
const handoverReportSource = readFileSync(new URL("../components/pos/HandoverReport.tsx", import.meta.url), "utf8");

function functionSource(source: string, name: string, nextName: string): string {
  const start = source.indexOf(`export async function ${name}`);
  const end = source.indexOf(`export async function ${nextName}`, start + 1);
  if (start < 0 || end < 0) throw new Error(`找不到 ${name} 函式範圍`);
  return source.slice(start, end);
}

describe("登入後才載入完整 POS 資料", () => {
  it("登入前只讀員工與考勤資料，不載入訂單或執行全狀態正規化", () => {
    const accessLoader = functionSource(databaseSource, "loadLocalAccessState", "recordLocalAttendanceClockIn");
    expect(accessLoader).toContain("readLegacyAccessState(db)");
    expect(accessLoader).not.toContain("pos_orders");
    expect(accessLoader).not.toContain("normalizePosState");
    expect(accessLoader).toContain("readLegacyAccessState(db)");
    expect(databaseSource).toContain("json_extract(value, '$.employees')");
    const webAccessLoader = functionSource(webDatabaseSource, "loadLocalAccessState", "recordLocalAttendanceClockIn");
    expect(webAccessLoader).toContain("readLegacyAccessState(storage()?.getItem(activeKeys().state) ?? null)");
    expect(webAccessLoader).not.toContain("readBaseState()");
    expect(webDatabaseSource).toContain("function extractLegacyAccessFields(raw: string)");
    expect(databaseSource).toContain("const owner = accessState.employees.find((employee) => employee.role === \"owner\") ?? accessState.employees[0]");
    expect(rootSource).toContain("loadLocalAccessState()");
    expect(rootSource).toContain("正在準備員工登入資料");
  });

  it("成功登入後才載入完整資料與訂單，並顯示載入狀態", () => {
    expect(rootSource).toContain("void ensureFullDataLoaded().catch(() => undefined)");
    expect(rootSource).toContain("登入驗證完成，正在載入點餐資料");
    expect(rootSource).toContain("const fullDataLoadRef = useRef<Promise<PosState> | null>(null)");
  });

  it("仍執行員工／店主 PIN 驗證，沒有因延後載入而略過身份檢查", () => {
    expect(gateSource).toContain("authorizeEmployeeLogin(employee, password, verifyOwnerPin)");
    expect(gateSource).toContain('withTimeout(authorizeEmployeeLogin(employee, password, verifyOwnerPin), 5000, "員工 PIN 登入驗證")');
    expect(gateSource).toContain("if (!(await withTimeout(authorizeEmployeeLogin(employee, password, verifyOwnerPin), 5000");
  });

  it("登入前打卡只更新考勤快照，不載入或覆寫訂單表", () => {
    const clockInWriter = functionSource(databaseSource, "recordLocalAttendanceClockIn", "queryLocalOrders");
    expect(clockInWriter).toContain("withTransactionAsync");
    expect(clockInWriter).toContain("attendanceRecords");
    expect(clockInWriter).toContain("readLegacyAccessState(db)");
    expect(clockInWriter).not.toContain("SELECT value FROM pos_data");
    expect(clockInWriter).not.toContain("pos_orders");
    expect(rootSource).toContain("recordLocalAttendanceClockIn(employeeId, record)");
  });

  it("銷售單據在設定範圍／狀態後分頁讀取，匯出才分批讀取完整符合條件結果", () => {
    expect(salesDocumentsSource).toContain("queryLocalOrders({");
    expect(salesDocumentsSource).toContain("limit: ORDER_PAGE_SIZE");
    expect(salesDocumentsSource).toContain("offset: reset ? 0 : loadedCountRef.current");
    expect(salesDocumentsSource).toContain("limit: 200");
    expect(rootSource).toContain("<SalesDocuments emailGroups=");
    expect(rootSource).not.toContain("<SalesDocuments orders={data.orders}");
  });

  it("Android 與 Web 查詢均先驗證有效日期區間，只載入查詢符合的訂單", () => {
    const nativeQuery = functionSource(databaseSource, "queryLocalOrders", "getLocalOrderById");
    const webQuery = functionSource(webDatabaseSource, "queryLocalOrders", "getLocalOrderById");
    expect(nativeQuery).toContain("startAt >= endBefore");
    expect(nativeQuery).toContain("created_at >= ?");
    expect(nativeQuery).toContain("ORDER BY created_at DESC");
    expect(webQuery).toContain("startAt >= endBefore");
    expect(webQuery).toContain("readIndex().filter");
    expect(webQuery).toContain("page.flatMap");
  });

  it("一般 POS 保存只 upsert 傳入訂單；只有明確備份還原才取代訂單資料", () => {
    const nativeSave = databaseSource.slice(databaseSource.indexOf("export async function saveLocalState"));
    const webSave = webDatabaseSource.slice(webDatabaseSource.indexOf("export async function saveLocalState"));
    expect(nativeSave).toContain("if (options.replaceOrders) await db.runAsync(\"DELETE FROM pos_orders\")");
    expect(nativeSave).toContain("INSERT INTO pos_orders(id, created_at, value)");
    expect(webSave).toContain("if (options.replaceOrders)");
    expect(webSave).toContain("for (const order of state.orders) writeOrder(order)");
    expect(rootSource).toContain("saveLocalState(restoredWithAudit, { replaceOrders: true })");
  });

  it("考勤合併不允許較舊的未完成記錄覆蓋已保存的下班時間", () => {
    expect(databaseSource).toContain("if (!existing || record.clockOut || !existing.clockOut) merged.set(record.id, record)");
    expect(webDatabaseSource).toContain("if (!existing || record.clockOut || !existing.clockOut) merged.set(record.id, record)");
  });

  it("開啟或切換交接班報表時查詢期間與本班資料，查詢錯誤不顯示零營收或允許結算", () => {
    expect(handoverReportSource).toContain("queryLocalOrders({ ...range, includeOpenQr: true })");
    expect(handoverReportSource).toContain("const queryUnavailable = orderQueryLoading || Boolean(orderQueryError)");
    expect(handoverReportSource).toContain("營收資料目前不可用（不會以 NT$ 0 代替）");
    expect(handoverReportSource).toContain("if (recordGuard.current || busy || queryUnavailable) return");
    expect(rootSource).toContain("<HandoverReport handoverRecords=");
    expect(rootSource).not.toContain("<HandoverReport orders={data.orders}");
  });

  it("PIN 憑證只有確實缺失才允許首次設定；格式錯誤不會變成未設定", () => {
    expect(gateSource).toContain('setOwnerCredentialState("error")');
    expect(gateSource).toContain('ownerCredentialState === "missing"');
    expect(gateSource).not.toContain("if (active) setOwnerCredentialReady(false)");
  });
});
