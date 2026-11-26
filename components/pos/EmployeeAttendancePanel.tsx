import { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { findOpenAttendanceRecord, formatLocalDateTime, formatWorkDuration, getAttendanceTotals } from "@/lib/pos/attendance";
import { sendEmployeeAttendanceEmail } from "@/lib/pos/attendance-email";
import type { AttendanceRecord, Employee, EmailRecipientGroups } from "@/lib/pos/types";

const C = { orange: "#F15A24", orangeDark: "#CE4B1D", cream: "#F6F2EB", paper: "#FFFFFF", ink: "#292724", muted: "#8A8580", line: "#E2DED7", pale: "#FFF0E8", green: "#3B8D65" };
const EMAIL_PATTERN = /^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?)+$/i;
const parseRecipients = (groups: EmailRecipientGroups) => [...new Set(groups.flatMap((group) => group.split(/[,;，；、\n\r]+/).map((entry) => entry.trim()).filter(Boolean)))];

type ClockOutResult = { record: AttendanceRecord; records: AttendanceRecord[] };
type Props = {
  employees: Employee[];
  attendanceRecords: AttendanceRecord[];
  currentEmployeeId: string;
  emailGroups: EmailRecipientGroups;
  onAddEmployee: (name: string, employeeNumber: string) => Promise<void>;
  onClockIn: () => Promise<void>;
  onClockOut: () => Promise<ClockOutResult>;
};

function durationLabel(minutes: number) { return formatWorkDuration(minutes); }
function reportDate(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleDateString("zh-TW", { year: "numeric", month: "2-digit", day: "2-digit" }) : "—";
}

