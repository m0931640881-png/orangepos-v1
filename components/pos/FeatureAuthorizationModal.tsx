import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import { useEffect, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, StyleSheet, Text, TextInput, View } from "react-native";
import { isFeatureAuthorizationCodeValid, type FeatureAuthorizationId } from "@/lib/pos/feature-authorization";
import { getAuthorizationDateLabel } from "@/lib/pos/license-code";
import { saveLocalFeatureActivation } from "@/lib/pos/feature-license";

type Props = {
  feature: FeatureAuthorizationId | null;
  onCancel: () => void;
  onAuthorized: (feature: FeatureAuthorizationId) => void;
};

const FEATURE_LABELS: Record<FeatureAuthorizationId, string> = {
  "qr-ordering": "同 Wi‑Fi 掃碼點餐",
  "employee-attendance": "員工打卡",
  "e-invoice": "電子發票",
};

export function FeatureAuthorizationModal({ feature, onCancel, onAuthorized }: Props) {
  const [today, setToday] = useState(() => new Date());
  const [code, setCode] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!feature) return;
    setToday(new Date());
    setCode("");
    setMessage("");
    const timer = setInterval(() => setToday(new Date()), 60_000);
    return () => clearInterval(timer);
  }, [feature]);

  const activate = async () => {
    if (!feature || saving) return;
    if (!isFeatureAuthorizationCodeValid(code, today)) {
      setMessage("授權碼不正確，請依裝置今日日期重新確認。");
      return;
    }
    setSaving(true);
    setMessage("");
    try {
      await saveLocalFeatureActivation(feature);
      onAuthorized(feature);
    } catch (error) {
      setMessage(error instanceof Error ? `無法保存啟用狀態：${error.message}` : "無法將啟用狀態保存於本機，請檢查裝置儲存空間後重試。");
    } finally {
      setSaving(false);
    }
  };

  return <Modal visible={feature !== null} animationType="fade" transparent onRequestClose={saving ? () => undefined : onCancel}>
    <View style={styles.scrim}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.frame}>
        <View style={styles.card}>
          <View style={styles.brandMark}><Text style={styles.brandMarkText}>橘</Text></View>
          <Text style={styles.title}>首次啟用{feature ? `「${FEATURE_LABELS[feature]}」` : "此功能"}</Text>
          <Text style={styles.subtitle}>請輸入今日授權碼。啟用狀態只保存在此裝置；完成後再次使用不需重輸。</Text>
          <View style={styles.dateCard}><Text style={styles.dateLabel}>本機日期</Text><Text style={styles.dateValue}>{getAuthorizationDateLabel(today)}</Text></View>
          <TextInput
            accessibilityLabel="功能今日授權碼"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="number-pad"
            maxLength={8}
            onChangeText={(value) => { setCode(value.replace(/\D/g, "")); setMessage(""); }}
            onSubmitEditing={() => void activate()}
            placeholder="輸入授權碼"
            placeholderTextColor="#9B948A"
            returnKeyType="done"
            style={styles.input}
            value={code}
          />
          <Text style={styles.hint}>需要授權碼請聯絡工作人員。</Text>
          {!!message && <Text accessibilityLiveRegion="polite" style={styles.error}>{message}</Text>}
          <View style={styles.actions}>
            <FeedbackPressable accessibilityRole="button" disabled={saving} onPress={onCancel} style={[styles.cancelButton, saving && styles.disabled]}><Text style={styles.cancelText}>取消</Text></FeedbackPressable>
            <FeedbackPressable accessibilityRole="button" disabled={saving || !code} onPress={() => void activate()} style={[styles.activateButton, (saving || !code) && styles.disabled]}>
              {saving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.activateText}>授權並開啟</Text>}
            </FeedbackPressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </View>
  </Modal>;
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: "rgba(33,29,25,.5)", justifyContent: "center", alignItems: "center", padding: 16 },
  frame: { width: "100%", maxWidth: 440 },
  card: { borderRadius: 18, borderWidth: 1, borderColor: "#E2DED7", backgroundColor: "#FFFDF9", padding: 22, gap: 12, shadowColor: "#292724", shadowOpacity: 0.1, shadowRadius: 16, shadowOffset: { width: 0, height: 7 }, elevation: 4 },
  brandMark: { width: 42, height: 42, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: "#F15A24" },
  brandMarkText: { color: "#FFFFFF", fontSize: 21, fontWeight: "900" },
  title: { color: "#292724", fontSize: 19, fontWeight: "900" },
  subtitle: { color: "#716B64", fontSize: 12, lineHeight: 18 },
  dateCard: { borderRadius: 10, backgroundColor: "#FFF5EF", borderWidth: 1, borderColor: "#F1D3C5", padding: 11, gap: 3 },
  dateLabel: { color: "#887C72", fontSize: 10, fontWeight: "700" },
  dateValue: { color: "#CE4B1D", fontSize: 16, fontWeight: "900" },
  input: { minHeight: 46, borderRadius: 10, borderWidth: 1, borderColor: "#D8D1C8", paddingHorizontal: 12, fontSize: 17, color: "#292724", letterSpacing: 1.5, backgroundColor: "#FFFFFF" },
  hint: { color: "#716B64", fontSize: 10, lineHeight: 15 },
  error: { color: "#A9472A", fontSize: 11, fontWeight: "700", lineHeight: 16 },
  actions: { flexDirection: "row", gap: 8 },
  cancelButton: { flex: 1, minHeight: 44, borderRadius: 10, borderWidth: 1, borderColor: "#E2DED7", backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center" },
  cancelText: { color: "#716B64", fontSize: 12, fontWeight: "800" },
  activateButton: { flex: 1.4, minHeight: 44, borderRadius: 10, backgroundColor: "#F15A24", alignItems: "center", justifyContent: "center" },
  activateText: { color: "#FFFFFF", fontSize: 12, fontWeight: "900" },
  disabled: { opacity: 0.5 },
});
