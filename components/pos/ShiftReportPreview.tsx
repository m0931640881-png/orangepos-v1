import { useMemo } from "react";
import { Text, View, useWindowDimensions } from "react-native";
import { decodeBig5 } from "@/lib/pos/big5-codec";
import { buildShiftReport, createShiftReportSample, type ShiftReportFontSize, type ShiftSettlementReport } from "@/lib/pos/shift-report-formatter";

type Run = { text: string; size: ShiftReportFontSize; bold: boolean };
type Row = { runs: Run[]; align: "left" | "center" | "right" };

function parsePrinterBytes(bytes: Uint8Array): Row[] {
  const payload = decodeBig5(bytes);
  const rows: Row[] = [];
  let runs: Run[] = [];
  let text = "";
  let size: ShiftReportFontSize = "normal";
  let bold = false;
  let align: Row["align"] = "left";
  const flushText = () => {
    if (text) runs.push({ text, size, bold });
    text = "";
  };
  const pushLine = () => {
    flushText();
    rows.push({ runs, align });
    runs = [];
  };
  for (let index = 0; index < payload.length; index += 1) {
    const char = payload[index];
    if (char === "\x1b" && payload[index + 1] === "@") { index += 1; continue; }
    if (char === "\x1c" && payload[index + 1] === "&") { index += 1; continue; }
    if (char === "\x1b" && payload[index + 1] === "a") {
      flushText();
      const value = payload.charCodeAt(index + 2);
      align = value === 1 ? "center" : value === 2 ? "right" : "left";
      index += 2;
      continue;
    }
    if (char === "\x1b" && payload[index + 1] === "E") {
      flushText();
      bold = payload.charCodeAt(index + 2) === 1;
      index += 2;
      continue;
    }
    if (char === "\x1d" && payload[index + 1] === "!") {
      flushText();
      const value = payload.charCodeAt(index + 2);
      size = value === 0x11 ? "doubleWidthHeight" : value === 0x10 ? "doubleHeight" : value === 0x01 ? "doubleWidth" : "normal";
      index += 2;
      continue;
    }
    if (char === "\x1b" && payload[index + 1] === "d") { index += 2; continue; }
    if (char === "\x1d" && payload[index + 1] === "V") break;
    if (char === "\n") { pushLine(); continue; }
    if (char === "\r" || char.charCodeAt(0) < 0x20) continue;
    text += char;
  }
  if (text || runs.length) pushLine();
  return rows;
}

function scaleFor(size: ShiftReportFontSize): { x: number; y: number } {
  if (size === "doubleWidthHeight") return { x: 2, y: 2 };
  if (size === "doubleHeight") return { x: 1, y: 2 };
  if (size === "doubleWidth") return { x: 2, y: 1 };
  return { x: 1, y: 1 };
}

export function ShiftReportPreview({ report = createShiftReportSample() }: { report?: ShiftSettlementReport }) {
  const { width } = useWindowDimensions();
  const bytes = useMemo(() => buildShiftReport(report, { paperWidth: 80, titleSize: "doubleWidthHeight" }), [report]);
  const rows = useMemo(() => parsePrinterBytes(bytes), [bytes]);
  const paperWidth = Math.min(300, Math.max(240, width - 32));
  const scale = paperWidth / 300;
  const baseFont = 9.5 * scale;
  return (
    <View style={{ width: "100%", alignItems: "center", gap: 7 }}>
      <View style={{ width: paperWidth, maxWidth: "100%", paddingHorizontal: 12 * scale, paddingTop: 13 * scale, paddingBottom: 38 * scale, borderWidth: 1, borderColor: "#DED9D1", borderRadius: 4, backgroundColor: "white", elevation: 1, overflow: "hidden" }}>
        {rows.map((row, index) => {
          const heightScale = Math.max(1, ...row.runs.map((run) => scaleFor(run.size).y));
          return (
            <View key={`shift-row-${index}`} style={{ minHeight: 13 * heightScale * scale, justifyContent: "center", overflow: "visible" }}>
              <Text numberOfLines={1} ellipsizeMode="clip" style={{ width: "100%", textAlign: row.align, fontFamily: "monospace", fontSize: baseFont, lineHeight: baseFont * 1.35 * heightScale, color: "#302C28", includeFontPadding: false }}>
                {row.runs.map((run, runIndex) => {
                  const fontScale = scaleFor(run.size);
                  return <Text key={`${runIndex}-${run.text}`} style={{ fontFamily: "monospace", fontSize: baseFont * fontScale.x, lineHeight: baseFont * 1.35 * fontScale.y, fontWeight: run.bold ? "800" : "500", color: "#302C28", includeFontPadding: false, transform: [{ scaleY: fontScale.y / fontScale.x }] }}>{run.text}</Text>;
                })}
              </Text>
            </View>
          );
        })}
      </View>
      <Text style={{ color: "#817B74", fontSize: 9, textAlign: "center" }}>80mm · 48 格 · 解碼實際 Big5 ESC/POS bytes · 使用範例資料，不代表本班真實帳目</Text>
    </View>
  );
}
