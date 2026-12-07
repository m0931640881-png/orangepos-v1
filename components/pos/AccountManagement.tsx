import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import { useState } from "react";
import { Platform, StyleSheet, Text, TextInput, View } from "react-native";
import type { EmailRecipientGroups, MerchantProfile } from "@/lib/pos/types";

const blankProfile: MerchantProfile = { businessName: "", contactName: "", phone: "", email: "", address: "", taxId: "" };
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Props = {
  merchantProfile?: MerchantProfile;
  emailGroups: EmailRecipientGroups;
  busy: boolean;
  notice: string;
  onSaveMerchant: (profile: MerchantProfile) => Promise<void>;
  onBackupAndEmail: (recipients: string[], profile: MerchantProfile) => Promise<void>;
  onSaveLocalBackup: (profile: MerchantProfile) => Promise<void>;
  onImportBackup: () => Promise<void>;
  onUsbBackup: () => Promise<void>;
  onUsbRestore: () => Promise<void>;
  ownerConfigured: boolean;
  onConfigureOwner: (name: string, pin: string) => Promise<unknown>;
};

const C = { orange: "#F15A24", orangeDark: "#CE4B1D", ink: "#292724", muted: "#8A8580", line: "#E2DED7", green: "#3B8D65", pale: "#FFF0E8" };

