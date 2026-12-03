import { StyleSheet, Text, View } from "react-native";
import type { InvoicePrintData } from "@/lib/pos/einvoice-print";

export function EInvoicePrintView({ preview = false }: { invoice: InvoicePrintData; preview?: boolean; autoPrint?: boolean }) {
  return (
    <View style={styles.note}>
      <Text style={styles.title}>{preview ? "57mm 版面預覽（Web）" : "57mm 發票列印"}</Text>
      <Text style={styles.body}>此元件的 window.print() 僅適用 Expo Web。Android 原生 App 不會呼叫瀏覽器列印；正式發票列印需在取得加值中心回傳資料後串接已設定的 Android 列印橋接。</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  note: { borderWidth: 1, borderColor: "#EBC2B3", borderRadius: 10, backgroundColor: "#FFF2EC", padding: 12, gap: 5 },
  title: { color: "#A9472A", fontSize: 12, fontWeight: "900" },
  body: { color: "#4C4641", fontSize: 10, lineHeight: 16 },
});
