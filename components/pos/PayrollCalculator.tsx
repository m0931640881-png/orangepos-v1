import { useMemo, useState } from "react";
import { Linking, Share, Text, TextInput, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import { calculatePayroll, createManualPayrollTestRecord, formatPayrollEmail, formatPayrollSlip } from "@/lib/pos/payroll";
import { sendRawBytesToBridge } from "@/lib/pos/send-raw-printer-bytes";
import { saveCsvToUsb } from "@/lib/pos/usb-csv-storage";
import type { AttendanceRecord, Employee, PrinterProfile } from "@/lib/pos/types";

const orange = "#F15A24";
const ink = "#292724";
const muted = "#8A8580";
const line = "#E2DED7";
const iso = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const parseDate = (value: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return iso(date) === value ? date : null;
};
const money = (amount: number) => `$${Math.round(amount).toLocaleString("zh-TW")}`;

export function PayrollCalculator({ employees, attendanceRecords, printerProfiles, merchantName }: {
  employees: Employee[];
  attendanceRecords: AttendanceRecord[];
  printerProfiles: PrinterProfile[];
  merchantName: string;
}) {
  const today = new Date();
  const [start, setStart] = useState(iso(new Date(today.getFullYear(), today.getMonth(), 1)));
  const [end, setEnd] = useState(iso(today));
  const [employeeId, setEmployeeId] = useState(employees.find((employee) => employee.active !== false)?.id ?? "");
  const [bonus, setBonus] = useState("0");
  const [deduction, setDeduction] = useState("0");
  const [note, setNote] = useState("");
  const [manualTestHours, setManualTestHours] = useState("");
  const [calculationRevision, setCalculationRevision] = useState(0);
  const [recipient, setRecipient] = useState<string | undefined>(undefined);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [csvBusy, setCsvBusy] = useState(false);
  const [printerId, setPrinterId] = useState(printerProfiles.find((profile) => profile.enabled !== false && profile.mode === "escpos" && profile.paperWidth === 80)?.id ?? "");

  const employee = employees.find((item) => item.id === employeeId && item.active !== false);
  const startDate = parseDate(start);
  const endDate = parseDate(end);
  const attendanceSummary = useMemo(() => employee && startDate && endDate && endDate >= startDate
    ? calculatePayroll(employee, attendanceRecords, startDate, endDate, { bonus: Number(bonus) || 0, deduction: Number(deduction) || 0, note })
    : null, [employee, attendanceRecords, startDate?.getTime(), endDate?.getTime(), bonus, deduction, note, calculationRevision]);
  const hasAttendanceRecords = Boolean(attendanceSummary?.days.length);
  const testHours = Math.max(0, Math.min(48, Number(manualTestHours) || 0));
  const summary = useMemo(() => {
    if (!attendanceSummary || hasAttendanceRecords || !employee || !startDate || !endDate || testHours <= 0) return attendanceSummary;
    const testRecord = createManualPayrollTestRecord(employee, startDate, testHours);
    return calculatePayroll(employee, [testRecord], startDate, endDate, { bonus: Number(bonus) || 0, deduction: Number(deduction) || 0, note: [note.trim(), `手動測試工時 ${testHours.toFixed(1)} 小時`].filter(Boolean).join("；") });
  }, [attendanceSummary, hasAttendanceRecords, employee, startDate?.getTime(), endDate?.getTime(), testHours, bonus, deduction, note]);

  const monthPreset = (offset: number) => {
    const current = new Date();
    const firstDay = new Date(current.getFullYear(), current.getMonth() + offset, 1);
    const lastDay = offset === 0 ? current : new Date(current.getFullYear(), current.getMonth() + offset + 1, 0);
    setStart(iso(firstDay));
    setEnd(iso(lastDay));
    setNotice("");
  };

  const print = async () => {
    if (!summary || busy) return;
    const printer = printerProfiles.find((profile) => profile.id === printerId && profile.enabled !== false && profile.mode === "escpos" && profile.paperWidth === 80);
    if (!printer) {
      setNotice("請選擇已啟用的 80mm ESC/POS 出單機。");
      return;
    }
    setBusy(true);
    setNotice("");
    try {
      const result = await sendRawBytesToBridge(printer, formatPayrollSlip(summary, merchantName));
      setNotice(result.message);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "薪資單列印失敗。");
    } finally {
      setBusy(false);
    }
  };

  const email = async () => {
    if (!summary) return;
    const to = (recipient ?? employee?.email ?? "").trim();
    if (to && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
      setNotice("Email 格式不正確，請修正收件人地址。");
      return;
    }
    const { subject, body } = formatPayrollEmail(summary, merchantName);
    const url = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    try {
      await Linking.openURL(url);
      setNotice("已開啟郵件草稿，請確認後寄出。");
    } catch {
      try {
        await Clipboard.setStringAsync(body);
        await Share.share({ title: subject, message: body });
        setNotice("薪資明細已複製並開啟系統分享。");
      } catch (error) {
        setNotice(error instanceof Error ? error.message : "無法開啟郵件或系統分享。");
      }
    }
  };

  const exportPayrollCsv = async () => {
    if (csvBusy) return;
    if (!startDate || !endDate || endDate < startDate) {
      setNotice("請輸入有效的薪資結算日期區間。");
      return;
    }
    setCsvBusy(true);
    setNotice("");
    try {
      const activeEmployees = employees.filter((item) => item.active !== false);
      const rows: (string | number)[][] = [["工號", "姓名", "出勤天數", "正常工時", "加班工時", "基本薪資", "加班費", "獎金／津貼", "請假／扣款", "實發總額"]];
      for (const item of activeEmployees) {
        const selectedAdjustment = item.id === employeeId;
        const result = calculatePayroll(item, attendanceRecords, startDate, endDate, {
          bonus: selectedAdjustment ? Number(bonus) || 0 : 0,
          deduction: selectedAdjustment ? Number(deduction) || 0 : 0,
          note: selectedAdjustment ? note : "",
        });
        rows.push([
          item.employeeNumber,
          item.name,
          result.attendanceDays,
          result.normalHours,
          result.overtimeHours,
          result.basePay,
          result.overtimePay,
          result.bonus,
          result.deduction,
          result.netPay,
        ]);
      }
      const rangeStart = iso(startDate).replace(/-/g, "");
      const rangeEnd = iso(endDate).replace(/-/g, "");
      const saved = await saveCsvToUsb(`OrangePOS_Payroll_${rangeStart}_${rangeEnd}.csv`, rows);
      setNotice(saved ?? "已取消，CSV 未寫入。");
      if (saved) setNotice(`${saved}。CSV 匯出所有在職員工；目前畫面輸入的獎金／扣款僅套用於所選員工，其他員工以 0 計。`);
    } catch (error) {
      setNotice(`薪資 CSV 匯出失敗：${error instanceof Error ? error.message : "未知錯誤"}`);
    } finally {
      setCsvBusy(false);
    }
  };

  const escposPrinters = printerProfiles.filter((profile) => profile.enabled !== false && profile.mode === "escpos" && profile.paperWidth === 80);
  return <View style={{ gap: 10, padding: 12, borderWidth: 1, borderColor: line, borderRadius: 11, backgroundColor: "white" }}>
    <Text style={{ fontWeight: "900", color: ink, fontSize: 16 }}>薪資結算</Text>
    <View style={{ flexDirection: "row", gap: 7 }}>
      {[{ label: "本月", offset: 0 }, { label: "上個月", offset: -1 }].map((preset) => <FeedbackPressable key={preset.label} accessibilityRole="button" onPress={() => monthPreset(preset.offset)} style={{ padding: 9, backgroundColor: "#FFF0E8", borderRadius: 8 }}><Text style={{ color: orange, fontWeight: "800" }}>{preset.label}</Text></FeedbackPressable>)}
    </View>
    <Text style={{ color: muted, fontSize: 11 }}>自訂結算起訖日期（YYYY-MM-DD）</Text>
    <View style={{ flexDirection: "row", gap: 7 }}>
      <TextInput accessibilityLabel="結算開始日期" value={start} onChangeText={setStart} placeholder="開始日期 YYYY-MM-DD" style={{ flex: 1, borderWidth: 1, borderColor: line, padding: 9, borderRadius: 7, color: ink }} />
      <TextInput accessibilityLabel="結算結束日期" value={end} onChangeText={setEnd} placeholder="結束日期 YYYY-MM-DD" style={{ flex: 1, borderWidth: 1, borderColor: line, padding: 9, borderRadius: 7, color: ink }} />
    </View>
    <Text style={{ color: muted, fontSize: 11, fontWeight: "700" }}>選擇員工</Text>
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>{employees.filter((item) => item.active !== false).map((item) => <FeedbackPressable key={item.id} accessibilityRole="button" accessibilityState={{ selected: item.id === employeeId }} onPress={() => { setEmployeeId(item.id); setRecipient(undefined); }} style={{ padding: 9, borderRadius: 8, backgroundColor: item.id === employeeId ? "#FFF0E8" : "#F4F2EF" }}><Text style={{ color: item.id === employeeId ? orange : ink, fontWeight: "700" }}>{item.name}</Text></FeedbackPressable>)}</View>
    {(!startDate || !endDate || endDate < startDate) && <Text style={{ color: orange, fontSize: 12 }}>請輸入有效的結算日期區間。</Text>}
    <FeedbackPressable accessibilityRole="button" disabled={!attendanceSummary || busy} onPress={() => { setCalculationRevision((revision) => revision + 1); setNotice("已依目前員工與日期區間重新計算薪資。"); }} style={{ padding: 12, alignItems: "center", backgroundColor: orange, borderRadius: 8, opacity: !attendanceSummary || busy ? 0.55 : 1 }}><Text style={{ color: "white", fontWeight: "900" }}>立即計算薪資</Text></FeedbackPressable>
    {attendanceSummary && !hasAttendanceRecords && <View style={{ padding: 10, borderRadius: 8, backgroundColor: "#FFF7F2", borderWidth: 1, borderColor: "#F4B79A", gap: 7 }}><Text style={{ color: orange, fontWeight: "900" }}>此區間尚無打卡紀錄</Text><Text style={{ color: muted, fontSize: 11 }}>每日加班最多 16 小時；超出部分列為次日正常工時。可輸入 1 至 48 小時測試，不會寫入出勤紀錄。</Text><TextInput accessibilityLabel="手動測試工時" keyboardType="decimal-pad" value={manualTestHours} onChangeText={setManualTestHours} placeholder="手動測試工時（最多 48 小時）" style={{ borderWidth: 1, borderColor: line, padding: 10, borderRadius: 7, color: ink, backgroundColor: "white" }} /></View>}
    {summary && <>
      <View style={{ padding: 11, backgroundColor: "#FFF7F2", borderRadius: 9, gap: 5 }}>
        <Text style={{ color: ink, fontWeight: "900" }}>{summary.employee.name}（工號 {summary.employee.employeeNumber}）</Text>
        <Text style={{ color: ink }}>出勤天數：{summary.attendanceDays} 天　總工時：{summary.totalHours.toFixed(1)} 小時</Text>
        <Text style={{ color: ink }}>正常工時：{summary.normalHours.toFixed(1)} 小時　加班時數：{summary.overtimeHours.toFixed(1)} 小時</Text>
        <Text style={{ color: ink }}>底薪：{money(summary.basePay)}　加班費：{money(summary.overtimePay)}</Text>
      </View>
      <Text style={{ color: ink, fontWeight: "900", fontSize: 13 }}>每日打卡明細</Text>
      {summary.days.length === 0 ? <Text style={{ color: muted, fontSize: 11 }}>所選日期區間沒有完整的上下班配對紀錄。</Text> : summary.days.map((day) => <View key={day.date} style={{ borderTopWidth: 1, borderColor: line, paddingTop: 7, gap: 2 }}>
        <Text style={{ color: ink, fontSize: 11, fontWeight: "800" }}>{day.date}　{day.shifts} 班</Text>
        <Text style={{ color: muted, fontSize: 10 }}>上班 {day.clockIns.join("、")}　下班 {day.clockOuts.join("、")}</Text>
        <Text style={{ color: muted, fontSize: 10 }}>有效 {day.hours.toFixed(1)} 小時 · 正常 {day.normalHours.toFixed(1)} 小時 · 加班 {day.overtimeHours.toFixed(1)} 小時 · 加班費 {money(day.overtimePay)}</Text>
      </View>)}
      <TextInput accessibilityLabel="其他獎金或津貼" keyboardType="decimal-pad" value={bonus} onChangeText={setBonus} placeholder="＋其他獎金／津貼" style={{ borderWidth: 1, borderColor: line, padding: 10, borderRadius: 7, color: ink }} />
      <TextInput accessibilityLabel="其他扣款" keyboardType="decimal-pad" value={deduction} onChangeText={setDeduction} placeholder="－請假／其他扣款" style={{ borderWidth: 1, borderColor: line, padding: 10, borderRadius: 7, color: ink }} />
      <TextInput accessibilityLabel="薪資備註" value={note} onChangeText={setNote} placeholder="薪資備註" style={{ borderWidth: 1, borderColor: line, padding: 10, borderRadius: 7, color: ink }} />
      <View style={{ padding: 13, borderRadius: 10, backgroundColor: "#FFF0E8", gap: 5 }}>
        <Text style={{ color: ink }}>基本薪資　{money(summary.basePay)}</Text>
        <Text style={{ color: ink }}>加班費　{money(summary.overtimePay)}</Text>
        <Text style={{ color: ink }}>其他獎金／津貼　+{money(summary.bonus)}</Text>
        <Text style={{ color: ink }}>請假／其他扣款　-{money(summary.deduction)}</Text>
        <Text style={{ color: orange, fontSize: 24, fontWeight: "900", marginTop: 3 }}>實發薪資總額　{money(summary.netPay)}</Text>
      </View>
      {escposPrinters.length > 0 && <>
        <Text style={{ color: muted, fontSize: 11, fontWeight: "700" }}>80mm 列印薪資單設備</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>{escposPrinters.map((profile) => <FeedbackPressable key={profile.id} accessibilityRole="button" accessibilityState={{ selected: profile.id === printerId }} onPress={() => setPrinterId(profile.id)} style={{ padding: 8, borderRadius: 8, backgroundColor: printerId === profile.id ? "#FFF0E8" : "#F4F2EF" }}><Text style={{ color: ink }}>{profile.name}{profile.id === printerId ? " ✓" : ""}</Text></FeedbackPressable>)}</View>
      </>}
      <FeedbackPressable accessibilityRole="button" disabled={busy} onPress={() => void print()} style={{ padding: 12, alignItems: "center", backgroundColor: orange, borderRadius: 8, opacity: busy ? 0.6 : 1 }}><Text style={{ color: "white", fontWeight: "900" }}>{busy ? "列印中…" : "80mm 列印薪資單"}</Text></FeedbackPressable>
      <TextInput accessibilityLabel="薪資單收件人 Email" value={recipient ?? employee?.email ?? ""} onChangeText={setRecipient} keyboardType="email-address" autoCapitalize="none" placeholder="員工 Email／收件人" style={{ borderWidth: 1, borderColor: line, padding: 10, borderRadius: 7, color: ink }} />
      <FeedbackPressable accessibilityRole="button" onPress={() => void email()} style={{ padding: 12, alignItems: "center", backgroundColor: "#EAF5EF", borderRadius: 8 }}><Text style={{ fontWeight: "900", color: "#3B8D65" }}>發送 Email</Text></FeedbackPressable>
      <FeedbackPressable accessibilityRole="button" disabled={csvBusy || !startDate || !endDate || endDate < startDate} onPress={() => void exportPayrollCsv()} style={{ padding: 12, alignItems: "center", backgroundColor: "#FFF0E8", borderRadius: 8, opacity: csvBusy || !startDate || !endDate || endDate < startDate ? 0.55 : 1 }}><Text style={{ fontWeight: "900", color: orange }}>{csvBusy ? "匯出中…" : "匯出薪資表 Excel（.csv）"}</Text></FeedbackPressable>
    </>}
    {!!notice && <Text accessibilityLiveRegion="polite" style={{ color: orange, fontSize: 12 }}>{notice}</Text>}
  </View>;
}
