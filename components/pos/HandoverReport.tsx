import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import { useEffect, useMemo, useRef, useState } from "react";
import { AdaptiveText as Text, AdaptiveTextInput as TextInput } from "@/components/pos/AdaptiveTypography";
import { Alert, Modal, Platform, ScrollView, StyleSheet, Switch, View, useWindowDimensions } from "react-native";
import { buildCurrentShiftReport, buildHandoverReport, formatRevenuePeriodLabel, getRevenuePeriodBounds, type RevenuePeriod } from "@/lib/pos/revenue";
import { queryLocalOrders } from "@/lib/pos/database";
import { money, type AttendanceRecord, type Category, type EmailRecipientGroups, type Employee, type HandoverBackupMode, type HandoverRecord, type HandoverSettlementSnapshot, type MerchantProfile, type Order, type PrinterProfile, type Product } from "@/lib/pos/types";
import { buildShiftReport, type ShiftSettlementReport } from "@/lib/pos/shift-report-formatter";
import { sendRawBytesToBridge } from "@/lib/pos/send-raw-printer-bytes";
import { selectPrinterForShiftReport } from "@/lib/pos/printer-routing";
import { buildDailyRevenueCsvRows } from "@/lib/pos/revenue-csv";
import { saveCsvToUsb } from "@/lib/pos/usb-csv-storage";
import { buildHandoverAttendanceDetails, collectHandoverAttendanceSnapshots, mergeHandoverAttendanceDetails, sanitizeHandoverAttendanceDetails, type HandoverAttendanceDetail } from "@/lib/pos/handover-attendance";
import { buildHandoverBackupEmailBody, formatHandoverBackupSubject } from "@/lib/pos/handover-backup-email";
import type { CsvCell } from "@/lib/pos/usb-csv";
import { buildHandoverProductSales, getRecentHandoverDateKeys, localDateKey, pruneRecentHandoverRecords } from "@/lib/pos/handover-history";
import { sendHandoverReportPair } from "@/lib/pos/handover-print";
import { buildInvoiceHandoverReminderLines, getEffectiveInvoiceRemainingCount, type EInvoiceReminderSettings } from "@/lib/pos/einvoice-reminders";

const C = {
  orange: "#F15A24",
  orangeDark: "#CE4B1D",
  cream: "#F6F2EB",
  ink: "#292724",
  muted: "#8A8580",
  line: "#E2DED7",
  pale: "#FFF0E8",
  green: "#3B8D65",
  danger: "#AD3F2C",
};
const PERIODS: { value: RevenuePeriod; label: string }[] = [
  { value: "day", label: "日營收" },
  { value: "month", label: "月營收" },
  { value: "year", label: "年營收" },
];
const EMAIL_SPLITTER = /[,;，；\n\r]+/;
const EMAIL_PATTERN = /^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?)+$/i;

type Props = {
  handoverRecords: HandoverRecord[];
  emailGroups: EmailRecipientGroups;
  printerProfiles?: PrinterProfile[];
  merchantProfile?: MerchantProfile;
  currentEmployeeName?: string;
  categories?: Category[];
  products?: Product[];
  employees: Employee[];
  attendanceRecords: AttendanceRecord[];
  handoverBackupMode: HandoverBackupMode;
  onHandoverBackupModeChange: (mode: HandoverBackupMode) => Promise<void>;
  onRecordHandover: (record: HandoverRecord) => Promise<void>;
  onHandoverBackup: (request: { record: HandoverRecord; dailyCsvRows: CsvCell[][]; emailSubject: string; emailBody: string; recipients: string[]; sendEmail: boolean }) => Promise<string>;
  onEmailGroupsChange: (groups: EmailRecipientGroups) => void;
  onHandoverComplete?: () => void;
  onPruneHandoverHistory?: () => Promise<void>;
  openingCashAmount: number;
  onSaveOpeningCash: (amount: number) => Promise<void>;
  onUsbBackup?: () => Promise<void>;
  usbBackupBusy?: boolean;
  usbBackupNotice?: string;
  einvoiceAuthorized: boolean;
  einvoiceSettings?: EInvoiceReminderSettings;
};

function dateLabel(date: Date, period: RevenuePeriod): string {
  return formatRevenuePeriodLabel(date, period);
}

function localTimestamp(value: string): string {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString("zh-TW", { hour12: false }) : value;
}

function ProductSalesTable({ title, products, emptyMessage }: { title: string; products: HandoverRecord["productSales"]; emptyMessage: string }) {
  return (
    <View style={styles.productSalesBox}>
      <Text style={styles.productSalesTitle}>{title}</Text>
      <View style={styles.productSalesHeader}>
        <Text style={[styles.productSalesName, styles.productSalesHeaderText]}>商品</Text>
        <Text style={[styles.productSalesQuantity, styles.productSalesHeaderText]}>數量</Text>
        <Text style={[styles.productSalesAmount, styles.productSalesHeaderText]}>總金額</Text>
      </View>
      {products?.length ? products.map((product) => (
        <View key={`${product.productId}-${product.productName}`} style={styles.productSalesRow}>
          <Text style={styles.productSalesName}>{product.productName}</Text>
          <Text style={styles.productSalesQuantity}>{product.quantity}</Text>
          <Text style={styles.productSalesAmount}>{money(product.totalAmount)}</Text>
        </View>
      )) : <Text style={styles.productSalesEmpty}>{emptyMessage}</Text>}
    </View>
  );
}

function movePeriod(date: Date, period: RevenuePeriod, delta: number): Date {
  const next = new Date(date);
  if (period === "day") next.setDate(next.getDate() + delta);
  else if (period === "month") {
    next.setDate(1);
    next.setMonth(next.getMonth() + delta);
  } else {
    next.setFullYear(next.getFullYear() + delta);
  }
  return next;
}

function parseRecipients(value: string): { recipients: string[]; invalid: string[] } {
  const recipients = value.split(EMAIL_SPLITTER).map((entry) => entry.trim()).filter(Boolean);
  return {
    recipients,
    invalid: recipients.filter((entry) => !EMAIL_PATTERN.test(entry)),
  };
}

