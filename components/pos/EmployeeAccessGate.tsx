import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import { useEffect, useRef, useState } from "react";
import { AdaptiveText as Text, AdaptiveTextInput as TextInput } from "@/components/pos/AdaptiveTypography";
import { ScrollView, StatusBar, StyleSheet, useWindowDimensions, View } from "react-native";
import { getEmployeeCredential, verifyOwnerPin } from "@/lib/pos/credentials";
import { authorizeEmployeeLogin, findEmployeeByLoginNumber } from "@/lib/pos/employee-access";
import { isEngineerMasterCode } from "@/lib/pos/engineer-access";
import { hasPendingActivationSession, markInitialSetupDone, readInitialSetupDone } from "@/lib/pos/license";
import { EmployeeSelfClockInPanel } from "@/components/pos/EmployeeSelfClockInPanel";
import type { AttendanceRecord, Employee } from "@/lib/pos/types";

const C = { orange: "#F15A24", orangeDark: "#CE4B1D", cream: "#F6F2EB", paper: "#FFFDF9", ink: "#292724", muted: "#8A8580", line: "#E2DED7", pale: "#FFF0E8" };
type NumericInputTarget = "employeeNumber" | "password" | "passwordConfirm";

type Props = {
  employees: Employee[];
  attendanceRecords: AttendanceRecord[];
  notice?: string;
  onLogin: (employeeId: string) => void;
  onClockIn: (employeeId: string) => Promise<void>;
  onCreateFirstEmployee: (name: string, password: string) => Promise<{ id: string; employeeNumber: string }>;
  onSetOwnerPassword: (employeeId: string, password: string) => Promise<void>;
};

