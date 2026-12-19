import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import { useMemo, useRef, useState } from "react";
import { AdaptiveText as Text, AdaptiveTextInput as TextInput } from "@/components/pos/AdaptiveTypography";
import { Alert, Modal, StyleSheet, View, Vibration, useWindowDimensions } from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { AppNumericInput } from "@/components/pos/AppNumericInput";
import {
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

type Props = {
  value: InvoiceCheckoutDraft;
  onChange: (next: InvoiceCheckoutDraft) => void;
  donationOptions?: { code: string; label: string }[];
  provider?: "ecpay" | "amego" | "none";
  portraitMode: boolean;
};

const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

export function EInvoiceCheckoutControls({ value, onChange, donationOptions = [], provider = "none" }: Props) {
  const { width } = useWindowDimensions();
  const [moreOptionsOpen, setMoreOptionsOpen] = useState(false);
  const [carrierModalOpen, setCarrierModalOpen] = useState(false);
  const [carrierDraft, setCarrierDraft] = useState(value.carrierCode || "/");
  const [scanValidation, setScanValidation] = useState<"success" | "error" | null>(null);
  const [modeValidationError, setModeValidationError] = useState("");
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerMessage, setScannerMessage] = useState("");
  const [permission, requestPermission] = useCameraPermissions();
  const scanHandled = useRef(false);
  const compact = width < 620;
  const error = useMemo(() => validateInvoiceCheckoutDraft(value, provider === "ecpay" || provider === "amego" ? provider : undefined), [value, provider]);
  const update = (patch: Partial<InvoiceCheckoutDraft>) => {
    setScanValidation(null);
    setModeValidationError("");
    onChange({ ...value, ...patch });
  };
  const validationProvider = provider === "ecpay" || provider === "amego" ? provider : undefined;
  const openCarrier = () => {
    setCarrierDraft(value.carrierCode || "/");
    setScanValidation(null);
    setCarrierModalOpen(true);
  };
  const commitCarrier = () => {
    const candidate = { ...value, mode: "carrier" as const, carrierCode: sanitizeMobileCarrierInput(carrierDraft) };
    const message = validateInvoiceCheckoutDraft(candidate, validationProvider);
    if (message) {
      setScanValidation("error");
      return;
    }
    onChange(candidate);
    setScanValidation("success");
    setCarrierModalOpen(false);
  };
  const chooseMode = (mode: "business" | "donation") => {
    const candidate = { ...value, mode };
    const message = validateInvoiceCheckoutDraft(candidate, validationProvider);
    if (message) {
      setScanValidation("error");
      setModeValidationError(message);
      return;
    }
    onChange(candidate);
    setModeValidationError("");
    setMoreOptionsOpen(false);
  };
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
    setCarrierDraft(cleaned);
  };
  const pressCarrierKey = (key: string) => {
    setScanValidation(null);
    setCarrierDraft((current) => {
      if (key === "清除") return "";
      if (key === "⌫") return current.slice(0, -1);
      if (key === "/") return current.startsWith("/") ? current : `/${current}`;
      return sanitizeMobileCarrierInput(`${current}${key}`).slice(0, 8);
    });
  };
  const optionStatus = value.mode === "business" && value.buyerTaxId
    ? `已設定統編：${value.buyerTaxId}`
    : value.mode === "donation" && value.donationCode
      ? `已設定愛心碼：${value.donationCode}`
      : value.mode === "carrier" && value.carrierCode
        ? `手機條碼：${value.carrierCode}`
      : "點擊開啟統編／愛心碼";

  return (
    <View style={styles.root}>
      <FeedbackPressable accessibilityRole="button" accessibilityLabel="電子發票方式，點擊開啟統編或愛心碼設定" onPress={() => setMoreOptionsOpen(true)} style={styles.headingButton}>
        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72} style={styles.heading}>電子發票方式（點擊開啟統編／愛心碼）</Text>
        <Text numberOfLines={1} style={[styles.optionStatus, (value.mode === "business" || value.mode === "donation") && styles.optionStatusSelected]}>{optionStatus}</Text>
      </FeedbackPressable>
      <View style={[styles.mainButtons, compact && styles.mainButtonsCompact]}>
        <FeedbackPressable accessibilityRole="button" accessibilityState={{ selected: value.mode === "general" }} onPress={() => update({ mode: "general" })} style={[styles.mainButton, value.mode === "general" && styles.mainButtonSelected]}>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={[styles.mainButtonText, value.mode === "general" && styles.mainButtonTextSelected]}>一般列印</Text>
        </FeedbackPressable>
        <FeedbackPressable accessibilityRole="button" accessibilityState={{ selected: value.mode === "carrier" }} onPress={openCarrier} style={[styles.mainButton, (value.mode === "carrier" || carrierModalOpen) && styles.mainButtonSelected]}>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={[styles.mainButtonText, (value.mode === "carrier" || carrierModalOpen) && styles.mainButtonTextSelected]}>手機條碼</Text>
        </FeedbackPressable>
      </View>
      {!!error && (value.mode === "business" || value.mode === "donation" || value.mode === "carrier") && <Text numberOfLines={2} style={styles.error}>{error}</Text>}

      <Modal visible={moreOptionsOpen} transparent animationType="fade" onRequestClose={() => setMoreOptionsOpen(false)}>
        <View style={styles.backdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}><Text style={styles.modalTitle}>更多電子發票方式</Text><FeedbackPressable accessibilityRole="button" onPress={() => setMoreOptionsOpen(false)} style={styles.closeButton}><Text style={styles.closeText}>×</Text></FeedbackPressable></View>
            <View style={styles.modePanel}>
              <Text style={styles.fieldLabel}>開立統一編號</Text>
              <AppNumericInput value={value.buyerTaxId} onChangeText={(buyerTaxId) => update({ buyerTaxId: buyerTaxId.replace(/\D/g, "").slice(0, 8) })} placeholder="輸入 8 碼統編" keyboardType="number-pad" maxLength={8} style={styles.input} accessibilityLabel="統一編號，八碼數字"/>
              <TextInput value={value.buyerName} onChangeText={(buyerName) => update({ buyerName })} placeholder="公司抬頭（選填）" style={styles.input} accessibilityLabel="公司抬頭（選填）"/>
              <FeedbackPressable accessibilityRole="button" onPress={() => chooseMode("business")} style={styles.confirmButton}><Text style={styles.confirmText}>使用統編</Text></FeedbackPressable>
              {value.buyerTaxId.length > 0 && value.buyerTaxId.length !== 8 && <Text style={styles.error}>統編必須為 8 碼數字。</Text>}
            </View>
            <View style={styles.modePanel}>
              <Text style={styles.fieldLabel}>愛心捐贈碼</Text>
              {donationOptions.length > 0 && <View style={styles.donationOptions}>{donationOptions.map((option) => <FeedbackPressable key={option.code} accessibilityRole="button" accessibilityLabel={`選擇${option.label}，${option.code}`} onPress={() => update({ donationCode: option.code })} style={[styles.donationOption, value.donationCode === option.code && styles.donationOptionSelected]}><Text numberOfLines={1} style={styles.donationOptionLabel}>{option.label}</Text><Text style={styles.donationOptionCode}>{option.code}</Text></FeedbackPressable>)}</View>}
              <AppNumericInput value={value.donationCode} onChangeText={(donationCode) => update({ donationCode: donationCode.replace(/\D/g, "").slice(0, 16) })} placeholder="輸入數字愛心碼" keyboardType="number-pad" maxLength={16} style={styles.input} accessibilityLabel="手動輸入愛心碼"/>
              <FeedbackPressable accessibilityRole="button" onPress={() => chooseMode("donation")} style={styles.confirmButton}><Text style={styles.confirmText}>使用愛心捐贈碼</Text></FeedbackPressable>
            </View>
            {!!modeValidationError && <Text accessibilityLiveRegion="polite" style={styles.error}>{modeValidationError}</Text>}
          </View>
        </View>
      </Modal>

      <Modal visible={carrierModalOpen} transparent animationType="fade" onRequestClose={() => setCarrierModalOpen(false)}>
        <View style={styles.backdrop}>
          <View style={styles.carrierCard}>
            <View style={styles.modalHeader}><View style={{ flex: 1 }}><Text style={styles.modalTitle}>手機條碼載具</Text><Text style={styles.modalSubtitle}>預設斜線開頭，可掃碼槍輸入或使用下方鍵盤</Text></View><FeedbackPressable accessibilityRole="button" onPress={() => setCarrierModalOpen(false)} style={styles.closeButton}><Text style={styles.closeText}>×</Text></FeedbackPressable></View>
            <TextInput value={carrierDraft} onChangeText={(text) => setCarrierDraft(sanitizeMobileCarrierInput(text).slice(0, 8))} autoFocus showSoftInputOnFocus={false} keyboardType="ascii-capable" autoCapitalize="characters" autoCorrect={false} spellCheck={false} maxLength={8} placeholder="/AB12C3D" placeholderTextColor="#AAA39B" style={[styles.input, styles.carrierInput]} accessibilityLabel="手機條碼載具，掃碼槍或自訂鍵盤輸入"/>
            <FeedbackPressable accessibilityRole="button" onPress={() => void openCarrierScanner()} style={styles.scanButton}><MaterialIcons name="photo-camera" size={20} color={colors.paper}/><Text style={styles.scanButtonText}>開啟相機掃描條碼</Text></FeedbackPressable>
            <View style={styles.alphaKeypad}>
              {[letters.slice(0, 6), letters.slice(6, 12), letters.slice(12, 18), letters.slice(18, 24), ["Y", "Z", "0", "1", "2", "3"], ["4", "5", "6", "7", "8", "9"], ["/", "⌫", "清除"]].map((row, index) => <View key={`carrier-key-row-${index}`} style={styles.alphaRow}>{row.map((key) => <FeedbackPressable key={key} accessibilityRole="button" accessibilityLabel={key === "⌫" ? "退格" : key === "清除" ? "清除手機條碼" : key} onPress={() => pressCarrierKey(key)} style={[styles.alphaKey, key === "⌫" && styles.utilityKey, key === "清除" && styles.clearKey, row.length === 3 && styles.alphaKeyWide]}><Text numberOfLines={1} style={[styles.alphaKeyText, (key === "⌫" || key === "清除") && styles.utilityText]}>{key}</Text></FeedbackPressable>)}</View>)}
            </View>
            {!!scanValidation && <Text style={[styles.validation, scanValidation === "error" && styles.error]}>{scanValidation === "success" ? "格式正確，可使用此手機條碼" : "手機條碼格式不正確，請確認斜線及 8 碼格式。"}</Text>}
            <View style={styles.modalActions}><FeedbackPressable accessibilityRole="button" onPress={() => setCarrierModalOpen(false)} style={styles.cancelButton}><Text style={styles.cancelText}>取消</Text></FeedbackPressable><FeedbackPressable accessibilityRole="button" onPress={commitCarrier} style={styles.confirmButton}><Text style={styles.confirmText}>確認使用</Text></FeedbackPressable></View>
          </View>
        </View>
      </Modal>
      <Modal visible={scannerOpen} animationType="slide" onRequestClose={() => setScannerOpen(false)}>
        <View style={styles.scannerScreen}>
          <View style={styles.scannerHeader}><Text style={styles.scannerTitle}>掃描手機條碼</Text><FeedbackPressable accessibilityRole="button" onPress={() => setScannerOpen(false)} style={styles.scannerCloseButton}><Text style={styles.scannerCloseText}>關閉</Text></FeedbackPressable></View>
          <View style={styles.scannerCameraFrame}><CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: ["code39", "qr"] }} onBarcodeScanned={handleCarrierScanned}/><View pointerEvents="none" style={styles.scannerOverlay}><View style={styles.scannerTarget}/><Text style={styles.scannerGuide}>將手機條碼對準框內</Text></View></View>
          {!!scannerMessage && <Text accessibilityLiveRegion="polite" style={styles.scannerMessage}>{scannerMessage}</Text>}
          <FeedbackPressable accessibilityRole="button" onPress={() => setScannerOpen(false)} style={styles.scannerBottomClose}><Text style={styles.scannerCloseText}>關閉掃碼</Text></FeedbackPressable>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, minWidth: 0, borderRadius: 10, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.cream, padding: 7, gap: 5 },
  headingButton: { minHeight: 28, justifyContent: "center", gap: 2 },
  heading: { color: colors.orangeDark, fontSize: 11, fontWeight: "900" },
  optionStatus: { color: colors.muted, fontSize: 9, fontWeight: "700" },
  optionStatusSelected: { color: "#34784F" },
  mainButtons: { flexDirection: "row", gap: 5 },
  mainButtonsCompact: { gap: 4 },
  mainButton: { flex: 1, minWidth: 0, minHeight: 38, borderRadius: 8, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.paper, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  mainButtonSelected: { backgroundColor: colors.orange, borderColor: colors.orangeDark },
  mainButtonText: { color: colors.muted, fontSize: 11, fontWeight: "900", textAlign: "center" },
  mainButtonTextSelected: { color: colors.paper },
  backdrop: { flex: 1, backgroundColor: "rgba(33,29,25,.58)", alignItems: "center", justifyContent: "center", padding: 14 },
  modalCard: { width: "100%", maxWidth: 560, maxHeight: "92%", borderRadius: 16, backgroundColor: "#FFFDF9", padding: 14, gap: 10 },
  carrierCard: { width: "100%", maxWidth: 700, maxHeight: "96%", borderRadius: 16, backgroundColor: "#FFFDF9", padding: 12, gap: 8 },
  modalHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  modalTitle: { color: colors.ink, fontSize: 17, fontWeight: "900" },
  modalSubtitle: { color: colors.muted, fontSize: 10, marginTop: 2 },
  closeButton: { width: 36, height: 36, borderRadius: 18, backgroundColor: "#F3EADF", alignItems: "center", justifyContent: "center" },
  closeText: { color: colors.ink, fontSize: 22, fontWeight: "800" },
  modePanel: { borderWidth: 1, borderColor: colors.line, borderRadius: 10, padding: 10, gap: 7, backgroundColor: colors.cream },
  fieldLabel: { color: colors.ink, fontSize: 12, fontWeight: "900" },
  input: { minHeight: 42, borderRadius: 8, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.paper, color: colors.ink, paddingHorizontal: 10, fontSize: 14, fontWeight: "700" },
  carrierInput: { minHeight: 48, fontSize: 20, letterSpacing: 2, textAlign: "center", fontWeight: "900" },
  confirmButton: { minHeight: 42, borderRadius: 8, alignItems: "center", justifyContent: "center", backgroundColor: colors.orange, paddingHorizontal: 12 },
  confirmText: { color: colors.paper, fontSize: 13, fontWeight: "900" },
  cancelButton: { flex: 1, minHeight: 42, borderRadius: 8, alignItems: "center", justifyContent: "center", backgroundColor: "#F3EADF" },
  cancelText: { color: colors.ink, fontSize: 13, fontWeight: "800" },
  modalActions: { flexDirection: "row", gap: 8 },
  donationOptions: { gap: 4 },
  donationOption: { minHeight: 36, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 8, borderRadius: 7, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.paper },
  donationOptionSelected: { borderColor: colors.orange, backgroundColor: colors.pale },
  donationOptionLabel: { flex: 1, color: colors.ink, fontSize: 11, fontWeight: "800" },
  donationOptionCode: { color: colors.orangeDark, fontSize: 11, fontWeight: "900" },
  error: { color: colors.red, fontSize: 10, fontWeight: "800" },
  validation: { color: "#34784F", fontSize: 10, fontWeight: "800", textAlign: "center" },
  scanButton: { minHeight: 42, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, borderRadius: 8, backgroundColor: colors.orange, paddingHorizontal: 10 },
  scanButtonText: { color: colors.paper, fontSize: 12, fontWeight: "900" },
  alphaKeypad: { gap: 4 },
  alphaRow: { flexDirection: "row", gap: 4 },
  alphaKey: { flex: 1, minWidth: 0, minHeight: 35, borderWidth: 1, borderColor: colors.line, borderRadius: 7, backgroundColor: colors.paper, alignItems: "center", justifyContent: "center" },
  alphaKeyWide: { minWidth: 70 },
  alphaKeyText: { color: colors.ink, fontSize: 14, fontWeight: "900" },
  utilityKey: { backgroundColor: "#F3EADF" },
  clearKey: { flex: 2, backgroundColor: "#FFF0E8", borderColor: "#E8BBA4" },
  utilityText: { color: colors.orangeDark, fontSize: 11, fontWeight: "900" },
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
});
