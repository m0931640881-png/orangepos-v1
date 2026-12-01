import { useEffect, useState } from "react";
import { Pressable, StatusBar, StyleSheet, Text, TextInput, View } from "react-native";
import { findOpenAttendanceRecord } from "@/lib/pos/attendance";
import { getEmployeeCredential, verifyOwnerPin } from "@/lib/pos/credentials";
import { authorizeEmployeeLogin, findEmployeeByLoginNumber } from "@/lib/pos/employee-access";
import type { AttendanceRecord, Employee } from "@/lib/pos/types";

const C = { orange: "#F15A24", orangeDark: "#CE4B1D", cream: "#F6F2EB", paper: "#FFFDF9", ink: "#292724", muted: "#8A8580", line: "#E2DED7", pale: "#FFF0E8" };

type Props = {
  employees: Employee[];
  attendanceRecords: AttendanceRecord[];
  notice?: string;
  onLogin: (employeeId: string) => void;
  onCreateFirstEmployee: (name: string, password: string) => Promise<{ id: string; employeeNumber: string }>;
  onSetOwnerPassword: (employeeId: string, password: string) => Promise<void>;
};

export function EmployeeAccessGate({ employees, attendanceRecords, notice = "", onLogin, onCreateFirstEmployee, onSetOwnerPassword }: Props) {
  const activeEmployees = employees.filter((item) => item.active !== false);
  const [employeeNumber, setEmployeeNumber] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [ownerCredentialReady, setOwnerCredentialReady] = useState<boolean | null>(null);
  const initialSetup = employees.length === 0;
  const owner = employees.find((item) => item.role === "owner") ?? employees[0];
  const loginCandidate = findEmployeeByLoginNumber(activeEmployees, employeeNumber);

  useEffect(() => {
    let active = true;
    if (!owner) { setOwnerCredentialReady(null); return; }
    setOwnerCredentialReady(null);
    void getEmployeeCredential(owner.id).then((credential) => {
      if (active) setOwnerCredentialReady(Boolean(credential));
    }).catch(() => {
      if (active) setOwnerCredentialReady(false);
    });
    return () => { active = false; };
  }, [owner?.id]);

  const ownerSetup = !initialSetup && !!owner && ownerCredentialReady === false;
  const login = async () => {
    setError("");
    const entered = employeeNumber.trim();
    if (!entered) { setError("請輸入員工工號。"); return; }
    const employee = findEmployeeByLoginNumber(activeEmployees, entered);
    if (!employee) { setError("找不到此工號，請確認輸入或請管理者新增員工。"); return; }
    if ((employee.role === "owner" || employee.role === "manager") && !/^\d{4}$/.test(password)) { setError("店主與店長登入需輸入 4 位數 PIN。"); return; }
    setBusy(true);
    try {
      if (!(await authorizeEmployeeLogin(employee, password, verifyOwnerPin))) {
        setError("PIN 不正確或尚未設定；請聯絡店主。登入未完成。");
        return;
      }
      const openRecord = findOpenAttendanceRecord(attendanceRecords);
      if (openRecord && openRecord.employeeId !== employee.id) {
        const activeEmployee = employees.find((item) => item.id === openRecord.employeeId);
        setError(`目前有未下班打卡的員工${activeEmployee ? `「${activeEmployee.name}」` : ""}。請先由該員工登入並完成下班，或先完成交接班。`);
        return;
      }
      onLogin(employee.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "驗證失敗，請稍後再試。");
    } finally {
      setBusy(false);
    }
  };

  const saveOwnerPassword = async () => {
    setError("");
    if (!initialSetup && !owner) { setError("找不到可設定為店主的員工。"); return; }
    if (!/^\d{4}$/.test(password)) { setError("店主密碼必須是 4 位數字。"); return; }
    if (password !== passwordConfirm) { setError("兩次輸入的密碼不一致。"); return; }
    if (initialSetup && !name.trim()) { setError("請輸入店主姓名。"); return; }
    if (initialSetup && name.trim() === "0000") { setError("請輸入店主姓名；工號 0000 會由系統自動設定，不需填在姓名欄。"); return; }
    setBusy(true);
    try {
      if (initialSetup) {
        const created = await onCreateFirstEmployee(name.trim(), password);
        onLogin(created.id);
      } else if (owner) {
        await onSetOwnerPassword(owner.id, password);
        onLogin(owner.id);
      } else {
        throw new Error("找不到可設定為店主的員工。");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "店主設定失敗。");
    } finally {
      setBusy(false);
    }
  };

  const title = initialSetup ? "建立第一位員工／店主" : ownerSetup ? "店主安全設定" : "員工工號登入";
  const subtitle = initialSetup
      ? "店主姓名請填真實姓名；系統會自動配置工號 0000 並設為最高權限。設定四位數 PIN，供店主登入及員工敏感操作授權使用。"
    : ownerSetup
      ? `為「${owner?.name ?? "店主"}」設定四位數店主 PIN，供店主登入及其他員工敏感操作授權使用。`
    : "店主工號 0000 與店長工號登入需輸入四位 PIN；一般員工只輸入工號。敏感操作仍需店主 PIN，店主登入後免逐項授權。";

  return <View style={styles.root}><StatusBar hidden /><View style={styles.card}>
    <View style={styles.brandMark}><Text style={styles.brandMarkText}>橘</Text></View>
    <Text style={styles.title}>{title}</Text>
    <Text style={styles.subtitle}>{subtitle}</Text>
    {!!notice && <Text accessibilityLiveRegion="polite" style={styles.notice}>{notice}</Text>}
    {(initialSetup || ownerSetup) && <>
      {initialSetup && <><Text style={styles.label}>店主姓名</Text><TextInput value={name} onChangeText={setName} placeholder="輸入姓名（工號自動為 0000）" style={styles.input} returnKeyType="next"/></>}
      <Text style={styles.label}>{initialSetup ? "店主 PIN" : "新店主 PIN"}</Text>
      <TextInput value={password} onChangeText={(value) => setPassword(value.replace(/\D/g, "").slice(0, 4))} placeholder="4 位數字" keyboardType="number-pad" maxLength={4} style={styles.input} secureTextEntry autoCapitalize="none" autoCorrect={false}/>
      <Text style={styles.label}>再次輸入 PIN</Text>
      <TextInput value={passwordConfirm} onChangeText={(value) => setPasswordConfirm(value.replace(/\D/g, "").slice(0, 4))} placeholder="再次輸入 4 位數字" keyboardType="number-pad" maxLength={4} style={styles.input} secureTextEntry autoCapitalize="none" autoCorrect={false} onSubmitEditing={() => void saveOwnerPassword()} returnKeyType="done"/>
      <Text style={styles.securityWarning}>安全提醒：4 位數字僅有 10,000 種組合，請限制裝置實體存取；本機 PIN 無法防範已解鎖裝置上的高權限修改。</Text>
    </>}
    {!initialSetup && !ownerSetup && <>
      <Text style={styles.label}>員工工號</Text>
      <TextInput value={employeeNumber} onChangeText={(value) => { setEmployeeNumber(value); setPassword(""); setError(""); }} placeholder="輸入員工工號" style={styles.input} autoCapitalize="characters" autoCorrect={false}/>
      {(loginCandidate?.role === "owner" || loginCandidate?.role === "manager") && <><Text style={styles.label}>{loginCandidate.role === "owner" ? "店主 PIN" : "店長 PIN"}</Text><TextInput value={password} onChangeText={(value) => setPassword(value.replace(/\D/g, "").slice(0, 4))} placeholder="4 位數字" keyboardType="number-pad" maxLength={4} style={styles.input} secureTextEntry autoCapitalize="none" autoCorrect={false} returnKeyType="done" onSubmitEditing={() => void login()}/></>}
    </>}
    {!!error && <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
    <Pressable accessibilityRole="button" onPress={() => void (initialSetup || ownerSetup ? saveOwnerPassword() : login())} disabled={busy || (owner !== undefined && ownerCredentialReady === null && !initialSetup)} style={[styles.button, busy && { opacity: 0.65 }]}><Text style={styles.buttonText}>{busy ? "處理中…" : initialSetup ? "建立店主並進入 POS" : ownerSetup ? "設定店主 PIN" : "以工號登入"}</Text></Pressable>
    {!initialSetup && !ownerSetup && <Text style={styles.localOnly}>店主與店長登入需 PIN；員工打卡名冊不顯示他們的工號。一般員工登入只驗工號，敏感操作須店主 PIN，驗證後立即執行。</Text>}
    {(initialSetup || ownerSetup) && <Text style={styles.localOnly}>店主 PIN 為 4 位數字，用於店主登入及其他員工敏感操作授權。4 位 PIN 僅 10,000 種組合，請限制裝置實體存取。</Text>}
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
  securityWarning: { color: C.orangeDark, fontSize: 10, lineHeight: 15, backgroundColor: C.pale, padding: 8, borderRadius: 8 },
  localOnly: { color: C.muted, fontSize: 10, lineHeight: 16, textAlign: "center", marginTop: 5 },
});
