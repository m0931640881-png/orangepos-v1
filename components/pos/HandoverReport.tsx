import { useMemo, useRef, useState } from "react";
import { Linking, Pressable, StyleSheet, Text, TextInput, View, useWindowDimensions } from "react-native";
import { sendHandoverEmail } from "@/lib/pos/handover-email";
import { buildHandoverReport, formatRevenuePeriodLabel, type RevenuePeriod } from "@/lib/pos/revenue";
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
  onRecordHandover: (record: HandoverRecord) => void;
  onEmailGroupsChange: (groups: EmailRecipientGroups) => void;
};

function dateLabel(date: Date, period: RevenuePeriod): string {
  return formatRevenuePeriodLabel(date, period);
}

function localTimestamp(value: string): string {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString("zh-TW", { hour12: false }) : value;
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

export function HandoverReport({ orders, handoverRecords, emailGroups, onRecordHandover, onEmailGroupsChange }: Props) {
  const { width } = useWindowDimensions();
  const [period, setPeriod] = useState<RevenuePeriod>("day");
  const [anchor, setAnchor] = useState(() => new Date());
  const [sendingIndex, setSendingIndex] = useState<number | null>(null);
  const [notice, setNotice] = useState("");
  const [draftUrl, setDraftUrl] = useState<string | null>(null);
  const recordGuard = useRef(false);
  const report = useMemo(() => buildHandoverReport(orders, period, anchor, handoverRecords), [orders, period, anchor, handoverRecords]);
  const metricWidth = width < 580 ? "48%" : "31.5%";

  const updateGroup = (index: 0 | 1, value: string) => {
    const next: EmailRecipientGroups = [emailGroups[0], emailGroups[1]];
    next[index] = value;
    onEmailGroupsChange(next);
    setDraftUrl(null);
    setNotice("");
  };

  const recordHandover = () => {
    if (recordGuard.current) return;
    recordGuard.current = true;
    const record: HandoverRecord = {
      id: `handover-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      recordedAt: new Date().toISOString(),
      reportPeriod: period,
      reportLabel: report.periodLabel,
    };
    onRecordHandover(record);
    setNotice("已記錄本次交接班；次數依本機記錄時間統計。");
    setTimeout(() => { recordGuard.current = false; }, 900);
  };

  const openEmail = async (index: 0 | 1) => {
    const parsed = parseRecipients(emailGroups[index]);
    if (parsed.recipients.length === 0) {
      setNotice(`請先輸入收件組 ${index + 1} 的 Email 地址。`);
      return;
    }
    if (parsed.invalid.length) {
      setNotice(`收件組 ${index + 1} 有格式不正確的地址：${parsed.invalid.join("、")}`);
      return;
    }
    setSendingIndex(index);
    setDraftUrl(null);
    setNotice("");
    try {
      const result = await sendHandoverEmail(report, parsed.recipients);
      if (result.startsWith("mailto:")) {
        setDraftUrl(result);
        setNotice("Excel 已下載。請先確認下載完成，再按下方按鈕開啟郵件草稿；請手動附加檔案並確認寄出。");
      } else {
        setNotice(result);
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "建立 Excel 郵件草稿失敗，資料仍保留在本機。 ");
    } finally {
      setSendingIndex(null);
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
              onPress={() => setPeriod(option.value)}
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
        <View style={styles.dateCenter}>
          <Text style={styles.dateLabel}>{dateLabel(anchor, period)}</Text>
          <Text style={styles.dateRangeHint}>依裝置本地時間</Text>
        </View>
        <Pressable accessibilityLabel="下一個統計期間" onPress={() => setAnchor((date) => movePeriod(date, period, 1))} style={styles.dateArrow}>
          <Text style={styles.dateArrowText}>›</Text>
        </Pressable>
      </View>

      <View style={styles.handoverSummary}>
        <View style={{ flex: 1 }}>
          <Text style={styles.handoverCountLabel}>本期交接班記錄</Text>
          <Text style={styles.handoverCount}>{report.handoverCount.toLocaleString("zh-TW")} 次</Text>
        </View>
        <Pressable accessibilityRole="button" onPress={recordHandover} style={styles.recordButton}>
          <Text style={styles.recordButtonText}>＋ 記錄本次交接班</Text>
        </Pressable>
      </View>
      {report.handoverRecords.length > 0 && <View style={styles.historyBox}>
        <Text style={styles.historyTitle}>本期記錄時間</Text>
        {report.handoverRecords.slice(-3).reverse().map((record) => <Text key={record.id} style={styles.historyEntry}>{localTimestamp(record.recordedAt)} · 報表：{record.reportLabel}</Text>)}
      </View>}

      <View style={styles.metricGrid}>
        <View style={{ width: metricWidth }}><MetricCard label="銷售金額" value={money(report.salesAmount)} detail="依結帳單建立時間" tone="orange" /></View>
        <View style={{ width: metricWidth }}><MetricCard label="已結帳訂單數" value={report.settledOrderCount.toLocaleString("zh-TW")} detail="每張單據計 1 筆" /></View>
        <View style={{ width: metricWidth }}><MetricCard label="商品銷售數量" value={report.productQuantity.toLocaleString("zh-TW")} detail="按商品件數加總" /></View>
        <View style={{ width: metricWidth }}><MetricCard label="反結帳金額" value={money(report.reversalAmount)} detail={`${report.reversalCount} 筆反結帳`} tone="danger" /></View>
        <View style={{ width: metricWidth }}><MetricCard label="品項退貨金額" value={money(report.itemReturnAmount)} detail="依退貨事件時間" tone="danger" /></View>
        <View style={{ width: metricWidth }}><MetricCard label="淨營收" value={money(report.netRevenue)} detail="銷售 − 反結帳 − 退貨" tone="green" /></View>
      </View>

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
            <Pressable
              accessibilityRole="button"
              disabled={sendingIndex !== null}
              onPress={() => void openEmail(index)}
              style={[styles.sendButton, sendingIndex !== null && styles.disabledButton]}
            >
              <Text style={styles.sendButtonText}>{sendingIndex === index ? "準備 Excel…" : `寄送 Excel 至收件組 ${index + 1}`}</Text>
            </Pressable>
          </View>
        ))}
        {!!notice && <Text accessibilityLiveRegion="polite" style={styles.notice}>{notice}</Text>}
        {!!draftUrl && <Pressable accessibilityRole="button" onPress={() => { void Linking.openURL(draftUrl).then(() => setDraftUrl(null)).catch(() => setNotice("無法開啟郵件程式，請手動建立草稿並附加已下載的 Excel。")); }} style={styles.sendButton}><Text style={styles.sendButtonText}>開啟郵件草稿</Text></Pressable>}
        <Text style={styles.emailFootnote}>手機會開啟附有 Excel 的郵件草稿，請確認後按寄出；Web 預覽先下載 Excel，確認下載完成後再開啟草稿並手動附加檔案。</Text>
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
  dateCenter: { alignItems: "center" },
  dateLabel: { color: C.ink, fontSize: 14, fontWeight: "900" },
  dateRangeHint: { color: C.muted, fontSize: 10, marginTop: 2 },
  handoverSummary: { flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 11, borderWidth: 1, borderColor: "#F4B79A", backgroundColor: C.pale, paddingHorizontal: 12, paddingVertical: 9 },
  handoverCountLabel: { color: C.orangeDark, fontSize: 10, fontWeight: "700" },
  handoverCount: { color: C.orangeDark, fontSize: 20, fontWeight: "900", marginTop: 2 },
  recordButton: { minHeight: 40, borderRadius: 9, backgroundColor: C.orange, alignItems: "center", justifyContent: "center", paddingHorizontal: 12 },
  recordButtonText: { color: "white", fontSize: 11, fontWeight: "900" },
  historyBox: { borderRadius: 9, backgroundColor: "white", borderWidth: 1, borderColor: C.line, padding: 9, gap: 4 },
  historyTitle: { color: C.ink, fontSize: 10, fontWeight: "900" },
  historyEntry: { color: C.muted, fontSize: 9 },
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
