import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import { useRef, useState } from "react";
import { AdaptiveText as Text } from "@/components/pos/AdaptiveTypography";
import { StyleSheet, View } from "react-native";
import { findOpenAttendanceRecord, formatLocalDateTime, validateAttendanceIdentity } from "@/lib/pos/attendance";
import { getAttendanceRoster } from "@/lib/pos/employee-access";
import type { AttendanceRecord, Employee } from "@/lib/pos/types";

const C = { orange: "#F15A24", orangeDark: "#CE4B1D", paper: "#FFFDF9", ink: "#292724", muted: "#8A8580", line: "#E2DED7", pale: "#FFF0E8", green: "#3B8D65" };

type Props = {
  employees: Employee[];
  attendanceRecords: AttendanceRecord[];
  onClockIn: (employeeId: string) => Promise<void>;
  wide?: boolean;
};

/** A login-independent employee check-in card; it never grants access to the POS. */
export function EmployeeSelfClockInPanel({ employees, attendanceRecords, onClockIn, wide = false }: Props) {
  const [selectedEmployeeId, setSelectedEmployeeId] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const clockInInFlight = useRef(false);
  const attendanceEmployees = getAttendanceRoster(employees);
  const selectedEmployee = attendanceEmployees.find((employee) => employee.id === selectedEmployeeId);
  const identityError = validateAttendanceIdentity(attendanceEmployees, selectedEmployeeId);
  const openRecord = selectedEmployee ? findOpenAttendanceRecord(attendanceRecords, selectedEmployee.id) : undefined;

  const clockIn = async () => {
    if (identityError) { setNotice(identityError); return; }
    if (!selectedEmployee || openRecord || busy || clockInInFlight.current) return;
    clockInInFlight.current = true;
    setBusy(true);
    setNotice("");
    try {
      await onClockIn(selectedEmployee.id);
      setNotice(`${selectedEmployee.name} 上班打卡完成，時間已保存於本機。`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "上班打卡失敗，請稍後再試。");
    } finally {
      clockInInFlight.current = false;
      setBusy(false);
    }
  };

  return <View style={[styles.container, wide && styles.containerWide]}>
    <View style={styles.header}>
      <View style={styles.icon}><Text style={styles.iconText}>✓</Text></View>
      <View style={{ flex: 1 }}>
        <Text style={styles.title}>員工打卡</Text>
        <Text style={styles.subtitle}>到店後先選擇姓名，即可自行上班打卡</Text>
      </View>
    </View>

    {attendanceEmployees.length === 0 ? <Text style={styles.empty}>目前沒有可供打卡的有效員工。</Text> : <>
      <Text style={styles.label}>選擇員工姓名</Text>
      <View style={styles.employeeChoices}>{attendanceEmployees.map((employee) => {
        const selected = employee.id === selectedEmployeeId;
        const employeeOpenRecord = findOpenAttendanceRecord(attendanceRecords, employee.id);
        return <FeedbackPressable
          key={employee.id}
          accessibilityRole="button"
          accessibilityState={{ selected }}
          onPress={() => { setSelectedEmployeeId(employee.id); setNotice(""); }}
          style={[styles.employeeChoice, selected && styles.employeeChoiceActive]}
        >
          <Text style={[styles.employeeName, selected && styles.employeeNameActive]}>{employee.name}</Text>
          {employeeOpenRecord ? <Text style={styles.alreadyClocked}>上班中</Text> : null}
        </FeedbackPressable>;
      })}</View>

      {selectedEmployee ? <View style={[styles.statusBox, openRecord && styles.statusBoxOpen]}>
        <Text style={styles.statusLabel}>{selectedEmployee.name} 的狀態</Text>
        <Text style={[styles.statusValue, openRecord && styles.statusValueOpen]}>{openRecord ? "已完成上班打卡" : "尚未打卡"}</Text>
        {openRecord ? <Text style={styles.statusTime}>上班時間：{formatLocalDateTime(openRecord.clockIn)}</Text> : null}
      </View> : <Text style={styles.hint}>請點選上方姓名，再按「上班打卡」。</Text>}

      <FeedbackPressable
        accessibilityRole="button"
        disabled={busy || !selectedEmployee || Boolean(identityError) || Boolean(openRecord)}
        onPress={() => void clockIn()}
        style={[styles.clockInButton, (busy || !selectedEmployee || Boolean(identityError) || Boolean(openRecord)) && styles.disabled]}
      >
        <Text style={styles.clockInButtonText}>{busy ? "正在保存…" : openRecord ? "已打卡" : "上班打卡"}</Text>
      </FeedbackPressable>
      {!!notice && <Text accessibilityLiveRegion="polite" style={[styles.notice, notice.includes("失敗") || notice.includes("請先") ? styles.noticeError : null]}>{notice}</Text>}
    </>}

    <Text style={styles.footnote}>打卡會保存至本機考勤紀錄，不會登入或開啟 POS；已上班的員工不可重複打卡。</Text>
  </View>;
}

