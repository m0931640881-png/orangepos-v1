import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import { useState } from "react";
import { AdaptiveText as Text } from "@/components/pos/AdaptiveTypography";
import { StyleSheet, View } from "react-native";

type DateRangePickerProps = {
  startDate: Date;
  endDate: Date;
  maxStartDate: Date;
  minEndDate: Date;
  maxEndDate: Date;
  calendarHint?: string;
  onStartDateChange: (date: Date) => void;
  onEndDateChange: (date: Date) => void;
};

const C = { orange: "#F15A24", orangeDark: "#CE4B1D", ink: "#292724", muted: "#8A8580", line: "#E2DED7", pale: "#FFF0E8" };
const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

function dateOnly(value: Date): Date {
  return new Date(value.getFullYear(), value.getMonth(), value.getDate());
}

function formatDate(value: Date): string {
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
}

function sameDate(left: Date, right: Date): boolean {
  return left.getFullYear() === right.getFullYear() && left.getMonth() === right.getMonth() && left.getDate() === right.getDate();
}

export function DateRangePicker({ startDate, endDate, maxStartDate, minEndDate, maxEndDate, calendarHint, onStartDateChange, onEndDateChange }: DateRangePickerProps) {
  const [activeField, setActiveField] = useState<"start" | "end" | null>(null);
  const [calendarMonth, setCalendarMonth] = useState(() => new Date(startDate.getFullYear(), startDate.getMonth(), 1));
  const year = calendarMonth.getFullYear();
  const month = calendarMonth.getMonth();
  const offset = new Date(year, month, 1).getDay();
  const dayCount = new Date(year, month + 1, 0).getDate();
  const cells = Array.from({ length: offset + dayCount }, (_, index) => index < offset ? null : index - offset + 1);
  const selectedDate = activeField === "end" ? endDate : startDate;
  const minDate = activeField === "end" ? minEndDate : undefined;
  const maxDate = activeField === "end" ? maxEndDate : maxStartDate;

  const openCalendar = (field: "start" | "end") => {
    const value = field === "start" ? startDate : endDate;
    setCalendarMonth(new Date(value.getFullYear(), value.getMonth(), 1));
    setActiveField((current) => current === field ? null : field);
  };

  const selectDay = (day: number) => {
    const value = dateOnly(new Date(year, month, day));
    if (minDate && value < dateOnly(minDate)) return;
    if (maxDate && value > dateOnly(maxDate)) return;
    if (activeField === "start") onStartDateChange(value);
    else onEndDateChange(value);
    setActiveField(null);
  };

  return <View style={styles.root}>
    <View style={styles.fieldRow}>
      <FeedbackPressable accessibilityRole="button" accessibilityLabel={`選擇開始日期，目前為 ${formatDate(startDate)}`} accessibilityState={{ selected: activeField === "start" }} onPress={() => openCalendar("start")} style={[styles.dateButton, activeField === "start" && styles.dateButtonActive]}>
        <Text style={styles.fieldLabel}>起始日期</Text>
        <Text style={styles.dateValue}>{formatDate(startDate)}</Text>
      </FeedbackPressable>
      <Text style={styles.toLabel}>至</Text>
      <FeedbackPressable accessibilityRole="button" accessibilityLabel={`選擇結束日期，目前為 ${formatDate(endDate)}`} accessibilityState={{ selected: activeField === "end" }} onPress={() => openCalendar("end")} style={[styles.dateButton, activeField === "end" && styles.dateButtonActive]}>
        <Text style={styles.fieldLabel}>結束日期</Text>
        <Text style={styles.dateValue}>{formatDate(endDate)}</Text>
      </FeedbackPressable>
    </View>
    {activeField && <View style={styles.calendar}>
      <View style={styles.calendarHeader}>
        <FeedbackPressable accessibilityLabel="上一個月份" onPress={() => setCalendarMonth((current) => new Date(current.getFullYear(), current.getMonth() - 1, 1))} style={styles.monthArrow}><Text style={styles.monthArrowText}>‹</Text></FeedbackPressable>
        <Text style={styles.monthTitle}>{year} 年 {String(month + 1).padStart(2, "0")} 月</Text>
        <FeedbackPressable accessibilityLabel="下一個月份" onPress={() => setCalendarMonth((current) => new Date(current.getFullYear(), current.getMonth() + 1, 1))} style={styles.monthArrow}><Text style={styles.monthArrowText}>›</Text></FeedbackPressable>
      </View>
      <View style={styles.weekdayRow}>{WEEKDAYS.map((day) => <Text key={day} style={styles.weekday}>{day}</Text>)}</View>
      <View style={styles.dayGrid}>{cells.map((day, index) => {
        if (day === null) return <View key={`blank-${index}`} style={styles.dayCell} />;
        const value = new Date(year, month, day);
        const disabled = Boolean((minDate && value < dateOnly(minDate)) || (maxDate && value > dateOnly(maxDate)));
        const selected = sameDate(value, selectedDate);
        return <FeedbackPressable key={day} accessibilityRole="button" accessibilityLabel={`${year}年${month + 1}月${day}日`} accessibilityState={{ selected, disabled }} disabled={disabled} onPress={() => selectDay(day)} style={[styles.dayCell, selected && styles.dayCellSelected, disabled && styles.dayCellDisabled]}>
          <Text style={[styles.dayText, selected && styles.dayTextSelected, disabled && styles.dayTextDisabled]}>{day}</Text>
        </FeedbackPressable>;
      })}</View>
      <Text style={styles.calendarHint}>{calendarHint ?? (activeField === "start" ? "選擇查詢起日" : "選擇查詢迄日（最多三個月）")}</Text>
    </View>}
  </View>;
}

const styles = StyleSheet.create({
  root: { gap: 8 },
  fieldRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  dateButton: { flex: 1, minHeight: 52, paddingHorizontal: 10, paddingVertical: 7, borderWidth: 1, borderColor: C.line, borderRadius: 9, backgroundColor: "white", justifyContent: "center", gap: 2 },
  dateButtonActive: { borderColor: C.orange, backgroundColor: C.pale },
  fieldLabel: { color: C.muted, fontSize: 10, fontWeight: "700" },
  dateValue: { color: C.ink, fontSize: 13, fontWeight: "900" },
  toLabel: { color: C.muted, fontSize: 11, fontWeight: "800" },
  calendar: { padding: 10, borderRadius: 10, borderWidth: 1, borderColor: C.line, backgroundColor: "white", gap: 7 },
  calendarHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  monthArrow: { width: 34, height: 32, alignItems: "center", justifyContent: "center", borderRadius: 8, backgroundColor: C.pale },
  monthArrowText: { color: C.orangeDark, fontSize: 22, lineHeight: 25, fontWeight: "800" },
  monthTitle: { color: C.ink, fontSize: 13, fontWeight: "900" },
  weekdayRow: { flexDirection: "row" },
  weekday: { width: "14.2857%", textAlign: "center", color: C.muted, fontSize: 10, fontWeight: "800", paddingVertical: 3 },
  dayGrid: { flexDirection: "row", flexWrap: "wrap" },
  dayCell: { width: "14.2857%", minHeight: 36, alignItems: "center", justifyContent: "center", borderRadius: 8 },
  dayCellSelected: { backgroundColor: C.orange },
  dayCellDisabled: { opacity: 0.35 },
  dayText: { color: C.ink, fontSize: 11, fontWeight: "700" },
  dayTextSelected: { color: "white", fontWeight: "900" },
  dayTextDisabled: { color: C.muted },
  calendarHint: { color: C.muted, fontSize: 10, textAlign: "center" },
});
