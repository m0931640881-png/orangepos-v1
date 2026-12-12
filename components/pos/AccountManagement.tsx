import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import { isEngineerMasterCode } from "@/lib/pos/engineer-access";
import { bindUsbBackupDirectory, getUsbBackupDirectoryUri } from "@/lib/pos/usb-storage";
import type { MerchantProfile } from "@/lib/pos/types";
import { useEffect, useState } from "react";
import { Modal, Platform, StyleSheet, Switch, Text, TextInput, View } from "react-native";

const blankProfile: MerchantProfile = { businessName: "", contactName: "", phone: "", email: "", address: "", taxId: "" };

type Props = {
  merchantProfile?: MerchantProfile;
  busy: boolean;
  notice: string;
  onSaveMerchant: (profile: MerchantProfile) => Promise<void>;
  onUsbBackup: () => Promise<void>;
  onScanUsbRestore: () => Promise<void>;
  onManualUsbRestore: () => Promise<void>;
  remoteOrderDirectoryBound: boolean;
  remoteOrderSyncEnabled: boolean;
  remoteOrderSyncBusy: boolean;
  remoteOrderSyncNotice: string;
  onConfigureRemoteOrderDirectory: () => Promise<void>;
  onSetRemoteOrderSyncEnabled: (enabled: boolean) => Promise<void>;
  scanOrderAlertSoundEnabled: boolean;
  onSetScanOrderAlertSoundEnabled: (enabled: boolean) => Promise<void>;
  onTestScanOrderAlertSound: () => Promise<void>;
  ownerConfigured: boolean;
  onConfigureOwner: (name: string, pin: string) => Promise<unknown>;
};

const C = { orange: "#F15A24", orangeDark: "#CE4B1D", ink: "#292724", muted: "#8A8580", line: "#E2DED7", green: "#3B8D65", pale: "#FFF0E8" };