export function EmployeeAttendancePanel({ employees, attendanceRecords, currentEmployeeId, emailGroups, onAddEmployee, onClockIn, onClockOut }: Props) {
  const [name, setName] = useState("");
  const [employeeNumber, setEmployeeNumber] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const employee = employees.find((item) => item.id === currentEmployeeId);
  const openRecord = findOpenAttendanceRecord(attendanceRecords, currentEmployeeId);
  const anyOpenRecord = findOpenAttendanceRecord(attendanceRecords);
  const now = new Date();
  const totals = useMemo(() => getAttendanceTotals(currentEmployeeId, attendanceRecords, now), [currentEmployeeId, attendanceRecords, now.toDateString()]);
  const recentRecords = [...attendanceRecords].filter((record) => record.employeeId === currentEmployeeId).sort((a, b) => b.clockIn.localeCompare(a.clockIn)).slice(0, 8);

  const addEmployee = async () => {
    setNotice("");
    if (!name.trim() || !employeeNumber.trim()) { setNotice("請填寫員工姓名與工號。"); return; }
    setBusy(true);
    try { await onAddEmployee(name.trim(), employeeNumber.trim()); setName(""); setEmployeeNumber(""); setNotice("員工資料已保存於本機。"); }
    catch (error) { setNotice(error instanceof Error ? error.message : "新增員工失敗。"); }
    finally { setBusy(false); }
  };

  const clockIn = async () => {
    setBusy(true); setNotice("");
    try { await onClockIn(); setNotice("上班打卡完成，時間已保存於本機。"); }
    catch (error) { setNotice(error instanceof Error ? error.message : "上班打卡失敗。"); }
    finally { setBusy(false); }
  };

  const clockOut = async () => {
    setBusy(true); setNotice("");
    try {
      const result = await onClockOut();
      const recipients = parseRecipients(emailGroups);
      const invalid = recipients.filter((email) => !EMAIL_PATTERN.test(email));
      if (invalid.length) { setNotice(`下班打卡已保存，但 Email 收件地址格式不正確：${invalid.join("、")}。請至交接班設定修正。`); return; }
      if (!recipients.length) { setNotice("下班打卡已保存。尚未設定 Email 收件人，請至交接班營收設定兩組地址後再使用 Email。"); return; }
      const startedAt = new Date(result.record.clockIn);
      const reportTotals = getAttendanceTotals(currentEmployeeId, result.records, startedAt);
      const body = {
        employeeNumber: employee?.employeeNumber ?? "",
        employeeName: employee?.name ?? "",
        date: reportDate(result.record.clockIn),
        clockIn: formatLocalDateTime(result.record.clockIn),
        clockOut: result.record.clockOut ? formatLocalDateTime(result.record.clockOut) : "—",
        dailyWorkMinutes: reportTotals.dailyMinutes,
        monthlyWorkMinutes: reportTotals.monthlyMinutes,
      };
      try {
        const message = await sendEmployeeAttendanceEmail(body, recipients);
        setNotice(`下班打卡已保存。${message}`);
      } catch (error) {
        setNotice(`下班打卡已保存，但郵件草稿未能開啟：${error instanceof Error ? error.message : "未知錯誤"}。工時紀錄仍保留於本機。`);
      }
    } catch (error) { setNotice(error instanceof Error ? error.message : "下班打卡失敗。"); }
    finally { setBusy(false); }
  };

  if (!employee) return <Text style={styles.notice}>目前登入員工不存在，請登出後重新登入。</Text>;
  return <View style={styles.container}>
    <View style={styles.sessionCard}>
      <View style={{ flex: 1 }}><Text style={styles.sectionLabel}>目前登入員工</Text><Text style={styles.employeeName}>{employee.name}</Text><Text style={styles.employeeNo}>工號　{employee.employeeNumber}</Text></View>
      <View style={[styles.statusPill, openRecord ? styles.statusOn : styles.statusOff]}><Text style={[styles.statusText, openRecord ? { color: C.green } : { color: C.muted }]}>{openRecord ? "上班中" : "未打卡"}</Text></View>
    </View>
    {openRecord && <Text style={styles.openShift}>上班時間：{formatLocalDateTime(openRecord.clockIn)}</Text>}
    {anyOpenRecord && anyOpenRecord.employeeId !== currentEmployeeId && <Text style={styles.notice}>其他員工有未完成打卡，請先結束該班或完成交接班。</Text>}
    <View style={styles.actions}>
      {!openRecord
        ? <Pressable disabled={busy || Boolean(anyOpenRecord)} onPress={() => void clockIn()} style={[styles.primaryButton, (busy || Boolean(anyOpenRecord)) && styles.disabled]}><Text style={styles.primaryText}>{busy ? "處理中…" : "上班打卡"}</Text></Pressable>
        : <Pressable disabled={busy} onPress={() => void clockOut()} style={[styles.secondaryButton, busy && styles.disabled]}><Text style={styles.secondaryText}>{busy ? "處理中…" : "下班打卡並準備 Email"}</Text></Pressable>}
    </View>
    <View style={styles.totalsRow}>
      <View style={styles.totalCard}><Text style={styles.sectionLabel}>今日工作總時</Text><Text style={styles.totalValue}>{durationLabel(totals.dailyMinutes)}</Text></View>
      <View style={styles.totalCard}><Text style={styles.sectionLabel}>本月工作總時</Text><Text style={styles.totalValue}>{durationLabel(totals.monthlyMinutes)}</Text></View>
    </View>
    {!!notice && <Text accessibilityLiveRegion="polite" style={styles.notice}>{notice}</Text>}
    <View style={styles.emailHint}><Text style={styles.emailHintTitle}>工時 Email</Text><Text style={styles.sectionCaption}>沿用「交接班營收」中設定的兩組收件地址。下班後會準備郵件草稿；是否寄出仍由使用者在郵件 App 確認。</Text></View>
    <View style={styles.history}><Text style={styles.historyTitle}>最近打卡紀錄</Text>{recentRecords.length === 0 ? <Text style={styles.sectionCaption}>尚無打卡紀錄。</Text> : recentRecords.map((record) => <View key={record.id} style={styles.historyRow}><View style={{ flex: 1 }}><Text style={styles.historyDate}>{reportDate(record.clockIn)}</Text><Text style={styles.sectionCaption}>上班 {formatLocalDateTime(record.clockIn)}</Text></View><View style={{ alignItems: "flex-end" }}><Text style={styles.historyDate}>{record.clockOut ? "已下班" : "上班中"}</Text><Text style={styles.sectionCaption}>{record.clockOut ? formatLocalDateTime(record.clockOut) : "等待下班打卡"}</Text></View></View>)}</View>
    <View style={styles.addSection}><Text style={styles.historyTitle}>新增員工</Text><View style={styles.inputRow}><TextInput value={name} onChangeText={setName} placeholder="姓名" style={[styles.input, { flex: 1 }]} returnKeyType="next"/><TextInput value={employeeNumber} onChangeText={setEmployeeNumber} placeholder="工號" style={[styles.input, { flex: 1 }]} autoCapitalize="characters" autoCorrect={false}/></View><Pressable disabled={busy} onPress={() => void addEmployee()} style={[styles.addButton, busy && styles.disabled]}><Text style={styles.addButtonText}>＋ 新增員工</Text></Pressable><Text style={styles.sectionCaption}>工號需唯一；員工及打卡資料皆保存在本機 POS 資料庫並納入 JSON 備份。</Text></View>
    <View style={styles.employeeList}><Text style={styles.historyTitle}>員工名冊 · {employees.length} 人</Text>{employees.map((item) => <View key={item.id} style={styles.employeeRow}><Text style={styles.employeeRowName}>{item.name}</Text><Text style={styles.sectionCaption}>工號 {item.employeeNumber}</Text></View>)}</View>
  </View>;
}

