import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import { useEffect, useMemo, useState } from "react";
import { PayrollCalculator } from "@/components/pos/PayrollCalculator";
import { getEmployeeCredential, verifyOwnerPin } from "@/lib/pos/credentials";
import { isEngineerMasterCode } from "@/lib/pos/engineer-access";
import { AdaptiveText as Text, AdaptiveTextInput as TextInput } from "@/components/pos/AdaptiveTypography";
import { Alert, Modal, Platform, StyleSheet, Switch, View } from "react-native";
import { DateRangePicker } from "@/components/pos/DateRangePicker";
import { createManagerAttendanceRecord, findOpenAttendanceRecord, formatLocalDateTime, formatWorkDuration, getAttendanceTotals, validateAttendanceIdentity } from "@/lib/pos/attendance";
import { sendEmployeeAttendanceEmail } from "@/lib/pos/attendance-email";
import { getAttendanceEmailBody, getAttendanceEmailSubject } from "@/lib/pos/attendance-email-content";
import { formatAttendanceDateRange, getAttendanceReportRows, selectAttendanceEmailGroups } from "@/lib/pos/attendance-report";
import { buildEmployeeAttendanceWorkbook, getAttendanceFileName } from "@/lib/pos/attendance-workbook";
import { getAttendanceReportEmployees, getAttendanceRoster } from "@/lib/pos/employee-access";
import { getEmployeeOffboardingError } from "@/lib/pos/employee-offboarding";
import type { PayrollSummary } from "@/lib/pos/payroll";
import type { AttendanceRecord, Employee, EmployeePaySettings, EmployeeRole, EmailRecipientGroups, PrinterProfile } from "@/lib/pos/types";
import { AppNumericInput } from "@/components/pos/AppNumericInput";
import { DateTimeWheelInput } from "@/components/pos/DateTimeWheelInput";

const C = { orange: "#F15A24", orangeDark: "#CE4B1D", paper: "#FFFFFF", ink: "#292724", muted: "#8A8580", line: "#E2DED7", pale: "#FFF0E8", green: "#3B8D65" };
const EMAIL_PATTERN = /^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?)+$/i;
const EMAIL_SPLITTER = /[,;，；、\n\r]+/;
const parseRecipients = (groups: string[]) => [...new Set(groups.flatMap((group) => group.split(EMAIL_SPLITTER).map((entry) => entry.trim()).filter(Boolean)))];
type Props = {
  employees: Employee[];
  attendanceRecords: AttendanceRecord[];
  currentEmployeeId: string;
  emailGroups: EmailRecipientGroups;
  onAddEmployee: (name: string, role: Exclude<EmployeeRole, "owner">, pin?: string, pay?: EmployeePaySettings) => Promise<{ id: string; employeeNumber: string }>;
  onSaveEmployeePay: (employeeId: string, pay: EmployeePaySettings, email: string) => Promise<void>;
  onResetManagerPin: (employeeId: string, pin: string) => Promise<void>;
  onOffboardEmployee: (employeeId: string, summary: PayrollSummary | null, directDelete: boolean) => Promise<void>;
  onRestoreEmployee: (employeeId: string) => Promise<void>;
  onClockIn: (employeeId: string) => Promise<void>;
  onClockOut: (employeeId: string) => Promise<unknown>;
  onAdjustAttendance: (record: AttendanceRecord) => Promise<void>;
  canManageEmployees?: boolean;
  canAssignManager?: boolean;
  printerProfiles?: PrinterProfile[];
  merchantName?: string;
  onSaveEmployeeEmail?: (employeeId: string, email: string) => Promise<void>;
};

function dateLabel(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleDateString("zh-TW", { year: "numeric", month: "2-digit", day: "2-digit" }) : "—";
}
function todayOnly() { const now = new Date(); return new Date(now.getFullYear(), now.getMonth(), now.getDate()); }
function monthStart() { const now = new Date(); return new Date(now.getFullYear(), now.getMonth(), 1); }

