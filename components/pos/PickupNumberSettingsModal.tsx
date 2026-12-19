import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import { useEffect, useState } from "react";
import { AdaptiveText as Text, AdaptiveTextInput as TextInput } from "@/components/pos/AdaptiveTypography";
import { ActivityIndicator, Modal, StyleSheet, View } from "react-native";
import { AppNumericInput } from "@/components/pos/AppNumericInput";

const palette = { ink: "#292724", muted: "#8A8580", line: "#E2DED7", orange: "#F15A24", orangeDark: "#CE4B1D", cream: "#FFFDF9", pale: "#FFF0E8", green: "#3B8D65" };

type Props = {
  visible: boolean;
  startNumber: number;
  onClose: () => void;
  onSave: (startNumber: number) => Promise<void>;
};

export function PickupNumberSettingsModal({ visible, startNumber, onClose, onSave }: Props) {
  const [draft, setDraft] = useState(String(startNumber));
  const [notice, setNotice] = useState("");
  const [isError, setIsError] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setDraft(String(startNumber));
    setNotice("");
    setIsError(false);
  }, [visible]);

  const save = async () => {
    const value = Number(draft);
    if (!/^\d{1,6}$/.test(draft) || !Number.isInteger(value) || value < 1 || value > 999999) {
      setIsError(true);
      setNotice("請輸入 1 至 999999 的整數。" );
      return;
    }
    setBusy(true);
    setNotice("");
    try {
      await onSave(value);
      setIsError(false);
      setNotice(`已保存；內用、外帶與電話訂單的下一張新單將從 ${String(value).padStart(3, "0")} 開始。`);
    } catch (error) {
      setIsError(true);
      setNotice(error instanceof Error ? error.message : "牌號設定保存失敗，請重試。" );
    } finally {
      setBusy(false);
    }
  };

  return <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
    <View style={styles.scrim}>
      <View style={styles.card}>
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>牌號設定</Text>
            <Text style={styles.subtitle}>各用餐方式分開計號</Text>
          </View>
          <FeedbackPressable accessibilityRole="button" accessibilityLabel="關閉牌號設定" onPress={onClose} style={styles.close}>
            <Text style={{ fontSize: 20, color: palette.ink }}>×</Text>
          </FeedbackPressable>
        </View>
        <View style={styles.content}>
          <Text style={styles.label}>牌號起始號（1–999999）</Text>
          <AppNumericInput
            accessibilityLabel="牌號起始號"
            value={draft}
            onChangeText={(text) => setDraft(text.replace(/\D/g, "").slice(0, 6))}
            keyboardType="number-pad"
            maxLength={6}
            selectTextOnFocus
            placeholder="例如 1"
            style={styles.input}
          />
          <Text style={styles.help}>保存後，內用、外帶、電話三種訂單的下一張新單都從此號開始；各模式後續各自逐筆遞增。已保存的歷史訂單牌號不變。</Text>
          {!!notice && <Text accessibilityLiveRegion="polite" style={[styles.notice, isError && styles.error]}>{notice}</Text>}
        </View>
        <View style={styles.footer}>
          <FeedbackPressable accessibilityRole="button" onPress={onClose} disabled={busy} style={styles.cancel}>
            <Text style={styles.cancelText}>關閉</Text>
          </FeedbackPressable>
          <FeedbackPressable accessibilityRole="button" onPress={() => void save()} disabled={busy} style={[styles.save, busy && { opacity: 0.65 }]}>
            {busy ? <ActivityIndicator color="white" /> : <Text style={styles.saveText}>保存並套用</Text>}
          </FeedbackPressable>
        </View>
      </View>
    </View>
  </Modal>;
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: "rgba(33,29,25,.48)", justifyContent: "center", alignItems: "center", padding: 16 },
  card: { width: "100%", maxWidth: 520, backgroundColor: palette.cream, borderRadius: 16, overflow: "hidden", borderWidth: 1, borderColor: palette.line },
  header: { minHeight: 68, flexDirection: "row", alignItems: "center", paddingHorizontal: 18, borderBottomWidth: 1, borderColor: palette.line },
  title: { color: palette.ink, fontSize: 19, fontWeight: "900" },
  subtitle: { color: palette.muted, fontSize: 12, marginTop: 3 },
  close: { width: 38, height: 38, borderRadius: 19, backgroundColor: "#F0EFED", alignItems: "center", justifyContent: "center" },
  content: { padding: 18, gap: 9 },
  label: { color: palette.ink, fontSize: 13, fontWeight: "800" },
  input: { height: 50, borderWidth: 1, borderColor: palette.line, borderRadius: 10, backgroundColor: "white", paddingHorizontal: 13, fontSize: 20, fontWeight: "900", color: palette.ink },
  help: { color: palette.muted, fontSize: 12, lineHeight: 19 },
  notice: { color: palette.green, fontSize: 12, lineHeight: 18, fontWeight: "700" },
  error: { color: palette.orangeDark },
  footer: { flexDirection: "row", justifyContent: "flex-end", gap: 9, borderTopWidth: 1, borderColor: palette.line, padding: 14 },
  cancel: { minHeight: 44, paddingHorizontal: 17, borderRadius: 10, backgroundColor: "#F0EFED", alignItems: "center", justifyContent: "center" },
  cancelText: { color: palette.ink, fontSize: 13, fontWeight: "800" },
  save: { minHeight: 44, minWidth: 145, paddingHorizontal: 17, borderRadius: 10, backgroundColor: palette.orange, alignItems: "center", justifyContent: "center" },
  saveText: { color: "white", fontSize: 14, fontWeight: "900" },
});
