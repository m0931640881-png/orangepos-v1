import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AdaptiveText as Text, AdaptiveTextInput as TextInput } from "@/components/pos/AdaptiveTypography";
import { StyleSheet, Switch, View, type TextStyle, type ViewStyle } from "react-native";
import type { ElectronicInvoiceSettings, MerchantProfile } from "@/lib/pos/types";
import type { EInvoiceEnvironment } from "@/lib/pos/einvoice-credentials";
import { createEmptyEInvoiceCredentials, loadEInvoiceCredentials, saveEInvoiceCredentials, type EInvoiceCredentialStore } from "@/lib/pos/einvoice-credentials";
import { seedOfficialEInvoiceTestCredentials } from "@/lib/pos/einvoice-test-credentials";
import { probeEInvoiceConnection, type ConnectionProbeCredentials } from "@/lib/pos/einvoice-connectivity";
import { normalizeCarrierCode, validateMobileCarrierCode } from "@/lib/pos/einvoice-ui";
import { AppNumericInput } from "@/components/pos/AppNumericInput";

const C = { orange: "#F15A24", orangeDark: "#CE4B1D", cream: "#F6F2EB", paper: "#FFFFFF", ink: "#292724", muted: "#8A8580", line: "#E2DED7", pale: "#FFF0E8", red: "#A9472A", green: "#3B8D65" };
type Provider = "ecpay" | "amego";
type ConnectionTest = { provider: Provider; environment: EInvoiceEnvironment; checkedAt?: string; success?: boolean; serverCode?: string; serverMessage?: string; error?: string };
type Props = {
  settings: ElectronicInvoiceSettings;
  merchantProfile: MerchantProfile;
  einvoiceAuthorized: boolean;
  onRequestAuthorization: () => void;
  onSettingsChange: (patch: Partial<ElectronicInvoiceSettings>) => void;
  onSaveMerchant: (profile: MerchantProfile) => Promise<void>;
  productionIssueEnabled: boolean;
  productionIssuePermissionLoaded: boolean;
  onProductionIssueEnabledChange: (enabled: boolean) => void;
  onOpenInvoiceHelper: () => void;
};

