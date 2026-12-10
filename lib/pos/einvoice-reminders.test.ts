import { describe, expect, it } from "vitest";
import {
  EMPTY_EINVOICE_REMINDER_PREFERENCES,
  buildInvoiceHandoverReminderLines,
  calculateInvoiceRemainingCount,
  eligibleAutomaticInvoiceReminders,
  getEffectiveInvoiceRemainingCount,
  invoicePeriodKey,
  invoiceProviderBackend,
  isBimonthlyRolloverWindow,
  isInvoiceStockoutError,
  isRolloverUrgentDate,
  parseRemainingInvoiceCount,
  reminderPreferenceKey,
} from "./einvoice-reminders";

const localDate = (year: number, month: number, day: number) => new Date(year, month - 1, day, 12);

describe("electronic invoice reminder rules", () => {
  it("triggers rollover only from the 20th through the end of an even month", () => {
    expect(isBimonthlyRolloverWindow(localDate(2026, 2, 19))).toBe(false);
    expect(isBimonthlyRolloverWindow(localDate(2026, 2, 20))).toBe(true);
    expect(isBimonthlyRolloverWindow(localDate(2026, 2, 28))).toBe(true);
    expect(isBimonthlyRolloverWindow(localDate(2026, 3, 26))).toBe(false);
    expect(isBimonthlyRolloverWindow(localDate(2026, 4, 30))).toBe(true);
    expect(isRolloverUrgentDate(localDate(2026, 4, 25))).toBe(false);
    expect(isRolloverUrgentDate(localDate(2026, 4, 26))).toBe(true);
  });

  it("uses provider-scoped daily and invoice-period suppression keys", () => {
    const date = localDate(2026, 12, 20);
    const key = reminderPreferenceKey("amego", "renewal");
    expect(invoicePeriodKey(date)).toBe("2026-12");
    expect(eligibleAutomaticInvoiceReminders({ enabled: true, provider: "amego", date, preferences: EMPTY_EINVOICE_REMINDER_PREFERENCES })).toContain("renewal");
    expect(eligibleAutomaticInvoiceReminders({ enabled: true, provider: "amego", date, preferences: { ...EMPTY_EINVOICE_REMINDER_PREFERENCES, dismissedOn: { [key]: "2026-12-20" } } })).not.toContain("renewal");
    expect(eligibleAutomaticInvoiceReminders({ enabled: true, provider: "amego", date, preferences: { ...EMPTY_EINVOICE_REMINDER_PREFERENCES, completedPeriod: { [key]: "2026-12" } } })).not.toContain("renewal");
    expect(eligibleAutomaticInvoiceReminders({ enabled: false, provider: "amego", date, preferences: EMPTY_EINVOICE_REMINDER_PREFERENCES })).toEqual([]);
    expect(eligibleAutomaticInvoiceReminders({ enabled: true, provider: null, date, preferences: EMPTY_EINVOICE_REMINDER_PREFERENCES })).toEqual([]);
  });

  it("uses API remaining count first and otherwise estimates from the configured range end", () => {
    expect(parseRemainingInvoiceCount({ data: { remain_invoice_count: "49" } })).toBe(49);
    expect(parseRemainingInvoiceCount({ data: [{ invoiceRemainingQty: 0 }] })).toBe(0);
    expect(parseRemainingInvoiceCount({ data: { transaction_count: 49, total: 80 } })).toBeUndefined();
    expect(parseRemainingInvoiceCount({ data: { remaining_count: 49 } })).toBeUndefined();
    expect(calculateInvoiceRemainingCount("30054000", "AE30053950")).toBe(50);
    expect(calculateInvoiceRemainingCount("30054000", "AE30054000")).toBe(0);
    expect(calculateInvoiceRemainingCount("30054000", "AE30054001")).toBe(0);
    expect(calculateInvoiceRemainingCount("3005400", "AE30053950")).toBeUndefined();
    expect(getEffectiveInvoiceRemainingCount({ invoiceRemainingCount: 42, invoiceRemainingSource: "api", invoiceRangeEndNumber: "30054000", lastIssuedInvoiceNumber: "AE30053950" })).toBe(42);
    expect(getEffectiveInvoiceRemainingCount({ invoiceRemainingCount: 80, invoiceRemainingSource: "estimate", invoiceRangeEndNumber: "30054000", lastIssuedInvoiceNumber: "AE30053950" })).toBe(50);
  });

  it("prioritizes low balance reminder and emits both handover warnings when applicable", () => {
    const date = localDate(2026, 12, 26);
    const due = eligibleAutomaticInvoiceReminders({ enabled: true, provider: "ecpay", date, remainingCount: 10, lowWatermark: 50, preferences: EMPTY_EINVOICE_REMINDER_PREFERENCES });
    expect(due).toEqual(["low-balance", "renewal"]);
    expect(buildInvoiceHandoverReminderLines({ enabled: true, provider: "ecpay", date, remainingCount: 10, lowWatermark: 50 })).toEqual([
      "【提醒】雙月底快到了，請於月底前登入服務商後台確認下一期電子發票字軌。",
      "【警告】電子發票字軌僅剩 10 張！請老闆盡快登入後台增配字軌，以免明日營業無法開票。",
    ]);
    expect(buildInvoiceHandoverReminderLines({ enabled: false, provider: "ecpay", date, remainingCount: 10 })).toEqual([]);
  });

  it("provides only the selected provider's required backend and recognizes exhausted-track errors", () => {
    expect(invoiceProviderBackend("amego")).toEqual({ label: "光貿 (AMEGO)", url: "https://invoice.amego.tw/login" });
    expect(invoiceProviderBackend("ecpay")).toEqual({ label: "綠界 (ECPay)", url: "https://vendor.ecpay.com.tw/User/LogOn_Step1" });
    expect(isInvoiceStockoutError("無可用字軌" )).toBe(true);
    expect(isInvoiceStockoutError("字軌已用罄，請重新配號" )).toBe(true);
    expect(isInvoiceStockoutError("字軌未設定" )).toBe(true);
    expect(isInvoiceStockoutError("買方統一編號格式錯誤" )).toBe(false);
  });
});
