export type EInvoiceReminderProvider = "ecpay" | "amego" | null;
export type EInvoiceReminderCause = "renewal" | "low-balance" | "stockout";
export type EInvoiceReminderBucket = "renewal" | "low-balance";

export type EInvoiceReminderPreferences = {
  autoShownOn: Record<string, string>;
  dismissedOn: Record<string, string>;
  completedPeriod: Record<string, string>;
};

export type EInvoiceReminderSettings = {
  integrationMode?: string;
  invoiceRangeEndNumber?: string;
  invoiceLowWatermark?: number;
  invoiceRemainingCount?: number;
  invoiceRemainingSource?: "api" | "estimate";
  lastIssuedInvoiceNumber?: string;
};

export const EMPTY_EINVOICE_REMINDER_PREFERENCES: EInvoiceReminderPreferences = {
  autoShownOn: {},
  dismissedOn: {},
  completedPeriod: {},
};

export function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** Storage key for the two-month Taiwan invoice period ending month (02/04/06/08/10/12). */
export function invoicePeriodKey(date: Date): string {
  const periodEndMonth = Math.ceil((date.getMonth() + 1) / 2) * 2;
  return `${date.getFullYear()}-${String(periodEndMonth).padStart(2, "0")}`;
}

export function isBimonthlyRolloverWindow(date: Date): boolean {
  const month = date.getMonth() + 1;
  return month % 2 === 0 && date.getDate() >= 20;
}

export function isRolloverUrgentDate(date: Date): boolean {
  return isBimonthlyRolloverWindow(date) && date.getDate() >= 26;
}

export function reminderBucket(cause: EInvoiceReminderCause): EInvoiceReminderBucket {
  return cause === "renewal" ? "renewal" : "low-balance";
}

export function reminderPreferenceKey(provider: Exclude<EInvoiceReminderProvider, null>, bucket: EInvoiceReminderBucket): string {
  return `${provider}:${bucket}`;
}

export function calculateInvoiceRemainingCount(endNumber: string | undefined, invoiceNumber: string | undefined): number | undefined {
  const end = (endNumber ?? "").trim();
  const invoice = (invoiceNumber ?? "").trim().toUpperCase();
  const suffix = invoice.match(/^[A-Z]{2}(\d{8})$/)?.[1];
  if (!/^\d{8}$/.test(end) || !suffix) return undefined;
  return Math.max(0, Number(end) - Number(suffix));
}

/** Prefer a provider-reported balance; otherwise estimate from the configured range end and last issued invoice. */
export function getEffectiveInvoiceRemainingCount(settings: EInvoiceReminderSettings | undefined): number | undefined {
  if (!settings) return undefined;
  if (settings.invoiceRemainingSource === "api"
    && typeof settings.invoiceRemainingCount === "number"
    && Number.isFinite(settings.invoiceRemainingCount)
    && settings.invoiceRemainingCount >= 0) {
    return Math.floor(settings.invoiceRemainingCount);
  }
  const estimate = calculateInvoiceRemainingCount(settings.invoiceRangeEndNumber, settings.lastIssuedInvoiceNumber);
  if (estimate !== undefined) return estimate;
  if (typeof settings.invoiceRemainingCount === "number"
    && Number.isFinite(settings.invoiceRemainingCount)
    && settings.invoiceRemainingCount >= 0) return Math.floor(settings.invoiceRemainingCount);
  return undefined;
}

const REMAINING_COUNT_KEYS = new Set([
  "remaininginvoicecount", "remaininginvoices", "remaininginvoiceqty", "remaininginvoicequantity",
  "remaininvoicecount", "remaininvoices", "remaininvoiceqty", "remaininvoicequantity",
  "invoiceremainingcount", "invoiceremainingqty", "invoiceremainingquantity",
  "invoiceremaincount", "invoiceremainqty", "invoicecountremaining",
  "availableinvoicecount", "availableinvoices",
]);

function numericCount(value: unknown): number | undefined {
  const parsed = typeof value === "number"
    ? value
    : typeof value === "string" && /^\d{1,9}$/.test(value.trim())
      ? Number(value.trim())
      : Number.NaN;
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : undefined;
}