export function EInvoiceSettings({ settings, merchantProfile, einvoiceAuthorized, onRequestAuthorization, onSettingsChange, onSaveMerchant, productionIssueEnabled, productionIssuePermissionLoaded, onProductionIssueEnabledChange, onOpenInvoiceHelper }: Props) {
  const [profileDraft, setProfileDraft] = useState(merchantProfile);
  const [savedProfile, setSavedProfile] = useState(merchantProfile);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileNotice, setProfileNotice] = useState("");
  const [donationCodesText, setDonationCodesText] = useState("");
  const [donationCodeNotice, setDonationCodeNotice] = useState("");
  const [apiCredentials, setApiCredentials] = useState<EInvoiceCredentialStore>(createEmptyEInvoiceCredentials);
  const [credentialsLoaded, setCredentialsLoaded] = useState(false);
  const [credentialNotice, setCredentialNotice] = useState("");
  const [connectionTest, setConnectionTest] = useState<ConnectionTest | null>(null);
  const [connectionBusy, setConnectionBusy] = useState(false);
  const [carrierScanValue, setCarrierScanValue] = useState("");
  const [carrierScanResult, setCarrierScanResult] = useState<{ success: boolean; message: string } | null>(null);
  const lastAutoSeedKeyRef = useRef("");

  useEffect(() => {
    setProfileDraft(merchantProfile);
    setSavedProfile(merchantProfile);
  }, [merchantProfile]);

  useEffect(() => {
    setDonationCodesText((settings.donationCodes ?? []).map(({ label, code }) => `${label},${code}`).join("\n"));
  }, [settings.donationCodes]);

  useEffect(() => {
    let active = true;
    void loadEInvoiceCredentials().then((stored) => {
      if (active) setApiCredentials(stored);
    }).catch(() => {
      if (active) setCredentialNotice("無法讀取本機 API 憑證；請稍後重試。憑證不會寫入整機備份。");
    }).finally(() => {
      if (active) setCredentialsLoaded(true);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const provider = settings.integrationMode === "ecpay" || settings.integrationMode === "amego" ? settings.integrationMode : null;
    if (settings.environment !== "test" || !provider) lastAutoSeedKeyRef.current = "";
    if (!credentialsLoaded || settings.environment !== "test" || !provider) return;
    const seedKey = `${settings.environment}:${provider}`;
    if (lastAutoSeedKeyRef.current === seedKey) return;
    lastAutoSeedKeyRef.current = seedKey;
    const seeded = seedOfficialEInvoiceTestCredentials(apiCredentials, provider);
    if (JSON.stringify(seeded) === JSON.stringify(apiCredentials)) return;
    setApiCredentials(seeded);
    setCredentialNotice("已將官方公開測試憑證填入測試環境；正式環境憑證保持獨立，不會被修改。");
    void saveEInvoiceCredentials(seeded).then(
      () => setCredentialNotice("官方測試憑證已保存於測試環境；正式環境憑證未變更。"),
      () => setCredentialNotice("測試憑證自動保存失敗，請手動修改欄位後重試。"),
    );
  }, [apiCredentials, credentialsLoaded, settings.environment, settings.integrationMode]);

  useEffect(() => { setConnectionTest(null); }, [settings.integrationMode, settings.environment]);

  const updateInvoice = (patch: Partial<ElectronicInvoiceSettings>) => onSettingsChange(patch);
  const persistApiCredentials = (next: EInvoiceCredentialStore) => {
    if (!credentialsLoaded) return;
    setApiCredentials(next);
    setConnectionTest(null);
    setCredentialNotice("正在保存本機憑證…");
    void saveEInvoiceCredentials(next).then(
      () => setCredentialNotice("API 憑證已保存至本機。"),
      () => setCredentialNotice("API 憑證保存失敗，請再修改一次欄位重試。"),
    );
  };
  const updateEcpayCredential = (field: "merchantId" | "hashKey" | "hashIV" | "qrAesKey", value: string) => {
    const environment = settings.environment;
    persistApiCredentials({ ...apiCredentials, ecpay: { ...apiCredentials.ecpay, [environment]: { ...apiCredentials.ecpay[environment], [field]: value } } });
  };
  const updateAmegoCredential = (field: "sellerTaxId" | "appKey" | "qrAesKey", value: string) => {
    const environment = settings.environment;
    persistApiCredentials({ ...apiCredentials, amego: { ...apiCredentials.amego, [environment]: { ...apiCredentials.amego[environment], [field]: value } } });
  };
  const selectProvider = (integrationMode: "none" | Provider) => {
    if (integrationMode !== settings.integrationMode) onProductionIssueEnabledChange(false);
    updateInvoice({
      integrationMode,
      providerName: integrationMode === "ecpay" ? "綠界（ECPay）" : integrationMode === "amego" ? "光貿（AMEGO）" : "",
    });
  };
  const testCarrierScan = () => {
    const error = validateMobileCarrierCode(carrierScanValue);
    setCarrierScanResult(error ? { success: false, message: error } : { success: true, message: `格式驗證通過：${normalizeCarrierCode(carrierScanValue)}` });
  };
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

  const saveAndTestConnection = async () => {
    if (!einvoiceAuthorized) {
      onRequestAuthorization();
      return;
    }
    const provider = settings.integrationMode === "ecpay" || settings.integrationMode === "amego" ? settings.integrationMode : null;
    if (!provider || !credentialsLoaded || connectionBusy) return;
    const credentials: ConnectionProbeCredentials[Provider] = provider === "ecpay"
      ? apiCredentials.ecpay[settings.environment]
      : apiCredentials.amego[settings.environment];
    setConnectionBusy(true);
    setConnectionTest(null);
    setCredentialNotice("正在保存憑證並驗證服務商帳密…");
    try {
      await saveEInvoiceCredentials(apiCredentials);
      const result = await probeEInvoiceConnection(provider, settings.environment, credentials as ConnectionProbeCredentials[typeof provider]);
      setConnectionTest({ provider, environment: settings.environment, ...result });
      setCredentialNotice(result.success
        ? "憑證已保存至本機；服務商已驗證商家帳密。"
        : "憑證已保存至本機；帳密驗證失敗，請查看伺服器回應。");
    } catch (error) {
      const message = error instanceof Error ? error.message : "服務商帳密驗證失敗。";
      setConnectionTest({ provider, environment: settings.environment, checkedAt: new Date().toISOString(), error: message });
      setCredentialNotice("憑證已保存在本機；帳密驗證失敗，請查看狀態卡原因。");
    } finally {
      setConnectionBusy(false);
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
    onSettingsChange({ donationCodes });
    setDonationCodeNotice(skipped ? `已保存 ${donationCodes.length} 組；${skipped} 行格式錯誤或重複，已略過。` : `已保存 ${donationCodes.length} 組常用愛心碼。請使用服務商核可的代碼。`);
  };

  const activeProvider: Provider | null = settings.integrationMode === "ecpay" || settings.integrationMode === "amego" ? settings.integrationMode : null;
  const ecpay = apiCredentials.ecpay[settings.environment];
  const amego = apiCredentials.amego[settings.environment];
  const providerCredentialMissing = !activeProvider
    ? "請先選擇綠界或光貿服務商。"
    : activeProvider === "ecpay"
      ? !ecpay.merchantId.trim() ? "請填寫綠界 MerchantID。"
        : !ecpay.hashKey.trim() ? "請填寫綠界 HashKey。"
          : !ecpay.hashIV.trim() ? "請填寫綠界 HashIV。"
            : ""
      : !amego.sellerTaxId.trim() ? "請填寫光貿賣方統一編號。"
        : !amego.appKey.trim() ? "請填寫光貿 APP Key。"
          : "";
  const currentTest = connectionTest && connectionTest.provider === activeProvider && connectionTest.environment === settings.environment
    ? connectionTest
    : null;
  const statusKind: "failed" | "pending" | "success" = !credentialsLoaded || providerCredentialMissing || currentTest?.error || (currentTest && !currentTest.success)
    ? "failed"
    : currentTest?.success ? "success" : "pending";
  const providerLabel = activeProvider === "ecpay" ? "綠界（ECPay）" : activeProvider === "amego" ? "光貿（AMEGO）" : "電子發票服務商";
  const environmentLabel = settings.environment === "test" ? "測試環境" : "正式環境";
  const testedAtLabel = currentTest?.checkedAt
    ? new Date(currentTest.checkedAt).toLocaleString("zh-TW", { hour12: false })
    : "";
  const statusTitle = statusKind === "success"
    ? `連線成功（已接通${activeProvider === "amego" ? "光貿" : "綠界"}伺服器）`
    : statusKind === "pending"
      ? "憑證已填寫・請按下方按鈕測試連線"
      : "尚未連線（請填寫憑證或檢查錯誤）";
  const statusDetail = statusKind === "success"
    ? `商家帳密驗證通過（伺服器回應：成功） · ${currentTest?.serverCode ?? ""} ${currentTest?.serverMessage ?? ""} · ${environmentLabel} · 驗證時間 ${testedAtLabel}`
    : statusKind === "pending"
      ? `${environmentLabel} · 尚未執行商家帳密驗證。`
      : currentTest
        ? `${currentTest.serverCode ? `伺服器回應 ${currentTest.serverCode}：` : ""}${currentTest.serverMessage ?? currentTest.error ?? "驗證未成功。"} · ${environmentLabel}${testedAtLabel ? ` · 驗證時間 ${testedAtLabel}` : ""}`
        : credentialsLoaded ? providerCredentialMissing : "正在讀取本機憑證…";
  const missing = [
    settings.integrationMode === "none" ? "尚未選擇電子發票服務商" : "",
    settings.integrationMode === "ecpay" && !merchantProfile.taxId.trim() ? "商家統一編號尚未填寫（紙本證明聯賣方資料）" : "",
    settings.integrationMode === "ecpay" && !ecpay.merchantId.trim() ? "綠界 MerchantID 尚未填寫" : "",
    settings.integrationMode === "ecpay" && !ecpay.hashKey.trim() ? "綠界 HashKey 尚未填寫" : "",
    settings.integrationMode === "ecpay" && !ecpay.hashIV.trim() ? "綠界 HashIV 尚未填寫" : "",
    settings.integrationMode === "amego" && !amego.sellerTaxId.trim() ? "光貿賣方統編尚未填寫" : "",
    settings.integrationMode === "amego" && !amego.appKey.trim() ? "光貿 APP Key 尚未填寫" : "",
  ].filter(Boolean);
  const testButtonDisabled = !einvoiceAuthorized || !credentialsLoaded || connectionBusy || Boolean(providerCredentialMissing);

  return <View style={styles.root}>
    <Section title="服務商與環境" detail="正式環境的結帳與作廢會送出真實電子發票交易。">
      <ChoiceRow label="服務商" value={settings.integrationMode === "ecpay" || settings.integrationMode === "amego" ? settings.integrationMode : "none"} options={[
        { value: "none", label: "未設定" }, { value: "ecpay", label: "綠界（ECPay）" }, { value: "amego", label: "光貿（AMEGO）" },
      ]} onChange={selectProvider} />
      <ChoiceRow label="服務環境" value={settings.environment} options={[
        { value: "test", label: "測試環境" }, { value: "production", label: "正式環境" },
      ]} onChange={(environment) => {
        if (environment === "test") onProductionIssueEnabledChange(false);
        updateInvoice({ environment });
      }} />
      {settings.environment === "production" && <Text style={styles.productionWarning}>已選正式環境。正式結帳會送出真實交易；請先確認服務商憑證與店家資料。</Text>}
      {einvoiceAuthorized && settings.environment === "production" && activeProvider && <View style={styles.liveIssueCard}>
        <View style={styles.liveIssueCopy}>
          <Text style={styles.liveIssueTitle}>允許正式環境開立真實電子發票</Text>
          <Text style={styles.liveIssueHint}>開啟後只會在正常 POS 結帳時送出正式發票；此設定頁的掃碼測試與連線測試都不會開票。關閉時，正式環境結帳會被擋下。</Text>
        </View>
        <Switch accessibilityRole="switch" accessibilityLabel="允許正式環境開立真實電子發票" accessibilityState={{ checked: productionIssueEnabled }} disabled={!productionIssuePermissionLoaded} value={productionIssueEnabled} onValueChange={onProductionIssueEnabledChange} trackColor={{ false: C.line, true: C.orange }} thumbColor="#FFFFFF" />
      </View>}
      {settings.integrationMode === "ecpay" && <View style={styles.credentialFields}>
        <Text style={styles.subTitle}>綠界 API 憑證（{environmentLabel}）</Text>
        <Field label="特店編號（MerchantID）" value={ecpay.merchantId} onChangeText={(value) => updateEcpayCredential("merchantId", value)} placeholder="請輸入 MerchantID" editable={credentialsLoaded} />
        <Field label="HashKey" value={ecpay.hashKey} onChangeText={(value) => updateEcpayCredential("hashKey", value)} placeholder="請輸入 HashKey" secureTextEntry editable={credentialsLoaded} autoCapitalize="none" autoCorrect={false} />
        <Field label="HashIV" value={ecpay.hashIV} onChangeText={(value) => updateEcpayCredential("hashIV", value)} placeholder="請輸入 HashIV" secureTextEntry editable={credentialsLoaded} autoCapitalize="none" autoCorrect={false} />
        <Field label="財政部 QR Code AES 金鑰（32 位 HEX，選填）" value={ecpay.qrAesKey ?? ""} onChangeText={(value) => updateEcpayCredential("qrAesKey", value)} placeholder="輸入店家從財政部取得的 AES Key" secureTextEntry editable={credentialsLoaded} autoCapitalize="none" autoCorrect={false} />
        <Text style={styles.note}>此欄只用於本機組合證明聯 QR，不是綠界 HashKey。需要自行向財政部取得該賣方的 QR AES 金鑰；服務商若已回傳完整雙 QR，可不填。</Text>
        <Text style={styles.note}>測試與正式憑證分開保存在此裝置，不會寫入 POS 訂單或 USB 整機備份。</Text>
        {!!credentialNotice && <Text accessibilityLiveRegion="polite" style={styles.notice}>{credentialNotice}</Text>}
      </View>}
      {settings.integrationMode === "amego" && <View style={styles.credentialFields}>
        <Text style={styles.subTitle}>光貿 API 憑證（{environmentLabel}）</Text>
        <Field label="賣方統一編號（Invoice Tax ID）" value={amego.sellerTaxId} onChangeText={(value) => updateAmegoCredential("sellerTaxId", value)} placeholder="請輸入賣方統一編號" keyboardType="numeric" editable={credentialsLoaded} />
        <Field label="APP Key（API 密鑰）" value={amego.appKey} onChangeText={(value) => updateAmegoCredential("appKey", value)} placeholder="請輸入 APP Key" secureTextEntry editable={credentialsLoaded} autoCapitalize="none" autoCorrect={false} />
        <Field label="財政部 QR Code AES 金鑰（32 位 HEX，選填）" value={amego.qrAesKey ?? ""} onChangeText={(value) => updateAmegoCredential("qrAesKey", value)} placeholder="輸入店家從財政部取得的 AES Key" secureTextEntry editable={credentialsLoaded} autoCapitalize="none" autoCorrect={false} />
        <Text style={styles.note}>此欄只用於本機組合證明聯 QR，不是光貿 APP Key。需要自行向財政部取得該賣方的 QR AES 金鑰；服務商若已回傳完整雙 QR，可不填。</Text>
        <Text style={styles.note}>測試與正式憑證分開保存在此裝置，不會寫入 POS 訂單或 USB 整機備份。</Text>
        {!!credentialNotice && <Text accessibilityLiveRegion="polite" style={styles.notice}>{credentialNotice}</Text>}
      </View>}
      {einvoiceAuthorized ? <>
        <View accessibilityLiveRegion="polite" style={[styles.connectionCard, statusStyles[statusKind].card]}>
          <View style={[styles.lampHalo, statusStyles[statusKind].halo]}><View style={[styles.lamp, statusStyles[statusKind].lamp]} /></View>
          <View style={styles.connectionCopy}>
            <Text style={[styles.connectionTitle, statusStyles[statusKind].title]}>{statusTitle}</Text>
            <Text style={styles.connectionDetail}>{statusDetail}</Text>
          </View>
        </View>
        <FeedbackPressable accessibilityRole="button" disabled={testButtonDisabled} onPress={() => void saveAndTestConnection()} style={[styles.testButton, testButtonDisabled && styles.disabled]}>
          <Text style={styles.testButtonText}>{connectionBusy ? "正在保存憑證並測試…" : "儲存憑證並測試連線"}</Text>
        </FeedbackPressable>
        <Text style={styles.testDisclaimer}>測試會使用目前憑證呼叫服務商唯讀查詢 API；不會開立或作廢發票。只有綠界 RtnCode=1 或光貿 code=0 才顯示驗證成功。</Text>
        {!!missing.length && <View style={styles.missingList}>{missing.map((item) => <Text key={item} style={styles.missingItem}>• {item}</Text>)}</View>}
      </> : <View style={styles.lockedCard}>
        <Text style={styles.lockedTitle}>🔒 電子發票模組尚未開通</Text>
        <Text style={styles.lockedCopy}>本機尚未啟用電子發票權限，如需開通請提供申請碼聯繫系統商取得授權碼</Text>
        <FeedbackPressable accessibilityRole="button" onPress={onRequestAuthorization} style={styles.authorizationButton}>
          <Text style={styles.authorizationButtonText}>前往授權設定</Text>
        </FeedbackPressable>
      </View>}
    </Section>

    <Section title="雲端發票載具掃碼測試" detail="可用掃碼槍或手動輸入手機條碼；按 Enter／測試只驗證格式，不會呼叫服務商，也不會開立發票。">
      <Text style={styles.label}>手機條碼（斜線開頭共 8 碼）</Text>
      <TextInput
        value={carrierScanValue}
        onChangeText={(value) => { setCarrierScanValue(value.toUpperCase().replace(/\s/g, "").slice(0, 8)); setCarrierScanResult(null); }}
        placeholder="掃描或輸入，例如 /AB12C3D"
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={8}
        returnKeyType="done"
        onSubmitEditing={testCarrierScan}
        style={styles.input}
        accessibilityLabel="雲端發票手機條碼掃碼測試"
      />
      <FeedbackPressable accessibilityRole="button" onPress={testCarrierScan} style={styles.secondaryButton}>
        <Text style={styles.secondaryText}>測試掃描碼（只驗格式）</Text>
      </FeedbackPressable>
      {!!carrierScanResult && <Text accessibilityLiveRegion="polite" style={[styles.scanResult, carrierScanResult.success ? styles.scanSuccess : styles.scanError]}>{carrierScanResult.message}</Text>}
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
      <FeedbackPressable onPress={saveDonationCodes} style={styles.secondaryButton}>
        <Text style={styles.secondaryText}>保存常用愛心碼</Text>
      </FeedbackPressable>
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
      <FeedbackPressable disabled={savingProfile || JSON.stringify(profileDraft) === JSON.stringify(savedProfile)} onPress={() => void saveProfile()} style={[styles.primaryButton, (savingProfile || JSON.stringify(profileDraft) === JSON.stringify(savedProfile)) && styles.disabled]}>
        <Text style={styles.primaryText}>{savingProfile ? "保存中…" : "保存商家開票資料"}</Text>
      </FeedbackPressable>
      {!!profileNotice && <Text accessibilityLiveRegion="polite" style={styles.notice}>{profileNotice}</Text>}
    </Section>

    <Section title="58mm 電子發票證明聯列印" detail="使用服務商成功回傳的真實資料列印，不產生示意發票。">
      <Text style={styles.notice}>只在服務商確認開立並回傳真實發票號碼與隨機碼後列印。缺少服務商 QR 時，系統可用店家實際統編、訂單明細與財政部 AES Key 組合；金鑰或必要資料不足時會明確拒印。財政部金鑰不是通用值，不能用服務商 API 密鑰代替。</Text>
    </Section>

    <Section title="電子發票字軌預警" detail="服務商明確回傳剩餘張數時優先採用；未回傳時依結束號碼與最新開票號碼估算。">
      <View style={styles.twoFields}>
        <View style={[styles.field, { flex: 1 }]}>
          <Text style={styles.label}>本期字軌結束號碼（8 碼數字）</Text>
          <AppNumericInput accessibilityLabel="本期字軌結束號碼" value={settings.invoiceRangeEndNumber ?? ""} onChangeText={(value) => updateInvoice({ invoiceRangeEndNumber: value.replace(/\D/g, "").slice(0, 8) })} placeholder="例如 30054000" keyboardType="number-pad" maxLength={8} style={styles.input} />
        </View>
        <View style={[styles.field, { flex: 1 }]}>
          <Text style={styles.label}>低水位警戒張數（預設 50）</Text>
          <AppNumericInput accessibilityLabel="低水位警戒張數" value={String(settings.invoiceLowWatermark ?? 50)} onChangeText={(value) => { const digits = value.replace(/\D/g, "").slice(0, 7); updateInvoice({ invoiceLowWatermark: digits ? Number(digits) : 0 }); }} placeholder="50" keyboardType="number-pad" maxLength={7} style={styles.input} />
        </View>
      </View>
      <Text style={styles.note}>開票成功後會更新本機餘額。低水位達警戒值時每天最多自動提醒一次；這些數值會隨整機資料保存。</Text>
      <FeedbackPressable accessibilityRole="button" onPress={onOpenInvoiceHelper} style={styles.helperButton}>
        <Text style={styles.helperButtonText}>發票取號小幫手／前往後台</Text>
      </FeedbackPressable>
    </Section>
  </View>;
}

function Section({ title, detail, children }: { title: string; detail: string; children: ReactNode }) {
  return <View style={styles.section}><View style={styles.sectionHeader}><Text style={styles.sectionTitle}>{title}</Text><Text style={styles.sectionDetail}>{detail}</Text></View>{children}</View>;
}

function ChoiceRow<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void }) {
  return <View style={styles.controlBlock}><Text style={styles.label}>{label}</Text><View style={styles.choiceRow}>{options.map((option) => <FeedbackPressable key={option.value} accessibilityRole="button" accessibilityState={{ selected: value === option.value }} onPress={() => onChange(option.value)} style={[styles.choice, value === option.value && styles.choiceSelected]}><Text style={[styles.choiceText, value === option.value && styles.choiceTextSelected]}>{option.label}</Text></FeedbackPressable>)}</View></View>;
}

