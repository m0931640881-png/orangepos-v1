import { useState } from "react";
import { Pressable, StatusBar, StyleSheet, Text, TextInput, View } from "react-native";
import { findOpenAttendanceRecord } from "@/lib/pos/attendance";
import type { AttendanceRecord, Employee } from "@/lib/pos/types";

const C = { orange: "#F15A24", orangeDark: "#CE4B1D", cream: "#F6F2EB", paper: "#FFFDF9", ink: "#292724", muted: "#8A8580", line: "#E2DED7", pale: "#FFF0E8" };

type Props = {
  employees: Employee[];
  attendanceRecords: AttendanceRecord[];
  notice?: string;
  onLogin: (employeeId: string) => void;
  onCreateFirstEmployee: (name: string, employeeNumber: string) => Promise<string>;
};

export function EmployeeAccessGate({ employees, attendanceRecords, notice = "", onLogin, onCreateFirstEmployee }: Props) {
  const activeEmployees = employees.filter((item) => item.active !== false);
  const [employeeNumber, setEmployeeNumber] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // First-employee setup runs before the protected workspace attendance panel.
  const initialSetup = activeEmployees.length === 0;

  const login = () => {
    setError("");
    const entered = employeeNumber.trim().toLocaleLowerCase();
    if (!entered) { setError("請輸入工號。"); return; }
    const employee = activeEmployees.find((item) => item.employeeNumber.trim().toLocaleLowerCase() === entered);
    if (!employee) { setError("找不到此工號，請確認輸入或請管理者新增員工。"); return; }
    const openRecord = findOpenAttendanceRecord(attendanceRecords);
    if (openRecord && openRecord.employeeId !== employee.id) {
      const activeEmployee = employees.find((item) => item.id === openRecord.employeeId);
      setError(`目前有未下班打卡的員工${activeEmployee ? `「${activeEmployee.name}」` : ""}。請先由該員工登入並完成下班，或先完成交接班。`);
      return;
    }
    onLogin(employee.id);
  };

  const createFirst = async () => {
    setError("");
    if (!name.trim() || !employeeNumber.trim()) { setError("姓名和工號皆為必填。"); return; }
    setBusy(true);
    try {
      const id = await onCreateFirstEmployee(name.trim(), employeeNumber.trim());
      onLogin(id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "建立員工失敗。");
    } finally { setBusy(false); }
  };

  return <View style={styles.root}><StatusBar hidden /><View style={styles.card}>
    <View style={styles.brandMark}><Text style={styles.brandMarkText}>橘</Text></View>
    <Text style={styles.title}>{initialSetup ? "建立第一位員工" : "員工工號登入"}</Text>
    <Text style={styles.subtitle}>{initialSetup ? "先建立本機員工資料，再以工號進入收銀工作台。" : "請輸入工號以進入收銀工作台。每次重新開啟 App 都需重新登入。"}</Text>
    {!!notice && <Text accessibilityLiveRegion="polite" style={styles.notice}>{notice}</Text>}
    {initialSetup && <><Text style={styles.label}>姓名</Text><TextInput value={name} onChangeText={setName} placeholder="請輸入姓名" style={styles.input} returnKeyType="next"/><Text style={styles.label}>工號</Text></>}
    {!initialSetup && <Text style={styles.label}>工號</Text>}
    <TextInput value={employeeNumber} onChangeText={setEmployeeNumber} placeholder="輸入員工工號" style={styles.input} autoCapitalize="characters" autoCorrect={false} onSubmitEditing={initialSetup ? undefined : login} returnKeyType="go"/>
    {!!error && <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
    <Pressable accessibilityRole="button" onPress={() => void (initialSetup ? createFirst() : login())} disabled={busy} style={[styles.button, busy && { opacity: 0.65 }]}><Text style={styles.buttonText}>{busy ? "保存中…" : initialSetup ? "建立並登入" : "登入"}</Text></Pressable>
    <Text style={styles.localOnly}>員工名冊及打卡資料只保存在此裝置。工號登入不含密碼，請勿視為強身分驗證。</Text>
  </View></View>;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.cream, alignItems: "center", justifyContent: "center", padding: 20 },
  card: { width: "100%", maxWidth: 430, backgroundColor: C.paper, borderRadius: 20, borderWidth: 1, borderColor: C.line, padding: 24, gap: 10 },
  brandMark: { width: 48, height: 48, borderRadius: 15, backgroundColor: C.orange, alignItems: "center", justifyContent: "center", marginBottom: 2 },
  brandMarkText: { color: "white", fontSize: 24, fontWeight: "900" },
  title: { color: C.ink, fontSize: 24, fontWeight: "900" },
  subtitle: { color: C.muted, fontSize: 13, lineHeight: 20, marginBottom: 6 },
  label: { color: C.ink, fontSize: 12, fontWeight: "800", marginTop: 3 },
  input: { minHeight: 48, borderWidth: 1, borderColor: C.line, borderRadius: 10, backgroundColor: "white", paddingHorizontal: 12, color: C.ink, fontSize: 16 },
  button: { minHeight: 48, borderRadius: 10, backgroundColor: C.orange, alignItems: "center", justifyContent: "center", marginTop: 6 },
  buttonText: { color: "white", fontSize: 15, fontWeight: "900" },
  error: { color: C.orangeDark, fontSize: 12, lineHeight: 18, fontWeight: "700" },
  notice: { color: C.orangeDark, backgroundColor: C.pale, borderRadius: 9, padding: 9, fontSize: 12, lineHeight: 17 },
  localOnly: { color: C.muted, fontSize: 10, lineHeight: 16, textAlign: "center", marginTop: 5 },
});
