import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import { bindUsbBackupDirectory, getUsbBackupDirectoryUri } from "@/lib/pos/usb-storage";
import type { MerchantProfile } from "@/lib/pos/types";
import { useEffect, useState } from "react";
import { AdaptiveText as Text, AdaptiveTextInput as TextInput } from "@/components/pos/AdaptiveTypography";
import { Platform, StyleSheet, View } from "react-native";
import Constants from "expo-constants";
import { AppNumericInput } from "@/components/pos/AppNumericInput";
import { getBootLaunchEnabled, openHomeAppSettings, setBootLaunchEnabled } from "../../modules/orangepos-boot/src";
import { Switch } from "react-native";

const blankProfile: MerchantProfile = { businessName: "", contactName: "", phone: "", email: "", address: "", taxId: "" };

type Props = {
  merchantProfile?: MerchantProfile;
  storeId?: string | null;
  menuSyncBusy: boolean;
  menuSyncNotice: string;
  onManualMenuSync: () => Promise<void>;
  busy: boolean;
  notice: string;
  onSaveMerchant: (profile: MerchantProfile) => Promise<void>;
  onUsbBackup: () => Promise<void>;
  onScanUsbRestore: () => Promise<void>;
  onManualUsbRestore: () => Promise<void>;
  ownerConfigured: boolean;
  onConfigureOwner: (name: string, pin: string) => Promise<unknown>;
};

const C = { orange: "#F15A24", orangeDark: "#CE4B1D", ink: "#292724", muted: "#8A8580", line: "#E2DED7", green: "#3B8D65", pale: "#FFF0E8" };

