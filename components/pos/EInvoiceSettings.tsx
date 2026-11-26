import { useEffect, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import type { MerchantProfile, PrinterConnectionType, PrinterDevice, PrinterSettings } from "@/lib/pos/types";
import { createEmptySerialPrinterSettings } from "@/lib/pos/types";
import { SerialPrinterSettingsEditor } from "@/components/pos/SerialPrinterSettings";

const C = { orange: "#F15A24", orangeDark: "#CE4B1D", cream: "#F6F2EB", paper: "#FFFFFF", ink: "#292724", muted: "#8A8580", line: "#E2DED7", pale: "#FFF0E8", red: "#A9472A", green: "#3B8D65" };

type Props = {
  settings: PrinterSettings;
  merchantProfile: MerchantProfile;
  onSettingsChange: (settings: PrinterSettings) => void;
  onSaveMerchant: (profile: MerchantProfile) => Promise<void>;
  onOpenPrinterManagement: () => void;
};

export function EInvoiceSettings({ settings, merchantProfile, onSettingsChange, onSaveMerchant, onOpenPrinterManagement }: Props) {
  const [profileDraft, setProfileDraft] = useState(merchantProfile);
  const [savedProfile, setSavedProfile] = useState(merchantProfile);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileNotice, setProfileNotice] = useState("");

  useEffect(() => {
    setProfileDraft(merchantProfile);
    setSavedProfile(merchantProfile);
  }, [merchantProfile]);

  const updateInvoice = (patch: Partial<PrinterSettings["invoice"]>) => onSettingsChange({ ...settings, invoice: { ...settings.invoice, ...patch } });
  const updateReceipt = (patch: Partial<PrinterSettings["receipt"]>) => onSettingsChange({ ...settings, receipt: { ...settings.receipt, ...patch } });
  const selectedDevice = settings.devices.find((device) => device.id === settings.receipt.deviceId) ?? null;
  const updateDevice = (deviceId: string, patch: Partial<PrinterDevice>) => onSettingsChange({
    ...settings,
    devices: settings.devices.map((device) => device.id === deviceId ? { ...device, ...patch } : device),
  });
  const saveProfile = async () => {
    setSavingProfile(true);
    setProfileNotice("");
    try {
      await onSaveMerchant(profileDraft);
      setSavedProfile(profileDraft);
      setProfileNotice("商家資料已保存於本機，並與帳號管理共用。");
    } catch (error) {
      setProfileNotice(error instanceof Error ? error.message : "保存失敗；請稍後重試。");
    } finally {
      setSavingProfile(false);
    }
  };

  const missing = [
    settings.invoice.integrationMode === "none" ? "尚未選擇服務串接方式" : "",
    !settings.invoice.providerName.trim() ? "尚未輸入電子發票服務商名稱" : "",
    !merchantProfile.taxId.trim() ? "商家統一編號尚未填寫" : "",
    !selectedDevice ? "尚未指派發票印表機" : selectedDevice.connection === "unset" ? "發票印表機介面尚未設定" : "",
  ].filter(Boolean);
  const integrationLabel = settings.invoice.integrationMode === "service-center" ? "加值服務中心" : settings.invoice.integrationMode === "turnkey" ? "自行 Turnkey" : "未設定";
  const connectionLabel = selectedDevice ? connectionText(selectedDevice.connection) : "未指派";

  return <View style={styles.root}>
    <View style={styles.statusCard}>
      <View style={styles.statusHeading}><View style={styles.statusDot} /><Text style={styles.statusTitle}>電子發票：尚未啟用，不能開立</Text></View>
      <Text style={styles.statusText}>此頁只保存本機設定，尚未連接任何服務商 API，也沒有開立或送出發票的功能。即使欄位填妥，仍須依服務商規格完成介接與實際驗證。</Text>
      {!!missing.length && <View style={styles.missingList}>{missing.map((item) => <Text key={item} style={styles.missingItem}>• {item}</Text>)}</View>}
      <Text style={styles.statusFoot}>資料自動保存於此裝置；不會送往雲端。</Text>
    </View>

    <Section title="服務商與環境" detail="僅記錄服務商識別及環境選擇，不會因此建立連線。">
      <ChoiceRow label="串接方式" value={settings.invoice.integrationMode} options={[
        { value: "none", label: "未設定" }, { value: "service-center", label: "加值服務中心" }, { value: "turnkey", label: "自行 Turnkey" },
      ]} onChange={(integrationMode) => updateInvoice({ integrationMode })} />
      <Field label="電子發票服務商名稱" value={settings.invoice.providerName} onChangeText={(providerName) => updateInvoice({ providerName })} placeholder="尚未選擇可留空" />
      <ChoiceRow label="服務環境" value={settings.invoice.environment} options={[
        { value: "test", label: "測試環境" }, { value: "production", label: "正式環境" },
      ]} onChange={(environment) => updateInvoice({ environment })} />
      {settings.invoice.environment === "production" && <Text style={styles.productionWarning}>已選正式環境，但目前沒有服務商介接；不會傳送任何正式交易或開立發票。</Text>}
      <View style={styles.credentialNote}>
        <Text style={styles.subTitle}>服務商帳號／API 憑證</Text>
        <Text style={styles.note}>目前尚未提供通用憑證輸入欄，避免套用錯誤的服務商欄位或將敏感資料存入一般設定／備份。待服務商和正式規格確認後，再依其方式加入安全設定；請勿把金鑰、密碼或私鑰貼在聊天中。</Text>
      </View>
    </Section>

    <Section title="商家開票資料" detail="沿用「帳號管理」的同一份本機商家資料。">
      <Field label="商家／店家名稱" value={profileDraft.businessName} onChangeText={(businessName) => setProfileDraft((current) => ({ ...current, businessName }))} placeholder="請輸入商家名稱" />
      <Field label="統一編號" value={profileDraft.taxId} onChangeText={(taxId) => setProfileDraft((current) => ({ ...current, taxId }))} placeholder="請輸入商家統編" keyboardType="numeric" />
      <Field label="聯絡人" value={profileDraft.contactName} onChangeText={(contactName) => setProfileDraft((current) => ({ ...current, contactName }))} placeholder="選填" />
      <View style={styles.twoFields}>
        <Field label="聯絡電話" value={profileDraft.phone} onChangeText={(phone) => setProfileDraft((current) => ({ ...current, phone }))} placeholder="選填" keyboardType="phone-pad" />
        <Field label="Email" value={profileDraft.email} onChangeText={(email) => setProfileDraft((current) => ({ ...current, email }))} placeholder="選填" keyboardType="email-address" />
      </View>
      <Field label="地址" value={profileDraft.address} onChangeText={(address) => setProfileDraft((current) => ({ ...current, address }))} placeholder="選填" />
      <Pressable disabled={savingProfile || JSON.stringify(profileDraft) === JSON.stringify(savedProfile)} onPress={() => void saveProfile()} style={[styles.primaryButton, (savingProfile || JSON.stringify(profileDraft) === JSON.stringify(savedProfile)) && styles.disabled]}>
        <Text style={styles.primaryText}>{savingProfile ? "保存中…" : "保存商家開票資料"}</Text>
      </Pressable>
      {!!profileNotice && <Text accessibilityLiveRegion="polite" style={styles.notice}>{profileNotice}</Text>}
    </Section>

    <Section title="發票列印設定" detail="沿用小票設定的同一台設備與列印版面。">
      <ChoiceRow label="輸出內容" value={settings.receipt.outputMode} options={[
        { value: "receipt", label: "打印收據" }, { value: "invoice", label: "打印電子發票" }, { value: "both", label: "兩者都打印" },
      ]} onChange={(outputMode) => updateReceipt({ outputMode })} />
      <Text style={styles.subTitle}>發票印表機</Text>
      {settings.devices.length ? <View style={styles.deviceChoices}>{settings.devices.map((device) => {
        const selected = device.id === settings.receipt.deviceId;
        return <Pressable key={device.id} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => updateReceipt({ deviceId: device.id })} style={[styles.deviceChoice, selected && styles.deviceChoiceSelected]}>
          <Text style={[styles.deviceName, selected && styles.deviceNameSelected]}>{device.name || device.model || "印表機"}</Text>
          <Text style={styles.deviceMeta}>{`${device.brand} ${device.model}`.trim() || "完整型號待確認"} · {connectionText(device.connection)}</Text>
        </Pressable>;
      })}</View> : <Text style={styles.note}>尚未新增印表機。</Text>}
      <Pressable accessibilityRole="button" onPress={onOpenPrinterManagement} style={styles.secondaryButton}><Text style={styles.secondaryText}>開啟打印機管理（新增機器／完整介面設定）</Text></Pressable>

      {selectedDevice && <View style={styles.connectionCard}>
        <Text style={styles.subTitle}>目前設備：{selectedDevice.name || selectedDevice.model}</Text>
        <ChoiceRow label="連線介面" value={selectedDevice.connection} options={[
          { value: "unset", label: "未設定" }, { value: "serial", label: "RS-232 串口" }, { value: "network", label: "網路" }, { value: "bluetooth", label: "藍牙" }, { value: "usb", label: "USB" },
        ]} onChange={(connection) => updateDevice(selectedDevice.id, {
          connection,
          ...(connection === "serial" ? { serialSettings: selectedDevice.serialSettings ?? createEmptySerialPrinterSettings() } : {}),
        })} />
        {selectedDevice.connection === "serial" ? <SerialPrinterSettingsEditor value={selectedDevice.serialSettings ?? createEmptySerialPrinterSettings()} onChange={(serialSettings) => updateDevice(selectedDevice.id, { serialSettings })} /> : <Text style={styles.note}>{selectedDevice.connection === "unset" ? "尚未選擇實際連線介面；依印表機和 Android 平板的規格設定。" : "目前只保存介面選擇；網路位址、藍牙配對或 USB Host 搜尋請到打印機管理設定，且目前不代表已連線。"}</Text>}
      </View>}
      {!selectedDevice && <Text style={styles.note}>請先新增並指派印表機，再設定連線介面或串口參數。</Text>}
      <Text style={styles.printNote}>「{integrationLabel}」與「{connectionLabel}」是目前保存的設定值，不是串接成功或硬體驗證結果。</Text>
    </Section>
  </View>;
}

