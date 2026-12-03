import type { PrinterBatchJob, PrinterProfile, AuditEvent } from "./types";
import type { PrinterBatchResult } from "@/modules/orangepos-printer/src";

/** ESC/POS ESC p m t1 t2: pulse drawer connector pin 2 for approximately 50/500 ms. */
export const CASH_DRAWER_OPEN_PULSE = [0x1b, 0x70, 0x00, 0x19, 0xfa] as const;

/** Only an enabled full-order ESC/POS printer is treated as the counter receipt printer. */
export function selectCashDrawerPrinter(profiles: readonly PrinterProfile[]): PrinterProfile | undefined {
  return profiles.find((profile) => profile.enabled !== false && profile.mode === "escpos" && profile.printFullOrder === true);
}

/** The persistent receipt switch only gates ESC/POS full-order receipts, not kitchen/label jobs. */
export function filterPrinterJobsByReceiptPreference(jobs: readonly PrinterBatchJob[], autoPrintReceipt: boolean): PrinterBatchJob[] {
  if (autoPrintReceipt) return [...jobs];
  return jobs.filter((job) => !(job.profile.mode === "escpos" && job.printFullOrder));
}

/** Returns a receipt job only when the configured counter printer reported successful dispatch. */
export function findSuccessfullyDispatchedReceipt(
  requests: readonly PrinterBatchJob[],
  results: readonly PrinterBatchResult[],
  drawerPrinter: PrinterProfile | undefined,
): PrinterBatchJob | undefined {
  if (!drawerPrinter) return undefined;
  const receipt = requests.find((job) => job.profile.id === drawerPrinter.id && job.profile.mode === "escpos" && job.printFullOrder);
  return receipt && results.some((result) => result.id === receipt.id && result.success) ? receipt : undefined;
}

/** Counts command transmissions recorded as successful; it does not claim physical drawer acknowledgement. */
export function countSuccessfulCashDrawerCommands(events: readonly AuditEvent[] = [], historicalCount = 0): number {
  const baseline = Number.isSafeInteger(historicalCount) && historicalCount >= 0 ? historicalCount : 0;
  return baseline + events.filter((event) => event.action === "cash-drawer.command" && event.result === "success").length;
}