export function AccountManagement({ merchantProfile, emailGroups, busy, notice, onSaveMerchant, onBackupAndEmail, onSaveLocalBackup, onImportBackup, onUsbBackup, onUsbRestore, ownerConfigured, onConfigureOwner }: Props) {
  const [draft, setDraft] = useState<MerchantProfile>(merchantProfile ?? blankProfile);
  const [previousMerchantProfile, setPreviousMerchantProfile] = useState(merchantProfile);
  const [selectedGroup, setSelectedGroup] = useState<0 | 1>(emailGroups[0].trim() ? 0 : 1);
  const [saving, setSaving] = useState(false);
  const [ownerName, setOwnerName] = useState("");
  const [ownerPin, setOwnerPin] = useState("");
  const [ownerSaving, setOwnerSaving] = useState(false);
  const [localNotice, setLocalNotice] = useState("");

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
      setLocalNotice("商家基本資料已保存於本機。");
    } catch (error) {
      setLocalNotice(error instanceof Error ? error.message : "商家資料保存失敗；請稍後重試。");
    } finally {
      setSaving(false);
    }
  };

  const createAndEmailBackup = async () => {
    const raw = emailGroups[selectedGroup];
    const entries = raw.split(/[;,，；\n]+/).map((email) => email.trim()).filter(Boolean);
    const invalid = entries.filter((email) => !emailPattern.test(email));
    const recipients = [...new Set(entries)];
    if (!recipients.length) {
      setLocalNotice(`收件組 ${selectedGroup + 1} 尚未設定 Email；請先至「交接班營收」填寫收件人。`);
      return;
    }
    if (invalid.length) {
      setLocalNotice(`收件組 ${selectedGroup + 1} 有格式錯誤的地址：${invalid.join("、")}`);
      return;
    }
    setLocalNotice("");
    try {
      await onBackupAndEmail(recipients, draft);
    } catch (error) {
      setLocalNotice(error instanceof Error ? error.message : "備份建立失敗；原本的本機資料未變更。");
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

  const createLocalBackup = async () => {
    setLocalNotice("");
    try {
      await onSaveLocalBackup(draft);
    } catch (error) {
      setLocalNotice(error instanceof Error ? error.message : "本機 Excel 備份失敗；請稍後重試。");
    }
  };

  return <View style={styles.root}>
    <View style={styles.section}>
      <View style={styles.sectionHeader}><View style={styles.icon}><Text style={styles.iconText}>店</Text></View><View style={{ flex: 1 }}><Text style={styles.title}>商家基本資料</Text><Text style={styles.caption}>只保存在此裝置，並納入 Excel 還原備份。</Text></View></View>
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
      <View style={styles.sectionHeader}><View style={[styles.icon, styles.backupIcon]}><Text style={[styles.iconText, { color: C.green }]}>備</Text></View><View style={{ flex: 1 }}><Text style={styles.title}>資料備份／還原</Text><Text style={styles.caption}>使用 Excel 活頁簿（.xlsx）保存商品、訂單、設定、商家資料與商品圖片。</Text></View></View>
      <FeedbackPressable disabled={busy} onPress={() => void createLocalBackup()} style={[styles.primaryButton, busy && styles.disabled]}><Text style={styles.primaryText}>{busy ? "正在保存 Excel 備份…" : "一鍵備份至裝置「橘點POS」資料夾"}</Text></FeedbackPressable>
      <Text style={styles.label}>備份 Email 收件組（沿用交班報表設定）</Text>
      <View style={styles.groupRow}>{([0, 1] as const).map((index) => <FeedbackPressable key={index} onPress={() => setSelectedGroup(index)} style={[styles.groupChip, selectedGroup === index && styles.groupChipSelected]}><Text style={[styles.groupText, selectedGroup === index && styles.groupTextSelected]}>收件組 {index + 1}{emailGroups[index].trim() ? " · 已設定" : " · 空白"}</Text></FeedbackPressable>)}</View>
      <FeedbackPressable disabled={busy} onPress={() => void createAndEmailBackup()} style={[styles.secondaryButton, busy && styles.disabled]}><Text style={styles.secondaryText}>{busy ? "正在建立 Excel 備份…" : "備份至本機並建立 Email 草稿"}</Text></FeedbackPressable>
      <FeedbackPressable disabled={busy} onPress={() => void onImportBackup()} style={[styles.secondaryButton, busy && styles.disabled]}><Text style={styles.secondaryText}>選取還原檔並匯入</Text></FeedbackPressable>
      <FeedbackPressable disabled={busy} onPress={() => void onUsbBackup()} style={[styles.primaryButton, busy && styles.disabled]}><Text style={styles.primaryText}>USB JSON 備份</Text></FeedbackPressable>
      <FeedbackPressable disabled={busy} onPress={() => void onUsbRestore()} style={[styles.secondaryButton, busy && styles.disabled]}><Text style={styles.secondaryText}>從 USB 還原 JSON</Text></FeedbackPressable>
      {!!notice && <Text accessibilityLiveRegion="polite" style={styles.notice}>{notice}</Text>}
      <Text style={styles.warning}>Android 首次備份會請你選擇裝置共用儲存位置，並在其中建立可見的「橘點POS」資料夾；之後沿用已授權位置。Web 以下載保存，iOS 存於 App 文件區。Email 僅建立草稿，需你確認寄出。此 Excel 活頁簿供橘點 POS 還原使用，請勿手動編輯；匯入前會驗證檔案並再次確認，還原會取代目前資料。舊版 JSON 備份仍可匯入。</Text>
    </View>
    <Text style={styles.caption}>版本：v4.8 · Firebase： https://orange-pos-1b2e5-default-rtdb.firebaseio.com</Text>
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
  iconText: { color: C.orangeDark, fontSize: 16, fontWeight: "900" },
  title: { color: C.ink, fontSize: 15, fontWeight: "900" },
  caption: { color: C.muted, fontSize: 10, lineHeight: 15, marginTop: 2 },
  field: { gap: 4 },
  label: { color: C.ink, fontSize: 11, fontWeight: "800" },
  input: { minHeight: 40, borderWidth: 1, borderColor: C.line, borderRadius: 9, paddingHorizontal: 10, paddingVertical: 8, color: C.ink, backgroundColor: "white", fontSize: 12 },
  primaryButton: { minHeight: 42, borderRadius: 10, backgroundColor: C.orange, alignItems: "center", justifyContent: "center", paddingHorizontal: 12, marginTop: 3 },
  primaryText: { color: "white", fontSize: 12, fontWeight: "900", textAlign: "center" },
  secondaryButton: { minHeight: 42, borderRadius: 10, borderWidth: 1, borderColor: C.line, backgroundColor: "white", alignItems: "center", justifyContent: "center", paddingHorizontal: 12 },
  secondaryText: { color: C.ink, fontSize: 12, fontWeight: "900" },
  disabled: { opacity: 0.55 },
  groupRow: { flexDirection: "row", gap: 8 },
  groupChip: { minHeight: 34, flex: 1, borderRadius: 9, borderWidth: 1, borderColor: C.line, alignItems: "center", justifyContent: "center", paddingHorizontal: 7 },
  groupChipSelected: { backgroundColor: C.pale, borderColor: "#F4B297" },
  groupText: { color: C.muted, fontSize: 10, fontWeight: "800" },
  groupTextSelected: { color: C.orangeDark },
  notice: { color: C.green, fontSize: 11, fontWeight: "700", lineHeight: 16 },
  warning: { color: C.muted, fontSize: 10, lineHeight: 16, backgroundColor: "#FFF8EF", borderRadius: 9, padding: 9 },
});
