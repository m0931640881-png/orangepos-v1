import { describe, expect, it } from "vitest";
import type { AuditEvent, PrinterBatchJob, PrinterProfile } from "../lib/pos/types";
import type { PrinterBatchResult } from "../modules/orangepos-printer/src";
import {
  CASH_DRAWER_OPEN_PULSE,
  countSuccessfulCashDrawerCommands,
  filterPrinterJobsByReceiptPreference,
  findSuccessfullyDispatchedReceipt,
  selectCashDrawerPrinter,
} from "../lib/pos/cash-drawer";

const profile = (overrides: Partial<PrinterProfile> = {}): PrinterProfile => ({
  id: "printer",
  name: "櫃檯機",
  mode: "escpos",
  connection: "usb",
  enabled: true,
  printFullOrder: true,
  ...overrides,
});
const job = (printer: PrinterProfile, id = `${printer.id}-job`): PrinterBatchJob => ({
  id,
  profile: printer,
  order: {
    id: "order-1",
    number: "T001",
    createdAt: "2026-12-02T00:00:00.000Z",
    mode: "外帶",
    note: "",
    received: 100,
    change: 0,
    subtotal: 100,
    totalAmount: 100,
  },
  lines: [{ id: "line-1", productId: "product-1", name: "紅茶", unitPrice: 100, quantity: 1, choices: [] }],
  printFullOrder: printer.printFullOrder === true,
});
const result = (id: string, success: boolean): PrinterBatchResult => ({ id, success, ...(success ? {} : { error: "transport failed" }) });
const event = (action: AuditEvent["action"], resultValue: AuditEvent["result"]): AuditEvent => ({
  id: `${action}-${resultValue}`,
  occurredAt: "2026-12-02T00:00:00.000Z",
  employeeId: "employee-1",
  employeeName: "測試員工",
  role: "cashier",
  action,
  summary: "測試事件",
  result: resultValue,
});

describe("cash drawer", () => {
  it("uses the standard ESC/POS pulse for the cash-drawer connector", () => {
    expect([...CASH_DRAWER_OPEN_PULSE]).toEqual([0x1b, 0x70, 0x00, 0x19, 0xfa]);
  });

  it("selects only an enabled full-order ESC/POS counter printer", () => {
    const counter = profile({ id: "counter" });
    expect(selectCashDrawerPrinter([
      profile({ id: "disabled", enabled: false }),
      profile({ id: "kitchen", printFullOrder: false }),
      profile({ id: "label", mode: "tspl" }),
      counter,
    ])).toBe(counter);
    expect(selectCashDrawerPrinter([profile({ printFullOrder: false })])).toBeUndefined();
  });

  it("when automatic receipts are off, still preserves kitchen and TSPL jobs", () => {
    const receiptProfile = profile({ id: "receipt" });
    const kitchenProfile = profile({ id: "kitchen", printFullOrder: false, categoryIds: ["hot"] });
    const labelProfile = profile({ id: "label", mode: "tspl", printFullOrder: false });
    const requests = [job(receiptProfile), job(kitchenProfile), job(labelProfile)];
    expect(filterPrinterJobsByReceiptPreference(requests, false).map((request) => request.profile.id)).toEqual(["kitchen", "label"]);
    expect(filterPrinterJobsByReceiptPreference(requests, true)).toEqual(requests);
  });

  it("qualifies auto-opening only after the configured receipt printer reports success", () => {
    const counter = profile({ id: "counter" });
    const receipt = job(counter, "receipt-1");
    expect(findSuccessfullyDispatchedReceipt([receipt], [result("receipt-1", false)], counter)).toBeUndefined();
    expect(findSuccessfullyDispatchedReceipt([receipt], [result("another-job", true)], counter)).toBeUndefined();
    expect(findSuccessfullyDispatchedReceipt([receipt], [result("receipt-1", true)], counter)).toBe(receipt);
  });

  it("counts only successful cash-drawer command audit entries", () => {
    expect(countSuccessfulCashDrawerCommands([
      event("cash-drawer.command", "success"),
      event("cash-drawer.command", "failed"),
      event("order.checkout", "success"),
    ], 7)).toBe(8);
  });
});
