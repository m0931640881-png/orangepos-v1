import { useState } from "react";
import { Alert, Platform, Pressable, Switch, Text, TextInput, View } from "react-native";
import type { Category, PendingPrinterJob, PrinterConnection, PrinterMode, PrinterProfile } from "@/lib/pos/types";
import { getPairedBluetoothDevices, requestUsbPermission, scanUsbDevices, testPrinter, type PrinterDevice, type PrinterTarget } from "@/modules/orangepos-printer/src";
import { exportPrinterProfiles, importPrinterProfiles } from "@/lib/pos/printer-profile-files";

type Props = {
  profiles: PrinterProfile[];
  categories: Category[];
  pendingJobs: PendingPrinterJob[];
  onSave: (profiles: PrinterProfile[]) => Promise<void>;
  onRetry: (id: string) => Promise<void>;
};
const C = { ink: "#292724", muted: "#8A8580", line: "#E2DED7", orange: "#F15A24", pale: "#FFF0E8", green: "#3B8D65" };
const uid = () => `printer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const initial = (): PrinterProfile => ({ id: uid(), name: "", enabled: true, printFullOrder: false, categoryIds: [], mode: "escpos", connection: "usb", paperWidth: 80, labelWidthMm: 40, labelHeightMm: 30, labelGapMm: 2, port: 9100 });

export function PrinterManagement({ profiles, categories, pendingJobs, onSave, onRetry }: Props) {
  const [draft, setDraft] = useState<PrinterProfile | null>(null);
  const [busy, setBusy] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [devices, setDevices] = useState<PrinterDevice[]>([]);
  const patch = (p: Partial<PrinterProfile>) => setDraft(d => d ? { ...d, ...p } : d);
  const fail = (e: unknown) => setNotice(e instanceof Error ? e.message : String(e));
  const runScan = async (kind: "bluetooth" | "usb") => {
    setBusy(true); setNotice(""); setDevices([]);
    try {
      if (Platform.OS !== "android") throw new Error("藍牙與 USB 掃描僅支援 Android。");
      const result = kind === "bluetooth" ? await getPairedBluetoothDevices() : await scanUsbDevices();
      setDevices(result.devices);
      setNotice(result.devices.length ? `找到 ${result.devices.length} 台${kind === "usb" ? " USB" : "已配對藍牙"}設備，點選設備以選用。` : (kind === "usb" ? "未偵測到 USB 設備，請確認 USB Host OTG 連接。" : "沒有已配對設備；請先在 Android 系統藍牙設定完成配對。"));
    } catch (e) { fail(e); }
    finally { setBusy(false); }
  };
  const chooseDevice = async (device: PrinterDevice) => {
    if (!draft) return;
    setBusy(true); setNotice("");
    try {
      if (draft.connection === "usb") await requestUsbPermission(device.id);
      patch(draft.connection === "usb"
        ? { usbDeviceId: device.id, usbDeviceName: device.name, usbVendorId: device.vendorId, usbProductId: device.productId }
        : { bluetoothName: device.name, bluetoothAddress: device.address ?? device.id });
      setDevices([]); setNotice(`已選擇「${device.name}」${draft.connection === "usb" ? "，USB 權限已授予" : "（系統已配對）"}。請保存設定。`);
    } catch (e) { fail(e); }
    finally { setBusy(false); }
  };
  const runTestPrint = async (profile: PrinterProfile) => {
    try {
      if (Platform.OS !== "android") throw new Error("原生測試列印僅支援 Android 自訂 build；Expo Go／Web 無法連接設備。");
      let target: PrinterTarget;
      if (profile.connection === "network") {
        if (!profile.host?.trim()) throw new Error("尚未設定印表機 IP 位址。");
        target = { connection: "network", host: profile.host.trim(), port: profile.port ?? 9100 };
      } else if (profile.connection === "bluetooth-spp") {
        if (!profile.bluetoothAddress) throw new Error("尚未選擇已配對的藍牙設備，請先編輯設定並列出設備。");
        target = { connection: "bluetooth-spp", address: profile.bluetoothAddress };
      } else {
        if (!profile.usbDeviceId) throw new Error("尚未選擇 USB 設備並授予權限，請先編輯設定並掃描設備。");
        target = { connection: "usb", deviceId: profile.usbDeviceId };
      }
      setBusy(true);
      const result = await testPrinter(target, profile.mode, profile.name);
      Alert.alert("測試列印已傳送", `${result.message}\n\n請確認印表機實際出紙。`);
    } catch (e) {
      const fullError = e instanceof Error ? e.toString() : String(e);
      if (Platform.OS === "web") window.alert(fullError);
      else Alert.alert("測試列印失敗", fullError, [{ text: "確定", style: "default" }]);
    } finally { setBusy(false); }
  };
  const saveDraft = async () => {
    if (!draft || !draft.name.trim()) { setNotice("請輸入出單機名稱。"); return; }
    if (draft.connection === "network" && !draft.host?.trim()) { setNotice("請輸入印表機區網 IP 位址。"); return; }
    if (draft.connection === "network" && (!Number.isInteger(draft.port ?? 9100) || (draft.port ?? 9100) < 1 || (draft.port ?? 9100) > 65535)) { setNotice("TCP Port 必須介於 1–65535。"); return; }
    setBusy(true);
    try {
      const item: PrinterProfile = {
        ...draft,
        name: draft.name.trim(),
        enabled: draft.enabled !== false,
        printFullOrder: draft.printFullOrder === true,
        categoryIds: draft.printFullOrder ? [] : [...new Set(draft.categoryIds ?? [])],
        ...(draft.mode === "escpos" ? { paperWidth: draft.paperWidth ?? 80 } : { labelWidthMm: draft.labelWidthMm ?? 40, labelHeightMm: draft.labelHeightMm ?? 30, labelGapMm: draft.labelGapMm ?? 2 }),
        ...(draft.connection === "network" ? { port: draft.port ?? 9100 } : {}),
      };
      await onSave(profiles.some(x => x.id === item.id) ? profiles.map(x => x.id === item.id ? item : x) : [...profiles, item]);
      setDraft(null); setDevices([]); setNotice("出單機設定已保存於本機資料庫。實際傳輸需使用含原生模組的 Android build。");
    } catch (e) { fail(e); }
    finally { setBusy(false); }
  };
  const remove = (item: PrinterProfile) => {
    const run = async () => { setBusy(true); try { await onSave(profiles.filter(x => x.id !== item.id)); setNotice(`已刪除「${item.name}」。`); } catch (e) { fail(e); } finally { setBusy(false); } };
    if (Platform.OS === "web") { if (window.confirm(`確定刪除「${item.name}」？`)) void run(); }
    else Alert.alert("刪除出單機", `確定刪除「${item.name}」？`, [{ text: "取消", style: "cancel" }, { text: "刪除", style: "destructive", onPress: () => void run() }]);
  };
  const retryJob = async (id: string) => {
    setRetryingId(id); setNotice("");
    try { await onRetry(id); }
    catch (error) { fail(error); }
    finally { setRetryingId(null); }
  };
  const exportProfiles = async () => {
    setBusy(true); setNotice("");
    try { setNotice(await exportPrinterProfiles(profiles, categories)); }
    catch (error) { fail(error); }
    finally { setBusy(false); }
  };
  const importProfiles = async () => {
    setBusy(true); setNotice("");
    try {
      const imported = await importPrinterProfiles(categories);
      if (!imported) return;
      const apply = async () => {
        try { await onSave(imported); setNotice(`已匯入 ${imported.length} 台出單機設定。現有出單機設定已由檔案內容取代。`); }
        catch (error) { fail(error); }
        finally { setBusy(false); }
      };
      if (Platform.OS === "web") {
        if (window.confirm(`即將以設定檔中的 ${imported.length} 台出單機取代目前 ${profiles.length} 台設定。確定繼續？`)) await apply();
        else setBusy(false);
      } else {
        Alert.alert("匯入出單機設定", `將以檔案中的 ${imported.length} 台設定取代目前 ${profiles.length} 台出單機。`, [
          { text: "取消", style: "cancel", onPress: () => setBusy(false) },
          { text: "匯入並取代", style: "destructive", onPress: () => void apply() },
        ]);
      }
    } catch (error) { fail(error); setBusy(false); }
  };
  const btn = (label: string, onPress: () => void, primary = false, disabled = false) => <Pressable disabled={busy || disabled} onPress={onPress} style={{ minHeight: 40, paddingHorizontal: 12, borderRadius: 9, backgroundColor: primary ? C.orange : "white", borderWidth: primary ? 0 : 1, borderColor: C.line, justifyContent: "center", alignItems: "center", opacity: busy || disabled ? 0.55 : 1 }}><Text style={{ color: primary ? "white" : C.ink, fontWeight: "800", fontSize: 11 }}>{label}</Text></Pressable>;
  const field = (label: string, value: string, onChangeText: (v: string) => void, numeric = false) => <View style={{ flex: 1, minWidth: 100, gap: 4 }}><Text style={{ color: C.ink, fontSize: 10, fontWeight: "800" }}>{label}</Text><TextInput value={value} onChangeText={onChangeText} keyboardType={numeric ? "numeric" : "default"} style={{ minHeight: 40, borderWidth: 1, borderColor: C.line, borderRadius: 8, backgroundColor: "white", paddingHorizontal: 9, color: C.ink }} /></View>;
  const option = <T extends string>(title: string, selected: T, options: readonly T[], labels: Record<T, string>, choose: (v: T) => void) => <View style={{ gap: 6 }}><Text style={{ color: C.ink, fontSize: 10, fontWeight: "800" }}>{title}</Text><View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>{options.map(v => <Pressable key={v} onPress={() => choose(v)} style={{ borderWidth: 1, borderColor: v === selected ? C.orange : C.line, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, backgroundColor: v === selected ? C.pale : "white" }}><Text style={{ color: v === selected ? C.orange : C.ink, fontSize: 10, fontWeight: "800" }}>{labels[v]}</Text></Pressable>)}</View></View>;
  const transportPicker = draft && (draft.connection === "usb" || draft.connection === "bluetooth-spp") ? <View style={{ gap: 7 }}><View style={{ flexDirection: "row", gap: 8 }}>{btn(draft.connection === "usb" ? "掃描 USB 設備" : "列出已配對藍牙設備", () => void runScan(draft.connection === "usb" ? "usb" : "bluetooth"), true)}</View>{devices.map(device => <Pressable key={device.id} onPress={() => void chooseDevice(device)} style={{ borderWidth: 1, borderColor: C.line, borderRadius: 8, padding: 10, backgroundColor: "white" }}><Text style={{ color: C.ink, fontWeight: "800", fontSize: 11 }}>{device.name}</Text><Text style={{ color: C.muted, fontSize: 9 }}>{draft.connection === "usb" ? `${device.id} · VID ${device.vendorId} / PID ${device.productId}` : device.address}</Text></Pressable>)}</View> : null;
  const toggleCategory = (id: string) => patch({ categoryIds: (draft?.categoryIds ?? []).includes(id) ? (draft?.categoryIds ?? []).filter(item => item !== id) : [...(draft?.categoryIds ?? []), id] });

  return <View style={{ gap: 10, paddingBottom: 20 }}>
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}><View style={{ flex: 1, minWidth: 170 }}><Text style={{ color: C.ink, fontSize: 14, fontWeight: "900" }}>出單機管理 · {profiles.length} 台</Text><Text style={{ color: C.muted, fontSize: 10, marginTop: 3 }}>ESC/POS 收據機與 TSPL 間距貼紙機；設定儲存於本機 SQLite。</Text></View><View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>{btn("匯出設定檔", () => void exportProfiles(), false, busy)}{btn("匯入設定檔", () => void importProfiles(), false, busy)}{btn("＋ 新增", () => { setNotice(""); setDevices([]); setDraft(initial()); }, true)}</View></View>
    {!draft && profiles.map(p => <View key={p.id} style={{ padding: 12, borderRadius: 10, borderWidth: 1, borderColor: C.line, backgroundColor: "#FFFEFC", gap: 6 }}><Text style={{ color: C.ink, fontWeight: "900" }}>{p.name} · {p.mode === "escpos" ? `ESC/POS ${p.paperWidth ?? 80} mm` : `TSPL ${p.labelWidthMm ?? 40} × ${p.labelHeightMm ?? 30} mm / 間距 ${p.labelGapMm ?? 2} mm`}　·　{p.enabled === false ? "停用" : "啟用"}</Text><Text style={{ color: C.muted, fontSize: 10 }}>{p.connection === "network" ? `${p.host ?? "未設定 IP"}:${p.port ?? 9100}` : p.connection === "usb" ? p.usbDeviceName ?? "USB Host 未選設備" : `Bluetooth Classic SPP · ${p.bluetoothName ?? "未選擇配對設備"}`}</Text><Text style={{ color: C.muted, fontSize: 10 }}>{p.printFullOrder ? "列印完整結帳總單（所有品項與金額）" : `分類：${(p.categoryIds ?? []).map(id => categories.find(category => category.id === id)?.name).filter(Boolean).join("、") || "尚未指定（不會接收品項）"}`}</Text><View style={{ flexDirection: "row", gap: 8 }}>{btn("測試列印", () => void runTestPrint(p), true)}{btn("編輯", () => { setNotice(""); setDraft({ ...p, enabled: p.enabled !== false, categoryIds: [...(p.categoryIds ?? [])] }); })}{btn("刪除", () => remove(p))}</View></View>)}
    {!profiles.length && !draft && <Text style={{ padding: 14, color: C.muted, borderWidth: 1, borderColor: C.line, borderRadius: 10 }}>尚無出單機，點選「新增」建立設定。</Text>}
    {draft && <View style={{ padding: 12, borderRadius: 10, borderWidth: 1, borderColor: C.line, gap: 10, backgroundColor: "#FFFEFC" }}>
      <Text style={{ color: C.ink, fontSize: 13, fontWeight: "900" }}>{profiles.some(p => p.id === draft.id) ? "編輯出單機" : "新增出單機"}</Text>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 2 }}><View style={{ flex: 1 }}><Text style={{ color: C.ink, fontSize: 11, fontWeight: "800" }}>啟用這台出單機</Text><Text style={{ color: C.muted, fontSize: 9 }}>停用後結帳時不會派送列印任務。</Text></View><Switch value={draft.enabled !== false} onValueChange={enabled => patch({ enabled })} trackColor={{ false: C.line, true: "#F7B69E" }} thumbColor={draft.enabled === false ? "#F4F3F1" : C.orange} /></View>
      {field("出單機名稱", draft.name, name => patch({ name }))}
      {option("印表機模式", draft.mode, ["escpos", "tspl"] as const, { escpos: "ESC/POS 連續收據機", tspl: "TSPL 間距貼紙機" }, (mode: PrinterMode) => patch({ mode }))}
      {draft.mode === "escpos" ? option("紙寬", String(draft.paperWidth ?? 80), ["58", "80"] as const, { "58": "58 mm", "80": "80 mm" }, v => patch({ paperWidth: Number(v) as 58 | 80 })) : <View style={{ flexDirection: "row", gap: 8 }}>{field("寬度 mm", String(draft.labelWidthMm ?? 40), v => patch({ labelWidthMm: Number(v) || 40 }), true)}{field("高度 mm", String(draft.labelHeightMm ?? 30), v => patch({ labelHeightMm: Number(v) || 30 }), true)}{field("間距 mm", String(draft.labelGapMm ?? 2), v => patch({ labelGapMm: Number(v) || 0 }), true)}</View>}
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, paddingVertical: 2 }}><View style={{ flex: 1 }}><Text style={{ color: C.ink, fontSize: 11, fontWeight: "800" }}>列印完整結帳總單（含所有品項與金額）</Text><Text style={{ color: C.muted, fontSize: 9 }}>開啟時忽略分類篩選，列印整筆訂單。</Text></View><Switch value={draft.printFullOrder === true} onValueChange={printFullOrder => patch({ printFullOrder, ...(printFullOrder ? { categoryIds: [] } : {}) })} trackColor={{ false: C.line, true: "#F7B69E" }} thumbColor={draft.printFullOrder ? C.orange : "#F4F3F1"} /></View>
      {!draft.printFullOrder && <View style={{ gap: 7 }}><Text style={{ color: C.ink, fontSize: 10, fontWeight: "800" }}>指定列印的餐點分類（多選）</Text>{categories.length ? <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>{categories.map(category => { const selected = (draft.categoryIds ?? []).includes(category.id); return <Pressable key={category.id} accessibilityRole="checkbox" accessibilityState={{ checked: selected }} onPress={() => toggleCategory(category.id)} style={{ flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderColor: selected ? C.orange : C.line, borderRadius: 8, paddingHorizontal: 9, paddingVertical: 7, backgroundColor: selected ? C.pale : "white" }}><Text style={{ color: selected ? C.orange : C.muted, fontWeight: "900" }}>{selected ? "✓" : "□"}</Text><Text style={{ color: selected ? C.orange : C.ink, fontSize: 10, fontWeight: "800" }}>{category.name}</Text></Pressable>; })}</View> : <Text style={{ color: C.muted, fontSize: 10 }}>尚未建立餐點分類；目前沒有可指定列印的分類。</Text>}</View>}
      {option("連線方式", draft.connection, ["network", "bluetooth-spp", "usb"] as const, { network: "網口 TCP/IP", "bluetooth-spp": "藍牙已配對設備", usb: "USB Host" }, (connection: PrinterConnection) => { patch({ connection }); setDevices([]); })}
      {draft.connection === "network" ? <View style={{ flexDirection: "row", gap: 8 }}>{field("印表機區網 IP", draft.host ?? "", host => patch({ host }))}{field("Port（預設 9100）", String(draft.port ?? 9100), v => patch({ port: Number(v) || 9100 }), true)}</View> : transportPicker}
      <View style={{ flexDirection: "row", gap: 8 }}>{btn("取消", () => { setDraft(null); setDevices([]); })}{btn(busy ? "處理中…" : "確認並保存", () => void saveDraft(), true)}</View>
    </View>}
    <View style={{ gap: 7, padding: 12, borderRadius: 10, borderWidth: 1, borderColor: C.line, backgroundColor: "#FFFEFC" }}>
      <Text style={{ color: C.ink, fontSize: 13, fontWeight: "900" }}>未出單補印列表 · {pendingJobs.length} 筆</Text>
      {pendingJobs.length === 0 ? <Text style={{ color: C.muted, fontSize: 10 }}>目前沒有待補印任務。</Text> : pendingJobs.map(job => <View key={job.id} style={{ gap: 5, borderTopWidth: 1, borderTopColor: C.line, paddingTop: 8 }}><Text style={{ color: C.ink, fontWeight: "800", fontSize: 11 }}>{job.request.profile.name}　·　訂單 {job.request.order.number}</Text><Text style={{ color: C.muted, fontSize: 10 }}>{job.request.lines.map(line => `${line.name} ×${line.quantity}`).join("、")}</Text><Text style={{ color: C.orange, fontSize: 10 }}>失敗原因：{job.lastError ?? "尚未送出完成；可手動重印。"}　·　已嘗試 {job.attempts} 次</Text>{btn(retryingId === job.id ? "正在重印…" : "手動重印此設備", () => void retryJob(job.id), true, retryingId !== null)}</View>)}
    </View>
    {!!notice && <Text accessibilityLiveRegion="polite" style={{ color: C.ink, backgroundColor: C.pale, padding: 10, borderRadius: 8, fontSize: 10 }}>{notice}</Text>}
    {Platform.OS !== "android" && <Text style={{ color: C.muted, fontSize: 10 }}>原生列印設備掃描與傳輸僅支援 Android；其他平台可管理設定。</Text>}
  </View>;
}