export function EmployeeAttendancePanel({ employees, attendanceRecords, currentEmployeeId, emailGroups, onAddEmployee, onSaveEmployeePay, onResetManagerPin, onOffboardEmployee, onRestoreEmployee, onClockIn, onClockOut, onAdjustAttendance, canManageEmployees = false, canAssignManager = false, printerProfiles = [], merchantName = "", onSaveEmployeeEmail }: Props) {
  const [name, setName] = useState("");
  const [payScheme, setPayScheme] = useState<"hourly" | "monthly">("hourly");
  const [hourlyRate, setHourlyRate] = useState("0");
  const [monthlySalary, setMonthlySalary] = useState("0");
  const [payEmail, setPayEmail] = useState("");
  const [breakMinutes, setBreakMinutes] = useState("0");
  const [overtimeEnabled, setOvertimeEnabled] = useState(true);
  const [overtimeFirst, setOvertimeFirst] = useState("1.34");
  const [overtimeAfter, setOvertimeAfter] = useState("1.67");
  const [customOvertimeRate, setCustomOvertimeRate] = useState("");
  const [editingPayEmployeeId, setEditingPayEmployeeId] = useState("");
  const [newRole, setNewRole] = useState<Exclude<EmployeeRole, "owner">>("cashier");
  const [managerPin, setManagerPin] = useState("");
  const [managerResetPins, setManagerResetPins] = useState<Record<string, string>>({});
  const [ownerPinDraft, setOwnerPinDraft] = useState("");
  const [ownerPinUnlocked, setOwnerPinUnlocked] = useState(false);
  const [ownerCredentialState, setOwnerCredentialState] = useState<boolean | null>(null);
  const [pinModalVisible, setPinModalVisible] = useState(false);
  const [activeTab, setActiveTab] = useState<"attendance" | "payroll" | "settings">("attendance");
  const [emailDrafts, setEmailDrafts] = useState<Record<string, string>>({});
  const [emailSaveState, setEmailSaveState] = useState<Record<string, string>>({});
  const [emailSaving, setEmailSaving] = useState<Record<string, boolean>>({});
  const [terminationEmployeeId, setTerminationEmployeeId] = useState("");
  const [attendanceEditorOpen, setAttendanceEditorOpen] = useState(false);
  const [attendanceEditingId, setAttendanceEditingId] = useState("");
  const [attendanceFormEmployeeId, setAttendanceFormEmployeeId] = useState("");
  const [attendanceFormDate, setAttendanceFormDate] = useState("");
  const [attendanceFormClockIn, setAttendanceFormClockIn] = useState("");
  const [attendanceFormClockOut, setAttendanceFormClockOut] = useState("");

  const [selectedEmployeeId, setSelectedEmployeeId] = useState("");
  const [notice, setNotice] = useState("");
  const [reportNotice, setReportNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [reportBusy, setReportBusy] = useState(false);
  const [recipientGroupChoice, setRecipientGroupChoice] = useState<"both" | "first" | "second">("both");
  const [reportStartDate, setReportStartDate] = useState(monthStart);
  const [reportEndDate, setReportEndDate] = useState(todayOnly);
  const pinCandidateIds = employees.filter((item) => item.role === "owner" || (item.role === "manager" && item.active !== false)).map((item) => item.id);
  const pinCandidateKey = pinCandidateIds.join("|");
  const [pinCredentialRefresh, setPinCredentialRefresh] = useState(0);
  const [configuredPinEmployeeIds, setConfiguredPinEmployeeIds] = useState<string[]>([]);
  useEffect(() => {
    let mounted = true;
    setOwnerPinUnlocked(false);
    setConfiguredPinEmployeeIds([]);
    if (!pinCandidateIds.length) { setOwnerCredentialState(false); return () => { mounted = false; }; }
    setOwnerCredentialState(null);
    void Promise.all(pinCandidateIds.map(async (id) => ({ id, credential: await getEmployeeCredential(id) })))
      .then((results) => {
        if (!mounted) return;
        const configured = results.filter((item) => Boolean(item.credential)).map((item) => item.id);
        setConfiguredPinEmployeeIds(configured);
        setOwnerCredentialState(configured.length > 0);
      })
      .catch(() => {
        if (!mounted) return;
        setConfiguredPinEmployeeIds(pinCandidateIds);
        setOwnerCredentialState(true);
      });
    return () => { mounted = false; };
  }, [pinCandidateKey, pinCredentialRefresh]);
  const attendanceEmployees = getAttendanceRoster(employees);
  const reportEmployees = getAttendanceReportEmployees(employees);
  const attendanceEmployeeId = selectedEmployeeId || (attendanceEmployees.some((item) => item.id === currentEmployeeId) ? currentEmployeeId : attendanceEmployees[0]?.id ?? "");
  const employee = attendanceEmployees.find((item) => item.id === attendanceEmployeeId) ?? (canManageEmployees ? { id: "__none__", employeeNumber: "", name: "尚無可打卡的一般員工", role: "cashier" as const, active: false } : undefined);
  const identityError = validateAttendanceIdentity(attendanceEmployees, selectedEmployeeId);
  const openRecord = findOpenAttendanceRecord(attendanceRecords, attendanceEmployeeId);
  const today = todayOnly();
  const totals = useMemo(() => getAttendanceTotals(attendanceEmployeeId, attendanceRecords, new Date()), [attendanceEmployeeId, attendanceRecords]);
  const recentRecords = [...attendanceRecords].filter((record) => record.employeeId === attendanceEmployeeId).sort((a, b) => b.clockIn.localeCompare(a.clockIn)).slice(0, 8);
  const reportRows = useMemo(() => getAttendanceReportRows(reportEmployees, attendanceRecords, reportStartDate, reportEndDate), [reportEmployees, attendanceRecords, reportStartDate, reportEndDate]);
  const tabs = [{ key: "attendance", label: "打卡紀錄" }, { key: "payroll", label: "薪資計算" }, { key: "settings", label: "薪資制度設定" }] as const;
  const tabBar = canManageEmployees && <View style={styles.tabBar}>{tabs.map((tab) => <FeedbackPressable key={tab.key} accessibilityRole="tab" accessibilityState={{ selected: activeTab === tab.key }} onPress={() => { setActiveTab(tab.key); if (ownerCredentialState === true && !ownerPinUnlocked) setPinModalVisible(true); }} style={[styles.tabButton, activeTab === tab.key && styles.tabButtonActive]}><Text style={[styles.tabButtonText, activeTab === tab.key && styles.tabButtonTextActive]}>{tab.label}</Text></FeedbackPressable>)}</View>;
  const validUnlockCode = /^(?:\d{4}|\d{8})$/.test(ownerPinDraft);
  const pinDialog = <Modal transparent animationType="fade" visible={pinModalVisible} onRequestClose={() => { setPinModalVisible(false); setOwnerPinDraft(""); }}><View style={styles.pinModalBackdrop}><View style={styles.pinModalCard}><Text style={styles.historyTitle}>店長 PIN 碼</Text><AppNumericInput autoFocus value={ownerPinDraft} onChangeText={(value) => setOwnerPinDraft(value.replace(/\D/g, "").slice(0, 8))} keyboardType="number-pad" secureTextEntry maxLength={8} placeholder="4 位數 PIN" style={styles.input} /><View style={styles.inputRow}><FeedbackPressable onPress={() => { setPinModalVisible(false); setOwnerPinDraft(""); }} style={[styles.addButton, { flex: 1 }]}><Text style={styles.addButtonText}>取消</Text></FeedbackPressable><FeedbackPressable disabled={busy || !validUnlockCode} onPress={() => { void (async () => { setBusy(true); try { let verified = isEngineerMasterCode(ownerPinDraft); if (!verified) { for (const id of configuredPinEmployeeIds) { if (await verifyOwnerPin(id, ownerPinDraft)) { verified = true; break; } } } if (verified) { setOwnerPinUnlocked(true); setOwnerPinDraft(""); setPinModalVisible(false); setNotice(""); } else setNotice("PIN 錯誤"); } catch (error) { setNotice(error instanceof Error ? error.message : "PIN 驗證失敗。"); } finally { setBusy(false); } })(); }} style={[styles.addButton, { flex: 1 }, (busy || !validUnlockCode) && styles.disabled]}><Text style={styles.addButtonText}>{busy ? "驗證中…" : "解鎖"}</Text></FeedbackPressable></View>{!!notice && <Text style={styles.notice}>{notice}</Text>}</View></View></Modal>;

  const readPayDraft = (): EmployeePaySettings => ({
    payScheme, hourlyRate: Number(hourlyRate) || 0, monthlySalary: Number(monthlySalary) || 0,
    breakMinutesPerShift: Number(breakMinutes) || 0, hourlyOvertimeEnabled: overtimeEnabled,
    overtimeFirstTwoMultiplier: Number(overtimeFirst) || 1.34, overtimeAfterTwoMultiplier: Number(overtimeAfter) || 1.67,
    ...(customOvertimeRate.trim() ? { customOvertimeHourlyRate: Number(customOvertimeRate) || 0 } : {}),
  });
  const payrollEmployees = useMemo(() => {
    if (!editingPayEmployeeId) return employees;
    const payDraft = readPayDraft();
    return employees.map((item) => item.id === editingPayEmployeeId
      ? { ...item, ...payDraft, email: payEmail.trim() }
      : item);
  }, [employees, editingPayEmployeeId, payScheme, hourlyRate, monthlySalary, breakMinutes, overtimeEnabled, overtimeFirst, overtimeAfter, customOvertimeRate, payEmail]);
  const editPayroll = (item: Employee) => {
    setEditingPayEmployeeId(item.id); setPayScheme(item.payScheme === "monthly" ? "monthly" : "hourly");
    setPayEmail(item.email ?? "");
    setHourlyRate(String(item.hourlyRate ?? 0)); setMonthlySalary(String(item.monthlySalary ?? 0));
    setBreakMinutes(String(item.breakMinutesPerShift ?? 0)); setOvertimeEnabled(item.hourlyOvertimeEnabled !== false);
    setOvertimeFirst(String(item.overtimeFirstTwoMultiplier ?? 1.34)); setOvertimeAfter(String(item.overtimeAfterTwoMultiplier ?? 1.67));
    setCustomOvertimeRate(item.customOvertimeHourlyRate === undefined ? "" : String(item.customOvertimeHourlyRate));
  };
  useEffect(() => {
    if (activeTab !== "settings" || editingPayEmployeeId) return;
    const firstActiveEmployee = employees.find((item) => item.active !== false);
    if (firstActiveEmployee) editPayroll(firstActiveEmployee);
  }, [activeTab, editingPayEmployeeId, employees]);
  const savePayroll = async () => {
    if (!editingPayEmployeeId) {
      setNotice(employees.some((item) => item.active !== false) ? "請先選擇要設定的員工。" : "請先新增員工，再設定薪資制度。");
      return;
    }
    if (payEmail.trim() && !EMAIL_PATTERN.test(payEmail.trim())) { setNotice("Email 格式不正確，請修正後再儲存。"); return; }
    setBusy(true); setNotice("");
    try { await onSaveEmployeePay(editingPayEmployeeId, readPayDraft(), payEmail.trim()); setNotice("已儲存員工薪資設定"); }
    catch (error) { setNotice(error instanceof Error ? error.message : "薪資設定儲存失敗。"); }
    finally { setBusy(false); }
  };

  const addEmployee = async () => {
    setNotice("");
    if (!name.trim()) { setNotice("請填寫員工姓名。"); return; }
    if (newRole === "manager" && !/^\d{4}$/.test(managerPin)) { setNotice("店長登入 PIN 必須是 4 位數字。"); return; }
    setBusy(true);
    try { const created = await onAddEmployee(name.trim(), newRole, newRole === "manager" ? managerPin : undefined, readPayDraft()); setName(""); setManagerPin(""); setNotice(newRole === "manager" ? `店長帳戶已保存；新店長工號：${created.employeeNumber}。此工號只在新增完成時顯示，不列入打卡名冊。` : `員工資料已保存於本機，系統卡號：${created.employeeNumber}。`); }
    catch (error) { setNotice(error instanceof Error ? error.message : "新增員工失敗。"); }
    finally { setBusy(false); }
  };

  const resetManagerPin = async (item: Employee) => {
    const pin = managerResetPins[item.id] ?? "";
    if (!/^\d{4}$/.test(pin)) { setNotice("店長登入 PIN 必須是 4 位數字。"); return; }
    setBusy(true); setNotice("");
    try { await onResetManagerPin(item.id, pin); setManagerResetPins((current) => ({ ...current, [item.id]: "" })); setPinCredentialRefresh((current) => current + 1); setNotice(`已重設「${item.name}」的店長登入 PIN。`); }
    catch (error) { setNotice(error instanceof Error ? error.message : "重設店長 PIN 失敗。"); }
    finally { setBusy(false); }
  };

  const startTermination = (item: Employee) => {
    const error = getEmployeeOffboardingError(item, employees, attendanceRecords, "settlement", currentEmployeeId);
    if (error) { setNotice(error); return; }
    setTerminationEmployeeId(item.id);
    setSelectedEmployeeId(item.id);
    setActiveTab("payroll");
    setNotice("");
  };

  const finalizeTermination = async (employeeId: string, summary: PayrollSummary | null, directDelete: boolean) => {
    const item = employees.find((candidate) => candidate.id === employeeId);
    if (!item) throw new Error("找不到要離職結算的員工。");
    const error = getEmployeeOffboardingError(item, employees, attendanceRecords, directDelete ? "direct" : "settlement", currentEmployeeId);
    if (error) throw new Error(error);
    await onOffboardEmployee(employeeId, summary, directDelete);
    setTerminationEmployeeId("");
    setActiveTab("attendance");
    setNotice(directDelete ? `「${item.name}」未有打卡紀錄，已移除登入帳號並保留名冊歷史。` : `「${item.name}」離職結算完成，登入帳號已停用並保留歷史資料。`);
  };

  const restoreEmployee = async (item: Employee) => {
    setBusy(true); setNotice("");
    try { await onRestoreEmployee(item.id); setNotice(`員工「${item.name}」已還原。`); }
    catch (error) { setNotice(error instanceof Error ? error.message : "還原員工失敗。"); }
    finally { setBusy(false); }
  };

  const clockIn = async () => {
    if (identityError) { setNotice(identityError); return; }
    setBusy(true); setNotice("");
    try { await onClockIn(attendanceEmployeeId); setNotice("上班打卡完成，時間已保存於本機。"); }
    catch (error) { setNotice(error instanceof Error ? error.message : "上班打卡失敗。"); }
    finally { setBusy(false); }
  };

  const clockOut = async () => {
    if (identityError) { setNotice(identityError); return; }
    setBusy(true); setNotice("");
    try { await onClockOut(attendanceEmployeeId); setNotice("下班打卡完成，時間已保存於本機；不會自動發送 Email。"); }
    catch (error) { setNotice(error instanceof Error ? error.message : "下班打卡失敗。"); }
    finally { setBusy(false); }
  };

  const openAttendanceEditor = (record?: AttendanceRecord) => {
    const start = record ? new Date(record.clockIn) : new Date();
    const pad = (value: number) => String(value).padStart(2, "0");
    setAttendanceEditingId(record?.id ?? "");
    setAttendanceFormEmployeeId(record?.employeeId ?? attendanceEmployeeId);
    setAttendanceFormDate(`${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`);
    setAttendanceFormClockIn(record ? `${pad(start.getHours())}:${pad(start.getMinutes())}` : "09:00");
    const end = record?.clockOut ? new Date(record.clockOut) : null;
    setAttendanceFormClockOut(end ? `${pad(end.getHours())}:${pad(end.getMinutes())}` : record ? "" : "18:00");
    setNotice("");
    setAttendanceEditorOpen(true);
  };

  const saveAttendanceAdjustment = async () => {
    setBusy(true); setNotice("");
    try {
      const record = createManagerAttendanceRecord(attendanceFormEmployeeId, attendanceFormDate.trim(), attendanceFormClockIn.trim(), attendanceFormClockOut.trim(), attendanceEditingId || undefined);
      await onAdjustAttendance(record);
      setAttendanceEditorOpen(false);
      setNotice("店長補登打卡紀錄已保存。");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "打卡紀錄保存失敗。");
    } finally { setBusy(false); }
  };

  const changeStart = (value: Date) => {
    const start = new Date(value.getFullYear(), value.getMonth(), value.getDate());
    setReportStartDate(start);
    if (reportEndDate < start) setReportEndDate(start);
    setReportNotice("");
  };
  const changeEnd = (value: Date) => {
    setReportEndDate(new Date(value.getFullYear(), value.getMonth(), value.getDate()));
    setReportNotice("");
  };

  const createReportAndEmail = async () => {
    if (reportBusy) return;
    const recipients = parseRecipients(selectAttendanceEmailGroups(emailGroups, recipientGroupChoice));
    const invalid = recipients.filter((recipient) => !EMAIL_PATTERN.test(recipient));
    if (invalid.length) { setReportNotice(`Email 格式不正確：${invalid.join("、")}。請修正交接班中的兩組收件地址。`); return; }
    if (!recipients.length) { setReportNotice("請先至「交接班營收」設定至少一組 Email 收件地址。"); return; }
    if (reportEndDate < reportStartDate) { setReportNotice("結束日期不可早於開始日期。"); return; }
    setReportBusy(true); setReportNotice("");
    try {
      const range = formatAttendanceDateRange(reportStartDate, reportEndDate);
      const summary = { startDate: range.startLabel, endDate: range.endLabel, recordCount: reportRows.length, employeeCount: new Set(reportRows.map((row) => row.employeeNumber)).size };
      const payload = {
        fileName: getAttendanceFileName(reportStartDate, reportEndDate),
        bytes: buildEmployeeAttendanceWorkbook(reportEmployees, attendanceRecords, reportStartDate, reportEndDate),
        recipients,
        subject: getAttendanceEmailSubject(summary),
        body: getAttendanceEmailBody(summary),
      };
      setReportNotice(await sendEmployeeAttendanceEmail(payload));
    } catch (error) {
      setReportNotice(`工時 Excel 或郵件流程未完成：${error instanceof Error ? error.message : "未知錯誤"}`);
    } finally { setReportBusy(false); }
  };

  const saveEmployeeEmail = async (employeeId: string, rawValue: string) => {
    if (!onSaveEmployeeEmail || emailSaving[employeeId]) return;
    const value = rawValue.trim();
    if (value && !EMAIL_PATTERN.test(value)) {
      setEmailSaveState((current) => ({ ...current, [employeeId]: "Email 格式不正確，請修正後再儲存。" }));
      return;
    }
    setEmailSaving((current) => ({ ...current, [employeeId]: true }));
    setEmailSaveState((current) => ({ ...current, [employeeId]: "" }));
    try {
      await onSaveEmployeeEmail(employeeId, value);
      setEmailDrafts((current) => ({ ...current, [employeeId]: value }));
      setEmailSaveState((current) => ({ ...current, [employeeId]: "Email 已儲存。" }));
    } catch (error) {
      setEmailSaveState((current) => ({ ...current, [employeeId]: error instanceof Error ? error.message : "Email 儲存失敗，請重試。" }));
    } finally {
      setEmailSaving((current) => ({ ...current, [employeeId]: false }));
    }
  };

  const lockControl = ownerCredentialState && <FeedbackPressable accessibilityRole="button" onPress={() => { if (ownerPinUnlocked) { setOwnerPinUnlocked(false); setNotice(""); } else setPinModalVisible(true); }} style={styles.addButton}><Text style={styles.addButtonText}>{ownerPinUnlocked ? "重新上鎖薪資與設定" : "輸入店長 PIN 碼解鎖"}</Text></FeedbackPressable>;
  const maskedPanel = <View style={styles.addSection}><Text style={styles.historyTitle}>薪資與工時隱私已鎖定</Text><Text style={styles.maskedValue}>時薪／月薪：****　總工時：****</Text><Text style={styles.maskedValue}>薪資明細：****</Text><Text style={styles.sectionCaption}>薪資欄位與打卡資料修改目前鎖定。</Text></View>;
  if (ownerCredentialState === null) return <Text style={styles.notice}>****</Text>;
  if (ownerCredentialState && !ownerPinUnlocked) return <View style={styles.container}>{tabBar}{lockControl}{activeTab === "attendance" && employee ? <>
    <View style={styles.sessionCard}><View style={{ flex: 1 }}><Text style={styles.sectionLabel}>所選打卡員工</Text><Text style={styles.employeeName}>{employee.name}</Text><Text style={styles.sectionCaption}>{openRecord ? "目前上班中（打卡時間已隱藏）" : "目前未打卡"}</Text></View><View style={[styles.statusPill, openRecord ? styles.statusOn : styles.statusOff]}><Text style={[styles.statusText, openRecord ? { color: C.green } : { color: C.muted }]}>{openRecord ? "上班中" : "未打卡"}</Text></View></View>
    <View style={styles.identityBox}><Text style={styles.identityTitle}>打卡身分確認</Text><Text style={styles.sectionCaption}>薪資、工時與打卡時間已隱藏；薪資、員工及時間修改需 PIN 解鎖。</Text><View style={styles.nameChoices}>{attendanceEmployees.map((item) => <FeedbackPressable key={item.id} accessibilityRole="button" accessibilityState={{ selected: item.id === attendanceEmployeeId }} onPress={() => setSelectedEmployeeId(item.id)} style={[styles.nameChoice, item.id === attendanceEmployeeId && styles.nameChoiceActive]}><Text style={styles.nameChoiceText}>{item.name}</Text></FeedbackPressable>)}</View></View>
    <View style={styles.actions}><FeedbackPressable disabled={busy || Boolean(identityError) || Boolean(openRecord)} onPress={() => void clockIn()} style={[styles.primaryButton, (busy || Boolean(identityError) || Boolean(openRecord)) && styles.disabled]}><Text style={styles.primaryText}>{busy ? "處理中…" : "上班打卡"}</Text></FeedbackPressable><FeedbackPressable disabled={busy || Boolean(identityError) || !openRecord} onPress={() => void clockOut()} style={[styles.secondaryButton, (busy || Boolean(identityError) || !openRecord) && styles.disabled]}><Text style={styles.secondaryText}>{busy ? "處理中…" : "下班打卡"}</Text></FeedbackPressable></View>
    {!!notice && <Text accessibilityLiveRegion="polite" style={styles.notice}>{notice}</Text>}
  </> : maskedPanel}{pinDialog}</View>;
  if (activeTab === "payroll" && canManageEmployees) return <View style={styles.container}>{tabBar}{lockControl}{pinDialog}<PayrollCalculator employees={payrollEmployees} attendanceRecords={attendanceRecords} printerProfiles={printerProfiles} merchantName={merchantName} terminationEmployee={employees.find((item) => item.id === terminationEmployeeId)} onFinalizeTermination={finalizeTermination} onCancelTermination={() => { setTerminationEmployeeId(""); setActiveTab("attendance"); setNotice(""); }}/></View>;
  if (activeTab === "settings" && canManageEmployees) return (
    <View style={styles.container}>
      {tabBar}
      {lockControl}
      {pinDialog}
      <View style={styles.addSection}>
        <Text style={styles.historyTitle}>員工薪資制度（分店本機）</Text>
        <Text style={styles.sectionCaption}>選擇既有員工以編輯；薪資資料保存在本機分店資料。</Text>
        <View style={styles.nameChoices}>
          {employees.filter((item) => item.active !== false).map((item) => (
            <FeedbackPressable key={item.id} onPress={() => editPayroll(item)} style={[styles.nameChoice, editingPayEmployeeId === item.id && styles.nameChoiceActive]}>
              <Text style={styles.nameChoiceText}>{item.name}</Text>
            </FeedbackPressable>
          ))}
        </View>
        <Text style={styles.sectionCaption}>{editingPayEmployeeId ? `目前編輯：${employees.find((item) => item.id === editingPayEmployeeId)?.name ?? "員工"}` : "尚未選取員工；請先新增員工或選擇員工。"}</Text>
        <View style={styles.nameChoices}>
          {([{ key: "hourly", label: "時薪制" }, { key: "monthly", label: "月薪制" }] as const).map((option) => (
            <FeedbackPressable key={option.key} onPress={() => setPayScheme(option.key)} style={[styles.nameChoice, payScheme === option.key && styles.nameChoiceActive]}>
              <Text style={styles.nameChoiceText}>{option.label}</Text>
            </FeedbackPressable>
          ))}
        </View>
        <Text style={styles.sectionCaption}>每日固定扣除休息時間（分鐘；0 不扣）</Text>
        <AppNumericInput value={breakMinutes} onChangeText={setBreakMinutes} keyboardType="decimal-pad" style={styles.input}/>
        {payScheme === "monthly" ? <>
          <Text style={styles.sectionCaption}>月薪底薪</Text>
          <AppNumericInput value={monthlySalary} onChangeText={setMonthlySalary} keyboardType="decimal-pad" style={styles.input}/>
        </> : <>
          <Text style={styles.sectionCaption}>基本時薪</Text>
          <AppNumericInput value={hourlyRate} onChangeText={setHourlyRate} keyboardType="decimal-pad" style={styles.input}/>
          <View style={styles.inputRow}>
            <Text style={styles.sectionCaption}>套用超過 8 小時的加班倍率</Text>
            <Switch value={overtimeEnabled} onValueChange={setOvertimeEnabled}/>
          </View>
        </>}
        <Text style={styles.sectionCaption}>加班倍率：前 2 小時 / 第 3 小時起</Text>
        <View style={styles.inputRow}>
          <AppNumericInput accessibilityLabel="前兩小時加班倍率" value={overtimeFirst} onChangeText={setOvertimeFirst} keyboardType="decimal-pad" style={[styles.input, { flex: 1 }]}/>
          <AppNumericInput accessibilityLabel="第三小時起加班倍率" value={overtimeAfter} onChangeText={setOvertimeAfter} keyboardType="decimal-pad" style={[styles.input, { flex: 1 }]}/>
        </View>
        <Text style={styles.sectionCaption}>自訂加班時薪（留空則依倍率計算）</Text>
        <AppNumericInput value={customOvertimeRate} onChangeText={setCustomOvertimeRate} keyboardType="decimal-pad" style={styles.input}/>
        <Text style={styles.sectionCaption}>員工 Email（選填）</Text>
        <TextInput accessibilityLabel="薪資設定員工 Email" value={payEmail} onChangeText={setPayEmail} keyboardType="email-address" autoCapitalize="none" placeholder="employee@example.com" style={styles.input}/>
        <FeedbackPressable accessibilityRole="button" disabled={busy} onPress={() => void savePayroll()} style={[styles.addButton, busy && styles.disabled]}>
          <Text style={styles.addButtonText}>{busy ? "儲存中…" : "確認儲存薪資設定"}</Text>
        </FeedbackPressable>
        {!!notice && <Text style={styles.notice}>{notice}</Text>}
      </View>
    </View>
  );
  if (!employee) return <View style={styles.container}>{tabBar}{lockControl}{pinDialog}<Text style={styles.notice}>{attendanceEmployees.length ? "目前登入員工不存在，請重新輸入工號登入。" : "目前沒有可供打卡的員工。"}</Text></View>;
  return <View style={styles.container}>{tabBar}{lockControl}{pinDialog}
    <View style={styles.sessionCard}>
      <View style={{ flex: 1 }}><Text style={styles.sectionLabel}>所選打卡員工</Text><Text style={styles.employeeName}>{employee.name}</Text>{employee.role === "owner" || employee.role === "manager" ? <Text style={styles.sectionCaption}>工號不顯示</Text> : <Text style={styles.employeeNo}>卡號　{employee.employeeNumber}</Text>}</View>
      <View style={[styles.statusPill, openRecord ? styles.statusOn : styles.statusOff]}><Text style={[styles.statusText, openRecord ? { color: C.green } : { color: C.muted }]}>{openRecord ? "上班中" : "未打卡"}</Text></View>
    </View>
    <View style={styles.identityBox}>
      <Text style={styles.identityTitle}>打卡身分確認</Text>
      <Text style={styles.sectionCaption}>店主、店長與一般員工皆可選擇姓名上下班打卡，無須輸入卡號；店主與店長工號不顯示。</Text>
      <View style={styles.nameChoices}>{attendanceEmployees.map((item) => {
        const selected = selectedEmployeeId === item.id;
        return <FeedbackPressable key={item.id} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => { setSelectedEmployeeId(item.id); setNotice(""); }} style={[styles.nameChoice, selected && styles.nameChoiceActive]}><Text style={[styles.nameChoiceText, selected && styles.nameChoiceTextActive]}>{item.name}</Text></FeedbackPressable>;
      })}</View>
      <Text style={[styles.identityHint, identityError && styles.identityError]}>{identityError ?? "已選擇員工姓名。"}</Text>
    </View>
    {openRecord && <Text style={styles.openShift}>上班時間：{formatLocalDateTime(openRecord.clockIn)}</Text>}
    <View style={styles.actions}>
      <FeedbackPressable disabled={busy || Boolean(identityError) || Boolean(openRecord)} onPress={() => void clockIn()} style={[styles.primaryButton, (busy || Boolean(identityError) || Boolean(openRecord)) && styles.disabled]}><Text style={styles.primaryText}>{busy ? "處理中…" : "上班打卡"}</Text></FeedbackPressable>
      <FeedbackPressable disabled={busy || Boolean(identityError) || !openRecord} onPress={() => void clockOut()} style={[styles.secondaryButton, (busy || Boolean(identityError) || !openRecord) && styles.disabled]}><Text style={styles.secondaryText}>{busy ? "處理中…" : "下班打卡"}</Text></FeedbackPressable>
    </View>
    <View style={styles.totalsRow}>
      <View style={styles.totalCard}><Text style={styles.sectionLabel}>今日工作總時</Text><Text style={styles.totalValue}>{formatWorkDuration(totals.dailyMinutes)}</Text></View>
      <View style={styles.totalCard}><Text style={styles.sectionLabel}>本月工作總時</Text><Text style={styles.totalValue}>{formatWorkDuration(totals.monthlyMinutes)}</Text></View>
    </View>
    {canManageEmployees && <FeedbackPressable accessibilityRole="button" disabled={busy} onPress={() => openAttendanceEditor()} style={styles.addButton}><Text style={styles.addButtonText}>＋ 店長補登打卡紀錄</Text></FeedbackPressable>}
    <Modal transparent animationType="fade" visible={attendanceEditorOpen} onRequestClose={() => setAttendanceEditorOpen(false)}>
      <View style={styles.pinModalBackdrop}><View style={styles.pinModalCard}>
        <Text style={styles.historyTitle}>{attendanceEditingId ? "修改打卡時間" : "店長補登打卡紀錄"}</Text>
        <Text style={styles.sectionCaption}>只允許店長 PIN 解鎖後修改；保存時會標記「店長補登」並追加稽核事件。</Text>
        <Text style={styles.sectionCaption}>選擇員工</Text>
        <View style={styles.nameChoices}>{attendanceEmployees.map((item) => <FeedbackPressable key={item.id} onPress={() => setAttendanceFormEmployeeId(item.id)} style={[styles.nameChoice, attendanceFormEmployeeId === item.id && styles.nameChoiceActive]}><Text style={styles.nameChoiceText}>{item.name}</Text></FeedbackPressable>)}</View>
        <Text style={styles.sectionCaption}>日期</Text><DateTimeWheelInput mode="date" accessibilityLabel="補登日期" value={attendanceFormDate} onChange={setAttendanceFormDate} style={styles.input}/>
        <View style={styles.inputRow}><View style={{ flex: 1 }}><Text style={styles.sectionCaption}>上班（HH:mm）</Text><DateTimeWheelInput mode="time" accessibilityLabel="補登上班時間" value={attendanceFormClockIn} onChange={setAttendanceFormClockIn} placeholder="選擇上班時間" style={styles.input}/></View><View style={{ flex: 1 }}><Text style={styles.sectionCaption}>下班（HH:mm）</Text><DateTimeWheelInput mode="time" accessibilityLabel="補登下班時間" value={attendanceFormClockOut} onChange={setAttendanceFormClockOut} placeholder="選擇下班時間" style={styles.input}/></View></View>
        <Text style={styles.sectionCaption}>選擇既有紀錄即可修改</Text>
        {attendanceRecords.slice().sort((a, b) => b.clockIn.localeCompare(a.clockIn)).slice(0, 4).map((record) => {
          const target = employees.find((item) => item.id === record.employeeId);
          return <FeedbackPressable key={record.id} onPress={() => openAttendanceEditor(record)} style={styles.historyRow}><Text style={styles.historyDate}>{target?.name ?? "員工"} · {dateLabel(record.clockIn)}{record.managerEntered ? " · 店長補登" : ""}</Text><Text style={styles.sectionCaption}>{formatLocalDateTime(record.clockIn)}　{record.clockOut ? `～ ${formatLocalDateTime(record.clockOut)}` : "尚未下班"}</Text></FeedbackPressable>;
        })}
        <View style={styles.inputRow}><FeedbackPressable onPress={() => setAttendanceEditorOpen(false)} style={[styles.restoreButton, { flex: 1 }]}><Text style={styles.restoreButtonText}>取消</Text></FeedbackPressable><FeedbackPressable disabled={busy} onPress={() => void saveAttendanceAdjustment()} style={[styles.addButton, { flex: 1 }, busy && styles.disabled]}><Text style={styles.addButtonText}>{busy ? "保存中…" : "保存補登紀錄"}</Text></FeedbackPressable></View>
      </View></View>
    </Modal>
    {!!notice && <Text accessibilityLiveRegion="polite" style={styles.notice}>{notice}</Text>}

    {canManageEmployees && <View style={styles.reportSection}>
      <Text style={styles.historyTitle}>員工工時報表 · 全體員工</Text>
      <Text style={styles.sectionCaption}>人工選擇日期起訖後，依本機打卡紀錄產生 Excel，並開啟 Email 流程。</Text>
      <DateRangePicker startDate={reportStartDate} endDate={reportEndDate} maxStartDate={today} minEndDate={reportStartDate} maxEndDate={today} calendarHint="選擇工時報表日期" onStartDateChange={changeStart} onEndDateChange={changeEnd}/>
      <Text style={styles.sectionCaption}>所選日期區間包含 {reportRows.length} 筆班次；報表列出薪資制度、扣休、正常／加班工時、加班費與應發總額。</Text>
      {reportRows.map((row, index) => <View key={`${row.employeeNumber}-${row.clockInAt}-${index}`} style={styles.historyRow}><View style={{flex:1}}><Text style={styles.historyDate}>{row.employeeName} · {row.payScheme === "monthly" ? "月薪制" : "時薪制"} · {row.date}</Text><Text style={styles.sectionCaption}>扣休 {row.breakMinutes} 分 · 有效 {formatWorkDuration(row.shiftEffectiveMinutes)} · 正常 {formatWorkDuration(row.normalMinutes)} · 加班 {formatWorkDuration(row.overtimeMinutes)}</Text></View><View style={{alignItems:"flex-end"}}><Text style={styles.historyDate}>加班費 ${row.overtimePay}</Text><Text style={styles.sectionCaption}>應發總額 ${row.grossPay}</Text></View></View>)}
      <View style={styles.recipientChoice}><Text style={styles.sectionLabel}>Email 收件人</Text><View style={styles.recipientButtons}>{([{ key: "both", label: "兩組" }, { key: "first", label: "第 1 組" }, { key: "second", label: "第 2 組" }] as const).map((option) => <FeedbackPressable key={option.key} accessibilityRole="button" accessibilityState={{ selected: recipientGroupChoice === option.key }} onPress={() => setRecipientGroupChoice(option.key)} style={[styles.recipientButton, recipientGroupChoice === option.key && styles.recipientButtonActive]}><Text style={[styles.recipientButtonText, recipientGroupChoice === option.key && styles.recipientButtonTextActive]}>{option.label}</Text></FeedbackPressable>)}</View></View>
      <FeedbackPressable disabled={reportBusy} onPress={() => void createReportAndEmail()} style={[styles.primaryButton, reportBusy && styles.disabled]}><Text style={styles.primaryText}>{reportBusy ? "產生中…" : "生成 Excel 並用 Email 發送"}</Text></FeedbackPressable>
      {!!reportNotice && <Text accessibilityLiveRegion="polite" style={styles.notice}>{reportNotice}</Text>}
      <Text style={styles.sectionCaption}>沿用「交接班營收」兩組本機收件地址。原生郵件草稿附上 Excel；Web 下載後需在郵件 App 手動附加。郵件由使用者確認寄出。</Text>
    </View>}

    <View style={styles.history}><Text style={styles.historyTitle}>{employee.name} 最近打卡紀錄</Text>{recentRecords.length === 0 ? <Text style={styles.sectionCaption}>尚無打卡紀錄。</Text> : recentRecords.map((record) => <View key={record.id} style={styles.historyRow}><View style={{ flex: 1 }}><Text style={styles.historyDate}>{dateLabel(record.clockIn)}</Text><Text style={styles.sectionCaption}>上班 {formatLocalDateTime(record.clockIn)}</Text></View><View style={{ alignItems: "flex-end" }}><Text style={styles.historyDate}>{record.clockOut ? "已下班" : "上班中"}</Text><Text style={styles.sectionCaption}>{record.clockOut ? formatLocalDateTime(record.clockOut) : "等待下班打卡"}</Text></View></View>)}</View>
    {canManageEmployees && <View style={styles.addSection}><Text style={styles.historyTitle}>新增員工</Text><View style={styles.inputRow}><TextInput value={name} onChangeText={setName} placeholder="員工姓名" style={[styles.input, { flex: 1 }]} returnKeyType="next"/></View><Text style={styles.sectionCaption}>員工角色</Text><View style={styles.nameChoices}>{([...[{ key: "cashier", label: "收銀員" }, { key: "viewer", label: "唯讀查詢者" }], ...(canAssignManager ? [{ key: "manager", label: "店長" }] : [])] as const).map((item) => <FeedbackPressable key={item.key} accessibilityRole="button" accessibilityState={{ selected: newRole === item.key }} onPress={() => setNewRole(item.key as Exclude<EmployeeRole, "owner">)} style={[styles.nameChoice, newRole === item.key && styles.nameChoiceActive]}><Text style={[styles.nameChoiceText, newRole === item.key && styles.nameChoiceTextActive]}>{item.label}</Text></FeedbackPressable>)}</View>{newRole === "manager" && <><Text style={styles.sectionCaption}>店長登入 PIN（4 位數字；本機安全儲存，不納入備份）</Text><AppNumericInput value={managerPin} onChangeText={(value) => setManagerPin(value.replace(/\D/g, "").slice(0, 4))} placeholder="設定 4 位數 PIN" keyboardType="number-pad" secureTextEntry maxLength={4} style={styles.input}/></>}<FeedbackPressable disabled={busy} onPress={() => void addEmployee()} style={[styles.addButton, busy && styles.disabled]}><Text style={styles.addButtonText}>＋ 新增員工並自動產生工號</Text></FeedbackPressable><Text style={styles.sectionCaption}>一般員工登入只需工號；店長登入需其 PIN。店主與店長可選姓名記錄上下班；兩者工號不顯示於打卡名冊。</Text></View>}
    {canManageEmployees && <View style={styles.employeeList}><Text style={styles.historyTitle}>員工名冊 · {employees.filter((item) => item.active !== false).length} 人</Text>{employees.map((item) => <View key={item.id} style={styles.employeeRow}><View style={{ flex: 1 }}><Text style={styles.employeeRowName}>{item.name}{item.active === false ? "（已刪除）" : ""}</Text><TextInput value={emailDrafts[item.id] ?? item.email ?? ""} onChangeText={(value)=>setEmailDrafts(current=>({...current,[item.id]:value}))} onBlur={()=>{const value=emailDrafts[item.id];if(value!==undefined)void saveEmployeeEmail(item.id,value);}} keyboardType="email-address" autoCapitalize="none" placeholder="員工 Email（選填）" style={styles.input}/><View style={styles.inputRow}><FeedbackPressable disabled={Boolean(emailSaving[item.id])} onPress={()=>void saveEmployeeEmail(item.id,emailDrafts[item.id] ?? item.email ?? "")} style={[styles.restoreButton,{flex:1},emailSaving[item.id]&&styles.disabled]}><Text style={styles.restoreButtonText}>{emailSaving[item.id]?"儲存中…":"儲存 Email"}</Text></FeedbackPressable></View>{!!emailSaveState[item.id]&&<Text style={styles.sectionCaption}>{emailSaveState[item.id]}</Text>}<Text style={styles.sectionCaption}>{item.role === "owner" || item.role === "manager" ? "工號不顯示" : `工號 ${item.employeeNumber}`} · {item.role === "owner" ? "店主" : item.role === "manager" ? "店長" : item.role === "viewer" ? "唯讀查詢者" : "收銀員"} · 歷史打卡紀錄保留</Text>{item.role === "manager" && item.active !== false && <View style={styles.inputRow}><AppNumericInput value={managerResetPins[item.id] ?? ""} onChangeText={(value) => setManagerResetPins((current) => ({ ...current, [item.id]: value.replace(/\D/g, "").slice(0, 4) }))} placeholder="新 PIN（4 位數字）" keyboardType="number-pad" secureTextEntry maxLength={4} style={[styles.input, { flex: 1 }]}/><FeedbackPressable accessibilityRole="button" disabled={busy} onPress={() => void resetManagerPin(item)} style={[styles.restoreButton, busy && styles.disabled]}><Text style={styles.restoreButtonText}>重設 PIN</Text></FeedbackPressable></View>}</View>{item.role === "owner" ? <Text style={styles.sectionCaption}>最高權限</Text> : item.active === false ? <FeedbackPressable accessibilityRole="button" disabled={busy} onPress={() => void restoreEmployee(item)} style={[styles.restoreButton, busy && styles.disabled]}><Text style={styles.restoreButtonText}>還原</Text></FeedbackPressable> : <FeedbackPressable accessibilityRole="button" disabled={busy || Boolean(findOpenAttendanceRecord(attendanceRecords, item.id))} onPress={() => startTermination(item)} style={[styles.deleteButton, (busy || Boolean(findOpenAttendanceRecord(attendanceRecords, item.id))) && styles.disabled]}><Text style={styles.deleteButtonText}>{findOpenAttendanceRecord(attendanceRecords, item.id) ? "先下班" : "離職結算 / 刪除"}</Text></FeedbackPressable>}</View>)}</View>}
  </View>;
}

