import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import { isEngineerMasterCode } from "@/lib/pos/engineer-access";
import type { ScanOrderAlertSoundMode } from "@/lib/pos/types";
import { useState } from "react";
import { AdaptiveText as Text, AdaptiveTextInput as TextInput } from "@/components/pos/AdaptiveTypography";
import { Modal, Platform, StyleSheet, Switch, View } from "react-native";
import { AppNumericInput } from "@/components/pos/AppNumericInput";

export type OrangeHelperSettingsProps = {
  remoteOrderDirectoryBound: boolean;
  remoteOrderSyncEnabled: boolean;
  remoteOrderSyncBusy: boolean;
  remoteOrderSyncNotice: string;
  onConfigureRemoteOrderDirectory: () => Promise<void>;
  onSetRemoteOrderSyncEnabled: (enabled: boolean) => Promise<void>;
  scanOrderAlertSoundEnabled?: boolean;
  scanOrderAlertSoundMode?: ScanOrderAlertSoundMode;
  onSetScanOrderAlertSoundEnabled: (enabled: boolean) => Promise<void>;
  onSetScanOrderAlertSoundMode: (mode: ScanOrderAlertSoundMode) => Promise<void>;
  onTestScanOrderAlertSound: (mode: ScanOrderAlertSoundMode) => Promise<void>;
};

const C = { orange: "#F15A24", orangeDark: "#CE4B1D", ink: "#292724", muted: "#8A8580", line: "#E2DED7", green: "#3B8D65", pale: "#FFF0E8" };
const SOUND_MODES: { value: ScanOrderAlertSoundMode; label: string }[] = [
  { value: "voice1", label: "溫和清晰（有新的掃碼訂單，請您確認）" },
  { value: "voice2", label: "活潑親切（新訂單來囉，請查看訂單內容）" },
  { value: "doorbell", label: "柔和叮咚（叮咚，您有一筆新的訂單）" },
  { value: "kitchen", label: "明快提醒（廚房注意，新訂單請立即處理）" },
];

