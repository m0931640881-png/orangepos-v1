import { useState } from "react";
import { Text, View } from "react-native";
import { formatPrinterJobBytes } from "@/lib/pos/printer-formatter";
import { decodeBig5 } from "@/lib/pos/big5-codec";
import type { EscPosFontSize, MerchantProfile, PrinterBatchJob, PrinterOrderSource, PrinterProfile } from "@/lib/pos/types";

const ink = "#302C28";
const muted = "#817B74";
const safeRed = "#D94343";

export const createPrinterSandboxJob = (profile: PrinterProfile, merchant?: MerchantProfile, sourceLabel: PrinterOrderSource = "現場點餐"): PrinterBatchJob => ({
  id: "template-preview",
  profile,
  order: {
    id: "preview-order", number: "A-102", createdAt: "2026-11-27T12:30:00.000Z", mode: "內用", tableName: "A03",
    pickupNumber: "07", phoneNumber: "0912-345-678", note: "少冰", received: 200, change: 50,
    totalAmount: 150, storeName: merchant?.businessName?.trim() || "橘點小館", sourceLabel,
    storePhone: merchant?.phone?.trim() || "02-12345678", storeAddress: merchant?.address?.trim() || "台北市中正區",
  },
  lines: [{ id: "preview-line", productId: "preview-product", name: "珍珠奶茶", unitPrice: 75, quantity: 2,
    choices: [
      { groupId: "topping", groupName: "加料", optionId: "one", optionName: "珍珠雙倍加量", unitPrice: 10, quantity: 1 },
      { groupId: "topping", groupName: "加料", optionId: "two", optionName: "布丁加料微冰", unitPrice: 15, quantity: 1 },
      { groupId: "topping", groupName: "加料", optionId: "three", optionName: "加大份量鮮奶茶去冰", unitPrice: 20, quantity: 1 },
      { groupId: "topping", groupName: "加料", optionId: "four", optionName: "指定甜度微糖不加冰塊", unitPrice: 25, quantity: 1 },
    ] }],
  printFullOrder: profile.printFullOrder === true,
});

type EscRun = { text: string; size: EscPosFontSize; bold: boolean };
type EscLine = { runs: EscRun[] };
function parseEscPos(payload: string, marginSpaces: number): EscLine[] {
  const output: EscLine[] = [];
  let runs: EscRun[] = [];
  let text = "";
  let size: EscPosFontSize = "standard";
  let bold = false;
  const flushText = () => {
    if (text) runs.push({ text, size, bold });
    text = "";
  };
  const push = () => {
    flushText();
    output.push({ runs });
    runs = [];
  };
  for (let i = 0; i < payload.length; i++) {
    const char = payload[i];
    if (char === "\x1b" && payload[i + 1] === "@") { i++; continue; }
    if (char === "\x1b" && payload[i + 1] === "E") {
      flushText();
      bold = payload.charCodeAt(i + 2) === 1;
      i += 2;
      continue;
    }
    if (char === "\x1d" && payload[i + 1] === "!") {
      flushText();
      const mode = payload.charCodeAt(i + 2);
      size = mode === 0x11 ? "doubleWidthHeight" : mode === 0x10 ? "doubleHeight" : "standard";
      i += 2;
      continue;
    }
    if (char === "\x1d" && payload[i + 1] === "V") break;
    if (char === "\n") { push(); continue; }
    if (char === "\r" || char.charCodeAt(0) < 0x20) continue;
    text += char;
  }
  if (text || !output.length) push();
  const isBlank = (line: EscLine) => !line.runs.map((run) => run.text).join("").trim();
  while (output.length && isBlank(output[output.length - 1])) output.pop();
  while (output.length && isBlank(output[0])) output.shift();
  return output.map((line) => {
    const runs = line.runs.map((run, index) => ({
      ...run,
      text:
        index === 0 && run.text.startsWith(" ".repeat(marginSpaces))
          ? run.text.slice(marginSpaces)
          : run.text,
    })).filter((run) => run.text.length > 0);
    return { runs };
  });
}

