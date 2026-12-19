import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import { useEffect, useState, type ReactNode } from "react";
import { AdaptiveText as Text, AdaptiveTextInput as TextInput } from "@/components/pos/AdaptiveTypography";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { getDateAuthorizationCode, getMachineBoundAuthorizationCode } from "@/lib/pos/license-code";
import { readLocalActivation, saveLocalActivation, subscribeLocalActivation } from "@/lib/pos/license";
import { getMachineCode } from "@/lib/pos/machine-code";
import { isPublicLicenseRoute } from "@/lib/pos/browser-route";
import { isEngineerMasterCode } from "@/lib/pos/engineer-access";
import { AppNumericInput } from "@/components/pos/AppNumericInput";

type Props = { children: ReactNode };

export function LicenseGate({ children }: Props) {
  const [active, setActive] = useState<boolean | null>(null);
  const [activationReadError, setActivationReadError] = useState("");
  const [readAttempt, setReadAttempt] = useState(0);
  const [today, setToday] = useState(() => new Date());
  const [code, setCode] = useState("");
  const [machineCode, setMachineCode] = useState("");
  const [machineCodeReady, setMachineCodeReady] = useState(false);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isPublicLicenseRoute()) return;
    let mounted = true;
    let activationChanges = 0;
    const unsubscribe = subscribeLocalActivation((value) => {
      activationChanges += 1;
      setActive(value);
      setActivationReadError("");
    });
    const readVersion = activationChanges;
    void readLocalActivation()
      .then((value) => { if (mounted && activationChanges === readVersion) setActive(value); })
      .catch((error: unknown) => {
        if (mounted && activationChanges === readVersion) {
          setActivationReadError(error instanceof Error ? error.message : "無法讀取本機授權狀態。");
        }
      });
    void getMachineCode()
      .then((machine) => { if (mounted) setMachineCode(machine); })
      .catch(() => { if (mounted) setMessage("無法讀取本機申請碼，請檢查裝置儲存空間後重試。"); })
      .finally(() => { if (mounted) setMachineCodeReady(true); });
    const timer = setInterval(() => setToday(new Date()), 60_000);
    return () => { mounted = false; unsubscribe(); clearInterval(timer); };
  }, [readAttempt]);

  if (isPublicLicenseRoute()) return <>{children}</>;

  const activate = async () => {
    if (saving) return;
    if (!isEngineerMasterCode(code.trim()) && code.trim() !== getMachineBoundAuthorizationCode(getDateAuthorizationCode(today), machineCode)) {
      setMessage("申請碼錯誤。");
      return;
    }
    setSaving(true);
    setMessage("");
    try {
      await saveLocalActivation(machineCode);
      setActive(true);
    } catch {
      setMessage("無法將啟用狀態保存於本機，請檢查裝置儲存空間後重試。");
    } finally {
      setSaving(false);
    }
  };

  if (active === true) return <>{children}</>;
  if (activationReadError) return <View style={s.screen}>
    <View style={s.card}>
      <Text style={s.title}>無法讀取本機授權狀態</Text>
      <Text accessibilityRole="alert" style={s.error}>{activationReadError}</Text>
      <Text style={s.subtitle}>系統不會將儲存讀取錯誤當成未授權。請確認裝置儲存空間正常後重試。</Text>
      <FeedbackPressable onPress={() => { setActive(null); setActivationReadError(""); setReadAttempt((attempt) => attempt + 1); }} style={s.button}>
        <Text style={s.buttonText}>重試讀取授權狀態</Text>
      </FeedbackPressable>
    </View>
  </View>;
  if (active === null || !machineCodeReady) return <View style={s.screen}><ActivityIndicator color="#F15A24" /></View>;

  return <View style={s.screen}>
    <View style={s.card}>
      <Text style={s.title}>OrangePOS 本機授權</Text>
      <Text style={s.subtitle}>輸入本機授權碼以啟用 OrangePOS。</Text>
      <AppNumericInput
        accessibilityLabel="今日授權碼"
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="number-pad"
        maxLength={8}
        onChangeText={(value) => { setCode(value.replace(/\D/g, "")); setMessage(""); }}
        onSubmitEditing={() => void activate()}
        placeholder="輸入授權碼"
        placeholderTextColor="#9B948A"
        returnKeyType="done"
        style={s.input}
        value={code}
      />
      <Text style={s.footer}>申請碼：{machineCode}</Text>
      {!!message && <Text accessibilityLiveRegion="polite" style={s.error}>{message}</Text>}
      <FeedbackPressable accessibilityRole="button" disabled={saving || !code || !machineCode} onPress={() => void activate()} style={[s.button, (saving || !code || !machineCode) && s.buttonDisabled]}>
        {saving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={s.buttonText}>啟用 POS</Text>}
      </FeedbackPressable>
    </View>
  </View>;
}

const s = StyleSheet.create({
  screen: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "#F6F2EB", padding: 24 },
  card: { width: "100%", maxWidth: 440, borderRadius: 20, borderWidth: 1, borderColor: "#E2DED7", backgroundColor: "#FFFFFF", padding: 28, gap: 14, shadowColor: "#292724", shadowOpacity: 0.08, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 3 },
  brandMark: { width: 46, height: 46, borderRadius: 15, alignItems: "center", justifyContent: "center", backgroundColor: "#F15A24" },
  brandDot: { color: "#FFFFFF", fontSize: 23, fontWeight: "900" },
  title: { color: "#292724", fontSize: 23, fontWeight: "900" },
  subtitle: { color: "#716B64", fontSize: 14, lineHeight: 21 },
  dateCard: { borderRadius: 12, backgroundColor: "#FFF5EF", borderWidth: 1, borderColor: "#F1D3C5", padding: 13, gap: 4 },
  dateLabel: { color: "#887C72", fontSize: 12, fontWeight: "700" },
  dateValue: { color: "#CE4B1D", fontSize: 19, fontWeight: "900" },
  hint: { color: "#716B64", fontSize: 11, lineHeight: 17 },
  input: { minHeight: 50, borderRadius: 11, borderWidth: 1, borderColor: "#D8D1C8", paddingHorizontal: 14, fontSize: 18, color: "#292724", letterSpacing: 1.5 },
  error: { color: "#A9472A", fontSize: 12, fontWeight: "700" },
  button: { minHeight: 48, alignItems: "center", justifyContent: "center", borderRadius: 11, backgroundColor: "#F15A24" },
  buttonDisabled: { opacity: 0.5 },
  buttonText: { color: "#FFFFFF", fontSize: 15, fontWeight: "900" },
  footer: { color: "#8A8580", fontSize: 11, textAlign: "center" },
});