function Section({ title, detail, children }: { title: string; detail: string; children: ReactNode }) {
  return <View style={styles.section}><View style={styles.sectionHeader}><Text style={styles.sectionTitle}>{title}</Text><Text style={styles.sectionDetail}>{detail}</Text></View>{children}</View>;
}

function ChoiceRow<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void }) {
  return <View style={styles.controlBlock}><Text style={styles.label}>{label}</Text><View style={styles.choiceRow}>{options.map((option) => <Pressable key={option.value} accessibilityRole="button" accessibilityState={{ selected: value === option.value }} onPress={() => onChange(option.value)} style={[styles.choice, value === option.value && styles.choiceSelected]}><Text style={[styles.choiceText, value === option.value && styles.choiceTextSelected]}>{option.label}</Text></Pressable>)}</View></View>;
}

function Field({ label, value, onChangeText, placeholder, keyboardType = "default" }: { label: string; value: string; onChangeText: (value: string) => void; placeholder: string; keyboardType?: "default" | "numeric" | "phone-pad" | "email-address" }) {
  return <View style={styles.field}><Text style={styles.label}>{label}</Text><TextInput value={value} onChangeText={onChangeText} placeholder={placeholder} keyboardType={keyboardType} autoCapitalize={keyboardType === "email-address" ? "none" : "sentences"} autoCorrect={keyboardType !== "email-address"} style={styles.input} /></View>;
}

