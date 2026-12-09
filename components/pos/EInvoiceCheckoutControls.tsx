import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import { useMemo, useState } from "react";
import { StyleSheet, Text, TextInput, View, useWindowDimensions } from "react-native";
import {
  invoiceRequiresPaper,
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
};

export function EInvoiceCheckoutControls({ value, onChange, donationOptions = [], provider = "none" }: Props) {
  const { width } = useWindowDimensions();
  const [showDonationOptions, setShowDonationOptions] = useState(false);
  const [scanValidation, setScanValidation] = useState<"success" | "error" | null>(null);
  const compact = width < 620;
  const error = useMemo(() => validateInvoiceCheckoutDraft(value, provider === "ecpay" || provider === "amego" ? provider : undefined), [value, provider]);
  const update = (patch: Partial<InvoiceCheckoutDraft>) => {
    setScanValidation(null);
    onChange({ ...value, ...patch });
  };
  const validateScannedInput = () => setScanValidation(error ? "error" : "success");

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
          <TextInput
            value={value.carrierCode}
            onChangeText={(carrierCode) => update({ carrierCode: carrierCode.toUpperCase().replace(/\s/g, "").slice(0, 8) })}
            autoFocus
            placeholder="/AB12C3D"
            placeholderTextColor="#AAA39B"
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={8}
            returnKeyType="done"
            blurOnSubmit
            onSubmitEditing={validateScannedInput}
            style={styles.input}
            accessibilityLabel="手機條碼載具，斜線開頭共八碼"
          />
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
          <TextInput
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
          <TextInput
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
