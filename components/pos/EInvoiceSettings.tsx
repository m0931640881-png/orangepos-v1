import { useEffect, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import type { ElectronicInvoiceSettings, MerchantProfile } from "@/lib/pos/types";
import { EInvoicePrintView } from "@/components/pos/EInvoicePrintView";

const C = { orange: "#F15A24", orangeDark: "#CE4B1D", cream: "#F6F2EB", paper: "#FFFFFF", ink: "#292724", muted: "#8A8580", line: "#E2DED7", pale: "#FFF0E8", red: "#A9472A", green: "#3B8D65" };

type Props = {
  settings: ElectronicInvoiceSettings;
  merchantProfile: MerchantProfile;
  onSettingsChange: (settings: ElectronicInvoiceSettings) => void;
  onSaveMerchant: (profile: MerchantProfile) => Promise<void>;
};

export function EInvoiceSettings({ settings, merchantProfile, onSettingsChange, onSaveMerchant }: Props) {
  const [profileDraft, setProfileDraft] = useState(merchantProfile);
  const [savedProfile, setSavedProfile] = useState(merchantProfile);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileNotice, setProfileNotice] = useState("");
  const [donationCodesText, setDonationCodesText] = useState("");
  const [donationCodeNotice, setDonationCodeNotice] = useState("");

  useEffect(() => {
    setProfileDraft(merchantProfile);
    setSavedProfile(merchantProfile);
  }, [merchantProfile]);

  useEffect(() => {
    setDonationCodesText((settings.donationCodes ?? []).map(({ label, code }) => `${label},${code}`).join("\n"));
  }, [settings.donationCodes]);

  const updateInvoice = (patch: Partial<ElectronicInvoiceSettings>) => onSettingsChange({ ...settings, ...patch });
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

  const saveDonationCodes = () => {
    const rows = donationCodesText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const donationCodes = rows.flatMap((line) => {
      const separator = line.lastIndexOf(",");
      if (separator < 1) return [];
      const label = line.slice(0, separator).trim();
      const code = line.slice(separator + 1).trim();
      return label && /^\d{1,16}$/.test(code) ? [{ label, code }] : [];
    }).filter((item, index, values) => values.findIndex((candidate) => candidate.code === item.code) === index).slice(0, 100);
    const skipped = rows.length - donationCodes.length;
    onSettingsChange({ ...settings, donationCodes });
    setDonationCodeNotice(skipped ? `已保存 ${donationCodes.length} 組；${skipped} 行格式錯誤或重複，已略過。` : `已保存 ${donationCodes.length} 組常用愛心碼。請使用服務商核可的代碼。`);
  };

  const missing = [
    settings.integrationMode === "none" ? "尚未選擇服務串接方式" : "",
    !settings.providerName.trim() ? "尚未輸入電子發票服務商名稱" : "",
    !merchantProfile.taxId.trim() ? "商家統一編號尚未填寫" : "",
  ].filter(Boolean);
  const integrationLabel = settings.integrationMode === "service-center" ? "加值服務中心" : settings.integrationMode === "turnkey" ? "自行 Turnkey" : "未設定";

  return <View style={styles.root}>
    <View style={styles.statusCard}>
      <View style={styles.statusHeading}><View style={styles.statusDot} /><Text style={styles.statusTitle}>電子發票：尚未啟用，不能開立</Text></View>
      <Text style={styles.statusText}>此頁只保存本機設定，尚未連接任何服務商 API，也沒有開立或送出發票的功能。即使欄位填妥，仍須依服務商規格完成介接與實際驗證。</Text>
      {!!missing.length && <View style={styles.missingList}>{missing.map((item) => <Text key={item} style={styles.missingItem}>• {item}</Text>)}</View>}
      <Text style={styles.statusFoot}>資料自動保存於此裝置；不會送往雲端。</Text>
    </View>

    <Section title="服務商與環境" detail="僅記錄服務商識別及環境選擇，不會因此建立連線。">
      <ChoiceRow label="串接方式" value={settings.integrationMode} options={[
        { value: "none", label: "未設定" }, { value: "service-center", label: "加值服務中心" }, { value: "turnkey", label: "自行 Turnkey" },
      ]} onChange={(integrationMode) => updateInvoice({ integrationMode })} />
      <Field label="電子發票服務商名稱" value={settings.providerName} onChangeText={(providerName) => updateInvoice({ providerName })} placeholder="尚未選擇可留空" />
      <ChoiceRow label="服務環境" value={settings.environment} options={[
        { value: "test", label: "測試環境" }, { value: "production", label: "正式環境" },
      ]} onChange={(environment) => updateInvoice({ environment })} />
      {settings.environment === "production" && <Text style={styles.productionWarning}>已選正式環境，但目前沒有服務商介接；不會傳送任何正式交易或開立發票。</Text>}
      <View style={styles.credentialNote}>
        <Text style={styles.subTitle}>服務商帳號／API 憑證</Text>
        <Text style={styles.note}>目前尚未提供通用憑證輸入欄，避免套用錯誤的服務商欄位或將敏感資料存入一般設定／備份。待服務商和正式規格確認後，再依其方式加入安全設定；請勿把金鑰、密碼或私鑰貼在聊天中。</Text>
      </View>
    </Section>

    <Section title="常用愛心碼清單" detail="每行輸入「名稱,代碼」，例如：公益團體,實際核可碼；代碼須由店家向服務商核對。">
      <TextInput
        value={donationCodesText}
        onChangeText={setDonationCodesText}
        placeholder={'請逐行輸入名稱,代碼\n尚未設定時可留空，結帳仍可手動輸入'}
        placeholderTextColor="#AAA39B"
        autoCorrect={false}
        style={[styles.input, styles.donationCodesInput]}
        multiline
        textAlignVertical="top"
        accessibilityLabel="常用愛心碼清單，每行名稱與數字代碼"
      />
      <Pressable onPress={saveDonationCodes} style={styles.secondaryButton}>
        <Text style={styles.secondaryText}>保存常用愛心碼</Text>
      </Pressable>
      {!!donationCodeNotice && <Text accessibilityLiveRegion="polite" style={styles.notice}>{donationCodeNotice}</Text>}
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

    <Section title="57mm 熱感應版面預覽" detail="此預覽使用示意發票號碼與 QR 字串，不是正式發票，不會送出開立請求。">
      <EInvoicePrintView
        preview
        invoice={{
          sellerName: profileDraft.businessName.trim() || "示意營業人",
          invoiceNumber: "AB12345678",
          issuedAt: new Date().toISOString(),
          randomCode: "4821",
          totalAmount: 280,
          sellerTaxId: profileDraft.taxId.trim() || "00000000",
          buyerTaxId: "12345678",
          barcodeString: "AB12345678",
          leftQrString: "DEMO-LEFT-QR-NOT-AN-INVOICE",
          rightQrString: "DEMO-RIGHT-QR-NOT-AN-INVOICE",
          lines: [{ name: "示意餐點", quantity: 2, amount: 280 }],
        }}
      />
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
  donationCodesInput: { minHeight: 84, textAlignVertical: "top" },
});
