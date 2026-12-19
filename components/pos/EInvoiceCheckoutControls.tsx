import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import { useMemo, useRef, useState } from "react";
import { AdaptiveText as Text, AdaptiveTextInput as TextInput } from "@/components/pos/AdaptiveTypography";
import { Alert, Modal, StyleSheet, View, Vibration, useWindowDimensions } from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { AppNumericInput } from "@/components/pos/AppNumericInput";
import {
  invoiceRequiresPaper,
  parseMobileCarrierScan,
  sanitizeMobileCarrierInput,
  validateInvoiceCheckoutDraft,
  type InvoiceCheckoutDraft,
  type InvoiceMode,
} from "@/lib/pos/einvoice-ui";

const colors = {
  orange: "#F15A24",
  orangeDark: "#CE4B1D",
  cream: "#FFF8F2",
  paper: "#FFFFFF",
  ink: "#292724",
  muted: "#77716B",
  line: "#E3DDD6",
  pale: "#FFF0E8",
  red: "#A9472A",
};

const modes: { id: InvoiceMode; label: string; shortLabel: string }[] = [
  { id: "general", label: "一般列印（無載具）", shortLabel: "一般列印" },
  { id: "carrier", label: "手機條碼載具", shortLabel: "手機載具" },
  { id: "donation", label: "愛心碼捐贈", shortLabel: "愛心捐贈" },
  { id: "business", label: "開立統編", shortLabel: "買方統編" },
];

export type DonationCodeOption = { code: string; label: string };

type Props = {
  value: InvoiceCheckoutDraft;
  onChange: (next: InvoiceCheckoutDraft) => void;
  donationOptions?: DonationCodeOption[];
  provider?: "ecpay" | "amego" | "none";
  portraitMode: boolean;
};

