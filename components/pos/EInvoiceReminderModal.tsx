import { AdaptiveText as Text } from "@/components/pos/AdaptiveTypography";
import { Modal, StyleSheet, View } from "react-native";
import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import { invoiceProviderBackend, type EInvoiceReminderCause, type EInvoiceReminderProvider } from "@/lib/pos/einvoice-reminders";

const C = { orange: "#F15A24", ink: "#292724", muted: "#706B65", line: "#E2DED7", paper: "#FFFFFF", pale: "#FFF0E8", red: "#A12A24" };

type Props = {
  visible: boolean;
  provider: EInvoiceReminderProvider;
  cause: EInvoiceReminderCause;
  remainingCount?: number;
  onOpenBackend: (url: string) => void;
  onDismissToday: () => void;
  onCompleted: () => void;
};

export function EInvoiceReminderModal({ visible, provider, cause, remainingCount, onOpenBackend, onDismissToday, onCompleted }: Props) {
  if (!provider) return null;
  const backend = invoiceProviderBackend(provider);
  const isRollover = cause === "renewal";
  const isStockout = cause === "stockout";
  const title = isStockout
    ? "本期字軌不足或尚未配號！請立即點擊下方按鈕登入後台處理"
    : isRollover
      ? "雙月底電子發票取號小幫手"
      : "電子發票字軌餘額不足提醒";
  const message = isStockout
    ? "服務商回報本期沒有可用字軌。請立即登入目前選用的加值中心後台確認字軌設定或申請增配。"
    : isRollover
      ? "老闆請點這裡！雙月底快到了，記得登入後台確認下一期發票字軌喔！"
      : `老闆注意！發票快用完了（僅剩 ${Math.max(0, Math.floor(remainingCount ?? 0))} 張），記得趕快去增配字軌喔！`;

  return <Modal visible={visible} transparent animationType="fade" onRequestClose={onDismissToday}>
    <View style={styles.scrim}>
      <View accessibilityViewIsModal style={styles.card}>
        <Text style={[styles.title, isStockout && styles.urgent]}>{title}</Text>
        <Text style={styles.message}>{message}</Text>
        <Text style={styles.provider}>目前服務商：{backend.label}</Text>
        <FeedbackPressable accessibilityRole="button" onPress={() => onOpenBackend(backend.url)} style={styles.backendButton}>
          <Text style={styles.backendText}>點我前往：{backend.label} 後台</Text>
        </FeedbackPressable>
        <View style={styles.actions}>
          <FeedbackPressable accessibilityRole="button" onPress={onDismissToday} style={styles.secondaryButton}>
            <Text style={styles.secondaryText}>知道了／關閉</Text>
          </FeedbackPressable>
          <FeedbackPressable accessibilityRole="button" onPress={onCompleted} style={styles.completeButton}>
            <Text style={styles.completeText}>我已完成取號／增配（暫停提醒）</Text>
          </FeedbackPressable>
        </View>
      </View>
    </View>
  </Modal>;
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: "rgba(33,29,25,.56)", justifyContent: "center", alignItems: "center", padding: 18 },
  card: { width: "100%", maxWidth: 520, borderRadius: 18, backgroundColor: C.paper, padding: 22, gap: 13, elevation: 20 },
  title: { color: C.ink, fontSize: 21, lineHeight: 28, fontWeight: "900", textAlign: "center" },
  urgent: { color: C.red, fontSize: 19, lineHeight: 26 },
  message: { color: C.ink, fontSize: 15, lineHeight: 23, textAlign: "center" },
  provider: { color: C.muted, fontSize: 12, textAlign: "center", fontWeight: "700" },
  backendButton: { minHeight: 52, borderRadius: 12, backgroundColor: C.orange, justifyContent: "center", alignItems: "center", paddingHorizontal: 12 },
  backendText: { color: C.paper, fontSize: 15, fontWeight: "900", textAlign: "center" },
  actions: { gap: 8 },
  secondaryButton: { minHeight: 43, borderRadius: 10, borderWidth: 1, borderColor: C.line, backgroundColor: C.paper, alignItems: "center", justifyContent: "center", paddingHorizontal: 10 },
  secondaryText: { color: C.muted, fontSize: 13, fontWeight: "800" },
  completeButton: { minHeight: 45, borderRadius: 10, backgroundColor: C.pale, alignItems: "center", justifyContent: "center", paddingHorizontal: 10 },
  completeText: { color: C.orange, fontSize: 13, fontWeight: "900", textAlign: "center" },
});