const styles = StyleSheet.create({
  container: { gap: 12, paddingVertical: 12 },
  sessionCard: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderColor: "#F4B79A", borderRadius: 12, backgroundColor: C.pale, padding: 12 },
  sectionLabel: { color: C.muted, fontSize: 10, fontWeight: "700" },
  employeeName: { color: C.ink, fontSize: 19, fontWeight: "900", marginTop: 2 },
  employeeNo: { color: C.orangeDark, fontSize: 11, fontWeight: "800", marginTop: 3 },
  statusPill: { borderRadius: 20, paddingHorizontal: 10, paddingVertical: 6, backgroundColor: "white" },
  statusOn: { borderWidth: 1, borderColor: "#C7E2D0" },
  statusOff: { borderWidth: 1, borderColor: C.line },
  statusText: { fontSize: 11, fontWeight: "900" },
  openShift: { color: C.green, fontSize: 12, fontWeight: "700" },
  actions: { flexDirection: "row", gap: 8 },
  primaryButton: { flex: 1, minHeight: 45, backgroundColor: C.orange, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  primaryText: { color: "white", fontSize: 14, fontWeight: "900" },
  secondaryButton: { flex: 1, minHeight: 45, backgroundColor: "#3B8D65", borderRadius: 10, alignItems: "center", justifyContent: "center" },
  secondaryText: { color: "white", fontSize: 13, fontWeight: "900" },
  disabled: { opacity: 0.55 },
  totalsRow: { flexDirection: "row", gap: 8 },
  totalCard: { flex: 1, backgroundColor: C.paper, borderWidth: 1, borderColor: C.line, borderRadius: 11, padding: 11 },
  totalValue: { color: C.orangeDark, fontSize: 18, fontWeight: "900", marginTop: 5 },
  notice: { color: C.orangeDark, fontSize: 11, lineHeight: 16, fontWeight: "700", backgroundColor: C.pale, borderRadius: 8, padding: 9 },
  emailHint: { backgroundColor: "#F4F1EB", borderRadius: 9, padding: 10, gap: 4 },
  emailHintTitle: { color: C.ink, fontSize: 11, fontWeight: "900" },
  sectionCaption: { color: C.muted, fontSize: 10, lineHeight: 15 },
  history: { backgroundColor: C.paper, borderWidth: 1, borderColor: C.line, borderRadius: 11, padding: 11, gap: 9 },
  historyTitle: { color: C.ink, fontSize: 12, fontWeight: "900" },
  historyRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", borderTopWidth: 1, borderColor: C.line, paddingTop: 8, gap: 8 },
  historyDate: { color: C.ink, fontSize: 11, fontWeight: "800" },
  addSection: { backgroundColor: C.paper, borderWidth: 1, borderColor: C.line, borderRadius: 11, padding: 11, gap: 8 },
  inputRow: { flexDirection: "row", gap: 8 },
  input: { minHeight: 42, borderWidth: 1, borderColor: C.line, borderRadius: 8, paddingHorizontal: 9, backgroundColor: "white", color: C.ink, fontSize: 12 },
  addButton: { minHeight: 39, borderRadius: 8, backgroundColor: C.pale, borderWidth: 1, borderColor: "#F4B79A", alignItems: "center", justifyContent: "center" },
  addButtonText: { color: C.orangeDark, fontSize: 12, fontWeight: "900" },
  employeeList: { backgroundColor: C.paper, borderWidth: 1, borderColor: C.line, borderRadius: 11, padding: 11, gap: 8 },
  employeeRow: { borderTopWidth: 1, borderColor: C.line, paddingTop: 7 },
  employeeRowName: { color: C.ink, fontSize: 11, fontWeight: "800" },
});