function Field({ label, value, onChangeText, placeholder, keyboardType = "default", secureTextEntry = false, editable = true, autoCapitalize, autoCorrect }: { label: string; value: string; onChangeText: (value: string) => void; placeholder: string; keyboardType?: "default" | "numeric" | "phone-pad" | "email-address"; secureTextEntry?: boolean; editable?: boolean; autoCapitalize?: "none" | "sentences" | "words" | "characters"; autoCorrect?: boolean }) {
  const Input = keyboardType === "numeric" || keyboardType === "phone-pad" ? AppNumericInput : TextInput;
  return <View style={styles.field}><Text style={styles.label}>{label}</Text><Input value={value} onChangeText={onChangeText} placeholder={placeholder} keyboardType={keyboardType} mode={keyboardType === "phone-pad" ? "phone" : "integer"} autoCapitalize={autoCapitalize ?? (keyboardType === "email-address" ? "none" : "sentences")} autoCorrect={autoCorrect ?? keyboardType !== "email-address"} secureTextEntry={secureTextEntry} editable={editable} style={[styles.input, !editable && styles.disabled]} /></View>;
}

const statusStyles: Record<"failed" | "pending" | "success", { card: ViewStyle; halo: ViewStyle; lamp: ViewStyle; title: TextStyle }> = {
  failed: { card: { backgroundColor: "#FFF0EF", borderColor: "#E8A7A2" }, halo: { backgroundColor: "#FAD8D5", borderColor: "#F0B8B4" }, lamp: { backgroundColor: "#D92D20", shadowColor: "#D92D20" }, title: { color: "#A12A24" } },
  pending: { card: { backgroundColor: "#FFF8E5", borderColor: "#EAD38F" }, halo: { backgroundColor: "#FFF0BF", borderColor: "#F3DEA0" }, lamp: { backgroundColor: "#E4A900", shadowColor: "#E4A900" }, title: { color: "#8B6500" } },
  success: { card: { backgroundColor: "#EAF8EF", borderColor: "#9FD5B2" }, halo: { backgroundColor: "#D3F1DE", borderColor: "#A9DDBA" }, lamp: { backgroundColor: "#18A957", shadowColor: "#18A957" }, title: { color: "#247347" } },
};

