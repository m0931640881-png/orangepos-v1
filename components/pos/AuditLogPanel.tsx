import { useMemo, useState } from "react";
import { AdaptiveText as Text, AdaptiveTextInput as TextInput } from "@/components/pos/AdaptiveTypography";
import { ScrollView, StyleSheet, View } from "react-native";
import { filterAuditEvents, getAuditEmployeeOptions } from "@/lib/pos/audit";
import { employeeRoleLabel } from "@/lib/pos/permissions";
import type { AuditEvent, Employee } from "@/lib/pos/types";
import { DateTimeWheelInput } from "@/components/pos/DateTimeWheelInput";

const C = { orange: "#F15A24", orangeDark: "#CE4B1D", paper: "#FFFFFF", ink: "#292724", muted: "#8A8580", line: "#E2DED7", pale: "#FFF0E8", green: "#3B8D65" };
const ACTION_LABELS: Record<string, string> = {
  "employee.create": "新增員工", "employee.disable": "停用員工", "employee.restore": "還原員工", "employee.role.change": "角色變更",
  "price.change": "快速調價", "order.checkout": "完成收款", "order.void": "訂單作廢", "order.return": "商品退貨", "refund.record": "人工退款記錄",
  "qr.reject": "掃碼拒單", "handover.record": "交接班", "settings.change": "設定變更", "backup.restore": "備份還原", "cash-drawer.command": "錢箱指令",
};
function dateTime(value: string) {
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed.toLocaleString("zh-TW", { hour12: false }) : value;
}
function FilterChip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return <Text accessibilityRole="button" onPress={onPress} style={[styles.chip, active && styles.chipActive]}>{label}</Text>;
}

export function AuditLogPanel({ events, employees }: { events: AuditEvent[]; employees: Employee[] }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const [action, setAction] = useState("");
  const [query, setQuery] = useState("");
  const employeeOptions = useMemo(() => getAuditEmployeeOptions(events, employees), [events, employees]);
  const actionOptions = useMemo(() => [...new Set(events.map((event) => event.action))].sort(), [events]);
  const filtered = useMemo(() => filterAuditEvents(events, { from, to, employeeId, action, query }), [events, from, to, employeeId, action, query]);
  return <View style={styles.container}>
    <Text style={styles.intro}>本機操作記錄為追加式檢視，不提供修改或刪除。密碼與密碼驗證資料不會列入紀錄。</Text>
    <View style={styles.dateRow}>
      <View style={styles.dateField}><Text style={styles.fieldLabel}>起日（YYYY-MM-DD）</Text><DateTimeWheelInput mode="date" accessibilityLabel="稽核起日" value={from} onChange={setFrom} placeholder="不限" style={styles.input} allowClear/></View>
      <View style={styles.dateField}><Text style={styles.fieldLabel}>迄日（YYYY-MM-DD）</Text><DateTimeWheelInput mode="date" accessibilityLabel="稽核迄日" value={to} onChange={setTo} placeholder="不限" style={styles.input} allowClear/></View>
    </View>
    <TextInput value={query} onChangeText={setQuery} placeholder="搜尋商品、訂單、操作摘要或原因" style={styles.input}/>
    <Text style={styles.fieldLabel}>員工</Text>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
      <FilterChip label="全部員工" active={!employeeId} onPress={() => setEmployeeId("")}/>
      {employeeOptions.map((item) => <FilterChip key={item.id} label={item.name} active={employeeId === item.id} onPress={() => setEmployeeId(item.id)}/>) }
    </ScrollView>
    <Text style={styles.fieldLabel}>操作類型</Text>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
      <FilterChip label="全部類型" active={!action} onPress={() => setAction("")}/>
      {actionOptions.map((value) => <FilterChip key={value} label={ACTION_LABELS[value] ?? value} active={action === value} onPress={() => setAction(value)}/>) }
    </ScrollView>
    <Text style={styles.count}>符合 {filtered.length} 筆{filtered.length > 500 ? " · 畫面先顯示最近 500 筆，請縮小範圍" : ""}</Text>
    {filtered.length === 0 ? <View style={styles.empty}><Text style={styles.emptyText}>{events.length ? "目前篩選條件沒有符合紀錄。" : "尚無稽核紀錄；之後完成的受控操作會保存在本機。"}</Text></View> : <View style={styles.list}>{filtered.slice(0, 500).map((event) => <EventCard key={event.id} event={event}/>)}</View>}
  </View>;
}