function shiftTimeLabel(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "未記錄";
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function liveShiftPrintData(
  report: ReturnType<typeof buildCurrentShiftReport>,
  orders: Order[],
  handoverRecords: HandoverRecord[],
  merchantProfile?: MerchantProfile,
  employeeName?: string,
  closedAt = new Date(),
  attendanceDetails: HandoverAttendanceDetail[] = [],
  openingCash: number | null = null,
  cashRefunds: number | null = null,
  cashCounted: number | null = null,
  categories: Category[] = [],
  products: Product[] = [],
): ShiftSettlementReport {
  const salesEvents = report.events.filter((event) => event.kind === "銷售");
  const salesOrderIds = new Set(salesEvents.map((event) => event.orderId));
  const shiftOrders = orders.filter((order) => salesOrderIds.has(order.id));
  const paymentTotals = new Map<string, { count: number; amount: number }>();
  for (const order of shiftOrders) {
    for (const payment of order.payments ?? []) {
      const name = payment.method.trim() || "其他";
      const entry = paymentTotals.get(name) ?? { count: 0, amount: 0 };
      paymentTotals.set(name, { count: entry.count + 1, amount: entry.amount + payment.amount });
    }
  }
  const sourceTotals = new Map<string, { count: number; amount: number }>();
  for (const event of salesEvents) {
    const name = event.source === "qr" ? "桌邊掃碼" : "現場點餐";
    const entry = sourceTotals.get(name) ?? { count: 0, amount: 0 };
    sourceTotals.set(name, { count: entry.count + 1, amount: entry.amount + event.amount });
  }
  const sameDayHandovers = handoverRecords.filter((record) => {
    const date = new Date(record.recordedAt);
    return date.getFullYear() === closedAt.getFullYear() && date.getMonth() === closedAt.getMonth() && date.getDate() === closedAt.getDate();
  }).length;
  const dayCode = `${closedAt.getFullYear()}${String(closedAt.getMonth() + 1).padStart(2, "0")}${String(closedAt.getDate()).padStart(2, "0")}`;
  const refundEvents = report.events.filter((event) => event.kind !== "銷售");
  const payments = [...paymentTotals].map(([name, value]) => ({ name, count: value.count, amount: Math.round(value.amount) }));
  const cashSales = payments.filter((payment) => payment.name.includes("現金")).reduce((sum, payment) => sum + payment.amount, 0);
  const expectedCash = openingCash == null ? null : Math.round(openingCash + cashSales - (cashRefunds ?? 0));
  const categorizedProductSales = buildHandoverProductSales(orders, salesOrderIds, categories, products);
  return {
    storeName: merchantProfile?.businessName?.trim() || "橘點 POS",
    shiftNumber: `SH-${dayCode}-${String(sameDayHandovers + 1).padStart(2, "0")}`,
    handoverStaff: employeeName?.trim() || "未記錄",
    shiftStart: shiftTimeLabel(report.startAt),
    shiftEnd: shiftTimeLabel(closedAt.toISOString()),
    transactionCount: report.settledOrderCount,
    salesTotal: Math.round(report.salesAmount),
    discountTotal: null,
    reversalCount: refundEvents.length,
    reversalAmount: Math.round(report.reversalAmount + report.itemReturnAmount),
    netRevenue: Math.round(report.netRevenue),
    paymentMethods: payments,
    productSales: categorizedProductSales.map((item) => ({ ...item, name: item.productName })),
    totalProductQuantity: categorizedProductSales.reduce((sum, item) => sum + item.quantity, 0),
    orderSources: [...sourceTotals].map(([name, value]) => ({ name, count: value.count, amount: Math.round(value.amount) })),
    attendanceDetails,
    openingCash,
    cashSales: payments.length ? cashSales : null,
    cashRefunds,
    expectedCash,
    cashCounted,
    cashDifference: cashCounted == null || expectedCash == null ? null : Math.round(cashCounted - expectedCash),
  };
}

function dailySettlementPrintData(
  report: ReturnType<typeof buildHandoverReport>,
  orders: Order[],
  merchantProfile?: MerchantProfile,
  attendanceDetails: HandoverAttendanceDetail[] = [],
): ShiftSettlementReport {
  const salesEvents = report.events.filter((event) => event.kind === "銷售");
  const salesOrderIds = new Set(salesEvents.map((event) => event.orderId));
  const dailyOrders = orders.filter((order) => salesOrderIds.has(order.id));
  const paymentTotals = new Map<string, { count: number; amount: number }>();
  for (const order of dailyOrders) {
    for (const payment of order.payments ?? []) {
      const name = payment.method.trim() || "其他";
      const entry = paymentTotals.get(name) ?? { count: 0, amount: 0 };
      paymentTotals.set(name, { count: entry.count + 1, amount: entry.amount + payment.amount });
    }
  }
  const sourceTotals = new Map<string, { count: number; amount: number }>();
  for (const event of salesEvents) {
    const name = event.source === "qr" ? "桌邊掃碼" : "現場點餐";
    const entry = sourceTotals.get(name) ?? { count: 0, amount: 0 };
    sourceTotals.set(name, { count: entry.count + 1, amount: entry.amount + event.amount });
  }
  const start = new Date(report.startAt);
  const lastMinute = new Date(Date.parse(report.endAt) - 60_000);
  const dayCode = `${start.getFullYear()}${String(start.getMonth() + 1).padStart(2, "0")}${String(start.getDate()).padStart(2, "0")}`;
  const payments = [...paymentTotals].map(([name, value]) => ({ name, count: value.count, amount: Math.round(value.amount) }));
  return {
    storeName: merchantProfile?.businessName?.trim() || "橘點 POS",
    reportTitle: "【日結算報表】",
    shiftNumber: `DAY-${dayCode}`,
    handoverStaff: "日結算",
    shiftStart: shiftTimeLabel(report.startAt),
    shiftEnd: shiftTimeLabel(lastMinute.toISOString()),
    transactionCount: report.settledOrderCount,
    salesTotal: Math.round(report.salesAmount),
    discountTotal: null,
    reversalCount: report.reversalCount,
    reversalAmount: Math.round(report.reversalAmount + report.itemReturnAmount),
    netRevenue: Math.round(report.netRevenue),
    paymentMethods: payments,
    productSales: report.productSales.map((item) => ({ name: item.productName, quantity: item.quantity })),
    totalProductQuantity: report.productQuantity,
    orderSources: [...sourceTotals].map(([name, value]) => ({ name, count: value.count, amount: Math.round(value.amount) })),
    attendanceDetails,
    openingCash: null,
    cashSales: payments.filter((payment) => payment.name.includes("現金")).reduce((sum, payment) => sum + payment.amount, 0),
    cashRefunds: null,
    expectedCash: null,
    cashCounted: null,
    cashDifference: null,
  };
}

function makeSettlementSnapshot(report: ShiftSettlementReport): HandoverSettlementSnapshot {
  const integerAmount = (value: number | null | undefined) => Math.max(0, Math.round(Number.isFinite(value) ? value! : 0));
  return {
    storeName: report.storeName,
    shiftNumber: report.shiftNumber ?? "未記錄",
    handoverStaff: report.handoverStaff ?? "未記錄",
    shiftStart: report.shiftStart ?? "未記錄",
    shiftEnd: report.shiftEnd ?? "未記錄",
    transactionCount: Math.max(0, Math.trunc(report.transactionCount ?? 0)),
    salesTotal: integerAmount(report.salesTotal),
    discountTotal: integerAmount(report.discountTotal),
    reversalCount: Math.max(0, Math.trunc(report.reversalCount ?? 0)),
    reversalAmount: integerAmount(report.reversalAmount),
    netRevenue: Number.isFinite(report.netRevenue) ? Math.round(report.netRevenue!) : 0,
    paymentMethods: report.paymentMethods.map((item) => ({ name: item.name, count: Math.max(0, Math.trunc(item.count ?? 0)), amount: integerAmount(item.amount) })),
    orderSources: report.orderSources.map((item) => ({ name: item.name, count: Math.max(0, Math.trunc(item.count ?? 0)), amount: integerAmount(item.amount) })),
    productSales: (report.productSales ?? []).map((item) => ({
      productId: item.productId ?? item.name,
      productName: item.productName ?? item.name,
      quantity: Math.max(1, Math.trunc(item.quantity)),
      totalAmount: integerAmount(item.totalAmount),
      ...(item.categoryId ? { categoryId: item.categoryId } : {}),
      ...(item.categoryName ? { categoryName: item.categoryName } : {}),
      ...(item.categorySort !== undefined ? { categorySort: item.categorySort } : {}),
      ...(item.gifted ? { gifted: true } : {}),
    })),
    totalProductQuantity: Math.max(0, Math.trunc(report.totalProductQuantity ?? 0)),
    openingCash: report.openingCash == null ? null : integerAmount(report.openingCash),
    cashSales: report.cashSales == null ? null : integerAmount(report.cashSales),
    cashRefunds: report.cashRefunds == null ? null : integerAmount(report.cashRefunds),
    expectedCash: report.expectedCash == null ? null : Math.round(report.expectedCash),
    cashCounted: report.cashCounted == null ? null : integerAmount(report.cashCounted),
    cashDifference: report.cashDifference == null ? null : Math.round(report.cashDifference),
  };
}

function settlementFromSnapshot(snapshot: HandoverSettlementSnapshot): ShiftSettlementReport {
  return {
    ...snapshot,
    productSales: snapshot.productSales.map((item) => ({
      name: item.productName,
      quantity: item.quantity,
      categoryId: item.categoryId,
      categoryName: item.categoryName,
      categorySort: item.categorySort,
      gifted: item.gifted,
    })),
  };
}

function MetricCard({ label, value, detail, tone = "default" }: { label: string; value: string; detail?: string; tone?: "default" | "orange" | "green" | "danger" }) {
  const toneStyle = tone === "orange" ? styles.metricOrange : tone === "green" ? styles.metricGreen : tone === "danger" ? styles.metricDanger : null;
  const valueStyle = tone === "orange" ? styles.metricValueOrange : tone === "green" ? styles.metricValueGreen : tone === "danger" ? styles.metricValueDanger : null;
  return (
    <View style={[styles.metricCard, toneStyle]}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={[styles.metricValue, valueStyle]}>{value}</Text>
      {!!detail && <Text style={styles.metricDetail}>{detail}</Text>}
    </View>
  );
}

export function HandoverReport({ handoverRecords, emailGroups, printerProfiles = [], merchantProfile, currentEmployeeName, categories = [], products = [], employees, attendanceRecords, handoverBackupMode, onHandoverBackupModeChange, onRecordHandover, onHandoverBackup, onEmailGroupsChange, onHandoverComplete, onPruneHandoverHistory, openingCashAmount, onSaveOpeningCash, onUsbBackup, usbBackupBusy = false, usbBackupNotice = "", einvoiceAuthorized, einvoiceSettings }: Props) {
  const { width } = useWindowDimensions();
  const [period, setPeriod] = useState<RevenuePeriod>("day");
  const [anchor, setAnchor] = useState(() => new Date());
  const [reportOrders, setReportOrders] = useState<Order[]>([]);
  const [orderQueryLoading, setOrderQueryLoading] = useState(true);
  const [orderQueryError, setOrderQueryError] = useState("");
  const [queryRetry, setQueryRetry] = useState(0);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerDate, setPickerDate] = useState(() => new Date());
  const [busy, setBusy] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [notice, setNotice] = useState("");
  const [csvBusy, setCsvBusy] = useState(false);
  const [csvNotice, setCsvNotice] = useState("");
  const [handoverChoiceOpen, setHandoverChoiceOpen] = useState(false);
  const [attendanceDraft, setAttendanceDraft] = useState<HandoverAttendanceDetail[]>([]);
  const [openingCashDraft, setOpeningCashDraft] = useState(String(openingCashAmount));
  const [cashRefundDraft, setCashRefundDraft] = useState("0");
  const [cashCountedDraft, setCashCountedDraft] = useState("");
  const [historyDate, setHistoryDate] = useState(() => localDateKey(new Date()) ?? "");
  const recordGuard = useRef(false);
  const historyPruneRequested = useRef(false);
  const historyDateKeys = getRecentHandoverDateKeys();
  const historyRecordsForDate = useMemo(() => handoverRecords
    .filter((record) => localDateKey(record.recordedAt) === historyDate)
    .sort((left, right) => Date.parse(right.recordedAt) - Date.parse(left.recordedAt)), [handoverRecords, historyDate]);
  useEffect(() => {
    if (historyDateKeys.length && !historyDateKeys.includes(historyDate)) setHistoryDate(historyDateKeys[0]);
  }, [historyDate, historyDateKeys]);
  useEffect(() => {
    if (historyPruneRequested.current || !onPruneHandoverHistory) return;
    historyPruneRequested.current = true;
    void onPruneHandoverHistory().catch((error) => setNotice(`清理過期交班紀錄失敗：${error instanceof Error ? error.message : "未知錯誤"}`));
  }, [onPruneHandoverHistory]);
  const orderQueryRanges = useMemo(() => {
    const now = new Date();
    const periodBounds = getRevenuePeriodBounds(anchor, period);
    const shift = buildCurrentShiftReport([], now, handoverRecords);
    const ranges = [{ startAt: periodBounds.start.toISOString(), endBefore: periodBounds.end.toISOString() }];
    if (Date.parse(shift.startAt) < periodBounds.start.getTime() || Date.parse(shift.endAt) > periodBounds.end.getTime()) {
      ranges.push({ startAt: shift.startAt, endBefore: shift.endAt });
    }
    return ranges;
  }, [anchor, period, handoverRecords]);
  const orderQueryRequestRef = useRef(0);
  useEffect(() => {
    const requestId = ++orderQueryRequestRef.current;
    let active = true;
    setOrderQueryLoading(true);
    setOrderQueryError("");
    setReportOrders([]);
    Promise.all(orderQueryRanges.map((range) => queryLocalOrders({ ...range, includeOpenQr: true })))
      .then((results) => {
        const matchingOrders = [...new Map(results.flatMap((result) => result.orders).map((order) => [order.id, order])).values()];
        if (active && requestId === orderQueryRequestRef.current) setReportOrders(matchingOrders);
      })
      .catch((cause) => {
        if (active && requestId === orderQueryRequestRef.current) {
          setReportOrders([]);
          setOrderQueryError(cause instanceof Error ? cause.message : "本機營收訂單查詢失敗。");
        }
      })
      .finally(() => {
        if (active && requestId === orderQueryRequestRef.current) setOrderQueryLoading(false);
      });
    return () => { active = false; };
  }, [orderQueryRanges, queryRetry]);
  const report = useMemo(() => buildHandoverReport(reportOrders, period, anchor, handoverRecords), [reportOrders, period, anchor, handoverRecords]);
  const shiftReport = useMemo(() => buildCurrentShiftReport(reportOrders, new Date(), handoverRecords), [reportOrders, handoverRecords]);
  const shiftCashSales = useMemo(() => {
    const saleOrderIds = new Set(shiftReport.events.filter((event) => event.kind === "銷售").map((event) => event.orderId));
    return reportOrders.filter((order) => saleOrderIds.has(order.id)).reduce((sum, order) => sum + (order.payments ?? []).filter((payment) => payment.method.includes("現金")).reduce((paymentSum, payment) => paymentSum + payment.amount, 0), 0);
  }, [reportOrders, shiftReport.events]);
  const openingCashValue = Number(openingCashDraft);
  const cashRefundValue = Number(cashRefundDraft);
  const cashCountedValue = cashCountedDraft.trim() ? Number(cashCountedDraft) : null;
  const expectedCashValue = Number.isFinite(openingCashValue) && Number.isFinite(cashRefundValue)
    ? Math.round(openingCashValue + shiftCashSales - cashRefundValue)
    : 0;
  const cashDifferenceValue = cashCountedValue !== null && Number.isFinite(cashCountedValue)
    ? Math.round(cashCountedValue - expectedCashValue)
    : null;
  const autoShiftAttendance = useMemo(
    () => buildHandoverAttendanceDetails(attendanceRecords, employees, shiftReport.startAt, shiftReport.endAt),
    [attendanceRecords, employees, shiftReport.startAt, shiftReport.endAt],
  );
  const dailyAttendance = useMemo(() => {
    const bounds = getRevenuePeriodBounds(anchor, "day");
    const startAt = bounds.start.toISOString();
    const endAt = bounds.end.toISOString();
    const dailyDetails = buildHandoverAttendanceDetails(attendanceRecords, employees, startAt, endAt);
    return mergeHandoverAttendanceDetails(dailyDetails, collectHandoverAttendanceSnapshots(handoverRecords, startAt, endAt));
  }, [attendanceRecords, employees, handoverRecords, anchor]);
  const reportAttendance = useMemo(
    () => mergeHandoverAttendanceDetails(
      buildHandoverAttendanceDetails(attendanceRecords, employees, report.startAt, report.endAt),
      collectHandoverAttendanceSnapshots(handoverRecords, report.startAt, report.endAt),
    ),
    [attendanceRecords, employees, handoverRecords, report.startAt, report.endAt],
  );
  useEffect(() => setAttendanceDraft(autoShiftAttendance), [autoShiftAttendance]);
  useEffect(() => setOpeningCashDraft(String(openingCashAmount)), [openingCashAmount]);
  const queryUnavailable = orderQueryLoading || Boolean(orderQueryError);
  const displayedMoney = (amount: number) => queryUnavailable ? (orderQueryLoading ? "載入中…" : "不可用") : money(amount);
  const displayedCount = (count: number) => queryUnavailable ? (orderQueryLoading ? "載入中…" : "不可用") : count.toLocaleString("zh-TW");
  const metricWidth = width < 580 ? "48%" : "31.5%";
  const pickerYear = pickerDate.getFullYear();
  const pickerMonth = pickerDate.getMonth();
  const calendarOffset = new Date(pickerYear, pickerMonth, 1).getDay();
  const daysInPickerMonth = new Date(pickerYear, pickerMonth + 1, 0).getDate();
  const calendarCells = Array.from({ length: calendarOffset + daysInPickerMonth }, (_, index) =>
    index < calendarOffset ? null : index - calendarOffset + 1,
  );
  const pickerMonths = Array.from({ length: 12 }, (_, index) => index);
  const pickerYears = Array.from({ length: 12 }, (_, index) => pickerYear - 5 + index);

  const togglePicker = () => {
    setPickerDate(anchor);
    setPickerOpen((open) => !open);
  };
  const shiftPicker = (delta: number) => setPickerDate((date) => period === "day"
    ? new Date(date.getFullYear(), date.getMonth() + delta, 1)
    : period === "month"
      ? new Date(date.getFullYear() + delta, date.getMonth(), 1)
      : new Date(date.getFullYear() + delta * 12, date.getMonth(), 1));
  const selectDay = (day: number) => {
    setAnchor(new Date(pickerYear, pickerMonth, day));
    setPickerOpen(false);
  };
  const selectMonth = (month: number) => {
    setAnchor(new Date(pickerYear, month, 1));
    setPickerOpen(false);
  };
  const selectYear = (year: number) => {
    setAnchor(new Date(year, 0, 1));
    setPickerOpen(false);
  };

  const updateGroup = (index: 0 | 1, value: string) => {
    const next: EmailRecipientGroups = [emailGroups[0], emailGroups[1]];
    next[index] = value;
    onEmailGroupsChange(next);
    setNotice("");
  };

  const updateAttendanceDraft = (index: number, patch: Partial<HandoverAttendanceDetail>) => {
    setAttendanceDraft((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item));
  };

  const selectBackupMode = (mode: HandoverBackupMode) => {
    void onHandoverBackupModeChange(mode).catch((error) => {
      setNotice(`交班備份偏好未能保存：${error instanceof Error ? error.message : "未知錯誤"}`);
    });
  };

  const addAttendanceRow = () => {
    const now = new Date();
    const workDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    setAttendanceDraft((current) => [...current, { employeeName: "", clockIn: "", clockOut: "", workDate }]);
  };

  const printSettlementReport = async (settlement: ShiftSettlementReport, mode: "full" | "accounts" | "products" | "both" = "full"): Promise<string> => {
    const profile = selectPrinterForShiftReport(printerProfiles);
    if (!profile) throw new Error("找不到符合條件的收據機：請至打印機管理編輯 ESC/POS 收據機，啟用「打印交接班報表」與設備本身開關，並確認連線設定。");
    const paperWidth = profile.paperWidth ?? 80;
    const provider = einvoiceSettings?.integrationMode === "ecpay" || einvoiceSettings?.integrationMode === "amego" ? einvoiceSettings.integrationMode : null;
    settlement = {
      ...settlement,
      invoiceReminderLines: buildInvoiceHandoverReminderLines({
        enabled: einvoiceAuthorized,
        provider,
        date: new Date(),
        remainingCount: getEffectiveInvoiceRemainingCount(einvoiceSettings),
        lowWatermark: einvoiceSettings?.invoiceLowWatermark ?? 50,
      }),
    };
    if (Platform.OS === "web") {
      if (typeof window === "undefined" || typeof document === "undefined" || !document.body || typeof document.createElement !== "function") {
        throw new Error("目前環境無法使用瀏覽器列印功能。");
      }
      const esc = (value: unknown) => String(value ?? "").replace(/[&<>\"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[char] ?? char));
      const parts: Array<"full" | "accounts" | "products"> = mode === "both" ? ["accounts", "products"] : [mode];
      const renderSlip = (part: "full" | "accounts" | "products") => {
        const dateRows: Array<[string, string]> = part !== "products"
          ? [[`開班時間：${settlement.shiftStart ?? "—"}`, `交班時間：${settlement.shiftEnd ?? "—"}`]]
          : [[`交班時間：${settlement.shiftEnd ?? "—"}`, ""]];
        const rows: Array<[string, string]> = [[
          `班別單號：${settlement.shiftNumber ?? "—"}`,
          `交班人員：${settlement.handoverStaff ?? "—"}`,
        ], ...dateRows];
        if (part !== "products") {
          rows.push(["[ 營業總覽 ]", ""]);
          rows.push([`總交易筆數：${settlement.transactionCount ?? 0}`, `銷售總額：${money(settlement.salesTotal ?? 0)}`]);
          rows.push([`折扣與折讓：${money(settlement.discountTotal ?? 0)}`, `作廢／退單：${settlement.reversalCount ?? 0} 筆`]);
          rows.push([`營業淨額：${money(settlement.netRevenue ?? 0)}`, ""]);
          rows.push(["[ 付款方式明細 ]", ""]);
          rows.push(...settlement.paymentMethods.map((item) => [`${item.name} (${item.count ?? 0}筆)`, money(item.amount ?? 0)] as [string, string]));
        }
        if (part !== "accounts") {
          rows.push(["[ 商品銷售數量統計 ]", ""]);
          const itemRows = [...(settlement.productSales ?? [])].sort((left, right) => {
            const leftSort = left.categoryId ? left.categorySort ?? Number.MAX_SAFE_INTEGER : Number.MAX_SAFE_INTEGER;
            const rightSort = right.categoryId ? right.categorySort ?? Number.MAX_SAFE_INTEGER : Number.MAX_SAFE_INTEGER;
            return leftSort - rightSort || (left.categoryName ?? "").localeCompare(right.categoryName ?? "", "zh-TW") || left.name.localeCompare(right.name, "zh-TW");
          });
          let priorCategory: string | null = null;
          for (const item of itemRows) {
            const key = item.categoryId ?? "__other__";
            if (key !== priorCategory) {
              rows.push([`【${item.categoryId ? item.categoryName ?? "其他" : "其他"}】`, ""]);
              priorCategory = key;
            }
            rows.push([`${item.gifted ? "[贈] " : ""}${item.name}`, `x ${item.quantity}`]);
          }
          rows.push([`商品總銷售數：${settlement.totalProductQuantity ?? itemRows.reduce((sum, item) => sum + item.quantity, 0)} 份`, ""]);
        }
        if (part !== "products") {
          rows.push(["[ 訂單來源統計 ]", ""]);
          rows.push(...settlement.orderSources.map((item) => [`${item.name} (${item.count ?? 0}單)`, money(item.amount ?? 0)] as [string, string]));
          rows.push(["[ 錢箱現金盤點 ]", ""]);
          rows.push(["開班備用金", settlement.openingCash == null ? "—" : money(settlement.openingCash)]);
          rows.push(["＋ 現金銷售收入", settlement.cashSales == null ? "—" : money(settlement.cashSales)]);
          rows.push(["－ 現金退款／支出", settlement.cashRefunds == null ? "—" : money(settlement.cashRefunds)]);
          rows.push(["錢箱應有現金", settlement.expectedCash == null ? "—" : money(settlement.expectedCash)]);
          rows.push(["交班人員簽名：________________", ""]);
          if (part === "accounts" && settlement.invoiceReminderLines?.length) {
            rows.push(["--------------------------------", ""]);
            rows.push(...settlement.invoiceReminderLines.map((line) => [line, ""] as [string, string]));
          }
          if (part === "full") {
            rows.push(["[ 當班人員出勤紀錄 ]", ""]);
            rows.push(...(settlement.attendanceDetails?.length ? settlement.attendanceDetails.map((item) => [item.employeeName, `${item.clockIn} ~ ${item.clockOut}`] as [string, string]) : [["本期無打卡紀錄", ""] as [string, string]]));
            rows.push(["接班人簽名：________________", ""]);
          }
        }
        const title = part === "accounts" ? "【交接班結算報表 - 帳務聯】" : part === "products" ? "【交接班結算報表 - 商品統計】" : settlement.reportTitle ?? "交接班報表";
        return `<section class="slip"><h2>${esc(settlement.storeName)}<br>${esc(title)}</h2><table>${rows.map(([left, right]) => `<tr><td>${esc(left)}</td><td>${esc(right)}</td></tr>`).join("")}</table></section>`;
      };
      const html = `<!doctype html><html><head><meta charset="utf-8"><style>@page{size:${paperWidth}mm auto;margin:2mm}body{width:${paperWidth - 4}mm;margin:0;font:11px/1.5 monospace;color:#111}.slip{page-break-after:always;break-after:page}.slip:last-child{page-break-after:auto;break-after:auto}h2{font-size:15px;text-align:center;margin:0 0 6px}table{width:100%;border-collapse:collapse}td{padding:1px 0;vertical-align:top}td:last-child{text-align:right;white-space:nowrap}</style></head><body>${parts.map(renderSlip).join("")}<script>window.onload=()=>{window.focus();window.print()}</script></body></html>`;
      const frame = document.createElement("iframe");
      frame.title = "交接班報表列印";
      frame.style.position = "fixed"; frame.style.width = "1px"; frame.style.height = "1px"; frame.style.left = "-10000px"; frame.style.border = "0";
      frame.srcdoc = html;
      document.body.appendChild(frame);
      window.setTimeout(() => {
        const contentWindow = frame.contentWindow;
        if (contentWindow && typeof contentWindow.addEventListener === "function") contentWindow.addEventListener("afterprint", () => frame.remove(), { once: true });
      }, 500);
      return mode === "both" ? "已開啟兩頁交接班報表列印視窗；請確認帳務聯與商品統計聯分頁出紙。" : "已開啟系統收據列印視窗；請在列印視窗選擇已安裝的收據機並確認出紙。";
    }
    if (Platform.OS !== "android") throw new Error("原生 ESC/POS 直接列印僅支援 Android；Web 請使用瀏覽器系統列印視窗。");
    const makeBytes = (reportPart: "full" | "accounts" | "products") => buildShiftReport(settlement, { paperWidth, fontSize: profile.handoverReportFontSize ?? "standard", titleSize: "doubleWidthHeight", lineSpacingDots: profile.lineSpacingDots, reportPart });
    if (mode === "both") {
      const pair = await sendHandoverReportPair((bytes) => sendRawBytesToBridge(profile, bytes), makeBytes("accounts"), makeBytes("products"));
      return `帳務聯與商品統計聯已依序送出（${pair.account.bytesWritten}／${pair.products.bytesWritten} bytes；間隔 350ms）。請確認兩張均已出紙。`;
    }
    const bytes = makeBytes(mode);
    const result = await sendRawBytesToBridge(profile, bytes);
    return `交接班報表已送出 ${result.bytesWritten} bytes（僅代表資料已寫入傳輸通道，請確認實際出紙）。`;
  };

  const printCurrentShift = async () => {
    if (printing || queryUnavailable) return;
    setPrinting(true);
    setNotice("");
    try {
      const settlement = liveShiftPrintData(shiftReport, reportOrders, handoverRecords, merchantProfile, currentEmployeeName, new Date(), attendanceDraft, openingCashValue, cashRefundValue, cashCountedValue, categories, products);
      setNotice(await printSettlementReport(settlement, "both"));
    } catch (error) {
      setNotice(`交接班報表列印失敗：${error instanceof Error ? error.toString() : String(error)}`);
    } finally {
      setPrinting(false);
    }
  };

  const reprintHandoverHistory = async (record: HandoverRecord, mode: "accounts" | "products" | "both") => {
    if (printing || busy) return;
    if (!record.settlementSnapshot) {
      setNotice("此為舊交班紀錄，當時未保存完整帳務／分類商品快照，無法忠實補印。新的交班紀錄可使用補印功能。");
      return;
    }
    setPrinting(true);
    setNotice("");
    try {
      setNotice(await printSettlementReport(settlementFromSnapshot(record.settlementSnapshot), mode));
    } catch (error) {
      setNotice(`歷史交班補印失敗：${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setPrinting(false);
    }
  };

  const printDailySettlement = async () => {
    if (printing || queryUnavailable || period !== "day") return;
    setPrinting(true);
    setNotice("");
    try {
      setNotice(await printSettlementReport(dailySettlementPrintData(report, reportOrders, merchantProfile, dailyAttendance)));
    } catch (error) {
      setNotice(`日結算報表列印失敗：${error instanceof Error ? error.toString() : String(error)}`);
    } finally {
      setPrinting(false);
    }
  };

  const exportDailyRevenueCsv = async () => {
    if (csvBusy || queryUnavailable || (period !== "day" && period !== "month")) return;
    setCsvBusy(true);
    setCsvNotice("");
    try {
      const suffix = period === "day"
        ? `${anchor.getFullYear()}${String(anchor.getMonth() + 1).padStart(2, "0")}${String(anchor.getDate()).padStart(2, "0")}`
        : `${anchor.getFullYear()}${String(anchor.getMonth() + 1).padStart(2, "0")}`;
      const result = await saveCsvToUsb(`OrangePOS_Revenue_${suffix}.csv`, buildDailyRevenueCsvRows(report, { attendanceDetails: reportAttendance, includeTransactionDetails: true }));
      setCsvNotice(result ?? "已取消，CSV 未寫入。");
    } catch (error) {
      setCsvNotice(`每日營收 CSV 匯出失敗：${error instanceof Error ? error.message : "未知錯誤"}`);
    } finally {
      setCsvBusy(false);
    }
  };

  const completeHandover = async (skipBackup = false) => {
    if (recordGuard.current || busy || queryUnavailable) return;
    const parsedGroups = emailGroups.map(parseRecipients);
    const invalid = parsedGroups.flatMap((group, index) => group.invalid.map((email) => `收件組 ${index + 1}：${email}`));
    const recipients = [...new Set(parsedGroups.flatMap((group) => group.recipients.filter((email) => EMAIL_PATTERN.test(email))))];
    const merchantEmail = merchantProfile?.email?.trim() ?? "";
    if (merchantEmail && EMAIL_PATTERN.test(merchantEmail) && !recipients.includes(merchantEmail)) recipients.push(merchantEmail);
    const sendEmail = !skipBackup && handoverBackupMode === "usb-email";

    recordGuard.current = true;
    setBusy(true);
    setNotice("");
    let handoverSaved = false;
    let backupSuccessMessage = "";
    try {
      const recordedDate = new Date();
      const closingShiftReport = buildCurrentShiftReport(reportOrders, recordedDate, handoverRecords);
      if (!Number.isFinite(openingCashValue) || openingCashValue < 0 || !Number.isFinite(cashRefundValue) || cashRefundValue < 0) {
        throw new Error("開班備用金與現金退款／支出必須是 0 或以上的有效金額。");
      }
      if (openingCashValue !== openingCashAmount) await onSaveOpeningCash(openingCashValue);
      const workDate = `${recordedDate.getFullYear()}-${String(recordedDate.getMonth() + 1).padStart(2, "0")}-${String(recordedDate.getDate()).padStart(2, "0")}`;
      const attendanceDetails = sanitizeHandoverAttendanceDetails(attendanceDraft.map((detail) => ({ ...detail, workDate: detail.workDate || workDate })));
      const shiftPrintData = liveShiftPrintData(closingShiftReport, reportOrders, handoverRecords, merchantProfile, currentEmployeeName, recordedDate, attendanceDetails, openingCashValue, cashRefundValue, cashCountedValue, categories, products);
      const settlementSnapshot = makeSettlementSnapshot(shiftPrintData);
      const record: HandoverRecord = {
        id: `handover-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        recordedAt: recordedDate.toISOString(),
        reportPeriod: period,
        reportLabel: report.periodLabel,
        qrSalesAmount: closingShiftReport.qrSalesAmount,
        posSalesAmount: closingShiftReport.posSalesAmount,
        totalSalesAmount: closingShiftReport.salesAmount,
        productSales: settlementSnapshot.productSales,
        productQuantity: settlementSnapshot.totalProductQuantity,
        settlementSnapshot,
        attendanceDetails,
        openingCash: openingCashValue,
        cashRefunds: cashRefundValue,
        ...(cashCountedValue === null || !Number.isFinite(cashCountedValue) ? {} : { cashCounted: cashCountedValue }),
        ...(cashDifferenceValue === null ? {} : { cashDifference: cashDifferenceValue }),
      };
      const emailReport = buildHandoverReport(reportOrders, period, anchor, [...handoverRecords, record]);
      emailReport.shiftQrSalesAmount = closingShiftReport.qrSalesAmount;
      emailReport.shiftPosSalesAmount = closingShiftReport.posSalesAmount;
      emailReport.shiftSalesAmount = closingShiftReport.salesAmount;
      emailReport.shiftNetRevenue = closingShiftReport.netRevenue;
      emailReport.shiftProductSales = closingShiftReport.productSales;
      if (skipBackup) {
        await onRecordHandover(record);
      } else {
        if (sendEmail && recipients.length === 0) throw new Error("尚未設定有效的老闆 Email；請先填入收件地址，或切換為「僅 USB」。");
        const dayBounds = getRevenuePeriodBounds(recordedDate, "day");
        const dayResult = await queryLocalOrders({ startAt: dayBounds.start.toISOString(), endBefore: dayBounds.end.toISOString(), includeOpenQr: true });
        const dailyReport = buildHandoverReport(dayResult.orders, "day", recordedDate, [...handoverRecords, record]);
        const dailyAttendanceDetails = buildHandoverAttendanceDetails(
          attendanceRecords,
          employees,
          dayBounds.start.toISOString(),
          dayBounds.end.toISOString(),
          { handoverAt: recordedDate.toISOString() },
        );
        const csvAttendanceDetails = mergeHandoverAttendanceDetails(dailyAttendanceDetails, attendanceDetails);
        const dailyCsvRows = buildDailyRevenueCsvRows(dailyReport, { attendanceDetails: csvAttendanceDetails, includeTransactionDetails: true });
        const emailSubject = formatHandoverBackupSubject(shiftPrintData.storeName, record.recordedAt, shiftPrintData.shiftNumber ?? record.id);
        const emailBody = buildHandoverBackupEmailBody(emailReport, shiftPrintData, attendanceDetails);
        backupSuccessMessage = await onHandoverBackup({ record, dailyCsvRows, emailSubject, emailBody, recipients: sendEmail ? recipients : [], sendEmail });
      }
      handoverSaved = true;
      if (!skipBackup) {
        if (Platform.OS === "web") {
          if (typeof window !== "undefined") window.alert(backupSuccessMessage);
        } else {
          await new Promise<void>((resolve) => Alert.alert("交班備份完成", backupSuccessMessage, [{ text: "完成並登出", onPress: resolve }], { cancelable: false }));
        }
      }
      setHandoverChoiceOpen(false);
      void printSettlementReport(shiftPrintData, "both").catch((error) => setNotice(`交班已保存；背景列印失敗：${error instanceof Error ? error.message : "未知錯誤"}`));
      onHandoverComplete?.();
      const invalidResult = invalid.length ? `忽略格式不正確的 Email：${invalid.join("、")}。` : "";
      if (invalidResult) setNotice(invalidResult);
    } catch (error) {
      const detail = error instanceof Error ? error.message : "未知錯誤";
      setNotice(handoverSaved
        ? `交班已記錄，但後續流程未完成：${detail}`
        : `交班尚未完成：${detail}。可重試備份，或選擇略過備份直接登出。`);
    } finally {
      if (!handoverSaved) {
        setBusy(false);
        recordGuard.current = false;
      }
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.intro}>
        <Text style={styles.title}>交接班營收</Text>
        <Text style={styles.caption}>依本機訂單與退貨／反結帳歷程計算；不讀取雲端資料。</Text>
        {onUsbBackup && <FeedbackPressable accessibilityRole="button" disabled={usbBackupBusy} onPress={() => void onUsbBackup()} style={[styles.recordButton, usbBackupBusy && styles.disabledButton]}><Text style={styles.recordButtonText}>{usbBackupBusy ? "整機備份中…" : "備份整機資料至 USB（.json）"}</Text></FeedbackPressable>}{!!usbBackupNotice && <Text accessibilityLiveRegion="polite" style={styles.notice}>{usbBackupNotice}</Text>}
      </View>
      {orderQueryLoading && <Text accessibilityLiveRegion="polite" style={styles.notice}>正在讀取所選報表期間與本班所需的本機訂單；查詢完成前不會顯示或列印營收數字。</Text>}
      {!!orderQueryError && <View style={styles.queryErrorBox}><Text accessibilityLiveRegion="polite" style={styles.notice}>本機訂單查詢失敗，營收資料目前不可用（不會以 NT$ 0 代替）：{orderQueryError}</Text><FeedbackPressable accessibilityRole="button" onPress={() => setQueryRetry((retry) => retry + 1)} style={styles.recordButton}><Text style={styles.recordButtonText}>重新查詢</Text></FeedbackPressable></View>}

      <View style={styles.periodTabs}>
        {PERIODS.map((option) => {
          const selected = period === option.value;
          return (
            <FeedbackPressable
              accessibilityRole="button"
              accessibilityState={{ selected }}
              key={option.value}
              onPress={() => { setPeriod(option.value); setPickerOpen(false); }}
              style={[styles.periodTab, selected && styles.periodTabActive]}
            >
              <Text style={[styles.periodTabText, selected && styles.periodTabTextActive]}>{option.label}</Text>
            </FeedbackPressable>
          );
        })}
      </View>

      <View style={styles.dateNavigator}>
        <FeedbackPressable accessibilityLabel="上一個統計期間" onPress={() => setAnchor((date) => movePeriod(date, period, -1))} style={styles.dateArrow}>
          <Text style={styles.dateArrowText}>‹</Text>
        </FeedbackPressable>
        <FeedbackPressable accessibilityRole="button" accessibilityLabel={period === "day" ? "選擇日報日期" : period === "month" ? "選擇月報月份" : "選擇年報年份"} accessibilityHint="開啟選擇器以指定報表期間" onPress={togglePicker} style={styles.dateCenter}>
          <View style={styles.dateLabelRow}><Text style={styles.dateLabel}>{dateLabel(anchor, period)}</Text><Text style={styles.datePickerChevron}>{pickerOpen ? "⌃" : "⌄"}</Text></View>
          <Text style={styles.dateRangeHint}>{period === "day" ? "點選選擇日期" : period === "month" ? "點選選擇月份" : "點選選擇年份"}</Text>
        </FeedbackPressable>
        <FeedbackPressable accessibilityLabel="下一個統計期間" onPress={() => setAnchor((date) => movePeriod(date, period, 1))} style={styles.dateArrow}>
          <Text style={styles.dateArrowText}>›</Text>
        </FeedbackPressable>
      </View>
      {pickerOpen && <View style={styles.pickerPanel}>
        <View style={styles.pickerHeader}>
          <FeedbackPressable accessibilityLabel={period === "day" ? "上一個月份" : period === "month" ? "上一年" : "前十二年"} onPress={() => shiftPicker(-1)} style={styles.pickerArrow}><Text style={styles.pickerArrowText}>‹</Text></FeedbackPressable>
          <Text style={styles.pickerHeaderTitle}>{period === "day" ? `${pickerYear} 年 ${String(pickerMonth + 1).padStart(2, "0")} 月` : period === "month" ? `${pickerYear} 年選擇月份` : "選擇報表年份"}</Text>
          <FeedbackPressable accessibilityLabel={period === "day" ? "下一個月份" : period === "month" ? "下一年" : "後十二年"} onPress={() => shiftPicker(1)} style={styles.pickerArrow}><Text style={styles.pickerArrowText}>›</Text></FeedbackPressable>
        </View>
        {period === "day" ? <>
          <View style={styles.weekdayRow}>{["日", "一", "二", "三", "四", "五", "六"].map((day) => <Text key={day} style={styles.weekdayLabel}>{day}</Text>)}</View>
          <View style={styles.calendarGrid}>{calendarCells.map((day, index) => day === null
            ? <View key={`blank-${index}`} style={styles.dayCell} />
            : <FeedbackPressable key={day} accessibilityRole="button" accessibilityLabel={`${pickerYear}年${pickerMonth + 1}月${day}日`} accessibilityState={{ selected: anchor.getFullYear() === pickerYear && anchor.getMonth() === pickerMonth && anchor.getDate() === day }} onPress={() => selectDay(day)} style={[styles.dayCell, anchor.getFullYear() === pickerYear && anchor.getMonth() === pickerMonth && anchor.getDate() === day && styles.pickerCellSelected]}><Text style={[styles.pickerCellText, anchor.getFullYear() === pickerYear && anchor.getMonth() === pickerMonth && anchor.getDate() === day && styles.pickerCellTextSelected]}>{day}</Text></FeedbackPressable>,
          )}</View>
        </> : period === "month" ? <View style={styles.selectionGrid}>{pickerMonths.map((month) => {
          const selected = anchor.getFullYear() === pickerYear && anchor.getMonth() === month;
          return <FeedbackPressable key={month} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => selectMonth(month)} style={[styles.selectionCell, selected && styles.pickerCellSelected]}><Text style={[styles.pickerCellText, selected && styles.pickerCellTextSelected]}>{month + 1} 月</Text></FeedbackPressable>;
        })}</View> : <View style={styles.selectionGrid}>{pickerYears.map((year) => {
          const selected = anchor.getFullYear() === year;
          return <FeedbackPressable key={year} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => selectYear(year)} style={[styles.selectionCell, selected && styles.pickerCellSelected]}><Text style={[styles.pickerCellText, selected && styles.pickerCellTextSelected]}>{year}</Text></FeedbackPressable>;
        })}</View>}
        <Text style={styles.pickerHint}>{period === "day" ? "選擇日期後立即查詢當日報表" : period === "month" ? "選擇月份後立即查詢該月報表" : "選擇年份後立即查詢年度報表"}</Text>
      </View>}

      <View style={styles.handoverSummary}>
        <View style={{ flex: 1 }}>
          <Text style={styles.handoverCountLabel}>本期交接班記錄</Text>
          <Text style={styles.handoverCount}>{report.handoverCount.toLocaleString("zh-TW")} 次</Text>
        </View>
        <FeedbackPressable accessibilityRole="button" disabled={busy || queryUnavailable} onPress={() => setHandoverChoiceOpen(true)} style={[styles.recordButton, (busy || queryUnavailable) && styles.disabledButton]}>
          <Text style={styles.recordButtonText}>{busy ? "正在交班…" : "交接班"}</Text>
        </FeedbackPressable>
      </View>
      <View style={styles.shiftSummary}>
        <Text style={styles.shiftTitle}>本班銷售金額</Text>
        <View style={styles.shiftBreakdown}>
          <Text style={styles.shiftBreakdownItem}>掃碼 {displayedMoney(shiftReport.qrSalesAmount)}</Text>
          <Text style={styles.shiftBreakdownItem}>前台 {displayedMoney(shiftReport.posSalesAmount)}</Text>
          <Text style={[styles.shiftBreakdownItem, styles.shiftTotal]}>合計 {displayedMoney(shiftReport.salesAmount)}</Text>
        </View>
        <Text style={styles.shiftNetLine}>本班淨營收：{displayedMoney(shiftReport.netRevenue)}</Text>
        <View style={styles.cashCountEditor}>
          <Text style={styles.productSalesTitle}>交接班現金盤點</Text>
          <Text style={styles.attendanceHint}>應有現金＝開班備用金＋本班現金銷售－現金退款／支出</Text>
          <Text style={styles.sectionCaption}>開班備用金（保存為本機下次預設）</Text>
          <TextInput accessibilityLabel="開班備用金" value={openingCashDraft} onChangeText={setOpeningCashDraft} onBlur={() => { const value = Number(openingCashDraft); if (Number.isFinite(value) && value >= 0) void onSaveOpeningCash(value).catch((error) => setNotice(`開班備用金保存失敗：${error instanceof Error ? error.message : "未知錯誤"}`)); }} keyboardType="decimal-pad" placeholder="3000" style={styles.cashInput}/>
          <Text style={styles.cashSummaryLine}>本班現金銷售收入：{money(shiftCashSales)}</Text>
          <Text style={styles.sectionCaption}>現金退款／支出</Text>
          <TextInput accessibilityLabel="現金退款或支出" value={cashRefundDraft} onChangeText={setCashRefundDraft} keyboardType="decimal-pad" placeholder="0" style={styles.cashInput}/>
          <Text style={styles.cashSummaryLine}>錢箱應有現金：{money(expectedCashValue)}</Text>
          <Text style={styles.sectionCaption}>錢箱實際點鈔金額</Text>
          <TextInput accessibilityLabel="錢箱實際點鈔金額" value={cashCountedDraft} onChangeText={setCashCountedDraft} keyboardType="decimal-pad" placeholder="交班點鈔金額" style={styles.cashInput}/>
          <Text style={[styles.cashDifferenceLine, cashDifferenceValue !== null && cashDifferenceValue < 0 && { color: C.danger }]}>現金短溢差額：{cashDifferenceValue === null ? "尚未輸入實點金額" : `${cashDifferenceValue >= 0 ? "+" : "-"}${money(Math.abs(cashDifferenceValue))}`}</Text>
        </View>
        <View style={styles.attendanceEditor}>
          <View style={styles.attendanceHeading}>
            <View style={{ flex: 1 }}>
              <Text style={styles.productSalesTitle}>當班人員出勤紀錄</Text>
              <Text style={styles.attendanceHint}>自員工打卡自動帶入；交班時尚未下班者會帶入交班時間，可直接修改或補登。</Text>
            </View>
            <FeedbackPressable accessibilityRole="button" onPress={addAttendanceRow} style={styles.attendanceAddButton}><Text style={styles.attendanceAddText}>＋ 補登</Text></FeedbackPressable>
          </View>
          {attendanceDraft.length === 0 && <Text style={styles.productSalesEmpty}>本班尚無打卡紀錄，可按「補登」手動新增。</Text>}
          {attendanceDraft.map((attendance, index) => (
            <View key={`${attendance.employeeId ?? "manual"}-${index}`} style={styles.attendanceRow}>
              <TextInput accessibilityLabel={`出勤員工 ${index + 1} 姓名`} value={attendance.employeeName} onChangeText={(value) => updateAttendanceDraft(index, { employeeName: value })} placeholder="員工姓名" placeholderTextColor="#9B958E" style={[styles.attendanceInput, styles.attendanceNameInput]} />
              <TextInput accessibilityLabel={`出勤員工 ${index + 1} 上班時間`} value={attendance.clockIn} onChangeText={(value) => updateAttendanceDraft(index, { clockIn: value })} placeholder="上班 HH:mm" placeholderTextColor="#9B958E" keyboardType="numbers-and-punctuation" maxLength={16} style={styles.attendanceInput} />
              <Text style={styles.attendanceTilde}>～</Text>
              <TextInput accessibilityLabel={`出勤員工 ${index + 1} 下班時間`} value={attendance.clockOut} onChangeText={(value) => updateAttendanceDraft(index, { clockOut: value })} placeholder="下班 HH:mm" placeholderTextColor="#9B958E" keyboardType="numbers-and-punctuation" maxLength={16} style={styles.attendanceInput} />
              <FeedbackPressable accessibilityRole="button" accessibilityLabel={`刪除出勤員工 ${index + 1}`} onPress={() => setAttendanceDraft((current) => current.filter((_, itemIndex) => itemIndex !== index))} style={styles.attendanceRemoveButton}><Text style={styles.attendanceRemoveText}>移除</Text></FeedbackPressable>
            </View>
          ))}
        </View>
        <FeedbackPressable accessibilityRole="button" disabled={printing || busy || queryUnavailable} onPress={() => void printCurrentShift()} style={[styles.recordButton, (printing || busy || queryUnavailable) && styles.disabledButton]}>
          <Text style={styles.recordButtonText}>{printing ? "正在列印…" : "列印交接班結算報表（帳務聯＋商品統計聯）"}</Text>
        </FeedbackPressable>
        {period === "day" && <FeedbackPressable accessibilityRole="button" disabled={printing || busy || queryUnavailable} onPress={() => void printDailySettlement()} style={[styles.recordButton, (printing || busy || queryUnavailable) && styles.disabledButton]}>
          <Text style={styles.recordButtonText}>{printing ? "正在列印…" : "列印日結算報表（80mm）"}</Text>
        </FeedbackPressable>}
        {(period === "day" || period === "month") && <FeedbackPressable accessibilityRole="button" disabled={csvBusy || queryUnavailable} onPress={() => void exportDailyRevenueCsv()} style={[styles.recordButton, (csvBusy || queryUnavailable) && styles.disabledButton]}>
          <Text style={styles.recordButtonText}>{csvBusy ? "正在匯出 CSV…" : "匯出日結／月結每日營收 CSV 至 USB"}</Text>
        </FeedbackPressable>}
        {!!csvNotice && <Text accessibilityLiveRegion="polite" style={styles.notice}>{csvNotice}</Text>}
        <ProductSalesTable title="本班各商品銷售明細" products={queryUnavailable ? [] : shiftReport.productSales} emptyMessage={orderQueryError ? "訂單查詢失敗，商品營收明細不可用。" : orderQueryLoading ? "正在讀取本機訂單…" : "本班尚無商品銷售"} />
        <Text style={styles.shiftHint}>自今日或上次交班起算；交班完成後新班從 NT$ 0 開始，歷史訂單不刪除。</Text>
      </View>
      <View style={styles.historyBox}>
        <Text style={styles.historyTitle}>最近 30 天交接班紀錄與補印</Text>
        <Text style={styles.historyHint}>快照保存在本機 POS 持久化資料；舊紀錄若沒有完整快照，補印按鈕會停用。</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.historyDateRow}>
          {historyDateKeys.map((dateKey, index) => {
            const selected = historyDate === dateKey;
            const dateLabel = index === 0 ? "今天" : dateKey.slice(5).replace("-", "/");
            return <FeedbackPressable key={dateKey} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => setHistoryDate(dateKey)} style={[styles.historyDateButton, selected && styles.historyDateButtonActive]}>
              <Text style={[styles.historyDateText, selected && styles.historyDateTextActive]}>{dateLabel}</Text>
            </FeedbackPressable>;
          })}
        </ScrollView>
        {historyRecordsForDate.length === 0
          ? <Text style={styles.historyEmpty}>所選日期沒有交接班紀錄。</Text>
          : historyRecordsForDate.map((record) => {
            const snapshot = record.settlementSnapshot;
            const hasSnapshot = Boolean(snapshot);
            return <View key={record.id} style={styles.historyRecord}>
              <Text style={styles.historyRecordTitle}>{snapshot?.shiftNumber ?? record.id}</Text>
              <Text style={styles.historyEntry}>{snapshot?.handoverStaff ?? "交班人員未記錄"} · {localTimestamp(record.recordedAt)}</Text>
              <Text style={styles.historyNet}>營業淨額：{snapshot ? money(snapshot.netRevenue) : "無快照"}</Text>
              {!hasSnapshot && <Text style={styles.historyHint}>此筆為舊紀錄，未保存帳務及分類商品完整快照，無法補印。</Text>}
              <View style={styles.historyActions}>
                {([ ["accounts", "補印帳務聯"], ["products", "補印商品統計"], ["both", "兩張全印"] ] as const).map(([mode, label]) => <FeedbackPressable key={mode} accessibilityRole="button" disabled={printing || busy || !hasSnapshot} onPress={() => void reprintHandoverHistory(record, mode)} style={[styles.historyActionButton, (!hasSnapshot || printing || busy) && styles.disabledButton]}>
                  <Text style={styles.historyActionText}>{label}</Text>
                </FeedbackPressable>)}
              </View>
            </View>;
          })}
      </View>

      <View style={styles.metricGrid}>
        <View style={{ width: metricWidth }}><MetricCard label="掃碼訂單金額" value={displayedMoney(report.qrSalesAmount)} detail="已結帳 QR 訂單" tone="orange" /></View>
        <View style={{ width: metricWidth }}><MetricCard label="前台訂單金額" value={displayedMoney(report.posSalesAmount)} detail="櫃檯收銀訂單" /></View>
        <View style={{ width: metricWidth }}><MetricCard label="總銷售金額" value={displayedMoney(report.salesAmount)} detail="掃碼＋前台" tone="orange" /></View>
        <View style={{ width: metricWidth }}><MetricCard label="已結帳訂單數" value={displayedCount(report.settledOrderCount)} detail="每張單據計 1 筆" /></View>
        <View style={{ width: metricWidth }}><MetricCard label="反結帳金額" value={displayedMoney(report.reversalAmount)} detail={queryUnavailable ? "筆數不可用" : `${report.reversalCount} 筆反結帳`} tone="danger" /></View>
        <View style={{ width: metricWidth }}><MetricCard label="品項退貨金額" value={displayedMoney(report.itemReturnAmount)} detail="依退貨事件時間" tone="danger" /></View>
        <View style={{ width: metricWidth }}><MetricCard label="淨營收" value={displayedMoney(report.netRevenue)} detail="銷售 − 反結帳 − 退貨" tone="green" /></View>
      </View>

      <ProductSalesTable title={`${report.periodLabel} 各商品銷售明細`} products={queryUnavailable ? [] : report.productSales} emptyMessage={orderQueryError ? "訂單查詢失敗，商品營收明細不可用。" : orderQueryLoading ? "正在讀取本機訂單…" : "所選期間沒有商品銷售"} />

      <View style={styles.ruleBox}>
        <Text style={styles.ruleText}>反結帳按狀態歷程日期列帳；若此前已退品項，反結帳金額會先扣除已退金額，避免重複計算。</Text>
      </View>

      <View style={styles.emailSection}>
        <View style={styles.emailHeading}>
          <View style={{ flex: 1 }}>
            <Text style={styles.sectionTitle}>Email 收件人</Text>
            <Text style={styles.sectionCaption}>兩組地址即時保存在本機，也包含於 JSON 備份。</Text>
          </View>
          <Text style={styles.localBadge}>本機設定</Text>
        </View>
        {([0, 1] as const).map((index) => (
          <View key={index} style={styles.recipientBlock}>
            <Text style={styles.recipientLabel}>收件組 {index + 1}</Text>
            <TextInput
              accessibilityLabel={`收件組 ${index + 1} Email 地址`}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              multiline
              onChangeText={(value) => updateGroup(index, value)}
              placeholder="example@shop.com；finance@shop.com"
              placeholderTextColor="#9B958E"
              style={styles.recipientInput}
              value={emailGroups[index]}
            />
          </View>
        ))}
        {!!notice && <Text accessibilityLiveRegion="polite" style={styles.notice}>{notice}</Text>}
        <Text style={styles.emailFootnote}>交班備份會一次保存完整 JSON 與 UTF-8 BOM 日報 CSV 至所選 USB 資料夾；若選擇 Email，會附上兩檔並開啟郵件草稿供核對寄出。</Text>
      </View>
      <Modal transparent visible={handoverChoiceOpen} animationType="fade" onRequestClose={() => setHandoverChoiceOpen(false)}>
        <View style={styles.choiceBackdrop}>
          <View style={styles.choiceCard}>
            <Text style={styles.choiceTitle}>要如何處理本班？</Text>
            <Text style={styles.choiceDescription}>選擇一種交班備份模式；偏好會記憶於本機。檔案寫入同一個 USB 目錄後才完成交班登出。</Text>
            <View style={styles.backupOption}>
              <View style={{ flex: 1 }}><Text style={styles.backupOptionTitle}>存入 USB 與發送 Email</Text><Text style={styles.backupOptionHint}>保存 JSON＋日報 CSV，開啟附兩檔郵件草稿。</Text></View>
              <Switch accessibilityLabel="存入 USB 與發送 Email" value={handoverBackupMode === "usb-email"} onValueChange={(value) => { if (value) selectBackupMode("usb-email"); }} trackColor={{ false: "#C9C4BC", true: "#F7A27D" }} thumbColor={handoverBackupMode === "usb-email" ? C.orange : "#FFFFFF"} />
            </View>
            <View style={styles.backupOption}>
              <View style={{ flex: 1 }}><Text style={styles.backupOptionTitle}>僅存入 USB（不發送 Email）</Text><Text style={styles.backupOptionHint}>只保存 JSON＋日報 CSV，不開啟郵件或分享視窗。</Text></View>
              <Switch accessibilityLabel="僅存入 USB，不發送 Email" value={handoverBackupMode === "usb-only"} onValueChange={(value) => { if (value) selectBackupMode("usb-only"); }} trackColor={{ false: "#C9C4BC", true: "#F7A27D" }} thumbColor={handoverBackupMode === "usb-only" ? C.orange : "#FFFFFF"} />
            </View>
            {!!notice && <Text accessibilityLiveRegion="polite" style={styles.notice}>{notice}</Text>}
            <FeedbackPressable accessibilityRole="button" onPress={() => setHandoverChoiceOpen(false)} style={styles.continueButton}>
              <Text style={styles.continueButtonText}>繼續營業</Text>
            </FeedbackPressable>
            <FeedbackPressable accessibilityRole="button" disabled={busy || usbBackupBusy || queryUnavailable} onPress={() => void completeHandover(false)} style={[styles.confirmHandoverButton, (busy || usbBackupBusy || queryUnavailable) && styles.disabledButton]}>
              <Text style={styles.confirmHandoverButtonText}>{busy || usbBackupBusy ? "正在備份並交班…" : "執行備份並登出"}</Text>
            </FeedbackPressable>
            <FeedbackPressable accessibilityRole="button" disabled={busy || queryUnavailable} onPress={() => void completeHandover(true)} style={styles.skipBackupButton}>
              <Text style={styles.skipBackupButtonText}>略過備份，直接登出</Text>
            </FeedbackPressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 12, paddingVertical: 14 },
  intro: { paddingBottom: 2 },
  title: { color: C.ink, fontSize: 19, fontWeight: "900" },
  caption: { color: C.muted, fontSize: 11, marginTop: 3 },
  periodTabs: { flexDirection: "row", gap: 7, padding: 4, borderRadius: 11, backgroundColor: "#ECE8E1" },
  periodTab: { flex: 1, minHeight: 38, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  periodTabActive: { backgroundColor: "white", borderWidth: 1, borderColor: C.orange },
  periodTabText: { color: C.muted, fontSize: 12, fontWeight: "800" },
  periodTabTextActive: { color: C.orangeDark },
  dateNavigator: { minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderRadius: 10, backgroundColor: "white", borderWidth: 1, borderColor: C.line, paddingHorizontal: 8 },
  dateArrow: { width: 40, height: 40, alignItems: "center", justifyContent: "center", borderRadius: 9, backgroundColor: C.pale },
  dateArrowText: { color: C.orangeDark, fontSize: 27, lineHeight: 30, fontWeight: "700" },
  dateCenter: { flex: 1, alignItems: "center" },
  dateLabelRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  dateLabel: { color: C.ink, fontSize: 14, fontWeight: "900" },
  datePickerChevron: { color: C.orangeDark, fontSize: 12, fontWeight: "900" },
  dateRangeHint: { color: C.muted, fontSize: 10, marginTop: 2 },
  pickerPanel: { padding: 10, borderRadius: 11, borderWidth: 1, borderColor: C.line, backgroundColor: "white", gap: 8 },
  pickerHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  pickerArrow: { width: 36, height: 34, alignItems: "center", justifyContent: "center", borderRadius: 8, backgroundColor: C.pale },
  pickerArrowText: { color: C.orangeDark, fontSize: 23, lineHeight: 26, fontWeight: "800" },
  pickerHeaderTitle: { color: C.ink, fontSize: 13, fontWeight: "900" },
  weekdayRow: { flexDirection: "row" },
  weekdayLabel: { width: "14.2857%", textAlign: "center", color: C.muted, fontSize: 10, fontWeight: "800", paddingVertical: 4 },
  calendarGrid: { flexDirection: "row", flexWrap: "wrap" },
  dayCell: { width: "14.2857%", minHeight: 36, alignItems: "center", justifyContent: "center", borderRadius: 8 },
  selectionGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 7 },
  selectionCell: { width: "31.5%", minHeight: 38, alignItems: "center", justifyContent: "center", borderRadius: 8, backgroundColor: "#F7F5F1" },
  pickerCellSelected: { backgroundColor: C.orange },
  pickerCellText: { color: C.ink, fontSize: 11, fontWeight: "700" },
  pickerCellTextSelected: { color: "white", fontWeight: "900" },
  pickerHint: { color: C.muted, fontSize: 10, textAlign: "center" },
  handoverSummary: { flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 11, borderWidth: 1, borderColor: "#F4B79A", backgroundColor: C.pale, paddingHorizontal: 12, paddingVertical: 9 },
  handoverCountLabel: { color: C.orangeDark, fontSize: 10, fontWeight: "700" },
  handoverCount: { color: C.orangeDark, fontSize: 20, fontWeight: "900", marginTop: 2 },
  recordButton: { minHeight: 40, borderRadius: 9, backgroundColor: C.orange, alignItems: "center", justifyContent: "center", paddingHorizontal: 12 },
  recordButtonText: { color: "white", fontSize: 11, fontWeight: "900" },
  shiftSummary: { borderRadius: 11, borderWidth: 1, borderColor: "#C7E2D0", backgroundColor: "#EFF7F1", paddingHorizontal: 12, paddingVertical: 10, gap: 3 },
  shiftTitle: { color: C.green, fontSize: 11, fontWeight: "800" },
  shiftBreakdown: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 3 },
  shiftBreakdownItem: { color: C.ink, fontSize: 12, fontWeight: "800" },
  shiftTotal: { color: C.green, fontWeight: "900" },
  shiftNetLine: { color: C.green, fontSize: 12, fontWeight: "900", marginTop: 2 },
  attendanceEditor: { marginTop: 8, padding: 9, borderRadius: 9, borderWidth: 1, borderColor: C.line, backgroundColor: "#FFFEFC", gap: 7 },
  cashCountEditor: { marginTop: 8, padding: 10, borderRadius: 9, borderWidth: 1, borderColor: "#F4B79A", backgroundColor: "#FFF9F5", gap: 5 },
  cashInput: { minHeight: 38, borderWidth: 1, borderColor: C.line, borderRadius: 7, backgroundColor: "white", paddingHorizontal: 9, color: C.ink, fontSize: 12 },
  cashSummaryLine: { color: C.ink, fontSize: 11, fontWeight: "800", paddingVertical: 2 },
  cashDifferenceLine: { color: C.green, fontSize: 12, fontWeight: "900", paddingVertical: 3 },
  attendanceHeading: { flexDirection: "row", alignItems: "center", gap: 8 },
  attendanceHint: { color: C.muted, fontSize: 9, lineHeight: 14, marginTop: 2 },
  attendanceAddButton: { paddingHorizontal: 10, paddingVertical: 7, borderRadius: 7, backgroundColor: C.pale },
  attendanceAddText: { color: C.orangeDark, fontSize: 10, fontWeight: "900" },
  attendanceRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 5, paddingVertical: 3 },
  attendanceInput: { minWidth: 72, minHeight: 36, borderWidth: 1, borderColor: C.line, borderRadius: 7, backgroundColor: "white", paddingHorizontal: 6, color: C.ink, fontSize: 10 },
  attendanceNameInput: { flex: 1, minWidth: 95 },
  attendanceTilde: { color: C.muted, fontSize: 10 },
  attendanceRemoveButton: { paddingHorizontal: 7, paddingVertical: 8, borderRadius: 6, backgroundColor: "#FFF5F1" },
  attendanceRemoveText: { color: C.danger, fontSize: 9, fontWeight: "800" },
  shiftHint: { color: C.muted, fontSize: 10, lineHeight: 15 },
  productSalesBox: { borderRadius: 9, borderWidth: 1, borderColor: C.line, backgroundColor: "white", padding: 9, gap: 5 },
  productSalesTitle: { color: C.ink, fontSize: 11, fontWeight: "900" },
  productSalesHeader: { flexDirection: "row", alignItems: "center", paddingVertical: 4, borderBottomWidth: 1, borderColor: C.line },
  productSalesHeaderText: { color: C.muted, fontSize: 9, fontWeight: "900" },
  productSalesRow: { flexDirection: "row", alignItems: "center", paddingVertical: 4, borderBottomWidth: 1, borderColor: "#F1EEE8" },
  productSalesName: { flex: 1, color: C.ink, fontSize: 10 },
  productSalesQuantity: { width: 54, color: C.ink, fontSize: 10, textAlign: "right" },
  productSalesAmount: { width: 104, color: C.ink, fontSize: 10, textAlign: "right", fontWeight: "800" },
  productSalesEmpty: { color: C.muted, fontSize: 10, paddingVertical: 4 },
  historyBox: { borderRadius: 9, backgroundColor: "white", borderWidth: 1, borderColor: C.line, padding: 9, gap: 4 },
  historyTitle: { color: C.ink, fontSize: 10, fontWeight: "900" },
  historyHint: { color: C.muted, fontSize: 9, lineHeight: 14 },
  historyDateRow: { flexDirection: "row", gap: 6, paddingVertical: 4 },
  historyDateButton: { minWidth: 48, minHeight: 32, alignItems: "center", justifyContent: "center", paddingHorizontal: 9, borderRadius: 8, backgroundColor: "#F4F1EB" },
  historyDateButtonActive: { backgroundColor: C.orange },
  historyDateText: { color: C.ink, fontSize: 10, fontWeight: "800" },
  historyDateTextActive: { color: "white" },
  historyEmpty: { color: C.muted, fontSize: 10, paddingVertical: 8 },
  historyRecord: { gap: 3, paddingVertical: 7, borderBottomWidth: 1, borderColor: "#F1EEE8" },
  historyRecordTitle: { color: C.ink, fontSize: 11, fontWeight: "900" },
  historyEntry: { color: C.muted, fontSize: 9 },
  historyNet: { color: C.green, fontSize: 10, fontWeight: "800" },
  historyActions: { flexDirection: "row", flexWrap: "wrap", gap: 5, marginTop: 3 },
  historyActionButton: { flexGrow: 1, minWidth: 86, minHeight: 34, alignItems: "center", justifyContent: "center", borderRadius: 7, backgroundColor: C.pale, paddingHorizontal: 7 },
  historyActionText: { color: C.orangeDark, fontSize: 9, fontWeight: "900" },
  historyProduct: { color: C.ink, fontSize: 9, paddingLeft: 8 },
  metricGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 8 },
  metricCard: { minHeight: 79, padding: 10, borderRadius: 11, borderWidth: 1, borderColor: C.line, backgroundColor: "white", justifyContent: "center" },
  metricOrange: { backgroundColor: C.pale, borderColor: "#F4B79A" },
  metricGreen: { backgroundColor: "#EFF7F1", borderColor: "#C7E2D0" },
  metricDanger: { backgroundColor: "#FFF5F1", borderColor: "#F0D1C7" },
  metricLabel: { color: C.muted, fontSize: 11, fontWeight: "700" },
  metricValue: { color: C.ink, fontSize: 18, fontWeight: "900", marginTop: 4 },
  metricValueOrange: { color: C.orangeDark },
  metricValueGreen: { color: C.green },
  metricValueDanger: { color: C.danger },
  metricDetail: { color: C.muted, fontSize: 9, marginTop: 2 },
  ruleBox: { paddingHorizontal: 10, paddingVertical: 8, borderRadius: 9, backgroundColor: "#F4F1EB" },
  ruleText: { color: C.muted, fontSize: 10, lineHeight: 15 },
  emailSection: { marginTop: 2, padding: 12, borderRadius: 13, borderWidth: 1, borderColor: C.line, backgroundColor: "#FFFEFC", gap: 10 },
  emailHeading: { flexDirection: "row", alignItems: "center", gap: 8 },
  sectionTitle: { color: C.ink, fontSize: 14, fontWeight: "900" },
  sectionCaption: { color: C.muted, fontSize: 10, marginTop: 3 },
  localBadge: { overflow: "hidden", color: C.green, backgroundColor: "#EFF7F1", borderRadius: 20, paddingHorizontal: 9, paddingVertical: 5, fontSize: 10, fontWeight: "800" },
  recipientBlock: { paddingTop: 9, borderTopWidth: 1, borderColor: C.line, gap: 6 },
  recipientLabel: { color: C.ink, fontSize: 11, fontWeight: "800" },
  recipientInput: { minHeight: 48, maxHeight: 76, borderWidth: 1, borderColor: C.line, borderRadius: 8, backgroundColor: "white", paddingHorizontal: 9, paddingVertical: 8, color: C.ink, fontSize: 12, textAlignVertical: "top" },
  sendButton: { minHeight: 39, borderRadius: 8, backgroundColor: C.orange, alignItems: "center", justifyContent: "center", paddingHorizontal: 12 },
  sendButtonText: { color: "white", fontSize: 12, fontWeight: "900" },
  disabledButton: { opacity: 0.55 },
  notice: { color: C.orangeDark, fontSize: 11, lineHeight: 16, fontWeight: "700" },
  queryErrorBox: { gap: 8, padding: 10, borderRadius: 10, borderWidth: 1, borderColor: "#F0C7BA", backgroundColor: "#FFF4EF" },
  emailFootnote: { color: C.muted, fontSize: 10, lineHeight: 15 },
  choiceBackdrop: { flex: 1, justifyContent: "center", alignItems: "center", padding: 20, backgroundColor: "rgba(25, 22, 20, 0.55)" },
  choiceCard: { width: "100%", maxWidth: 420, borderRadius: 16, padding: 20, gap: 12, borderWidth: 1, borderColor: C.line, backgroundColor: "#FFFEFC" },
  choiceTitle: { color: C.ink, fontSize: 18, fontWeight: "900" },
  choiceDescription: { color: C.muted, fontSize: 12, lineHeight: 19 },
  backupOption: { flexDirection: "row", alignItems: "center", gap: 12, padding: 11, borderRadius: 10, borderWidth: 1, borderColor: C.line, backgroundColor: "white" },
  backupOptionTitle: { color: C.ink, fontSize: 12, fontWeight: "900" },
  backupOptionHint: { color: C.muted, fontSize: 10, lineHeight: 15, marginTop: 3 },
  continueButton: { minHeight: 46, alignItems: "center", justifyContent: "center", borderRadius: 10, borderWidth: 1, borderColor: C.line, backgroundColor: "white" },
  continueButtonText: { color: C.ink, fontSize: 13, fontWeight: "800" },
  confirmHandoverButton: { minHeight: 48, alignItems: "center", justifyContent: "center", borderRadius: 10, backgroundColor: C.orange },
  confirmHandoverButtonText: { color: "white", fontSize: 13, fontWeight: "900" },
  skipBackupButton: { minHeight: 36, alignItems: "center", justifyContent: "center", borderRadius: 8 },
  skipBackupButtonText: { color: C.muted, fontSize: 10, fontWeight: "700", textDecorationLine: "underline" },
});