export function OrangeHelperSettings({
  remoteOrderDirectoryBound,
  remoteOrderSyncEnabled,
  remoteOrderSyncBusy,
  remoteOrderSyncNotice,
  onConfigureRemoteOrderDirectory,
  onSetRemoteOrderSyncEnabled,
  scanOrderAlertSoundEnabled = true,
  scanOrderAlertSoundMode = "voice1",
  onSetScanOrderAlertSoundEnabled,
  onSetScanOrderAlertSoundMode,
  onTestScanOrderAlertSound,
}: OrangeHelperSettingsProps) {
  const [folderManagementUnlocked, setFolderManagementUnlocked] = useState(false);
  const [unlockModalVisible, setUnlockModalVisible] = useState(false);
  const [engineerPassword, setEngineerPassword] = useState("");
  const [unlockError, setUnlockError] = useState("");
  const [soundModeMenuOpen, setSoundModeMenuOpen] = useState(false);
  const [soundTestBusy, setSoundTestBusy] = useState(false);
  const [localNotice, setLocalNotice] = useState("");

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

  const runSettingChange = async (action: () => Promise<void>, fallback: string) => {
    setLocalNotice("");
    try {
      await action();
    } catch (error) {
      setLocalNotice(error instanceof Error ? error.message : fallback);
    }
  };

  const testSound = async () => {
    if (soundTestBusy) return;
    setSoundTestBusy(true);
    setLocalNotice("");
    try {
      await onTestScanOrderAlertSound(scanOrderAlertSoundMode);
      setLocalNotice("已送出提示音試聽；若未聽見，請確認平板媒體／警示音量。");
    } catch (error) {
      setLocalNotice(error instanceof Error ? error.message : "提示音試聽失敗。");
    } finally {
      setSoundTestBusy(false);
    }
  };

  const selectedSoundLabel = SOUND_MODES.find(({ value }) => value === scanOrderAlertSoundMode)?.label ?? SOUND_MODES[0]!.label;

  return <View style={styles.root}>
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <View style={styles.helperMark}><View style={styles.helperDot} /></View>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>橘點小助手</Text>
          <Text style={styles.caption}>管理遠端共享資料夾與掃碼新單提示音。</Text>
        </View>
      </View>
      <Text style={styles.subheading}>遠端接單共享資料夾</Text>
      <Text style={styles.caption}>Android SAF 一次授權後，在背景同步菜單、匯入外部訂單及輸出取餐通知。</Text>
      {!folderManagementUnlocked ? <View style={styles.lockedFolderBox}>
        <Text style={styles.statusText}>{remoteOrderDirectoryBound ? "OrangePOS 共享資料夾：已授權保護中（需輸入工程師密碼解鎖修改）" : "OrangePOS 共享資料夾：未授權保護中（需輸入工程師密碼解鎖設定）"}</Text>
        <FeedbackPressable onPress={() => { setUnlockError(""); setEngineerPassword(""); setUnlockModalVisible(true); }} style={styles.secondaryButton}><Text style={styles.secondaryText}>解鎖共用資料夾管理</Text></FeedbackPressable>
      </View> : <>
        <View style={styles.folderStatusRow}>
          <Text style={styles.statusText}>OrangePOS 共享資料夾：{remoteOrderDirectoryBound ? "已授權" : "未授權"}</Text>
          <FeedbackPressable onPress={lockFolderManagement} style={styles.lockButton}><Text style={styles.lockButtonText}>重新上鎖</Text></FeedbackPressable>
        </View>
        <FeedbackPressable disabled={remoteOrderSyncBusy || Platform.OS !== "android"} onPress={() => void runSettingChange(onConfigureRemoteOrderDirectory, "共享資料夾設定失敗。")} style={[styles.secondaryButton, (remoteOrderSyncBusy || Platform.OS !== "android") && styles.disabled]}><Text style={styles.secondaryText}>{remoteOrderSyncBusy ? "正在授權資料夾…" : "設定 Download/OrangePOS 共享資料夾"}</Text></FeedbackPressable>
        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>背景自動接收外部訂單</Text>
            <Text style={styles.caption}>{remoteOrderSyncEnabled ? "已啟用：每 2 秒掃描 incoming_orders；匯入為掛單，不覆蓋前台購物車。" : "未啟用：不會自動掃描 incoming_orders。"}</Text>
          </View>
          <Switch value={remoteOrderSyncEnabled} disabled={remoteOrderSyncBusy || !remoteOrderDirectoryBound || Platform.OS !== "android"} onValueChange={(enabled) => void runSettingChange(() => onSetRemoteOrderSyncEnabled(enabled), "共享資料夾同步設定失敗。")} trackColor={{ false: "#D9D4CE", true: "#9BCDB0" }} thumbColor={remoteOrderSyncEnabled ? C.green : "#F4F3F0"} />
        </View>
        <Text style={styles.warning}>選取 Download 或 OrangePOS 後，App 會檢查並重用同名資料夾，不會重複建立編號目錄。通知取餐時輸出 ready_orders/ready_{"{訂單編號}"}.json；商品、分類或客製化資料變更後即時覆寫 menu_sync.json。Android 強制停止 App、重開機或廠牌電池限制可能中斷背景服務；運作時會顯示常駐通知。</Text>
        {!!remoteOrderSyncNotice && <Text accessibilityLiveRegion="polite" style={styles.notice}>{remoteOrderSyncNotice}</Text>}
      </>}
      {!!localNotice && <Text accessibilityLiveRegion="polite" style={styles.notice}>{localNotice}</Text>}
    </View>

    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <View style={[styles.icon, styles.soundIcon]}><Text style={[styles.iconText, { color: C.green }]}>音</Text></View>
        <View style={{ flex: 1 }}>
          <Text style={styles.subheading}>掃碼新單提示音</Text>
          <Text style={styles.caption}>選擇新掃碼單與追加合併單的提示音；設定由外層自動保存。</Text>
        </View>
      </View>
      <View style={styles.switchRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.label}>新單提示音</Text>
          <Text style={styles.caption}>{scanOrderAlertSoundEnabled ? "已開啟；新單通知會播放提示音。" : "已關閉；新單通知仍可顯示，但不播放提示音。"}</Text>
        </View>
        <Switch value={scanOrderAlertSoundEnabled} onValueChange={(enabled) => void runSettingChange(() => onSetScanOrderAlertSoundEnabled(enabled), "提示音設定保存失敗。")} trackColor={{ false: "#D9D4CE", true: "#9BCDB0" }} thumbColor={scanOrderAlertSoundEnabled ? C.green : "#F4F3F0"} />
      </View>
      <Text style={styles.label}>提示音模式</Text>
      <FeedbackPressable accessibilityRole="button" accessibilityState={{ expanded: soundModeMenuOpen }} onPress={() => setSoundModeMenuOpen((open) => !open)} style={styles.modeButton}><Text style={styles.modeButtonText}>{selectedSoundLabel}</Text><Text style={styles.chevron}>{soundModeMenuOpen ? "⌃" : "⌄"}</Text></FeedbackPressable>
      {soundModeMenuOpen && <View style={styles.modeMenu}>{SOUND_MODES.map(({ value, label }) => <FeedbackPressable key={value} accessibilityRole="radio" accessibilityState={{ selected: scanOrderAlertSoundMode === value }} onPress={() => { setSoundModeMenuOpen(false); void runSettingChange(() => onSetScanOrderAlertSoundMode(value), "提示音模式保存失敗。"); }} style={[styles.modeOption, scanOrderAlertSoundMode === value && styles.modeOptionSelected]}><Text style={[styles.modeOptionText, scanOrderAlertSoundMode === value && styles.modeOptionTextSelected]}>{label}</Text>{scanOrderAlertSoundMode === value && <Text style={styles.selectedMark}>✓</Text>}</FeedbackPressable>)}</View>}
      <FeedbackPressable disabled={soundTestBusy || Platform.OS !== "android"} onPress={() => void testSound()} style={[styles.secondaryButton, (soundTestBusy || Platform.OS !== "android") && styles.disabled]}><Text style={styles.secondaryText}>{soundTestBusy ? "試聽中…" : `試聽提示音：${selectedSoundLabel}`}</Text></FeedbackPressable>
      {!!localNotice && <Text accessibilityLiveRegion="polite" style={styles.notice}>{localNotice}</Text>}
    </View>

    <Modal visible={unlockModalVisible} transparent animationType="fade" onRequestClose={() => { setUnlockModalVisible(false); setEngineerPassword(""); setUnlockError(""); }}>
      <View style={styles.modalBackdrop}><View style={styles.modalCard}>
        <Text style={styles.title}>解鎖共用資料夾管理</Text>
        <Text style={styles.caption}>請輸入工程師管理密碼；離開此頁面後會自動重新上鎖。</Text>
        <AppNumericInput autoFocus value={engineerPassword} onChangeText={(value) => setEngineerPassword(value.replace(/\D/g, "").slice(0, 8))} keyboardType="number-pad" secureTextEntry maxLength={8} placeholder="工程師管理密碼" style={styles.input} />
        {!!unlockError && <Text style={styles.error}>{unlockError}</Text>}
        <View style={styles.modalActions}>
          <FeedbackPressable onPress={() => { setUnlockModalVisible(false); setEngineerPassword(""); setUnlockError(""); }} style={[styles.secondaryButton, { flex: 1 }]}><Text style={styles.secondaryText}>取消</Text></FeedbackPressable>
          <FeedbackPressable disabled={engineerPassword.length !== 8} onPress={unlockFolderManagement} style={[styles.primaryButton, { flex: 1 }, engineerPassword.length !== 8 && styles.disabled]}><Text style={styles.primaryText}>確認解鎖</Text></FeedbackPressable>
        </View>
      </View></View>
    </Modal>
  </View>;
}

