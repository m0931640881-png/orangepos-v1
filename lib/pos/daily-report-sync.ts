import { Platform } from "react-native";
import { queryAllLocalOrders } from "./database";
import { getRemoteOrderDirectoryUri, writeRemoteSharedJson } from "./remote-order-storage";
import { buildDailyReportSyncPayload } from "./daily-report-sync-schema";

/** Writes the completed day's report to the already-authorized OrangePOS SAF root. */
export async function exportDailyReportSync(reportDate: Date = new Date()): Promise<boolean> {
  if (Platform.OS !== "android") return false;
  const directoryUri = await getRemoteOrderDirectoryUri();
  if (!directoryUri) return false;

  // Full history is needed because an invoice for an older order may be voided today,
  // or a reversal/refund may be recorded against an earlier order today.
  const allOrders = await queryAllLocalOrders();
  const payload = buildDailyReportSyncPayload(allOrders, reportDate, Date.now());
  await writeRemoteSharedJson(directoryUri, "daily_report_sync.json", payload);
  return true;
}
