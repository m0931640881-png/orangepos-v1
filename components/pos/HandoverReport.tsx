import { useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View, useWindowDimensions } from "react-native";
import { sendHandoverEmail } from "@/lib/pos/handover-email";
import { buildCurrentShiftReport, buildHandoverReport, formatRevenuePeriodLabel, type RevenuePeriod } from "@/lib/pos/revenue";
import { money, type EmailRecipientGroups, type HandoverRecord, type Order } from "@/lib/pos/types";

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
  orders: Order[];
  handoverRecords: HandoverRecord[];
  emailGroups: EmailRecipientGroups;
  onRecordHandover: (record: HandoverRecord) => Promise<void>;
  onEmailGroupsChange: (groups: EmailRecipientGroups) => void;
  onHandoverComplete?: () => void;
};

function dateLabel(date: Date, period: RevenuePeriod): string {
  return formatRevenuePeriodLabel(date, period);
}

function localTimestamp(value: string): string {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString("zh-TW", { hour12: false }) : value;
}

function handoverSalesSummary(record: HandoverRecord): string {
  const amounts = [record.qrSalesAmount, record.posSalesAmount, record.totalSalesAmount];
  const presentCount = amounts.filter((amount) => amount !== undefined).length;
  const amountSummary = presentCount === 0
    ? "舊記錄無來源金額快照"
    : presentCount !== amounts.length
      ? "交班分項快照不完整"
      : `掃碼 ${money(record.qrSalesAmount!)} · 前台 ${money(record.posSalesAmount!)} · 合計 ${money(record.totalSalesAmount!)}`;
  const productSummary = record.productSales === undefined
    ? "舊記錄未保存逐商品明細"
    : `${record.productSales.length} 項商品明細`;
  return `${amountSummary} · ${productSummary}`;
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

export function HandoverReport({ orders, handoverRecords, emailGroups, onRecordHandover, onEmailGroupsChange, onHandoverComplete }: Props) {
  const { width } = useWindowDimensions();
  const [period, setPeriod] = useState<RevenuePeriod>("day");
  const [anchor, setAnchor] = useState(() => new Date());
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerDate, setPickerDate] = useState(() => new Date());
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const recordGuard = useRef(false);
  const report = useMemo(() => buildHandoverReport(orders, period, anchor, handoverRecords), [orders, period, anchor, handoverRecords]);
  const shiftReport = useMemo(() => buildCurrentShiftReport(orders, new Date(), handoverRecords), [orders, handoverRecords]);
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

  const completeHandover = async () => {
    if (recordGuard.current || busy) return;
    const parsedGroups = emailGroups.map(parseRecipients);
    const invalid = parsedGroups.flatMap((group, index) => group.invalid.map((email) => `收件組 ${index + 1}：${email}`));
    const recipients = [...new Set(parsedGroups.flatMap((group) => group.recipients))];
    if (invalid.length) {
      setNotice(`Email 格式不正確：${invalid.join("、")}`);
      return;
    }
    if (recipients.length === 0) {
      setNotice("請先填寫至少一組 Email 收件人；設定一次後即可一鍵交班並準備郵件。");
      return;
    }

    recordGuard.current = true;
    setBusy(true);
    setNotice("");
    let handoverSaved = false;
    try {
      const recordedDate = new Date();
      const closingShiftReport = buildCurrentShiftReport(orders, recordedDate, handoverRecords);
      const record: HandoverRecord = {
        id: `handover-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        recordedAt: recordedDate.toISOString(),
        reportPeriod: period,
        reportLabel: report.periodLabel,
        qrSalesAmount: closingShiftReport.qrSalesAmount,
        posSalesAmount: closingShiftReport.posSalesAmount,
        totalSalesAmount: closingShiftReport.salesAmount,
        productSales: closingShiftReport.productSales,
      };
      const emailReport = buildHandoverReport(orders, period, anchor, [...handoverRecords, record]);
      emailReport.shiftQrSalesAmount = closingShiftReport.qrSalesAmount;
      emailReport.shiftPosSalesAmount = closingShiftReport.posSalesAmount;
      emailReport.shiftSalesAmount = closingShiftReport.salesAmount;
      emailReport.shiftNetRevenue = closingShiftReport.netRevenue;
      emailReport.shiftProductSales = closingShiftReport.productSales;
      await onRecordHandover(record);
      handoverSaved = true;
      const result = await sendHandoverEmail(emailReport, recipients);
      setNotice(`交班完成，已保存本班各商品的銷售數量與金額；新班營收已從 NT$ 0 重新起算。${result}`);
    } catch (error) {
      const detail = error instanceof Error ? error.message : "未知錯誤";
      setNotice(handoverSaved
        ? `交班已完成、新班已開始，但郵件未能開啟：${detail}。請確認收件地址與裝置的郵件 App。`
        : `交班未能保存，本班營收未重置：${detail}`);
    } finally {
      setBusy(false);
      recordGuard.current = false;
      if (handoverSaved) onHandoverComplete?.();
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.intro}>
        <Text style={styles.title}>交接班營收</Text>
        <Text style={styles.caption}>依本機訂單與退貨／反結帳歷程計算；不讀取雲端資料。</Text>
      </View>

      <View style={styles.periodTabs}>
        {PERIODS.map((option) => {
          const selected = period === option.value;
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected }}
              key={option.value}
              onPress={() => { setPeriod(option.value); setPickerOpen(false); }}
              style={[styles.periodTab, selected && styles.periodTabActive]}
            >
              <Text style={[styles.periodTabText, selected && styles.periodTabTextActive]}>{option.label}</Text>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.dateNavigator}>
        <Pressable accessibilityLabel="上一個統計期間" onPress={() => setAnchor((date) => movePeriod(date, period, -1))} style={styles.dateArrow}>
          <Text style={styles.dateArrowText}>‹</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={period === "day" ? "選擇日報日期" : period === "month" ? "選擇月報月份" : "選擇年報年份"} accessibilityHint="開啟選擇器以指定報表期間" onPress={togglePicker} style={styles.dateCenter}>
          <View style={styles.dateLabelRow}><Text style={styles.dateLabel}>{dateLabel(anchor, period)}</Text><Text style={styles.datePickerChevron}>{pickerOpen ? "⌃" : "⌄"}</Text></View>
          <Text style={styles.dateRangeHint}>{period === "day" ? "點選選擇日期" : period === "month" ? "點選選擇月份" : "點選選擇年份"}</Text>
        </Pressable>
        <Pressable accessibilityLabel="下一個統計期間" onPress={() => setAnchor((date) => movePeriod(date, period, 1))} style={styles.dateArrow}>
          <Text style={styles.dateArrowText}>›</Text>
        </Pressable>
      </View>
      {pickerOpen && <View style={styles.pickerPanel}>
        <View style={styles.pickerHeader}>
          <Pressable accessibilityLabel={period === "day" ? "上一個月份" : period === "month" ? "上一年" : "前十二年"} onPress={() => shiftPicker(-1)} style={styles.pickerArrow}><Text style={styles.pickerArrowText}>‹</Text></Pressable>
          <Text style={styles.pickerHeaderTitle}>{period === "day" ? `${pickerYear} 年 ${String(pickerMonth + 1).padStart(2, "0")} 月` : period === "month" ? `${pickerYear} 年選擇月份` : "選擇報表年份"}</Text>
          <Pressable accessibilityLabel={period === "day" ? "下一個月份" : period === "month" ? "下一年" : "後十二年"} onPress={() => shiftPicker(1)} style={styles.pickerArrow}><Text style={styles.pickerArrowText}>›</Text></Pressable>
        </View>
        {period === "day" ? <>
          <View style={styles.weekdayRow}>{["日", "一", "二", "三", "四", "五", "六"].map((day) => <Text key={day} style={styles.weekdayLabel}>{day}</Text>)}</View>
          <View style={styles.calendarGrid}>{calendarCells.map((day, index) => day === null
            ? <View key={`blank-${index}`} style={styles.dayCell} />
            : <Pressable key={day} accessibilityRole="button" accessibilityLabel={`${pickerYear}年${pickerMonth + 1}月${day}日`} accessibilityState={{ selected: anchor.getFullYear() === pickerYear && anchor.getMonth() === pickerMonth && anchor.getDate() === day }} onPress={() => selectDay(day)} style={[styles.dayCell, anchor.getFullYear() === pickerYear && anchor.getMonth() === pickerMonth && anchor.getDate() === day && styles.pickerCellSelected]}><Text style={[styles.pickerCellText, anchor.getFullYear() === pickerYear && anchor.getMonth() === pickerMonth && anchor.getDate() === day && styles.pickerCellTextSelected]}>{day}</Text></Pressable>,
          )}</View>
        </> : period === "month" ? <View style={styles.selectionGrid}>{pickerMonths.map((month) => {
          const selected = anchor.getFullYear() === pickerYear && anchor.getMonth() === month;
          return <Pressable key={month} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => selectMonth(month)} style={[styles.selectionCell, selected && styles.pickerCellSelected]}><Text style={[styles.pickerCellText, selected && styles.pickerCellTextSelected]}>{month + 1} 月</Text></Pressable>;
        })}</View> : <View style={styles.selectionGrid}>{pickerYears.map((year) => {
          const selected = anchor.getFullYear() === year;
          return <Pressable key={year} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => selectYear(year)} style={[styles.selectionCell, selected && styles.pickerCellSelected]}><Text style={[styles.pickerCellText, selected && styles.pickerCellTextSelected]}>{year}</Text></Pressable>;
        })}</View>}
        <Text style={styles.pickerHint}>{period === "day" ? "選擇日期後立即查詢當日報表" : period === "month" ? "選擇月份後立即查詢該月報表" : "選擇年份後立即查詢年度報表"}</Text>
      </View>}

      <View style={styles.handoverSummary}>
        <View style={{ flex: 1 }}>
          <Text style={styles.handoverCountLabel}>本期交接班記錄</Text>
          <Text style={styles.handoverCount}>{report.handoverCount.toLocaleString("zh-TW")} 次</Text>
        </View>
        <Pressable accessibilityRole="button" disabled={busy} onPress={() => void completeHandover()} style={[styles.recordButton, busy && styles.disabledButton]}>
          <Text style={styles.recordButtonText}>{busy ? "正在交班…" : "交班並寄送 Excel"}</Text>
        </Pressable>
      </View>
      <View style={styles.shiftSummary}>
        <Text style={styles.shiftTitle}>本班銷售金額</Text>
        <View style={styles.shiftBreakdown}>
          <Text style={styles.shiftBreakdownItem}>掃碼 {money(shiftReport.qrSalesAmount)}</Text>
          <Text style={styles.shiftBreakdownItem}>前台 {money(shiftReport.posSalesAmount)}</Text>
          <Text style={[styles.shiftBreakdownItem, styles.shiftTotal]}>合計 {money(shiftReport.salesAmount)}</Text>
        </View>
        <Text style={styles.shiftNetLine}>本班淨營收：{money(shiftReport.netRevenue)}</Text>
        <ProductSalesTable title="本班各商品銷售明細" products={shiftReport.productSales} emptyMessage="本班尚無商品銷售" />
        <Text style={styles.shiftHint}>自今日或上次交班起算；交班完成後新班從 NT$ 0 開始，歷史訂單不刪除。</Text>
      </View>
      {report.handoverRecords.length > 0 && <View style={styles.historyBox}>
        <Text style={styles.historyTitle}>本期記錄時間</Text>
        {report.handoverRecords.slice(-3).reverse().map((record) => <View key={record.id} style={styles.historyRecord}>
          <Text style={styles.historyEntry}>{localTimestamp(record.recordedAt)} · 報表：{record.reportLabel} · {handoverSalesSummary(record)}</Text>
          {record.productSales === undefined ? <Text style={styles.historyProduct}>舊交班記錄沒有保存逐商品明細</Text>
            : record.productSales.length === 0 ? <Text style={styles.historyProduct}>本班沒有商品銷售</Text>
              : record.productSales.map((product) => <Text key={`${product.productId}-${product.productName}`} style={styles.historyProduct}>{product.productName} × {product.quantity} · {money(product.totalAmount)}</Text>)}
        </View>)}
      </View>}

      <View style={styles.metricGrid}>
        <View style={{ width: metricWidth }}><MetricCard label="掃碼訂單金額" value={money(report.qrSalesAmount)} detail="已結帳 QR 訂單" tone="orange" /></View>
        <View style={{ width: metricWidth }}><MetricCard label="前台訂單金額" value={money(report.posSalesAmount)} detail="櫃檯收銀訂單" /></View>
        <View style={{ width: metricWidth }}><MetricCard label="總銷售金額" value={money(report.salesAmount)} detail="掃碼＋前台" tone="orange" /></View>
        <View style={{ width: metricWidth }}><MetricCard label="已結帳訂單數" value={report.settledOrderCount.toLocaleString("zh-TW")} detail="每張單據計 1 筆" /></View>
        <View style={{ width: metricWidth }}><MetricCard label="反結帳金額" value={money(report.reversalAmount)} detail={`${report.reversalCount} 筆反結帳`} tone="danger" /></View>
        <View style={{ width: metricWidth }}><MetricCard label="品項退貨金額" value={money(report.itemReturnAmount)} detail="依退貨事件時間" tone="danger" /></View>
        <View style={{ width: metricWidth }}><MetricCard label="淨營收" value={money(report.netRevenue)} detail="銷售 − 反結帳 − 退貨" tone="green" /></View>
      </View>

      <ProductSalesTable title={`${report.periodLabel} 各商品銷售明細`} products={report.productSales} emptyMessage="所選期間沒有商品銷售" />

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
        <Text style={styles.emailFootnote}>上方按鈕會一次記錄交班、產生 Excel 並開啟郵件流程。手機郵件 App 仍需按「寄出」；Web 若不支援檔案分享，會下載 Excel 並開啟郵件草稿，需手動附加檔案。</Text>
      </View>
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
  historyRecord: { gap: 2, paddingVertical: 4, borderBottomWidth: 1, borderColor: "#F1EEE8" },
  historyEntry: { color: C.muted, fontSize: 9 },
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
  emailFootnote: { color: C.muted, fontSize: 10, lineHeight: 15 },
});