const styles = StyleSheet.create({
  container: { width: "100%", maxWidth: 430, backgroundColor: C.paper, borderWidth: 1, borderColor: C.line, borderRadius: 20, padding: 20, gap: 13 },
  containerWide: { width: 0, flex: 1, maxWidth: 430 },
  header: { flexDirection: "row", alignItems: "center", gap: 11, marginBottom: 2 },
  icon: { width: 42, height: 42, borderRadius: 14, backgroundColor: C.pale, borderWidth: 1, borderColor: "#F4B79A", alignItems: "center", justifyContent: "center" },
  iconText: { color: C.orangeDark, fontSize: 23, fontWeight: "900" },
  title: { color: C.ink, fontSize: 21, fontWeight: "900" },
  subtitle: { color: C.muted, fontSize: 12, lineHeight: 17, marginTop: 2 },
  label: { color: C.ink, fontSize: 12, fontWeight: "800" },
  employeeChoices: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  employeeChoice: { minWidth: "30%", minHeight: 44, flexGrow: 1, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: C.line, borderRadius: 10, backgroundColor: "white", paddingHorizontal: 10, paddingVertical: 7 },
  employeeChoiceActive: { borderColor: C.orange, borderWidth: 2, backgroundColor: C.pale },
  employeeName: { color: C.ink, fontSize: 13, fontWeight: "800", textAlign: "center" },
  employeeNameActive: { color: C.orangeDark, fontWeight: "900" },
  alreadyClocked: { color: C.green, fontSize: 10, fontWeight: "800", marginTop: 2 },
  hint: { color: C.muted, fontSize: 11, lineHeight: 17, paddingVertical: 4 },
  statusBox: { backgroundColor: "#F8F6F1", borderRadius: 10, padding: 11, gap: 3 },
  statusBoxOpen: { backgroundColor: "#EDF7F0", borderWidth: 1, borderColor: "#C7E2D0" },
  statusLabel: { color: C.muted, fontSize: 10, fontWeight: "700" },
  statusValue: { color: C.orangeDark, fontSize: 15, fontWeight: "900" },
  statusValueOpen: { color: C.green },
  statusTime: { color: C.green, fontSize: 11, fontWeight: "700", marginTop: 2 },
  clockInButton: { minHeight: 50, borderRadius: 11, backgroundColor: C.orange, alignItems: "center", justifyContent: "center", paddingHorizontal: 14 },
  clockInButtonText: { color: "white", fontSize: 15, fontWeight: "900" },
  disabled: { opacity: 0.48 },
  notice: { color: C.green, backgroundColor: "#EDF7F0", borderRadius: 8, padding: 9, fontSize: 11, lineHeight: 16, fontWeight: "700" },
  noticeError: { color: C.orangeDark, backgroundColor: C.pale },
  footnote: { color: C.muted, fontSize: 10, lineHeight: 15, textAlign: "center" },
  empty: { color: C.muted, fontSize: 12, lineHeight: 18, backgroundColor: "#F8F6F1", borderRadius: 9, padding: 12 },
});