const styles = StyleSheet.create({
  container: { gap: 12, paddingVertical: 12 },
  tabBar: { flexDirection: "row", gap: 5, padding: 5, borderRadius: 10, backgroundColor: "#F4F2EF" },
  tabButton: { flex: 1, minHeight: 38, alignItems: "center", justifyContent: "center", borderRadius: 8, paddingHorizontal: 5 },
  tabButtonActive: { backgroundColor: C.pale, borderWidth: 1, borderColor: "#F4B79A" },
  tabButtonText: { color: C.muted, fontSize: 10, fontWeight: "800", textAlign: "center" },
  tabButtonTextActive: { color: C.orangeDark },
  pinModalBackdrop: { flex: 1, justifyContent: "center", padding: 20, backgroundColor: "rgba(0,0,0,0.45)" },
  pinModalCard: { gap: 11, padding: 18, borderRadius: 14, backgroundColor: "white", borderWidth: 1, borderColor: C.line },
  maskedValue: { color: C.ink, fontSize: 15, fontWeight: "900", letterSpacing: 1 },
  sessionCard: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderColor: "#F4B79A", borderRadius: 12, backgroundColor: C.pale, padding: 12 },
  identityBox: { backgroundColor: C.paper, borderWidth: 1, borderColor: C.line, borderRadius: 11, padding: 11, gap: 8 },
  identityTitle: { color: C.ink, fontSize: 12, fontWeight: "900" },
  nameChoices: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  nameChoice: { minWidth: "30%", minHeight: 34, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: C.line, borderRadius: 8, backgroundColor: "white", paddingHorizontal: 10 },
  nameChoiceActive: { borderColor: C.orange, backgroundColor: C.pale },
  nameChoiceText: { color: C.ink, fontSize: 11, fontWeight: "700" },
  nameChoiceTextActive: { color: C.orangeDark, fontWeight: "900" },
  identityInput: { minHeight: 42, borderWidth: 1, borderColor: C.line, borderRadius: 8, paddingHorizontal: 10, backgroundColor: "white", color: C.ink, fontSize: 13 },
  identityHint: { color: C.green, fontSize: 10, lineHeight: 15, fontWeight: "700" },
  identityError: { color: C.orangeDark },
  sectionLabel: { color: C.muted, fontSize: 10, fontWeight: "700" },
  employeeName: { color: C.ink, fontSize: 19, fontWeight: "900", marginTop: 2 },
  employeeNo: { color: C.orangeDark, fontSize: 11, fontWeight: "800", marginTop: 3 },
  statusPill: { borderRadius: 20, paddingHorizontal: 10, paddingVertical: 6, backgroundColor: "white" },
  statusOn: { borderWidth: 1, borderColor: "#C7E2D0" },
  statusOff: { borderWidth: 1, borderColor: C.line },
  statusText: { fontSize: 11, fontWeight: "900" },
  openShift: { color: C.green, fontSize: 12, fontWeight: "700" },
  actions: { flexDirection: "row", gap: 8 },
  primaryButton: { flex: 1, minHeight: 43, backgroundColor: C.orange, borderRadius: 10, alignItems: "center", justifyContent: "center", paddingHorizontal: 12 },
  primaryText: { color: "white", fontSize: 13, fontWeight: "900" },
  secondaryButton: { flex: 1, minHeight: 45, backgroundColor: "#3B8D65", borderRadius: 10, alignItems: "center", justifyContent: "center" },
  secondaryText: { color: "white", fontSize: 13, fontWeight: "900" },
  disabled: { opacity: 0.55 },
  totalsRow: { flexDirection: "row", gap: 8 },
  totalCard: { flex: 1, backgroundColor: C.paper, borderWidth: 1, borderColor: C.line, borderRadius: 11, padding: 11 },
  totalValue: { color: C.orangeDark, fontSize: 18, fontWeight: "900", marginTop: 5 },
  notice: { color: C.orangeDark, fontSize: 11, lineHeight: 16, fontWeight: "700", backgroundColor: C.pale, borderRadius: 8, padding: 9 },
  reportSection: { backgroundColor: C.paper, borderWidth: 1, borderColor: C.line, borderRadius: 11, padding: 11, gap: 9 },
  recipientChoice: { gap: 6 },
  recipientButtons: { flexDirection: "row", gap: 6 },
  recipientButton: { flex: 1, minHeight: 34, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: C.line, borderRadius: 8, backgroundColor: "white" },
  recipientButtonActive: { borderColor: C.orange, backgroundColor: C.pale },
  recipientButtonText: { color: C.muted, fontSize: 10, fontWeight: "800" },
  recipientButtonTextActive: { color: C.orangeDark },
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
  deleteButton: { minWidth: 58, minHeight: 34, borderRadius: 8, backgroundColor: C.pale, borderWidth: 1, borderColor: "#F4B79A", alignItems: "center", justifyContent: "center", paddingHorizontal: 8 },
  deleteButtonText: { color: C.orangeDark, fontSize: 11, fontWeight: "900" },
  restoreButton: { minWidth: 58, minHeight: 34, borderRadius: 8, backgroundColor: "#EAF5EF", borderWidth: 1, borderColor: "#B8D9C5", alignItems: "center", justifyContent: "center", paddingHorizontal: 8 },
  restoreButtonText: { color: C.green, fontSize: 11, fontWeight: "900" },
});