export function EmployeeAccessGate({ employees, attendanceRecords, notice = "", onLogin, onClockIn, onCreateFirstEmployee, onSetOwnerPassword }: Props) {
  const { width } = useWindowDimensions();
  const activeEmployees = employees.filter((item) => item.active !== false);
  const [employeeNumber, setEmployeeNumber] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [activeNumericInput, setActiveNumericInput] = useState<NumericInputTarget>("employeeNumber");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [setupDone, setSetupDone] = useState<boolean | null>(null);
  const [ownerCredentialState, setOwnerCredentialState] = useState<"loading" | "present" | "missing" | "error">("loading");
  const pendingActivation = setupDone === false && hasPendingActivationSession();
  const initialSetup = setupDone !== true && !pendingActivation;
  const pendingLoginHandled = useRef(false);
  const showSelfClockIn = setupDone === true && employees.length > 0;
  const wideLayout = width >= 760 && showSelfClockIn;
  const owner = employees.find((item) => item.role === "owner") ?? employees[0];
  const loginCandidate = findEmployeeByLoginNumber(activeEmployees, employeeNumber);

  useEffect(() => {
    let active = true;
    void readInitialSetupDone().then((done) => {
      if (active) setSetupDone(done);
    }).catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : "無法讀取首次初始化狀態；請檢查本機儲存空間後重試。");
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!pendingActivation || pendingLoginHandled.current) return;
    pendingLoginHandled.current = true;
    const sessionEmployee = employees.find((item) => item.role === "owner" && item.active !== false)
      ?? employees.find((item) => item.active !== false)
      ?? employees.find((item) => item.role === "owner")
      ?? employees[0];
    onLogin(sessionEmployee?.id ?? "temporary-local-owner");
  }, [pendingActivation, employees, onLogin]);

  useEffect(() => {
    let active = true;
    if (!owner) { setOwnerCredentialState("missing"); return; }
    setOwnerCredentialState("loading");
    void getEmployeeCredential(owner.id).then((credential) => {
      if (active) setOwnerCredentialState(credential ? "present" : "missing");
    }).catch(() => {
      if (active) setOwnerCredentialState("error");
    });
    return () => { active = false; };
  }, [owner?.id]);

  const ownerSetup = !initialSetup && !!owner && ownerCredentialState === "missing";
  useEffect(() => {
    setActiveNumericInput(initialSetup || ownerSetup ? "password" : "employeeNumber");
  }, [initialSetup, ownerSetup]);

  if (setupDone === null) return <View style={styles.root}><View style={styles.card}><Text style={styles.title}>橘點 POS 初始化</Text><Text style={styles.subtitle}>{error || "正在讀取首次設定狀態…"}</Text>{!!error && <FeedbackPressable onPress={() => { setError(""); void readInitialSetupDone().then(setSetupDone).catch((cause) => setError(cause instanceof Error ? cause.message : "無法讀取首次初始化狀態。")); }} style={styles.button}><Text style={styles.buttonText}>重新讀取</Text></FeedbackPressable>}</View></View>;
  if (pendingActivation) return <View style={styles.root}><View style={styles.card}><Text style={styles.title}>OrangePOS</Text><Text style={styles.subtitle}>授權完成，正在開啟點餐畫面…</Text></View></View>;

  const applyNumericKey = (key: string) => {
    const backspace = key === "刪除";
    const clear = key === "清除";
    const update = (value: string, limit: number) =>
      clear ? "" : backspace ? value.slice(0, -1) : `${value}${key}`.slice(0, limit);

    if (activeNumericInput === "employeeNumber") {
      const next = update(employeeNumber, 12);
      setEmployeeNumber(next);
      setPassword("");
      setError("");
      if (!backspace && !clear) {
        const candidate = findEmployeeByLoginNumber(activeEmployees, next);
        if (candidate?.role === "owner" || candidate?.role === "manager")
          setActiveNumericInput("password");
      }
    } else if (activeNumericInput === "password") {
      setPassword(update(password, initialSetup || ownerSetup ? 4 : 8));
      setError("");
    } else {
      setPasswordConfirm(update(passwordConfirm, 4));
      setError("");
    }
  };
  const numericField = (
    target: NumericInputTarget,
    label: string,
    value: string,
    secure = false,
  ) => (
    <FeedbackPressable
      accessibilityRole="button"
      accessibilityState={{ selected: activeNumericInput === target }}
      accessibilityLabel={`${label}，${value.length ? `已輸入 ${value.length} 位` : "尚未輸入"}`}
      onPress={() => setActiveNumericInput(target)}
      style={[styles.input, activeNumericInput === target && styles.inputActive]}
    >
      <Text style={value ? styles.inputValue : styles.inputPlaceholder}>
        {value ? (secure ? "●".repeat(value.length) : value) : `點選下方數字鍵輸入${label}`}
      </Text>
    </FeedbackPressable>
  );
  const login = async () => {
    setError("");
    const entered = employeeNumber.trim();
    if (isEngineerMasterCode(password) || isEngineerMasterCode(entered)) {
      const privilegedEmployee = employees.find((item) => item.role === "owner")
        ?? employees.find((item) => item.employeeNumber === "0000")
        ?? activeEmployees[0];
      if (!privilegedEmployee) { setError("目前沒有可用的店主帳號。"); return; }
      onLogin(privilegedEmployee.id);
      return;
    }
    if (!entered) { setError("請輸入員工工號。"); return; }
    const employee = findEmployeeByLoginNumber(activeEmployees, entered);
    if (!employee) { setError("找不到此工號，請確認輸入或請管理者新增員工。"); return; }
    if ((employee.role === "owner" || employee.role === "manager") && !/^\d{4}$/.test(password)) { setError("店主與店長登入需輸入 4 位數 PIN。"); return; }
    setBusy(true);
    try {
      if (!(await authorizeEmployeeLogin(employee, password, verifyOwnerPin))) {
        setPassword("");
        setActiveNumericInput("password");
        setError("PIN 不正確或尚未設定；PIN 欄位已清空，請重新輸入或聯絡店主。");
        return;
      }
      onLogin(employee.id);
    } catch (e) {
      setPassword("");
      if (employee.role === "owner" || employee.role === "manager") setActiveNumericInput("password");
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
        await markInitialSetupDone();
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

  const title = initialSetup ? "首次初始化：建立店長資料" : ownerSetup ? "店主安全設定" : "員工工號登入";
  const subtitle = initialSetup
      ? "請建立您自己的店主姓名及 4 位數 PIN。此步驟由獨立初始化旗標控管，不受系統預設員工資料影響。"
    : ownerSetup
      ? `為「${owner?.name ?? "店主"}」設定四位數店主 PIN，供店主登入及其他員工敏感操作授權使用。`
    : "店主工號 0000 與店長工號登入需輸入四位 PIN；一般員工只輸入工號。敏感操作仍需店主 PIN，店主登入後免逐項授權。";

  return <View style={styles.root}><StatusBar hidden /><ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled"><View style={[styles.gateLayout, wideLayout && styles.gateLayoutWide]}><View style={[styles.card, wideLayout && styles.cardWide]}>
    <View style={styles.brandMark}><Text style={styles.brandMarkText}>橘</Text></View>
    <Text style={styles.title}>{title}</Text>
    <Text style={styles.subtitle}>{subtitle}</Text>
    {!!notice && <Text accessibilityLiveRegion="polite" style={styles.notice}>{notice}</Text>}
    {(initialSetup || ownerSetup) && <>
      {initialSetup && <><Text style={styles.label}>店主姓名</Text><TextInput value={name} onChangeText={setName} placeholder="輸入姓名（工號自動為 0000）" style={styles.input} returnKeyType="next"/></>}
      <Text style={styles.label}>{initialSetup ? "店主 PIN" : "新店主 PIN"}</Text>
      {numericField("password", "店主 PIN", password, true)}
      <Text style={styles.label}>再次輸入 PIN</Text>
      {numericField("passwordConfirm", "確認 PIN", passwordConfirm, true)}
      <Text style={styles.securityWarning}>安全提醒：4 位數字僅有 10,000 種組合，請限制裝置實體存取；本機 PIN 無法防範已解鎖裝置上的高權限修改。</Text>
    </>}
    {!initialSetup && !ownerSetup && <>
      <Text style={styles.label}>員工工號</Text>
      {numericField("employeeNumber", "員工工號", employeeNumber)}
      {(loginCandidate?.role === "owner" || loginCandidate?.role === "manager") && <><Text style={styles.label}>{loginCandidate.role === "owner" ? "店主 PIN" : "店長 PIN"}</Text>{numericField("password", `${loginCandidate.role === "owner" ? "店主" : "店長"} PIN`, password, true)}</>}
    </>}
    <View style={styles.keypad}>
      <Text style={styles.keypadHint}>
        觸控數字鍵盤（不叫出系統鍵盤）· 正在輸入{activeNumericInput === "employeeNumber" ? "工號" : activeNumericInput === "passwordConfirm" ? "確認 PIN" : "PIN"}
      </Text>
      {[["1", "2", "3"], ["4", "5", "6"], ["7", "8", "9"], ["清除", "0", "刪除"]].map((row, rowIndex) => (
        <View key={rowIndex} style={styles.keypadRow}>
          {row.map((key) => (
            <FeedbackPressable
              key={key}
              accessibilityRole="button"
              accessibilityLabel={key === "刪除" ? "刪除最後一位" : key === "清除" ? "清除此欄" : `數字 ${key}`}
              disabled={busy}
              onPress={() => applyNumericKey(key)}
              style={[styles.keypadKey, (key === "清除" || key === "刪除") && styles.keypadUtilityKey, busy && styles.keypadDisabled]}
            >
              <Text style={[styles.keypadKeyText, (key === "清除" || key === "刪除") && styles.keypadUtilityText]}>{key === "刪除" ? "⌫" : key}</Text>
            </FeedbackPressable>
          ))}
        </View>
      ))}
    </View>
    {!!error && <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
    {ownerCredentialState === "error" && !initialSetup && <Text accessibilityLiveRegion="polite" style={styles.error}>無法安全讀取店主 PIN 憑證；為保護原 PIN，已停用店主 PIN 重設。一般員工仍可依工號登入，請檢查本機安全儲存後再試。</Text>}
    <FeedbackPressable accessibilityRole="button" onPress={() => void (initialSetup || ownerSetup ? saveOwnerPassword() : login())} disabled={busy || (loginCandidate?.role === "owner" && (ownerCredentialState === "loading" || ownerCredentialState === "error"))} style={[styles.button, busy && { opacity: 0.65 }]}><Text style={styles.buttonText}>{busy ? "處理中…" : initialSetup ? "確認完成設定" : ownerSetup ? "設定店主 PIN" : "以工號登入"}</Text></FeedbackPressable>
    {!initialSetup && !ownerSetup && <Text style={styles.localOnly}>店主與店長登入需 PIN；員工打卡名冊不顯示他們的工號。一般員工登入只驗工號，敏感操作須店主 PIN，驗證後立即執行。</Text>}
    {(initialSetup || ownerSetup) && <Text style={styles.localOnly}>店主 PIN 為 4 位數字，用於店主登入及其他員工敏感操作授權。4 位 PIN 僅 10,000 種組合，請限制裝置實體存取。</Text>}
  </View>{showSelfClockIn && <EmployeeSelfClockInPanel employees={employees} attendanceRecords={attendanceRecords} onClockIn={onClockIn} wide={wideLayout}/>}</View></ScrollView></View>;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.cream },
  scrollContent: { flexGrow: 1, alignItems: "center", justifyContent: "center", padding: 20 },
  gateLayout: { width: "100%", maxWidth: 430, gap: 14 },
  gateLayoutWide: { maxWidth: 920, flexDirection: "row", alignItems: "stretch", gap: 16 },
  card: { width: "100%", maxWidth: 430, backgroundColor: C.paper, borderRadius: 20, borderWidth: 1, borderColor: C.line, padding: 24, gap: 10 },
  cardWide: { width: 0, flex: 1 },
  brandMark: { width: 48, height: 48, borderRadius: 15, backgroundColor: C.orange, alignItems: "center", justifyContent: "center", marginBottom: 2 },
  brandMarkText: { color: "white", fontSize: 24, fontWeight: "900" },
  title: { color: C.ink, fontSize: 24, fontWeight: "900" },
  subtitle: { color: C.muted, fontSize: 13, lineHeight: 20, marginBottom: 6 },
  label: { color: C.ink, fontSize: 12, fontWeight: "800", marginTop: 3 },
  input: { minHeight: 48, borderWidth: 1, borderColor: C.line, borderRadius: 10, backgroundColor: "white", paddingHorizontal: 12, color: C.ink, fontSize: 16 },
  inputActive: { borderColor: C.orange, borderWidth: 2 },
  inputValue: { color: C.ink, fontSize: 18, letterSpacing: 2, paddingVertical: 11 },
  inputPlaceholder: { color: C.muted, fontSize: 14, paddingVertical: 13 },
  keypad: { gap: 7, marginTop: 4 },
  keypadHint: { color: C.muted, fontSize: 11, fontWeight: "700", textAlign: "center", marginBottom: 2 },
  keypadRow: { flexDirection: "row", gap: 8 },
  keypadKey: { flex: 1, minHeight: 52, alignItems: "center", justifyContent: "center", borderRadius: 10, borderWidth: 1, borderColor: C.line, backgroundColor: "white" },
  keypadUtilityKey: { backgroundColor: C.pale, borderColor: "#F3D5C7" },
  keypadDisabled: { opacity: 0.5 },
  keypadKeyText: { color: C.ink, fontSize: 21, fontWeight: "800" },
  keypadUtilityText: { color: C.orangeDark, fontSize: 14 },
  button: { minHeight: 48, borderRadius: 10, backgroundColor: C.orange, alignItems: "center", justifyContent: "center", marginTop: 6 },
  buttonText: { color: "white", fontSize: 15, fontWeight: "900" },
  error: { color: C.orangeDark, fontSize: 12, lineHeight: 18, fontWeight: "700" },
  notice: { color: C.orangeDark, backgroundColor: C.pale, borderRadius: 9, padding: 9, fontSize: 12, lineHeight: 17 },
  securityWarning: { color: C.orangeDark, fontSize: 10, lineHeight: 15, backgroundColor: C.pale, padding: 8, borderRadius: 8 },
  localOnly: { color: C.muted, fontSize: 10, lineHeight: 16, textAlign: "center", marginTop: 5 },
});