function EventCard({ event }: { event: AuditEvent }) {
  return <View style={styles.eventCard}>
    <View style={styles.eventHeading}><Text style={styles.eventTitle}>{ACTION_LABELS[event.action] ?? event.action}</Text><Text style={styles.eventTime}>{dateTime(event.occurredAt)}</Text></View>
    <Text style={styles.summary}>{event.summary}</Text>
    <Text style={styles.meta}>{event.employeeName} · {employeeRoleLabel(event.role)}{event.targetId ? ` · ${event.targetId}` : ""}</Text>
    {!!event.reason && <Text style={styles.detail}>原因：{event.reason}</Text>}
    {!!event.before && <Text style={styles.detail}>異動前：{event.before}</Text>}
    {!!event.after && <Text style={styles.detail}>異動後：{event.after}</Text>}
    {event.result && <Text style={[styles.result, event.result === "success" ? styles.resultSuccess : styles.resultOther]}>{event.result === "success" ? "已保存" : event.result === "unsupported" ? "不支援" : "未完成"}</Text>}
  </View>;
}

const styles = StyleSheet.create({
  container: { gap: 9, paddingVertical: 10 },
  intro: { color: C.muted, fontSize: 11, lineHeight: 17, backgroundColor: C.pale, borderRadius: 8, padding: 9 },
  dateRow: { flexDirection: "row", gap: 8 },
  dateField: { flex: 1, gap: 4 },
  fieldLabel: { color: C.muted, fontSize: 10, fontWeight: "800" },
  input: { minHeight: 38, borderWidth: 1, borderColor: C.line, borderRadius: 8, backgroundColor: "white", paddingHorizontal: 9, color: C.ink, fontSize: 12 },
  chips: { gap: 6, paddingVertical: 2 },
  chip: { overflow: "hidden", color: C.ink, fontSize: 10, fontWeight: "800", borderWidth: 1, borderColor: C.line, borderRadius: 16, paddingHorizontal: 10, paddingVertical: 7 },
  chipActive: { color: C.orangeDark, backgroundColor: C.pale, borderColor: C.orange },
  count: { color: C.ink, fontSize: 11, fontWeight: "900", marginTop: 2 },
  list: { gap: 7 },
  eventCard: { backgroundColor: C.paper, borderWidth: 1, borderColor: C.line, borderRadius: 10, padding: 10, gap: 4 },
  eventHeading: { flexDirection: "row", justifyContent: "space-between", gap: 8, alignItems: "center" },
  eventTitle: { color: C.ink, fontSize: 12, fontWeight: "900" },
  eventTime: { color: C.muted, fontSize: 10 },
  summary: { color: C.ink, fontSize: 11, lineHeight: 17 },
  meta: { color: C.muted, fontSize: 10 },
  detail: { color: C.ink, fontSize: 10, lineHeight: 15 },
  result: { fontSize: 9, fontWeight: "900", alignSelf: "flex-start", borderRadius: 10, paddingHorizontal: 7, paddingVertical: 3, marginTop: 2 },
  resultSuccess: { color: C.green, backgroundColor: "#EAF5EF" },
  resultOther: { color: C.orangeDark, backgroundColor: C.pale },
  empty: { borderWidth: 1, borderColor: C.line, borderRadius: 10, padding: 18, backgroundColor: C.paper },
  emptyText: { textAlign: "center", color: C.muted, fontSize: 11 },
});