type TsplText = { x: number; y: number; sx: number; sy: number; text: string; bold: boolean };
type TsplRule = { x: number; y: number; width: number; height: number };
function parseTspl(payload: string): TsplText[] {
  const parsed: TsplText[] = [];
  for (const command of payload.split("\r\n")) {
    const match = command.match(/^TEXT (-?\d+),(-?\d+),"[^"]+",0,(\d+),(\d+),"([^"]*)"$/);
    if (!match) continue;
    const entry: TsplText = { x: Number(match[1]), y: Number(match[2]), sx: Number(match[3]), sy: Number(match[4]), text: match[5], bold: false };
    const duplicate = parsed.find((item) => item.text === entry.text && item.y === entry.y && item.sx === entry.sx && item.sy === entry.sy && Math.abs(item.x - entry.x) <= 1);
    if (duplicate) duplicate.bold = true;
    else parsed.push(entry);
  }
  return parsed;
}

function parseTsplRules(payload: string): TsplRule[] {
  return payload.split("\r\n").flatMap((command) => {
    const match = command.match(/^BAR (-?\d+),(-?\d+),(\d+),(\d+)$/);
    return match
      ? [{
          x: Number(match[1]),
          y: Number(match[2]),
          width: Number(match[3]),
          height: Number(match[4]),
        }]
      : [];
  });
}

function escScale(size: EscPosFontSize): { x: number; y: number } {
  if (size === "doubleWidthHeight") return { x: 2, y: 2 };
  if (size === "doubleHeight") return { x: 1, y: 2 };
  return { x: 1, y: 1 };
}

export function PrinterLayoutPreview({ profile, merchantProfile, sourceLabel = "現場點餐" }: { profile: PrinterProfile; merchantProfile?: MerchantProfile; sourceLabel?: PrinterOrderSource }) {
  const [availableWidth, setAvailableWidth] = useState(0);
  let payload = "";
  try {
    const bytes = formatPrinterJobBytes(createPrinterSandboxJob(profile, merchantProfile, sourceLabel), new Date("2026-11-27T12:30:00.000Z"));
    payload = decodeBig5(bytes);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return <View style={{ width: "100%", maxWidth: "100%", borderWidth: 1, borderColor: "#E8B8AE", borderRadius: 8, padding: 10, backgroundColor: "#FFF5F2" }}>
      <Text style={{ color: "#A33A2F", fontSize: 10, fontWeight: "800" }}>目前字級與貼紙高度無法排入所有區塊</Text>
      <Text style={{ color: "#7B514A", fontSize: 9, marginTop: 4 }}>{message}</Text>
    </View>;
  }

  if (profile.mode === "escpos") {
    const paper = profile.paperWidth === 58 ? 58 : 80;
    const maxPaperWidth = paper === 58 ? 220 : 300;
    const displayedPaperWidth = availableWidth ? Math.min(maxPaperWidth, availableWidth * (paper === 58 ? 0.7333 : 1)) : maxPaperWidth;
    const paperScale = displayedPaperWidth / maxPaperWidth;
    const marginSpaces = Math.max(0, Math.min(6, profile.receiptLeftMarginSpaces ?? 0));
    const feedLines = Math.max(0, Math.min(5, profile.receiptTopFeedLines ?? 0));
    const columns = paper === 58 ? 32 : 48;
    const columnWidth = ((maxPaperWidth - 24) / columns) * paperScale;
    const lines = parseEscPos(payload, marginSpaces);
    return <View onLayout={(event) => setAvailableWidth(event.nativeEvent.layout.width)} style={{ width: "100%", maxWidth: "100%", alignItems: "center", gap: 7, overflow: "hidden" }}>
      <View style={{ width: paper === 58 ? "73.33%" : "100%", maxWidth: maxPaperWidth, minHeight: 210, borderWidth: 1, borderColor: "#DED9D1", borderRadius: 4, backgroundColor: "#FFF", paddingTop: 10 * paperScale + feedLines * 14 * paperScale, paddingBottom: 42 * paperScale, paddingLeft: 12 * paperScale + marginSpaces * columnWidth, paddingRight: 12 * paperScale, overflow: "hidden", elevation: 1 }}>
        {lines.map((line, index) => {
          const lineScaleY = Math.max(1, ...line.runs.map((run) => escScale(run.size).y));
          return <View key={`${index}-${line.runs.map((run) => run.text).join("")}`} style={{ minHeight: 14 * lineScaleY * paperScale, justifyContent: "center", overflow: "visible" }}>
            <Text numberOfLines={1} style={{ alignSelf: "flex-start", color: ink, fontFamily: "monospace", fontSize: 10 * paperScale, lineHeight: 14 * lineScaleY * paperScale, fontWeight: "500", includeFontPadding: false }}>
              {line.runs.map((run, runIndex) => {
                const scale = escScale(run.size);
                return <Text key={`${runIndex}-${run.text}`} style={{ color: ink, fontFamily: "monospace", fontSize: 10 * paperScale, lineHeight: 14 * scale.y * paperScale, fontWeight: run.bold || run.size !== "standard" ? "800" : "500", includeFontPadding: false, transform: [{ scaleX: scale.x }, { scaleY: scale.y }] }}>{run.text}</Text>;
              })}
            </Text>
          </View>;
        })}
      </View>
      <Text style={{ color: muted, fontSize: 9, textAlign: "center" }}>共用 formatter 視覺預覽 · ESC/POS {paper} mm · 標題／品項字級與紙邊距即時更新</Text>
    </View>;
  }

  const width = Math.max(1, profile.labelWidthMm ?? 35);
  const height = Math.max(1, profile.labelHeightMm ?? 25);
  const widthDots = width * 8;
  const heightDots = height * 8;
  const displayedWidth = availableWidth ? Math.min(widthDots, availableWidth) : widthDots;
  const displayScale = displayedWidth / widthDots;
  const safeMargin = 16;
  const texts = parseTspl(payload);
  const rules = parseTsplRules(payload);
  return <View onLayout={(event) => setAvailableWidth(event.nativeEvent.layout.width)} style={{ width: "100%", maxWidth: "100%", alignItems: "center", gap: 7, overflow: "hidden" }}>
    <View style={{ width: "100%", maxWidth: widthDots, aspectRatio: width / height, borderWidth: 1, borderColor: "#BDB6AC", borderRadius: 4, backgroundColor: "#FFF", overflow: "hidden", position: "relative", elevation: 1 }}>
      {rules.map((rule, index) => <View key={`rule-${index}-${rule.x}-${rule.y}`} pointerEvents="none" style={{ position: "absolute", left: rule.x * displayScale, top: rule.y * displayScale, width: rule.width * displayScale, height: Math.max(1, rule.height * displayScale), backgroundColor: ink }} />)}
      {texts.map((item, index) => {
        const horizontalPosition = (item.x / widthDots) * 100;
        const verticalPosition = (item.y / heightDots) * 100;
        const remainingWidth = Math.max(0, Math.min(100, ((widthDots - item.x) / widthDots) * 100));
        return <Text key={`${index}-${item.x}-${item.y}-${item.text}`} numberOfLines={1} ellipsizeMode="clip" style={{ position: "absolute", left: `${horizontalPosition}%`, top: `${verticalPosition}%`, maxWidth: `${remainingWidth}%`, color: ink, fontFamily: "monospace", fontWeight: item.bold || item.sx > 1 || item.sy > 1 ? "800" : "600", fontSize: 18 * item.sx * displayScale, lineHeight: 24 * item.sx * displayScale, includeFontPadding: false, transform: [{ scaleY: item.sy / item.sx }] }}>{item.text}</Text>;
      })}
      <View pointerEvents="none" style={{ position: "absolute", left: `${(safeMargin / widthDots) * 100}%`, top: `${(safeMargin / heightDots) * 100}%`, right: `${(safeMargin / widthDots) * 100}%`, bottom: `${(safeMargin / heightDots) * 100}%`, borderWidth: 1, borderStyle: "dashed", borderColor: safeRed }} />
    </View>
    <Text style={{ color: muted, fontSize: 9, textAlign: "center" }}>共用 formatter 視覺預覽 · {width} × {height} mm · 1 mm = 8 dots · 間距 {profile.labelGapMm ?? 2} mm · X {profile.labelXOffsetMm ?? 0} / Y {profile.labelYOffsetMm ?? 0} mm</Text>
    <Text style={{ color: safeRed, fontSize: 9 }}>紅色虛線為安全邊界；偏移或放大可能使內容接近邊界</Text>
  </View>;
}
