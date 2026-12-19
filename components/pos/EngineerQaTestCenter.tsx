import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import { useCallback, useEffect, useState } from "react";
import { AdaptiveText as Text } from "@/components/pos/AdaptiveTypography";
import { ActivityIndicator, Modal, ScrollView, StyleSheet, View } from "react-native";
import { runPosQaSelfTests, type QaSelfTestResult } from "@/lib/pos/qa-self-test";

const C = { orange: "#F15A24", orangeDark: "#CE4B1D", cream: "#F6F2EB", paper: "#FFFDF9", ink: "#292724", muted: "#77716B", line: "#E2DED7", green: "#26784E", paleGreen: "#E9F5EC", red: "#A6312B", paleRed: "#FCEDEA", paleOrange: "#FFF0E8" };

type Props = { visible: boolean; onClose: () => void };

export function EngineerQaTestCenter({ visible, onClose }: Props) {
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState<QaSelfTestResult[]>([]);

  const run = useCallback(async () => {
    setRunning(true);
    setResults([]);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    setResults(runPosQaSelfTests());
    setRunning(false);
  }, []);

  useEffect(() => {
    if (visible) void run();
  }, [visible, run]);

  const passed = results.filter((item) => item.passed).length;
  const failed = results.length - passed;

  return <Modal visible={visible} animationType="fade" transparent onRequestClose={onClose}>
    <View style={s.scrim}>
      <View style={s.card}>
        <View style={s.header}>
          <View style={{ flex: 1 }}>
            <Text style={s.eyebrow}>DEVELOPMENT / QA ONLY</Text>
            <Text style={s.title}>工程師自我測試中心</Text>
            <Text style={s.subtitle}>核心 POS 樣本邏輯 · 不寫入營業資料</Text>
          </View>
          <FeedbackPressable accessibilityRole="button" accessibilityLabel="關閉工程師測試中心" onPress={onClose} style={s.close}><Text style={s.closeText}>×</Text></FeedbackPressable>
        </View>

        <View style={s.notice}>
          <Text style={s.noticeTitle}>隔離測試說明</Text>
          <Text style={s.noticeText}>本頁需先通過原有 POS 啟用及員工登入，只在開發／QA 版本顯示。測試只執行固定樣本與純邏輯，不保存資料、不改授權、不呼叫網路／金流、不連接印表機或錢箱，也不代表完整畫面流程或實機驗收。</Text>
        </View>

        <View style={s.summary} accessibilityLiveRegion="polite">
          {running ? <><ActivityIndicator size="small" color={C.orange}/><Text style={s.summaryText}>正在執行隔離樣本測試…</Text></> : results.length ? <>
            <Text style={[s.count, { color: failed ? C.red : C.green }]}>{passed} 成功</Text>
            <Text style={[s.count, { color: failed ? C.red : C.green }]}>{failed} 失敗</Text>
            <Text style={s.summaryText}>共 {results.length} 項</Text>
          </> : <Text style={s.summaryText}>尚未執行測試</Text>}
        </View>

        <ScrollView style={s.list} contentContainerStyle={{ gap: 8, paddingBottom: 4 }}>
          {results.map((item) => <View key={item.id} style={[s.result, item.passed ? s.resultPassed : s.resultFailed]}>
            <View style={s.resultHead}>
              <Text style={[s.status, { color: item.passed ? C.green : C.red }]}>{item.passed ? "✓ 成功" : "✕ 失敗"}</Text>
              <Text style={s.resultTitle}>{item.title}</Text>
            </View>
            <Text style={s.resultDetail}>{item.detail}</Text>
          </View>)}
          {!!results.length && <Text style={s.footer}>測試範圍限於上列 10 個純邏輯案例。原生資料庫、完整 UI、外部服務、授權儲存與實體設備須另外驗收。</Text>}
        </ScrollView>

        <View style={s.actions}>
          <FeedbackPressable accessibilityRole="button" disabled={running} onPress={() => void run()} style={[s.runButton, running && { opacity: 0.55 }]}><Text style={s.runText}>{running ? "測試中…" : results.length ? "重新測試" : "開始測試"}</Text></FeedbackPressable>
          <FeedbackPressable accessibilityRole="button" disabled={running} onPress={onClose} style={s.closeButton}><Text style={s.closeButtonText}>關閉</Text></FeedbackPressable>
        </View>
      </View>
    </View>
  </Modal>;
}

const s = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: "#23181199", justifyContent: "center", alignItems: "center", padding: 12 },
  card: { width: "100%", maxWidth: 760, maxHeight: "94%", backgroundColor: C.paper, borderRadius: 20, borderWidth: 1, borderColor: C.line, padding: 18, gap: 12 },
  header: { flexDirection: "row", alignItems: "center", gap: 10 },
  eyebrow: { color: C.orangeDark, fontSize: 9, fontWeight: "900", letterSpacing: 1.2 },
  title: { color: C.ink, fontSize: 21, fontWeight: "900", marginTop: 3 },
  subtitle: { color: C.muted, fontSize: 12, marginTop: 3 },
  close: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: C.paleOrange },
  closeText: { color: C.orangeDark, fontSize: 28, lineHeight: 32, fontWeight: "600" },
  notice: { borderRadius: 12, padding: 11, gap: 4, backgroundColor: C.paleOrange, borderWidth: 1, borderColor: "#F1D3C5" },
  noticeTitle: { color: C.orangeDark, fontWeight: "900", fontSize: 12 },
  noticeText: { color: C.ink, fontSize: 11, lineHeight: 16 },
  summary: { minHeight: 40, borderRadius: 10, borderWidth: 1, borderColor: C.line, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: "white" },
  count: { fontSize: 13, fontWeight: "900" },
  summaryText: { color: C.muted, fontSize: 12, fontWeight: "700" },
  list: { flexGrow: 0, minHeight: 100 },
  result: { borderWidth: 1, borderRadius: 11, padding: 10, gap: 4 },
  resultPassed: { backgroundColor: C.paleGreen, borderColor: "#CFE5D5" },
  resultFailed: { backgroundColor: C.paleRed, borderColor: "#F0C7C2" },
  resultHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  status: { width: 55, fontSize: 11, fontWeight: "900" },
  resultTitle: { color: C.ink, flex: 1, fontSize: 12, fontWeight: "900" },
  resultDetail: { color: C.muted, fontSize: 11, lineHeight: 16 },
  footer: { color: C.muted, fontSize: 10, lineHeight: 14, paddingTop: 3 },
  actions: { flexDirection: "row", gap: 8 },
  runButton: { flex: 1, minHeight: 46, borderRadius: 11, backgroundColor: C.orange, alignItems: "center", justifyContent: "center" },
  runText: { color: "white", fontSize: 14, fontWeight: "900" },
  closeButton: { minWidth: 92, minHeight: 46, borderRadius: 11, backgroundColor: "white", borderWidth: 1, borderColor: C.line, alignItems: "center", justifyContent: "center" },
  closeButtonText: { color: C.ink, fontSize: 13, fontWeight: "800" },
});