const styles = StyleSheet.create({
  root: { gap: 12, paddingBottom: Platform.OS === "web" ? 24 : 12 },
  section: { backgroundColor: "#FFFEFC", borderWidth: 1, borderColor: C.line, borderRadius: 14, padding: 14, gap: 10 },
  sectionHeader: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 2 },
  helperMark: { width: 34, height: 34, borderRadius: 10, backgroundColor: C.pale, alignItems: "center", justifyContent: "center" },
  helperDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: C.orange },
  icon: { width: 34, height: 34, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  soundIcon: { backgroundColor: "#EFF7F1" },
  iconText: { fontSize: 12, fontWeight: "900" },
  title: { color: C.ink, fontSize: 15, fontWeight: "900" },
  subheading: { color: C.ink, fontSize: 13, fontWeight: "900" },
  caption: { color: C.muted, fontSize: 10, lineHeight: 15, marginTop: 2 },
  label: { color: C.ink, fontSize: 11, fontWeight: "800" },
  statusText: { color: C.ink, fontSize: 11, fontWeight: "800", flex: 1 },
  input: { minHeight: 40, borderWidth: 1, borderColor: C.line, borderRadius: 9, paddingHorizontal: 10, paddingVertical: 8, color: C.ink, backgroundColor: "white", fontSize: 12 },
  primaryButton: { minHeight: 42, borderRadius: 10, backgroundColor: C.orange, alignItems: "center", justifyContent: "center", paddingHorizontal: 12, marginTop: 3 },
  primaryText: { color: "white", fontSize: 12, fontWeight: "900", textAlign: "center" },
  secondaryButton: { minHeight: 42, borderRadius: 10, borderWidth: 1, borderColor: C.line, backgroundColor: "white", alignItems: "center", justifyContent: "center", paddingHorizontal: 12 },
  secondaryText: { color: C.ink, fontSize: 12, fontWeight: "900", textAlign: "center" },
  lockedFolderBox: { borderWidth: 1, borderColor: C.line, borderRadius: 10, padding: 10, gap: 9, backgroundColor: "#FBFAF8" },
  folderStatusRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  lockButton: { minHeight: 32, borderWidth: 1, borderColor: C.line, borderRadius: 8, paddingHorizontal: 10, alignItems: "center", justifyContent: "center" },
  lockButtonText: { color: C.orangeDark, fontSize: 10, fontWeight: "900" },
  switchRow: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 2 },
  modeButton: { minHeight: 42, borderWidth: 1, borderColor: C.line, backgroundColor: "white", borderRadius: 9, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  modeButtonText: { color: C.ink, fontSize: 12, fontWeight: "800" },
  chevron: { color: C.orangeDark, fontSize: 16, fontWeight: "900" },
  modeMenu: { borderWidth: 1, borderColor: C.line, borderRadius: 9, overflow: "hidden", backgroundColor: "white" },
  modeOption: { minHeight: 40, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  modeOptionSelected: { backgroundColor: C.pale },
  modeOptionText: { color: C.ink, fontSize: 11, fontWeight: "700" },
  modeOptionTextSelected: { color: C.orangeDark, fontWeight: "900" },
  selectedMark: { color: C.orangeDark, fontSize: 13, fontWeight: "900" },
  disabled: { opacity: 0.55 },
  notice: { color: C.green, fontSize: 11, fontWeight: "700", lineHeight: 16 },
  error: { color: "#B42318", fontSize: 11, fontWeight: "700" },
  warning: { color: C.muted, fontSize: 10, lineHeight: 16, backgroundColor: "#FFF8EF", borderRadius: 9, padding: 9 },
  modalBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "center", alignItems: "center", padding: 20 },
  modalCard: { width: "100%", maxWidth: 420, backgroundColor: "white", borderRadius: 14, padding: 18, gap: 12 },
  modalActions: { flexDirection: "row", gap: 10 },
});