export function AccountManagement({ merchantProfile, busy, notice, onSaveMerchant, onUsbBackup, onScanUsbRestore, onManualUsbRestore, remoteOrderDirectoryBound, remoteOrderSyncEnabled, remoteOrderSyncBusy, remoteOrderSyncNotice, onConfigureRemoteOrderDirectory, onSetRemoteOrderSyncEnabled, scanOrderAlertSoundEnabled, onSetScanOrderAlertSoundEnabled, onTestScanOrderAlertSound, ownerConfigured, onConfigureOwner }: Props) {
  const [draft, setDraft] = useState<MerchantProfile>(merchantProfile ?? blankProfile);
  const [previousMerchantProfile, setPreviousMerchantProfile] = useState(merchantProfile);
  const [saving, setSaving] = useState(false);
  const [ownerName, setOwnerName] = useState("");
  const [ownerPin, setOwnerPin] = useState("");
  const [ownerSaving, setOwnerSaving] = useState(false);
  const [localNotice, setLocalNotice] = useState("");
  const [usbBackupDirectoryBound, setUsbBackupDirectoryBound] = useState(false);
  const [usbDirectoryBusy, setUsbDirectoryBusy] = useState(false);
  const [folderManagementUnlocked, setFolderManagementUnlocked] = useState(false);
  const [unlockModalVisible, setUnlockModalVisible] = useState(false);
  const [engineerPassword, setEngineerPassword] = useState("");
  const [unlockError, setUnlockError] = useState("");
  const [soundTestBusy, setSoundTestBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void getUsbBackupDirectoryUri()
      .then((uri) => { if (active) setUsbBackupDirectoryBound(Boolean(uri)); })
      .catch(() => { if (active) setUsbBackupDirectoryBound(false); });
    return () => { active = false; };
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

  const unlockFolderManagement = () => {
    if (!isEngineerMasterCode(engineerPassword)) {
      setUnlockError("工程師管理密碼錯誤，設定仍保持鎖定。");
      return;
    }
    setFolderManagementUnlocked(true);
    setEngineerPassword("");
    setUnlockError("");
    setUnlockModalVisible(false);
  };

  const lockFolderManagement = () => {
    setFolderManagementUnlocked(false);
    setEngineerPassword("");
    setUnlockError("");
  };

  const testScanOrderSound = async () => {
    if (soundTestBusy) return;
    setSoundTestBusy(true);
    setLocalNotice("");
    try {
      await onTestScanOrderAlertSound();
      setLocalNotice("已送出新單提示音測試；若未聽見，請確認平板媒體／警示音量。");
    } catch (error) {
      setLocalNotice(error instanceof Error ? error.message : "提示音測試失敗。");
    } finally {
      setSoundTestBusy(false);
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
      {!ownerConfigured && <View style={styles.ownerSetup}><Text style={styles.title}>店主登入</Text><Field label="店主姓名" value={ownerName} onChange={setOwnerName} placeholder="店主姓名" /><Field label="店主 PIN（4 位數）" value={ownerPin} onChange={(value) => setOwnerPin(value.replace(/\D/g, "").slice(0, 4))} placeholder="4 位數 PIN" keyboardType="numeric" /><FeedbackPressable disabled={ownerSaving || !ownerName.trim() || !/^\d{4}$/.test(ownerPin)} onPress={() => void configureOwner()} style={[styles.primaryButton, (ownerSaving || !ownerName.trim() || !/^\d{4}$/.test(ownerPin)) && styles.disabled]}><Text style={styles.primaryText}>{ownerSaving ? "保存中…" : "保存店主登入"}</Text></FeedbackPressable></View>}
      {!!localNotice && <Text accessibilityLiveRegion="polite" style={styles.notice}>{localNotice}</Text>}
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

    <View style={styles.section}>
      <View style={styles.sectionHeader}><View style={[styles.icon, styles.remoteIcon]}><Text style={[styles.iconText, { color: C.green }]}>同步</Text></View><View style={{ flex: 1 }}><Text style={styles.title}>遠端接單助手共享資料夾</Text><Text style={styles.caption}>Android SAF 一次授權後，在背景同步菜單、匯入外部訂單及輸出取餐通知。</Text></View></View>
      {!folderManagementUnlocked ? <View style={styles.lockedFolderBox}>
        <Text style={styles.backupBindingStatus}>{remoteOrderDirectoryBound ? "OrangePOS 共享資料夾：已授權保護中（需輸入工程師密碼解鎖修改）" : "OrangePOS 共享資料夾：未授權保護中（需輸入工程師密碼解鎖設定）"}</Text>
        <FeedbackPressable onPress={() => { setUnlockError(""); setEngineerPassword(""); setUnlockModalVisible(true); }} style={styles.secondaryButton}><Text style={styles.secondaryText}>解鎖共用資料夾管理</Text></FeedbackPressable>
      </View> : <>
        <View style={styles.folderStatusRow}><Text style={styles.backupBindingStatus}>OrangePOS 共享資料夾：{remoteOrderDirectoryBound ? "已授權" : "未授權"}</Text><FeedbackPressable onPress={lockFolderManagement} style={styles.lockButton}><Text style={styles.lockButtonText}>重新上鎖</Text></FeedbackPressable></View>
        <FeedbackPressable disabled={remoteOrderSyncBusy || Platform.OS !== "android"} onPress={() => void onConfigureRemoteOrderDirectory()} style={[styles.secondaryButton, (remoteOrderSyncBusy || Platform.OS !== "android") && styles.disabled]}><Text style={styles.secondaryText}>{remoteOrderSyncBusy ? "正在授權資料夾…" : "設定 Download/OrangePOS 共享資料夾"}</Text></FeedbackPressable>
        <View style={styles.syncSwitchRow}><View style={{ flex: 1 }}><Text style={styles.label}>背景自動接收外部訂單</Text><Text style={styles.caption}>{remoteOrderSyncEnabled ? "已啟用：每 2 秒掃描 incoming_orders；匯入為掛單，不覆蓋前台購物車。" : "未啟用：不會自動掃描 incoming_orders。"}</Text></View><Switch value={remoteOrderSyncEnabled} disabled={remoteOrderSyncBusy || !remoteOrderDirectoryBound || Platform.OS !== "android"} onValueChange={(enabled) => void onSetRemoteOrderSyncEnabled(enabled).catch((error) => setLocalNotice(error instanceof Error ? error.message : "共享資料夾同步設定失敗。"))} trackColor={{ false: "#D9D4CE", true: "#9BCDB0" }} thumbColor={remoteOrderSyncEnabled ? C.green : "#F4F3F0"} /></View>
        <Text style={styles.warning}>選取 Download 或 OrangePOS 後，App 會檢查並重用同名資料夾，不會重複建立編號目錄。通知取餐時輸出 ready_orders/ready_{"{訂單編號}"}.json；商品、分類或客製化資料變更後即時覆寫 menu_sync.json。Android 強制停止 App、重開機或廠牌電池限制可能中斷背景服務；運作時會顯示常駐通知。</Text>
        {!!remoteOrderSyncNotice && <Text accessibilityLiveRegion="polite" style={styles.notice}>{remoteOrderSyncNotice}</Text>}
      </>}
    </View>

    <View style={styles.section}>
      <View style={styles.sectionHeader}><View style={[styles.icon, styles.backupIcon]}><Text style={[styles.iconText, { color: C.green }]}>音</Text></View><View style={{ flex: 1 }}><Text style={styles.title}>掃碼新單提示音</Text><Text style={styles.caption}>Android 使用原生 ToneGenerator 播放雙聲提示，不依賴網路音源或 Google Play 服務。</Text></View></View>
      <View style={styles.syncSwitchRow}><View style={{ flex: 1 }}><Text style={styles.label}>新單提示音</Text><Text style={styles.caption}>{scanOrderAlertSoundEnabled ? "已開啟；新掃碼單與追加合併單會播放提示音。" : "已關閉；新單通知仍可顯示，但不播放提示音。"}</Text></View><Switch value={scanOrderAlertSoundEnabled} onValueChange={(enabled) => void onSetScanOrderAlertSoundEnabled(enabled).catch((error) => setLocalNotice(error instanceof Error ? error.message : "提示音設定保存失敗。"))} trackColor={{ false: "#D9D4CE", true: "#9BCDB0" }} thumbColor={scanOrderAlertSoundEnabled ? C.green : "#F4F3F0"} /></View>
      <FeedbackPressable disabled={soundTestBusy || Platform.OS !== "android"} onPress={() => void testScanOrderSound()} style={[styles.secondaryButton, (soundTestBusy || Platform.OS !== "android") && styles.disabled]}><Text style={styles.secondaryText}>{soundTestBusy ? "測試中…" : "測試提示音"}</Text></FeedbackPressable>
      {!!localNotice && <Text accessibilityLiveRegion="polite" style={styles.notice}>{localNotice}</Text>}
    </View>

    <Text style={styles.caption}>版本：v1.0.56 · {Platform.OS === "android" ? "Android 本機文件存取" : "USB 備份功能僅支援 Android"}</Text>

    <Modal visible={unlockModalVisible} transparent animationType="fade" onRequestClose={() => { setUnlockModalVisible(false); setEngineerPassword(""); setUnlockError(""); }}>
      <View style={styles.modalBackdrop}><View style={styles.modalCard}>
        <Text style={styles.title}>解鎖共用資料夾管理</Text>
        <Text style={styles.caption}>請輸入工程師管理密碼；離開帳號管理頁面後會自動重新上鎖。</Text>
        <TextInput autoFocus value={engineerPassword} onChangeText={(value) => setEngineerPassword(value.replace(/\D/g, "").slice(0, 8))} keyboardType="number-pad" secureTextEntry maxLength={8} placeholder="工程師管理密碼" style={styles.input} />
        {!!unlockError && <Text style={styles.error}>{unlockError}</Text>}
        <View style={styles.modalActions}>
          <FeedbackPressable onPress={() => { setUnlockModalVisible(false); setEngineerPassword(""); setUnlockError(""); }} style={[styles.secondaryButton, { flex: 1 }]}><Text style={styles.secondaryText}>取消</Text></FeedbackPressable>
          <FeedbackPressable disabled={engineerPassword.length !== 8} onPress={unlockFolderManagement} style={[styles.primaryButton, { flex: 1 }, engineerPassword.length !== 8 && styles.disabled]}><Text style={styles.primaryText}>確認解鎖</Text></FeedbackPressable>
        </View>
      </View></View>
    </Modal>
  </View>;
}

function Field({ label, value, onChange, placeholder, keyboardType }: { label: string; value: string; onChange: (value: string) => void; placeholder: string; keyboardType?: "default" | "numeric" | "phone-pad" | "email-address" }) {
  return <View style={styles.field}><Text style={styles.label}>{label}</Text><TextInput value={value} onChangeText={onChange} placeholder={placeholder} keyboardType={keyboardType} autoCapitalize={keyboardType === "email-address" ? "none" : "sentences"} autoCorrect={keyboardType !== "email-address"} style={styles.input} /></View>;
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
  syncSwitchRow: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 2 },
  lockedFolderBox: { borderWidth: 1, borderColor: C.line, borderRadius: 10, padding: 10, gap: 9, backgroundColor: "#FBFAF8" },
  folderStatusRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  lockButton: { minHeight: 32, borderWidth: 1, borderColor: C.line, borderRadius: 8, paddingHorizontal: 10, alignItems: "center", justifyContent: "center" },
  lockButtonText: { color: C.orangeDark, fontSize: 10, fontWeight: "900" },
  disabled: { opacity: 0.55 },
  notice: { color: C.green, fontSize: 11, fontWeight: "700", lineHeight: 16 },
  error: { color: "#B42318", fontSize: 11, fontWeight: "700" },
  warning: { color: C.muted, fontSize: 10, lineHeight: 16, backgroundColor: "#FFF8EF", borderRadius: 9, padding: 9 },
  modalBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "center", alignItems: "center", padding: 20 },
  modalCard: { width: "100%", maxWidth: 420, backgroundColor: "white", borderRadius: 14, padding: 18, gap: 12 },
  modalActions: { flexDirection: "row", gap: 10 },
});
