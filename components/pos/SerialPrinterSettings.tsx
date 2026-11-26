import { StyleSheet, Text, TextInput, View } from "react-native";
import type { SerialPrinterSettings } from "@/lib/pos/types";

const C = { ink: "#292724", muted: "#8A8580", line: "#E2DED7", paper: "#FFFFFF", cream: "#F6F2EB" };

type Props = {
  value: SerialPrinterSettings;
  onChange: (value: SerialPrinterSettings) => void;
};

export function SerialPrinterSettingsEditor({ value, onChange }: Props) {
  const update = (key: keyof SerialPrinterSettings, next: string) => onChange({ ...value, [key]: next });
  return <View style={styles.card}>
    <Text style={styles.title}>RS-232 串口參數</Text>
    <Text style={styles.note}>依印表機手冊或服務商規格輸入。未知欄位先留空；保存參數不代表已偵測、連線或列印。</Text>
    <Field label="串口名稱／設備路徑" value={value.portName} onChange={(next) => update("portName", next)} placeholder="依設備與系統規格輸入" />
    <View style={styles.row}>
      <Field label="鮑率" value={value.baudRate} onChange={(next) => update("baudRate", next)} placeholder="依設備規格" keyboardType="numeric" />
      <Field label="資料位元" value={value.dataBits} onChange={(next) => update("dataBits", next)} placeholder="依設備規格" keyboardType="numeric" />
    </View>
    <View style={styles.row}>
      <Field label="同位（Parity）" value={value.parity} onChange={(next) => update("parity", next)} placeholder="依設備規格" />
      <Field label="停止位元" value={value.stopBits} onChange={(next) => update("stopBits", next)} placeholder="依設備規格" keyboardType="numeric" />
    </View>
    <Field label="流量控制" value={value.flowControl} onChange={(next) => update("flowControl", next)} placeholder="依設備規格輸入" />
  </View>;
}

function Field({ label, value, onChange, placeholder, keyboardType = "default" }: { label: string; value: string; onChange: (value: string) => void; placeholder: string; keyboardType?: "default" | "numeric" }) {
  return <View style={styles.field}>
    <Text style={styles.label}>{label}</Text>
    <TextInput value={value} onChangeText={onChange} placeholder={placeholder} keyboardType={keyboardType} autoCapitalize="none" autoCorrect={false} style={styles.input} />
  </View>;
}

const styles = StyleSheet.create({
  card: { borderRadius: 10, borderWidth: 1, borderColor: C.line, backgroundColor: C.cream, padding: 10, gap: 9 },
  title: { color: C.ink, fontSize: 12, fontWeight: "900" },
  note: { color: C.muted, fontSize: 10, lineHeight: 15 },
  row: { flexDirection: "row", gap: 8 },
  field: { flex: 1, gap: 4, minWidth: 0 },
  label: { color: C.ink, fontSize: 10, fontWeight: "800" },
  input: { minHeight: 38, borderRadius: 8, borderWidth: 1, borderColor: C.line, backgroundColor: C.paper, paddingHorizontal: 9, paddingVertical: 7, color: C.ink, fontSize: 11 },
});