const styles = StyleSheet.create({
  root: { gap: 12, paddingBottom: 16 },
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
  credentialFields: { borderRadius: 9, backgroundColor: C.cream, padding: 9, gap: 8 },
  subTitle: { color: C.ink, fontSize: 11, fontWeight: "900" },
  note: { color: C.muted, fontSize: 10, lineHeight: 15 },
  productionWarning: { color: C.red, fontSize: 10, lineHeight: 15, fontWeight: "800" },
  liveIssueCard: { minHeight: 66, borderRadius: 11, borderWidth: 1.5, borderColor: "#E6A27B", backgroundColor: "#FFF2E8", padding: 10, flexDirection: "row", alignItems: "center", gap: 10 },
  liveIssueCopy: { flex: 1, gap: 4 },
  liveIssueTitle: { color: C.red, fontSize: 12, fontWeight: "900" },
  liveIssueHint: { color: C.ink, fontSize: 10, lineHeight: 15 },
  scanResult: { fontSize: 11, lineHeight: 16, fontWeight: "800" },
  scanSuccess: { color: C.green },
  scanError: { color: C.red },
  missingList: { gap: 3, paddingTop: 2 },
  missingItem: { color: C.red, fontSize: 10, lineHeight: 15, fontWeight: "700" },
  connectionCard: { minHeight: 74, borderRadius: 15, borderWidth: 1.5, padding: 12, flexDirection: "row", alignItems: "center", gap: 12 },
  lampHalo: { width: 32, height: 32, borderRadius: 18, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  lamp: { width: 23, height: 23, borderRadius: 12, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.82, shadowRadius: 8, elevation: 7 },
  connectionCopy: { flex: 1, minWidth: 0, gap: 4 },
  connectionTitle: { fontSize: 16, lineHeight: 21, fontWeight: "900" },
  connectionDetail: { color: C.ink, fontSize: 10, lineHeight: 15 },
  testButton: { minHeight: 48, borderRadius: 11, backgroundColor: C.orange, alignItems: "center", justifyContent: "center", paddingHorizontal: 12 },
  testButtonText: { color: C.paper, fontSize: 13, fontWeight: "900", textAlign: "center" },
  testDisclaimer: { color: C.muted, fontSize: 10, lineHeight: 15 },
  lockedCard: { borderRadius: 14, borderWidth: 1.5, borderColor: "#E9A15F", backgroundColor: "#F0EFED", padding: 14, gap: 9 },
  lockedTitle: { color: "#3D3935", fontSize: 18, lineHeight: 24, fontWeight: "900" },
  lockedCopy: { color: "#5E5852", fontSize: 12, lineHeight: 19, fontWeight: "700" },
  authorizationButton: { minHeight: 39, alignSelf: "flex-start", borderRadius: 9, backgroundColor: C.orange, paddingHorizontal: 14, alignItems: "center", justifyContent: "center" },
  authorizationButtonText: { color: C.paper, fontSize: 11, fontWeight: "900" },
  primaryButton: { minHeight: 39, borderRadius: 9, backgroundColor: C.orange, alignItems: "center", justifyContent: "center", paddingHorizontal: 10 },
  primaryText: { color: C.paper, fontSize: 11, fontWeight: "900" },
  disabled: { opacity: 0.48 },
  notice: { color: C.green, fontSize: 10, lineHeight: 15, fontWeight: "700" },
  secondaryButton: { minHeight: 38, borderRadius: 8, borderWidth: 1, borderColor: C.line, backgroundColor: C.paper, alignItems: "center", justifyContent: "center", paddingHorizontal: 9 },
  secondaryText: { color: C.orangeDark, fontSize: 10, fontWeight: "900", textAlign: "center" },
  helperButton: { minHeight: 44, borderRadius: 10, backgroundColor: C.orange, alignItems: "center", justifyContent: "center", paddingHorizontal: 10 },
  helperButtonText: { color: C.paper, fontSize: 12, fontWeight: "900", textAlign: "center" },
  donationCodesInput: { minHeight: 84, textAlignVertical: "top" },
});
