import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import { useEffect, useState, type ReactNode } from "react";
import { ActivityIndicator, Platform, StyleSheet, Text, TextInput, View } from "react-native";
import { getAuthorizationDateLabel, getDateAuthorizationCode, hasLocalActivation, saveLocalActivation } from "@/lib/pos/license";

type Props = { children: ReactNode };

function isPublicPeerRoute(): boolean {
  if (Platform.OS !== "web" || typeof window === "undefined") return false;
  try {
    const search = typeof window.location?.search === "string" ? window.location.search : "";
    const pathname = typeof window.location?.pathname === "string" ? window.location.pathname : "";
    const query = new URLSearchParams(search);
    const hasStoreSession = window.localStorage?.getItem("orangepos-firebase-store-session") != null;
    return query.has("host") || query.get("mode") === "hq" || pathname.startsWith("/customer-order") || hasStoreSession;
  } catch {
    return false;
  }
}

export function LicenseGate({ children }: Props) {
  const [active, setActive] = useState<boolean | null>(null);
  const [today, setToday] = useState(() => new Date());
  const [code, setCode] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isPublicPeerRoute()) return;
    let mounted = true;
    void hasLocalActivation().then((value) => { if (mounted) setActive(value); });
    const timer = setInterval(() => setToday(new Date()), 60_000);
    return () => { mounted = false; clearInterval(timer); };
  }, []);

  if (isPublicPeerRoute()) return <>{children}</>;

  const activate = async () => {
    if (saving) return;
    if (code.trim() !== getDateAuthorizationCode(today)) {
      setMessage("授權碼不正確，請依裝置今日日期重新確認。");
      return;
    }
    setSaving(true);
    setMessage("");
    try {
      await saveLocalActivation();
      setActive(true);
    } catch {
      setMessage("無法將啟用狀態保存於本機，請檢查裝置儲存空間後重試。");
    } finally {
      setSaving(false);
    }
  };

  if (active === true) return <>{children}</>;
  if (active === null) return <View style={s.screen}><ActivityIndicator color="#F15A24" /></View>;

  return <View style={s.screen}>
    <View style={s.card}>
      <View style={s.brandMark}><Text style={s.brandDot}>橘</Text></View>
      <Text style={s.title}>橘點 POS 授權啟用</Text>
      <Text style={s.subtitle}>首次使用此裝置，請輸入今日授權碼後啟用。</Text>
      <Text style={s.hint}>需要授權碼請聯絡工作人員。</Text>
      <View style={s.dateCard}>
        <Text style={s.dateLabel}>本機日期</Text>
        <Text style={s.dateValue}>{getAuthorizationDateLabel(today)}</Text>
      </View>
      <TextInput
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
      {!!message && <Text accessibilityLiveRegion="polite" style={s.error}>{message}</Text>}
      <FeedbackPressable accessibilityRole="button" disabled={saving || !code} onPress={() => void activate()} style={[s.button, (saving || !code) && s.buttonDisabled]}>
        {saving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={s.buttonText}>啟用 POS</Text>}
      </FeedbackPressable>
      <Text style={s.footer}>啟用紀錄只保存於本機裝置。</Text>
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