function connectionText(value: PrinterConnectionType) {
  return value === "serial" ? "串口" : value === "network" ? "網路" : value === "bluetooth" ? "藍牙" : value === "usb" ? "USB" : "未設定";
}

const styles = StyleSheet.create({
  root: { gap: 12, paddingBottom: 16 },
  statusCard: { borderRadius: 12, borderWidth: 1, borderColor: "#EBC2B3", backgroundColor: "#FFF2EC", padding: 12, gap: 7 },
  statusHeading: { flexDirection: "row", alignItems: "center", gap: 7 },
  statusDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: C.red },
  statusTitle: { color: C.red, fontSize: 14, fontWeight: "900" },
  statusText: { color: C.ink, fontSize: 11, lineHeight: 17 },
  missingList: { gap: 3, paddingTop: 2 },
  missingItem: { color: C.red, fontSize: 10, lineHeight: 15, fontWeight: "700" },
  statusFoot: { color: C.muted, fontSize: 10 },
  section: { borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: "#FFFEFC", padding: 12, gap: 10 },
  sectionHeader: { gap: 3, paddingBottom: 7, borderBottomWidth: 1, borderBottomColor: C.line },
  sectionTitle: { color: C.ink, fontSize: 14, fontWeight: "900" },
  sectionDetail: { color: C.muted, fontSize: 10, lineHeight: 15 },
  controlBlock: { gap: 6 },
  label: { color: C.ink, fontSize: 10, fontWeight: "800" },
  field: { gap: 4 },
  input: { minHeight: 39, borderWidth: 1, borderColor: C.line, borderRadius: 8, paddingHorizontal: 9, paddingVertical: 7, color: C.ink, backgroundColor: C.paper, fontSize: 11 },
  twoFields: { flexDirection: "row", gap: 8 },
  choiceRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  choice: { minHeight: 34, borderRadius: 8, borderWidth: 1, borderColor: C.line, backgroundColor: C.paper, paddingHorizontal: 9, paddingVertical: 7, justifyContent: "center" },
  choiceSelected: { borderColor: C.orange, backgroundColor: C.pale },
  choiceText: { color: C.muted, fontSize: 10, fontWeight: "800" },
  choiceTextSelected: { color: C.orangeDark },
  credentialNote: { borderRadius: 9, backgroundColor: C.cream, padding: 9, gap: 4 },
  subTitle: { color: C.ink, fontSize: 11, fontWeight: "900" },
  note: { color: C.muted, fontSize: 10, lineHeight: 15 },
  productionWarning: { color: C.red, fontSize: 10, lineHeight: 15, fontWeight: "800" },
  primaryButton: { minHeight: 39, borderRadius: 9, backgroundColor: C.orange, alignItems: "center", justifyContent: "center", paddingHorizontal: 10 },
  primaryText: { color: C.paper, fontSize: 11, fontWeight: "900" },
  disabled: { opacity: 0.48 },
  notice: { color: C.green, fontSize: 10, lineHeight: 15, fontWeight: "700" },
  secondaryButton: { minHeight: 38, borderRadius: 8, borderWidth: 1, borderColor: C.line, backgroundColor: C.paper, alignItems: "center", justifyContent: "center", paddingHorizontal: 9 },
  secondaryText: { color: C.orangeDark, fontSize: 10, fontWeight: "900", textAlign: "center" },
  deviceChoices: { gap: 6 },
  deviceChoice: { borderRadius: 8, borderWidth: 1, borderColor: C.line, backgroundColor: C.paper, paddingHorizontal: 9, paddingVertical: 8, gap: 2 },
  deviceChoiceSelected: { borderColor: C.orange, backgroundColor: C.pale },
  deviceName: { color: C.ink, fontSize: 11, fontWeight: "800" },
  deviceNameSelected: { color: C.orangeDark },
  deviceMeta: { color: C.muted, fontSize: 9 },
  connectionCard: { borderRadius: 9, borderWidth: 1, borderColor: C.line, backgroundColor: C.cream, padding: 9, gap: 9 },
  printNote: { color: C.muted, fontSize: 10, lineHeight: 15 },
});