/** Read only explicit remaining/available invoice-count keys; unrelated count fields are ignored. */
export function parseRemainingInvoiceCount(response: unknown): number | undefined {
  const visit = (value: unknown, depth: number): number | undefined => {
    if (depth > 7 || value === null || typeof value !== "object") return undefined;
    if (Array.isArray(value)) {
      for (const entry of value) {
        const found = visit(entry, depth + 1);
        if (found !== undefined) return found;
      }
      return undefined;
    }
    const record = value as Record<string, unknown>;
    for (const [key, child] of Object.entries(record)) {
      const normalizedKey = key.toLowerCase().replace(/[^a-z0-9]/g, "");
      if (REMAINING_COUNT_KEYS.has(normalizedKey)) {
        const count = numericCount(child);
        if (count !== undefined) return count;
      }
    }
    for (const child of Object.values(record)) {
      const found = visit(child, depth + 1);
      if (found !== undefined) return found;
    }
    return undefined;
  };
  return visit(response, 0);
}

export function isInvoiceStockoutError(message: string): boolean {
  return /(?:無(?:可用|效)?字軌|沒有.{0,8}字軌|字軌.{0,12}(?:已)?(?:用罄|用完|不足|未設定|未配號|未配置)|未(?:設定|配號|配置).{0,8}字軌)|invoice.{0,20}(?:range|track).{0,12}(?:empty|exhausted|not configured)/iu.test(message);
}

export function eligibleAutomaticInvoiceReminders(input: {
  enabled: boolean;
  provider: EInvoiceReminderProvider;
  date: Date;
  remainingCount?: number;
  lowWatermark?: number;
  preferences: EInvoiceReminderPreferences;
}): EInvoiceReminderBucket[] {
  const { enabled, provider, date, preferences } = input;
  if (!enabled || !provider) return [];
  const today = localDateKey(date);
  const period = invoicePeriodKey(date);
  const eligible = (bucket: EInvoiceReminderBucket) => {
    const key = reminderPreferenceKey(provider, bucket);
    return preferences.dismissedOn[key] !== today
      && preferences.autoShownOn[key] !== today
      && preferences.completedPeriod[key] !== period;
  };
  const due: EInvoiceReminderBucket[] = [];
  const threshold = typeof input.lowWatermark === "number" && Number.isFinite(input.lowWatermark)
    ? Math.max(0, Math.floor(input.lowWatermark))
    : 50;
  if (input.remainingCount !== undefined && Number.isFinite(input.remainingCount)
    && input.remainingCount >= 0 && input.remainingCount <= threshold && eligible("low-balance")) {
    due.push("low-balance");
  }
  if (isBimonthlyRolloverWindow(date) && eligible("renewal")) due.push("renewal");
  return due;
}

export function buildInvoiceHandoverReminderLines(input: {
  enabled: boolean;
  provider: EInvoiceReminderProvider;
  date: Date;
  remainingCount?: number;
  lowWatermark?: number;
}): string[] {
  if (!input.enabled || !input.provider) return [];
  const lines: string[] = [];
  if (isBimonthlyRolloverWindow(input.date)) {
    lines.push("【提醒】雙月底快到了，請於月底前登入服務商後台確認下一期電子發票字軌。");
  }
  const threshold = typeof input.lowWatermark === "number" && Number.isFinite(input.lowWatermark)
    ? Math.max(0, Math.floor(input.lowWatermark))
    : 50;
  if (input.remainingCount !== undefined && Number.isFinite(input.remainingCount)
    && input.remainingCount >= 0 && input.remainingCount <= threshold) {
    lines.push(`【警告】電子發票字軌僅剩 ${Math.floor(input.remainingCount)} 張！請老闆盡快登入後台增配字軌，以免明日營業無法開票。`);
  }
  return lines;
}

export function invoiceProviderBackend(provider: Exclude<EInvoiceReminderProvider, null>): { label: string; url: string } {
  return provider === "amego"
    ? { label: "光貿 (AMEGO)", url: "https://invoice.amego.tw/login" }
    : { label: "綠界 (ECPay)", url: "https://vendor.ecpay.com.tw/User/LogOn_Step1" };
}