export function EInvoiceCheckoutControls({ value, onChange, donationOptions = [], provider = "none", portraitMode }: Props) {
  const { width } = useWindowDimensions();
  const [showDonationOptions, setShowDonationOptions] = useState(false);
  const [scanValidation, setScanValidation] = useState<"success" | "error" | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerMessage, setScannerMessage] = useState("");
  const [permission, requestPermission] = useCameraPermissions();
  const scanHandled = useRef(false);
  const compact = width < 620;
  const error = useMemo(() => validateInvoiceCheckoutDraft(value, provider === "ecpay" || provider === "amego" ? provider : undefined), [value, provider]);
  const update = (patch: Partial<InvoiceCheckoutDraft>) => {
    setScanValidation(null);
    onChange({ ...value, ...patch });
  };
  const validateScannedInput = () => setScanValidation(error ? "error" : "success");
  const openCarrierScanner = async () => {
    try {
      const result = permission?.granted ? permission : await requestPermission();
      if (!result.granted) {
        Alert.alert("需要相機權限", "請允許相機權限後掃描手機條碼。");
        return;
      }
      scanHandled.current = false;
      setScannerMessage("");
      setScannerOpen(true);
    } catch {
      Alert.alert("無法開啟相機", "請檢查裝置相機權限後再試。");
    }
  };
  const handleCarrierScanned = ({ data }: { data: string }) => {
    if (scanHandled.current) return;
    const cleaned = parseMobileCarrierScan(data);
    if (!cleaned) {
      setScannerMessage("未辨識到有效手機條碼，請重新對準掃描。");
      return;
    }
    scanHandled.current = true;
    try { Vibration.vibrate(80); } catch { /* Vibration is unavailable in some runtimes. */ }
    setScannerOpen(false);
    update({ carrierCode: cleaned });
  };

  return (
    <View style={styles.root}>
      <View style={styles.headingRow}>
        <Text style={styles.heading}>電子發票方式</Text>
        {invoiceRequiresPaper(value.mode) && <Text style={styles.paperBadge}>紙本證明聯</Text>}
      </View>
      <View style={[styles.modeGrid, compact && styles.modeGridCompact]}>
        {modes.map((mode) => {
          const selected = value.mode === mode.id;
          return (
            <FeedbackPressable
              key={mode.id}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={mode.label}
              onPress={() => update({ mode: mode.id })}
              style={[styles.modeButton, compact && styles.modeButtonCompact, selected && styles.modeButtonSelected]}
            >
              <Text style={[styles.modeText, selected && styles.modeTextSelected]}>{compact ? mode.shortLabel : mode.label}</Text>
            </FeedbackPressable>
          );
        })}
      </View>

      {value.mode === "carrier" && (
        <View style={styles.inputBlock}>
          <Text style={styles.inputLabel}>手機條碼（可直接使用掃描槍輸入）</Text>
          <View style={styles.carrierInputRow}>
            <TextInput
              value={value.carrierCode}
              onChangeText={(text) => { const cleaned = sanitizeMobileCarrierInput(text); update({ carrierCode: cleaned }); }}
              autoFocus
              placeholder="/AB12C3D"
              placeholderTextColor="#AAA39B"
              keyboardType="ascii-capable"
              autoCapitalize="characters"
              autoCorrect={false}
              spellCheck={false}
              maxLength={8}
              returnKeyType="done"
              blurOnSubmit
              onSubmitEditing={validateScannedInput}
              style={[styles.input, styles.carrierInput]}
              accessibilityLabel="手機條碼載具，斜線開頭共八碼"
            />
            {portraitMode && <FeedbackPressable accessibilityRole="button" accessibilityLabel="掃描手機條碼載具" onPress={() => void openCarrierScanner()} style={styles.scanButton}>
              <MaterialIcons name="photo-camera" size={18} color={colors.paper}/>
              <Text style={styles.scanButtonText}>掃碼</Text>
            </FeedbackPressable>}
          </View>
          <Text style={[styles.helper, scanValidation === "error" && styles.error, (scanValidation === "success" || (value.carrierCode && !error)) && styles.validHelper]}>
            {scanValidation === "success" ? "驗證通過" : scanValidation === "error" ? error : value.carrierCode ? (error || "格式正確 · 8 碼") : "格式：/ 開頭，共 8 碼"}
          </Text>
        </View>
      )}

      {value.mode === "donation" && (
        <View style={styles.inputBlock}>
          <Text style={styles.inputLabel}>愛心碼</Text>
          <FeedbackPressable
            accessibilityRole="button"
            accessibilityState={{ expanded: showDonationOptions }}
            onPress={() => setShowDonationOptions((current) => !current)}
            style={styles.dropdownButton}
          >
            <Text numberOfLines={1} style={styles.dropdownText}>
              {donationOptions.find((option) => option.code === value.donationCode)?.label ?? "選擇常用愛心碼（或下方手動輸入）"}
            </Text>
            <Text style={styles.dropdownArrow}>{showDonationOptions ? "⌃" : "⌄"}</Text>
          </FeedbackPressable>
          {showDonationOptions && (
            <View style={styles.optionsList}>
              {donationOptions.length ? donationOptions.map((option) => (
                <FeedbackPressable
                  key={option.code}
                  accessibilityRole="button"
                  onPress={() => {
                    update({ donationCode: option.code });
                    setShowDonationOptions(false);
                  }}
                  style={styles.optionRow}
                >
                  <Text style={styles.optionLabel}>{option.label}</Text>
                  <Text style={styles.optionCode}>{option.code}</Text>
                </FeedbackPressable>
              )) : <Text style={styles.emptyOptions}>尚未設定常用愛心碼，請以手動方式輸入。</Text>}
            </View>
          )}
          <AppNumericInput
            value={value.donationCode}
            onChangeText={(donationCode) => update({ donationCode: donationCode.replace(/\D/g, "").slice(0, 16) })}
            autoFocus
            placeholder="輸入數字愛心碼"
            placeholderTextColor="#AAA39B"
            keyboardType="numeric"
            maxLength={16}
            returnKeyType="done"
            blurOnSubmit
            onSubmitEditing={validateScannedInput}
            style={styles.input}
            accessibilityLabel="手動輸入愛心碼"
          />
          {scanValidation === "success" && <Text style={[styles.helper, styles.validHelper]}>驗證通過</Text>}
          {(scanValidation === "error" || (!!value.donationCode && !!error)) && <Text style={styles.error}>{error}</Text>}
        </View>
      )}

      {value.mode === "business" && (
        <View style={styles.inputBlock}>
          <Text style={styles.inputLabel}>買方統一編號（8 碼數字）</Text>
          <AppNumericInput
            value={value.buyerTaxId}
            onChangeText={(buyerTaxId) => update({ buyerTaxId: buyerTaxId.replace(/\D/g, "").slice(0, 8) })}
            placeholder="請輸入 8 碼統編"
            placeholderTextColor="#AAA39B"
            keyboardType="numeric"
            maxLength={8}
            style={styles.input}
            accessibilityLabel="買方統一編號，八碼數字"
          />
          <Text style={[styles.helper, value.buyerTaxId.length === 8 && !error && styles.validHelper]}>
            {value.buyerTaxId ? (error || "格式正確 · 紙本證明聯必印") : "統編模式會要求紙本證明聯"}
          </Text>
          <TextInput value={value.buyerName} onChangeText={(buyerName) => update({ buyerName })} placeholder="公司抬頭（選填）" style={styles.input} accessibilityLabel="公司抬頭（選填）" />
        </View>
      )}

      {value.mode === "general" && (
        <Text style={styles.paperHint}>無載具模式：需列印紙本證明聯。</Text>
      )}
      {value.mode === "carrier" && scanValidation !== "error" && !!value.carrierCode && !!error && <Text style={styles.error}>{error}</Text>}
      <Modal visible={scannerOpen} animationType="slide" onRequestClose={() => setScannerOpen(false)}>
        <View style={styles.scannerScreen}>
          <View style={styles.scannerHeader}>
            <Text style={styles.scannerTitle}>掃描手機條碼</Text>
            <FeedbackPressable accessibilityRole="button" onPress={() => setScannerOpen(false)} style={styles.scannerCloseButton}><Text style={styles.scannerCloseText}>關閉</Text></FeedbackPressable>
          </View>
          <View style={styles.scannerCameraFrame}>
            <CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: ["code39", "qr"] }} onBarcodeScanned={handleCarrierScanned}/>
            <View pointerEvents="none" style={styles.scannerOverlay}>
              <View style={styles.scannerTarget}/>
              <Text style={styles.scannerGuide}>將手機條碼對準框內</Text>
            </View>
          </View>
          {!!scannerMessage && <Text accessibilityLiveRegion="polite" style={styles.scannerMessage}>{scannerMessage}</Text>}
          <FeedbackPressable accessibilityRole="button" onPress={() => setScannerOpen(false)} style={styles.scannerBottomClose}><Text style={styles.scannerCloseText}>關閉掃碼</Text></FeedbackPressable>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { borderRadius: 11, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.cream, padding: 9, gap: 7 },
  headingRow: { minHeight: 23, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  heading: { color: colors.ink, fontSize: 12, fontWeight: "900" },
  paperBadge: { color: colors.orangeDark, backgroundColor: colors.pale, borderRadius: 6, paddingHorizontal: 7, paddingVertical: 3, fontSize: 9, fontWeight: "900" },
  modeGrid: { flexDirection: "row", gap: 5 },
  modeGridCompact: { flexWrap: "wrap" },
  modeButton: { flex: 1, minWidth: 0, minHeight: 42, borderRadius: 8, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.paper, alignItems: "center", justifyContent: "center", paddingHorizontal: 5, paddingVertical: 6 },
  modeButtonCompact: { flexBasis: "48%", flexGrow: 1, minHeight: 40 },
  modeButtonSelected: { backgroundColor: colors.orange, borderColor: colors.orangeDark },
  modeText: { color: colors.muted, fontSize: 10, fontWeight: "800", textAlign: "center" },
  modeTextSelected: { color: colors.paper },
  inputBlock: { gap: 4 },
  inputLabel: { color: colors.ink, fontSize: 10, fontWeight: "800" },
  input: { minHeight: 42, borderRadius: 8, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.paper, color: colors.ink, paddingHorizontal: 10, paddingVertical: 8, fontSize: 14, fontWeight: "700" },
  carrierInputRow: { flexDirection: "row", alignItems: "center", gap: 7 },
  carrierInput: { flex: 1, minWidth: 0 },
  scanButton: { minWidth: 72, minHeight: 42, borderRadius: 8, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, paddingHorizontal: 9, backgroundColor: colors.orange },
  scanButtonText: { color: colors.paper, fontSize: 11, fontWeight: "900" },
  scannerScreen: { flex: 1, justifyContent: "center", padding: 18, gap: 14, backgroundColor: "#111111" },
  scannerHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  scannerTitle: { color: colors.paper, fontSize: 18, fontWeight: "900" },
  scannerCloseButton: { minHeight: 40, minWidth: 64, alignItems: "center", justifyContent: "center", paddingHorizontal: 12, borderRadius: 8, backgroundColor: "#383838" },
  scannerCloseText: { color: colors.paper, fontSize: 13, fontWeight: "800" },
  scannerCameraFrame: { width: "100%", height: "62%", minHeight: 300, maxHeight: 620, alignSelf: "center", overflow: "hidden", borderRadius: 16, backgroundColor: "#000000" },
  scannerOverlay: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", gap: 14 },
  scannerTarget: { width: "86%", height: 170, borderWidth: 2, borderColor: "#FFFFFF", borderRadius: 12, backgroundColor: "transparent" },
  scannerGuide: { color: colors.paper, fontSize: 13, fontWeight: "800", textAlign: "center" },
  scannerMessage: { color: "#FFD4C5", fontSize: 12, fontWeight: "700", textAlign: "center" },
  scannerBottomClose: { minHeight: 46, alignItems: "center", justifyContent: "center", borderRadius: 9, backgroundColor: colors.orange },
  helper: { color: colors.muted, fontSize: 9, lineHeight: 13 },
  validHelper: { color: "#34784F", fontWeight: "800" },
  error: { color: colors.red, fontSize: 9, fontWeight: "800" },
  paperHint: { color: colors.orangeDark, fontSize: 9, fontWeight: "800" },
  dropdownButton: { minHeight: 40, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 7, borderRadius: 8, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.paper, paddingHorizontal: 10 },
  dropdownText: { flex: 1, color: colors.ink, fontSize: 10, fontWeight: "700" },
  dropdownArrow: { color: colors.orangeDark, fontSize: 18, fontWeight: "900" },
  optionsList: { borderRadius: 8, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.paper, overflow: "hidden" },
  optionRow: { minHeight: 39, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 10, borderBottomWidth: 1, borderBottomColor: colors.line },
  optionLabel: { color: colors.ink, fontSize: 10, fontWeight: "700" },
  optionCode: { color: colors.orangeDark, fontSize: 10, fontWeight: "900" },
  emptyOptions: { padding: 9, color: colors.muted, fontSize: 9, lineHeight: 14 },
});
