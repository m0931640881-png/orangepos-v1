import { useEffect, useMemo, useRef, useState } from "react";
import {
  Modal,
  ScrollView,
  StyleSheet,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { AdaptiveText as Text } from "@/components/pos/AdaptiveTypography";
import { FeedbackPressable } from "@/components/pos/FeedbackPressable";

type Mode = "date" | "time";
type Props = {
  mode: Mode;
  value: string;
  onChange: (value: string) => void;
  accessibilityLabel: string;
  placeholder?: string;
  style?: StyleProp<ViewStyle>;
  allowClear?: boolean;
};

const ROW_HEIGHT = 44;
const YEARS = Array.from({ length: 201 }, (_, index) => 1900 + index);

function parseDate(value: string): [number, number, number] {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const candidate = new Date(year, month - 1, day);
    if (candidate.getFullYear() === year && candidate.getMonth() === month - 1 && candidate.getDate() === day) return [year, month, day];
  }
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()];
}

function parseTime(value: string): [number, number] {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (match) {
    const hour = Number(match[1]);
    const minute = Number(match[2]);
    if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) return [hour, minute];
  }
  const now = new Date();
  return [now.getHours(), now.getMinutes()];
}

function WheelColumn({ label, values, value, format, onChange }: {
  label: string;
  values: number[];
  value: number;
  format?: (value: number) => string;
  onChange: (value: number) => void;
}) {
  const scrollRef = useRef<ScrollViewInstance>(null);
  const selectedIndex = Math.max(0, values.indexOf(value));
  useEffect(() => {
    const frame = requestAnimationFrame(() => scrollRef.current?.scrollTo({ y: selectedIndex * ROW_HEIGHT, animated: false }));
    return () => cancelAnimationFrame(frame);
  }, [selectedIndex, values.length]);
  const chooseOffset = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const index = Math.max(0, Math.min(values.length - 1, Math.round(event.nativeEvent.contentOffset.y / ROW_HEIGHT)));
    if (values[index] !== undefined) onChange(values[index]);
  };
  return <View style={styles.wheelColumn}>
    <Text style={styles.wheelLabel}>{label}</Text>
    <View style={styles.wheelViewport}>
      <ScrollView
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
        snapToInterval={ROW_HEIGHT}
        decelerationRate="fast"
        contentContainerStyle={styles.wheelContent}
        onMomentumScrollEnd={chooseOffset}
        onScrollEndDrag={chooseOffset}
      >
        {values.map((item) => <FeedbackPressable key={item} accessibilityRole="button" onPress={() => onChange(item)} style={styles.wheelItem}>
          <Text style={[styles.wheelItemText, item === value && styles.wheelItemSelected]}>{format ? format(item) : String(item)}</Text>
        </FeedbackPressable>)}
      </ScrollView>
      <View pointerEvents="none" style={styles.selectionBand}/>
    </View>
  </View>;
}

export function DateTimeWheelInput({ mode, value, onChange, accessibilityLabel, placeholder, style, allowClear = false }: Props) {
  const [visible, setVisible] = useState(false);
  const initialDate = useMemo(() => parseDate(value), [value]);
  const initialTime = useMemo(() => parseTime(value), [value]);
  const [year, setYear] = useState(initialDate[0]);
  const [month, setMonth] = useState(initialDate[1]);
  const [day, setDay] = useState(initialDate[2]);
  const [hour, setHour] = useState(initialTime[0]);
  const [minute, setMinute] = useState(initialTime[1]);

  const open = () => {
    const [nextYear, nextMonth, nextDay] = parseDate(value);
    const [nextHour, nextMinute] = parseTime(value);
    setYear(nextYear); setMonth(nextMonth); setDay(nextDay);
    setHour(nextHour); setMinute(nextMinute);
    setVisible(true);
  };
  const dayCount = new Date(year, month, 0).getDate();
  const dayValues = Array.from({ length: dayCount }, (_, index) => index + 1);
  useEffect(() => { if (day > dayCount) setDay(dayCount); }, [day, dayCount]);
  const formatted = mode === "date"
    ? `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
    : `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;

  return <>
    <FeedbackPressable accessibilityRole="button" accessibilityLabel={`${accessibilityLabel}${value ? `，${value}` : ""}`} accessibilityHint={mode === "date" ? "開啟年月日滾輪選擇器" : "開啟小時與分鐘滾輪選擇器"} onPress={open} style={[styles.field, style]}>
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72} style={[styles.fieldText, !value && styles.placeholder]}>{value || placeholder || (mode === "date" ? "選擇日期" : "選擇時間")}</Text>
      <Text style={styles.fieldIcon}>▾</Text>
    </FeedbackPressable>
    <Modal visible={visible} transparent animationType="fade" onRequestClose={() => setVisible(false)}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Text style={styles.title}>{mode === "date" ? `選擇日期 · ${accessibilityLabel}` : `選擇時間 · ${accessibilityLabel}`}</Text>
          <Text style={styles.preview}>{formatted}</Text>
          {mode === "date" ? <View style={styles.wheelRow}>
            <WheelColumn label="年" values={YEARS} value={year} onChange={(next) => { setYear(next); const max = new Date(next, month, 0).getDate(); if (day > max) setDay(max); }}/>
            <WheelColumn label="月" values={Array.from({ length: 12 }, (_, index) => index + 1)} value={month} format={(item) => String(item).padStart(2, "0")} onChange={(next) => { setMonth(next); const max = new Date(year, next, 0).getDate(); if (day > max) setDay(max); }}/>
            <WheelColumn label="日" values={dayValues} value={day} format={(item) => String(item).padStart(2, "0")} onChange={setDay}/>
          </View> : <View style={styles.wheelRow}>
            <WheelColumn label="小時" values={Array.from({ length: 24 }, (_, index) => index)} value={hour} format={(item) => String(item).padStart(2, "0")} onChange={setHour}/>
            <Text style={styles.timeColon}>:</Text>
            <WheelColumn label="分鐘" values={Array.from({ length: 60 }, (_, index) => index)} value={minute} format={(item) => String(item).padStart(2, "0")} onChange={setMinute}/>
          </View>}
          <View style={styles.actions}>
            {allowClear && <FeedbackPressable accessibilityRole="button" onPress={() => { onChange(""); setVisible(false); }} style={styles.clearButton}><Text style={styles.clearText}>清除</Text></FeedbackPressable>}
            <FeedbackPressable accessibilityRole="button" onPress={() => setVisible(false)} style={styles.cancelButton}><Text style={styles.cancelText}>取消</Text></FeedbackPressable>
            <FeedbackPressable accessibilityRole="button" onPress={() => { onChange(formatted); setVisible(false); }} style={styles.confirmButton}><Text style={styles.confirmText}>確認</Text></FeedbackPressable>
          </View>
        </View>
      </View>
    </Modal>
  </>;
}