export function AccountManagement({ merchantProfile, storeId, menuSyncBusy, menuSyncNotice, onManualMenuSync, busy, notice, onSaveMerchant, onUsbBackup, onScanUsbRestore, onManualUsbRestore, ownerConfigured, onConfigureOwner }: Props) {
  const [draft, setDraft] = useState<MerchantProfile>(merchantProfile ?? blankProfile);
  const [previousMerchantProfile, setPreviousMerchantProfile] = useState(merchantProfile);
  const [saving, setSaving] = useState(false);
  const [ownerName, setOwnerName] = useState("");
  const [ownerPin, setOwnerPin] = useState("");
  const [ownerSaving, setOwnerSaving] = useState(false);
  const [localNotice, setLocalNotice] = useState("");
  const [usbBackupDirectoryBound, setUsbBackupDirectoryBound] = useState(false);
  const [usbDirectoryBusy, setUsbDirectoryBusy] = useState(false);
  const [bootLaunchEnabled, setBootLaunchEnabledState] = useState(false);
  const [bootLaunchBusy, setBootLaunchBusy] = useState(false);
  const [bootSettingsNotice, setBootSettingsNotice] = useState("");

  useEffect(() => {
    let active = true;
    void getUsbBackupDirectoryUri()
      .then((uri) => { if (active) setUsbBackupDirectoryBound(Boolean(uri)); })
      .catch(() => { if (active) setUsbBackupDirectoryBound(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (Platform.OS !== "android") return;
    try {
      setBootLaunchEnabledState(getBootLaunchEnabled());
    } catch {
      // Expo Go or an older installed binary may not include the local native module yet.
      setBootLaunchEnabledState(false);
    }
  }, []);

  if (merchantProfile !== previousMerchantProfile) {
    setPreviousMerchantProfile(merchantProfile);
    setDraft(merchantProfile ?? blankProfile);
  }

  const update = (key: keyof MerchantProfile, value: string) => setDraft((current) => ({ ...current, [key]: value }));
  const saveProfile = async () => {
    setSaving(true);
    setLocalNotice("");
    try {
      await onSaveMerchant(draft);
      setLocalNotice("商家基本資料已保存於本機，並納入整機 JSON 備份。");
    } catch (error) {
      setLocalNotice(error instanceof Error ? error.message : "商家資料保存失敗；請稍後重試。");
    } finally {
      setSaving(false);
    }
  };

  const configureOwner = async () => {
    if (!ownerName.trim() || !/^\d{4}$/.test(ownerPin) || ownerSaving) return;
    setOwnerSaving(true);
    setLocalNotice("");
    try {
      await onConfigureOwner(ownerName.trim(), ownerPin);
      setOwnerName("");
      setOwnerPin("");
    } catch (error) {
      setLocalNotice(error instanceof Error ? error.message : "店主設定失敗。");
    } finally {
      setOwnerSaving(false);
    }
  };

  const configureUsbBackupDirectory = async () => {
    setUsbDirectoryBusy(true);
    setLocalNotice("");
    try {
      const directoryUri = await bindUsbBackupDirectory();
      const savedUri = directoryUri ?? await getUsbBackupDirectoryUri();
      setUsbBackupDirectoryBound(Boolean(savedUri));
      setLocalNotice(directoryUri
        ? "USB 自動備份資料夾已綁定；後續備份會直接寫入此資料夾。"
        : "未選擇資料夾；原有綁定設定維持不變。");
    } catch (error) {
      setLocalNotice(error instanceof Error ? error.message : "USB 備份資料夾設定失敗。");
    } finally {
      setUsbDirectoryBusy(false);
    }
  };

  const changeBootLaunchEnabled = (enabled: boolean) => {
    if (Platform.OS !== "android" || bootLaunchBusy) return;
    setBootLaunchBusy(true);
    setBootSettingsNotice("");
    try {
      setBootLaunchEnabled(enabled);
      setBootLaunchEnabledState(enabled);
      setBootSettingsNotice(enabled ? "開機提示已啟用並保存於 Android 本機。" : "開機提示已關閉並保存於 Android 本機。");
    } catch (error) {
      setBootSettingsNotice(error instanceof Error ? error.message : "開機提示設定失敗；請使用包含此原生模組的 Android build。就緒前設定維持原狀。");
    } finally {
      setBootLaunchBusy(false);
    }
  };

  const openDefaultHomeSettings = () => {
    setBootSettingsNotice("");
    try {
      openHomeAppSettings();
    } catch (error) {
      setBootSettingsNotice(error instanceof Error ? error.message : "無法開啟 Android 預設主畫面設定頁。");
    }
  };

  return <View style={styles.root}>
    <View style={styles.section}>
      <View style={styles.sectionHeader}><View style={styles.icon}><Text style={styles.iconText}>店</Text></View><View style={{ flex: 1 }}><Text style={styles.title}>商家基本資料</Text><Text style={styles.caption}>只保存在此裝置，並納入 USB 整機 JSON 備份。</Text></View></View>
      <Field label="商家／店家名稱" value={draft.businessName} onChange={(value) => update("businessName", value)} placeholder="例如：橘點餐飲" />
      <Field label="聯絡人" value={draft.contactName} onChange={(value) => update("contactName", value)} placeholder="選填" />
      <Field label="聯絡電話" value={draft.phone} onChange={(value) => update("phone", value)} placeholder="選填" keyboardType="phone-pad" />
      <Field label="Email" value={draft.email} onChange={(value) => update("email", value)} placeholder="選填" keyboardType="email-address" />
      <Field label="地址" value={draft.address} onChange={(value) => update("address", value)} placeholder="選填" />
      <Field label="統一編號" value={draft.taxId} onChange={(value) => update("taxId", value)} placeholder="選填" keyboardType="numeric" />
      <FeedbackPressable disabled={saving} onPress={() => void saveProfile()} style={[styles.primaryButton, saving && styles.disabled]}><Text style={styles.primaryText}>{saving ? "保存中…" : "保存商家資料"}</Text></FeedbackPressable>
      {!ownerConfigured && <View style={styles.ownerSetup}><Text style={styles.title}>店主登入</Text><Field label="店主姓名" value={ownerName} onChange={setOwnerName} placeholder="店主姓名" /><Field label="店主 PIN（4 位數）" value={ownerPin} onChange={(value) => setOwnerPin(value.replace(/\D/g, "").slice(0, 4))} placeholder="4 位數 PIN" keyboardType="numeric" secureTextEntry maxLength={4} /><FeedbackPressable disabled={ownerSaving || !ownerName.trim() || !/^\d{4}$/.test(ownerPin)} onPress={() => void configureOwner()} style={[styles.primaryButton, (ownerSaving || !ownerName.trim() || !/^\d{4}$/.test(ownerPin)) && styles.disabled]}><Text style={styles.primaryText}>{ownerSaving ? "保存中…" : "保存店主登入"}</Text></FeedbackPressable></View>}
      {!!localNotice && <Text accessibilityLiveRegion="polite" style={styles.notice}>{localNotice}</Text>}
    </View>

    <View style={styles.section}>
      <View style={styles.sectionHeader}><View style={[styles.icon, styles.backupIcon]}><Text style={[styles.iconText, { color: C.green }]}>ID</Text></View><View style={{ flex: 1 }}><Text style={styles.title}>總部／小助手菜單同步</Text><Text style={styles.caption}>此 storeId 由目前商家登入資料保存，主機、總部與小助手需使用相同識別碼。</Text></View></View>
      <Text selectable style={styles.backupBindingStatus}>目前 storeId：{storeId?.trim() || "尚未登入雲端商家帳號"}</Text>
      <FeedbackPressable disabled={!storeId || menuSyncBusy} onPress={() => void onManualMenuSync()} style={[styles.secondaryButton, (!storeId || menuSyncBusy) && styles.disabled]}><Text style={styles.secondaryText}>{menuSyncBusy ? "正在比較並同步菜單…" : "手動同步菜單"}</Text></FeedbackPressable>
      {!!menuSyncNotice && <Text accessibilityLiveRegion="polite" style={styles.notice}>{menuSyncNotice}</Text>}
    </View>

    <View style={styles.section}>
      <View style={styles.sectionHeader}><View style={[styles.icon, styles.backupIcon]}><Text style={[styles.iconText, { color: C.green }]}>開機</Text></View><View style={{ flex: 1 }}><Text style={styles.title}>開機啟動與預設主畫面</Text><Text style={styles.caption}>預設關閉。Android 10 以上限制背景直接啟動畫面，重開機後改以通知提示開啟；通知權限或廠商省電政策可能影響提示。</Text></View></View>
      <View style={styles.bootToggleRow}><View style={{ flex: 1 }}><Text style={styles.label}>開機自動進入點餐畫面（Android 10+ 以通知提示）</Text><Text style={styles.caption}>此開關保存在 Android 本機；Android 10 以上需由使用者點擊通知開啟，不會自動授予預設主畫面角色。</Text></View><Switch accessibilityLabel="開機自動進入點餐畫面" value={bootLaunchEnabled} disabled={Platform.OS !== "android" || bootLaunchBusy} onValueChange={changeBootLaunchEnabled} trackColor={{ false: C.line, true: C.orange }} thumbColor="white" /></View>
      <FeedbackPressable disabled={Platform.OS !== "android"} onPress={openDefaultHomeSettings} style={[styles.secondaryButton, Platform.OS !== "android" && styles.disabled]}><Text style={styles.secondaryText}>設定預設主畫面（HOME Launcher）</Text></FeedbackPressable>
      {!!bootSettingsNotice && <Text accessibilityLiveRegion="polite" style={styles.notice}>{bootSettingsNotice}</Text>}
    </View>

    <View style={styles.section}>
      <View style={styles.sectionHeader}><View style={[styles.icon, styles.backupIcon]}><Text style={[styles.iconText, { color: C.green }]}>USB</Text></View><View style={{ flex: 1 }}><Text style={styles.title}>整機資料備份／換機還原</Text><Text style={styles.caption}>使用 Android SAF 本機／USB 資料夾，並同步到已授權的 OrangePOS 共享目錄；不使用雲端硬碟或系統分享。</Text></View></View>
      <Text style={styles.backupBindingStatus}>USB 自動備份資料夾：{usbBackupDirectoryBound ? "已綁定" : "未設定"}</Text>
      <FeedbackPressable disabled={busy || usbDirectoryBusy || Platform.OS !== "android"} onPress={() => void configureUsbBackupDirectory()} style={[styles.secondaryButton, (busy || usbDirectoryBusy || Platform.OS !== "android") && styles.disabled]}><Text style={styles.secondaryText}>{usbDirectoryBusy ? "正在設定資料夾…" : "設定 USB 自動備份資料夾"}</Text></FeedbackPressable>
      <FeedbackPressable disabled={busy} onPress={() => void onUsbBackup()} style={[styles.primaryButton, busy && styles.disabled]}><Text style={styles.primaryText}>{busy ? "處理中…" : "備份整機資料至 USB（JSON + Excel CSV）"}</Text></FeedbackPressable>
      <FeedbackPressable disabled={busy} onPress={() => void onScanUsbRestore()} style={[styles.secondaryButton, busy && styles.disabled]}><Text style={styles.secondaryText}>掃描 USB 最新備份並還原</Text></FeedbackPressable>
      <FeedbackPressable disabled={busy} onPress={() => void onManualUsbRestore()} style={[styles.secondaryButton, busy && styles.disabled]}><Text style={styles.secondaryText}>手動選取 JSON 備份還原</Text></FeedbackPressable>
      {!!notice && <Text accessibilityLiveRegion="polite" style={styles.notice}>{notice}</Text>}
      <Text style={styles.warning}>每次只保留最新一組：OrangePOS_全機備份_YYYYMMDD.json 與 OrangePOS_營業報表明細_YYYYMMDD.csv（CSV 含 UTF-8 BOM，可用 Excel 開啟）。JSON 包含店舖資料、商品圖片、銷售單據與電子發票設定／發票快照、員工 PIN 憑證、打卡紀錄及設備設定；不包含本機主授權或二次模組授權。換機前請先以新申請碼完成新主機主授權；還原會先顯示店名與備份時間並要求 PIN 確認。亦支援讀取舊版 OrangePOS_FullBackup_YYYYMMDD_HHmm.json。</Text>
    </View>

    <Text style={styles.caption}>版本：v{Constants.expoConfig?.version ?? "1.0.76"} · {Platform.OS === "android" ? "Android 本機文件存取" : "USB 備份功能僅支援 Android"}</Text>
  </View>;
}

function Field({ label, value, onChange, placeholder, keyboardType, secureTextEntry = false, maxLength }: { label: string; value: string; onChange: (value: string) => void; placeholder: string; keyboardType?: "default" | "numeric" | "phone-pad" | "email-address"; secureTextEntry?: boolean; maxLength?: number }) {
  const Input = keyboardType === "numeric" || keyboardType === "phone-pad" ? AppNumericInput : TextInput;
  return <View style={styles.field}><Text style={styles.label}>{label}</Text><Input value={value} onChangeText={onChange} placeholder={placeholder} keyboardType={keyboardType} mode={keyboardType === "phone-pad" ? "phone" : "integer"} secureTextEntry={secureTextEntry} maxLength={maxLength} autoCapitalize={keyboardType === "email-address" ? "none" : "sentences"} autoCorrect={keyboardType !== "email-address"} style={styles.input} /></View>;
}

const styles = StyleSheet.create({
  root: { gap: 12, paddingBottom: Platform.OS === "web" ? 96 : 24 },
  section: { backgroundColor: "#FFFEFC", borderWidth: 1, borderColor: C.line, borderRadius: 14, padding: 14, gap: 10 },
  ownerSetup: { borderTopWidth: 1, borderTopColor: C.line, paddingTop: 12, gap: 8 },
  sectionHeader: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 2 },
  icon: { width: 34, height: 34, borderRadius: 10, backgroundColor: C.pale, alignItems: "center", justifyContent: "center" },
  backupIcon: { backgroundColor: "#EFF7F1" },
  remoteIcon: { backgroundColor: "#EFF7F1" },
  iconText: { color: C.orangeDark, fontSize: 12, fontWeight: "900" },
  title: { color: C.ink, fontSize: 15, fontWeight: "900" },
  caption: { color: C.muted, fontSize: 10, lineHeight: 15, marginTop: 2 },
  label: { color: C.ink, fontSize: 11, fontWeight: "800" },
  field: { gap: 4 },
  input: { minHeight: 40, borderWidth: 1, borderColor: C.line, borderRadius: 9, paddingHorizontal: 10, paddingVertical: 8, color: C.ink, backgroundColor: "white", fontSize: 12 },
  primaryButton: { minHeight: 42, borderRadius: 10, backgroundColor: C.orange, alignItems: "center", justifyContent: "center", paddingHorizontal: 12, marginTop: 3 },
  primaryText: { color: "white", fontSize: 12, fontWeight: "900", textAlign: "center" },
  secondaryButton: { minHeight: 42, borderRadius: 10, borderWidth: 1, borderColor: C.line, backgroundColor: "white", alignItems: "center", justifyContent: "center", paddingHorizontal: 12 },
  secondaryText: { color: C.ink, fontSize: 12, fontWeight: "900", textAlign: "center" },
  backupBindingStatus: { color: C.ink, fontSize: 11, fontWeight: "800" },
  bootToggleRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 4 },
  disabled: { opacity: 0.55 },
  notice: { color: C.green, fontSize: 11, fontWeight: "700", lineHeight: 16 },
  warning: { color: C.muted, fontSize: 10, lineHeight: 16, backgroundColor: "#FFF8EF", borderRadius: 9, padding: 9 },
});