const styles = StyleSheet.create({
  field: { minHeight: 40, borderWidth: 1, borderColor: "#E2DED7", borderRadius: 8, backgroundColor: "white", paddingHorizontal: 10, paddingVertical: 8, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  fieldText: { flex: 1, color: "#292724", fontSize: 13, fontWeight: "700" },
  placeholder: { color: "#8A8580", fontWeight: "500" },
  fieldIcon: { color: "#CE4B1D", fontSize: 15, fontWeight: "900" },
  backdrop: { flex: 1, backgroundColor: "rgba(25, 23, 21, 0.58)", alignItems: "center", justifyContent: "center", padding: 14 },
  card: { width: "100%", maxWidth: 520, borderRadius: 17, borderWidth: 1, borderColor: "#E5D8C8", backgroundColor: "#FFFDF9", padding: 16, gap: 12, elevation: 12 },
  title: { color: "#292724", fontSize: 16, fontWeight: "900", textAlign: "center" },
  preview: { color: "#CE4B1D", fontSize: 24, fontWeight: "900", textAlign: "center" },
  wheelRow: { flexDirection: "row", alignItems: "center", gap: 7 },
  wheelColumn: { flex: 1, minWidth: 0, gap: 5 },
  wheelLabel: { color: "#77716B", fontSize: 11, fontWeight: "800", textAlign: "center" },
  wheelViewport: { height: ROW_HEIGHT * 3, borderRadius: 10, borderWidth: 1, borderColor: "#E2DED7", backgroundColor: "white", overflow: "hidden" },
  wheelContent: { paddingVertical: ROW_HEIGHT },
  wheelItem: { height: ROW_HEIGHT, alignItems: "center", justifyContent: "center" },
  wheelItemText: { color: "#77716B", fontSize: 16, fontWeight: "700" },
  wheelItemSelected: { color: "#CE4B1D", fontSize: 20, fontWeight: "900" },
  selectionBand: { position: "absolute", top: ROW_HEIGHT, left: 0, right: 0, height: ROW_HEIGHT, borderTopWidth: 1, borderBottomWidth: 1, borderColor: "#F15A24", backgroundColor: "rgba(255, 240, 232, 0.28)" },
  timeColon: { color: "#292724", fontSize: 22, fontWeight: "900", marginTop: 18 },
  actions: { flexDirection: "row", gap: 8 },
  clearButton: { minWidth: 66, minHeight: 46, alignItems: "center", justifyContent: "center", borderRadius: 9, backgroundColor: "#F3EADF", paddingHorizontal: 10 },
  clearText: { color: "#655C52", fontSize: 13, fontWeight: "800" },
  cancelButton: { flex: 1, minHeight: 46, alignItems: "center", justifyContent: "center", borderRadius: 9, borderWidth: 1, borderColor: "#E2DED7", backgroundColor: "#F4F2EF" },
  cancelText: { color: "#51463D", fontSize: 13, fontWeight: "800" },
  confirmButton: { flex: 1.2, minHeight: 46, alignItems: "center", justifyContent: "center", borderRadius: 9, backgroundColor: "#F15A24" },
  confirmText: { color: "white", fontSize: 14, fontWeight: "900" },
});
