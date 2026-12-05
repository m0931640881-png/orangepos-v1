import { useEffect, useMemo, useState } from "react";
import { Platform, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { Buffer } from "buffer";
import { formatPrinterJob, formatPrinterJobBytes } from "@/lib/pos/printer-formatter";
import { decodeBig5 } from "@/lib/pos/big5-codec";
import { decodeGBK } from "@/lib/pos/gbk-codec";
import { getEscPosPreviewLineHeight, getEscPosPreviewMetrics, shouldStackPrinterPreviewCards } from "@/lib/pos/printer-preview-metrics";
import { previewEscPosRaster } from "@/modules/orangepos-printer/src";
import type { EscPosFontSize, MerchantProfile, PrinterBatchJob, PrinterOrderSource, PrinterProfile } from "@/lib/pos/types";

const ink = "#302C28";
const muted = "#817B74";
const safeRed = "#D94343";
const PREVIEW_DATE = new Date("2026-11-27T12:30:00.000Z");

export const createPrinterSandboxJob = (
  profile: PrinterProfile,
  merchant?: MerchantProfile,
  sourceLabel: PrinterOrderSource = "桌邊掃碼",
): PrinterBatchJob => {
  const receipt = profile.printFullOrder === true;
  return {
    id: `template-preview-${receipt ? "receipt" : "kitchen"}`,
    profile,
    order: {
      id: "preview-order", number: "A-102", createdAt: receipt ? "11/27 12:30" : "11/27 21:10", mode: "內用", tableName: "A03",
      ...(!receipt ? { pickupNumber: "102" } : {}), phoneNumber: "0912-345-678",
      note: receipt ? "不要香菜，餐具兩份" : "不要香菜，先上飲料", received: 500, change: 190,
      totalAmount: 310, storeName: merchant?.businessName?.trim() || "橘點 POS", sourceLabel,
      storePhone: merchant?.phone?.trim() || "02-12345678", storeAddress: merchant?.address?.trim() || "台北市中正區",
    },
    lines: [
      { id: "preview-beef-noodle", productId: "preview-beef-noodle", name: "紅燒牛肉麵", unitPrice: 180, quantity: 1,
        choices: [{ groupId: "topping", groupName: "加料", optionId: "beef", optionName: "加牛肉 (+40)", unitPrice: 0, quantity: 1 }] },
      { id: "preview-braised-rice", productId: "preview-braised-rice", name: "招牌滷肉飯", unitPrice: 65, quantity: 2,
        choices: [
          { groupId: "topping", groupName: "加料", optionId: "prime-beef", optionName: "加頂級雪花牛肉 (+60)", unitPrice: 0, quantity: 1 },
          { groupId: "topping", groupName: "加料", optionId: "traditional-egg", optionName: "加古早味滷蛋 (+15)", unitPrice: 0, quantity: 1 },
          { groupId: "topping", groupName: "加料", optionId: "meatball", optionName: "加貢丸 (+20)", unitPrice: 0, quantity: 1 },
          { groupId: "topping", groupName: "加料", optionId: "sausage", optionName: "加香腸 (+25)", unitPrice: 0, quantity: 1 },
        ] },
    ],
    printFullOrder: receipt,
  };
};

type EscRun = { text: string; size: EscPosFontSize; bold: boolean };
type EscLine = { runs: EscRun[]; alignment: "left" | "center" | "right"; lineSpacingDots: number };
function parseEscPos(payload: string, marginSpaces: number): EscLine[] {
  const output: EscLine[] = [];
  let runs: EscRun[] = [];
  let text = "";
  let alignment: EscLine["alignment"] = "left";
  let size: EscPosFontSize = "standard";
  let bold = false;
  let lineSpacingDots = 34;
  const flushText = () => {
    if (text) runs.push({ text, size, bold });
    text = "";
  };
  const push = () => {
    flushText();
    output.push({ runs, alignment, lineSpacingDots });
    runs = [];
  };
  for (let i = 0; i < payload.length; i++) {
    const char = payload[i]!;
    if (char === "\x1b" && payload[i + 1] === "@") { i++; continue; }
    if (char === "\x1c" && payload[i + 1] === "&") { i++; continue; }
    if (char === "\x1b" && payload[i + 1] === "3") {
      flushText();
      lineSpacingDots = payload.charCodeAt(i + 2);
      i += 2;
      continue;
    }
    if (char === "\x1b" && payload[i + 1] === "2") { flushText(); lineSpacingDots = 34; i++; continue; }
    if (char === "\x1b" && payload[i + 1] === "!") { flushText(); i += 2; continue; }
    if (char === "\x1b" && payload[i + 1] === "d") { i += 2; continue; }
    if (char === "\x1b" && payload[i + 1] === "a") {
      flushText();
      const mode = payload.charCodeAt(i + 2);
      alignment = mode === 1 ? "center" : mode === 2 ? "right" : "left";
      i += 2;
      continue;
    }
    if (char === "\x1b" && payload[i + 1] === "E") {
      flushText();
      bold = payload.charCodeAt(i + 2) === 1;
      i += 2;
      continue;
    }
    if (char === "\x1d" && payload[i + 1] === "!") {
      flushText();
      const mode = payload.charCodeAt(i + 2);
      size = mode === 0x11 ? "doubleWidthHeight" : mode === 0x01 ? "doubleHeight" : mode === 0x10 ? "doubleWidthHeight" : "standard";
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
  while (output.length && isBlank(output[output.length - 1]!)) output.pop();
  while (output.length && isBlank(output[0]!)) output.shift();
  return output.map((line) => {
    const runs = line.runs.map((run, index) => ({
      ...run,
      text: index === 0 && run.text.startsWith(" ".repeat(marginSpaces)) ? run.text.slice(marginSpaces) : run.text,
    })).filter((run) => run.text.length > 0);
    return { ...line, runs };
  });
}

type RasterImage = { width: number; height: number; path: string };
function parseRasterBytes(bytes: Uint8Array): RasterImage | null {
  let x = 0;
  let totalHeight = 0;
  let imageWidth = 0;
  let path = "";
  while (x + 8 <= bytes.length) {
    if (bytes[x] !== 0x1d || bytes[x + 1] !== 0x76 || bytes[x + 2] !== 0x30) { x++; continue; }
    const rowBytes = bytes[x + 4]! | (bytes[x + 5]! << 8);
    const height = bytes[x + 6]! | (bytes[x + 7]! << 8);
    const dataStart = x + 8;
    const dataLength = rowBytes * height;
    if (!rowBytes || !height || dataStart + dataLength > bytes.length) return null;
    imageWidth = Math.max(imageWidth, rowBytes * 8);
    for (let row = 0; row < height; row++) {
      let runStart = -1;
      for (let col = 0; col <= rowBytes * 8; col++) {
        const value = col < rowBytes * 8 ? bytes[dataStart + row * rowBytes + Math.floor(col / 8)]! : 0;
        const isInk = col < rowBytes * 8 && (value & (0x80 >> (col & 7))) !== 0;
        if (isInk && runStart < 0) runStart = col;
        if (!isInk && runStart >= 0) {
          const runWidth = col - runStart;
          path += `M${runStart} ${totalHeight + row}h${runWidth}v1h-${runWidth}z`;
          runStart = -1;
        }
      }
    }
    totalHeight += height;
    x = dataStart + dataLength;
  }
  return totalHeight && imageWidth ? { width: imageWidth, height: totalHeight, path } : null;
}

function EscPosSlipPreview({
  job,
  title,
  availableWidth,
  stacked,
}: {
  job: PrinterBatchJob;
  title: string;
  availableWidth: number;
  stacked: boolean;
}) {
  const paper = job.profile.paperWidth === 58 ? 58 : 80;
  const maxPaperWidth = paper === 58 ? 220 : 300;
  const panelWidth = Math.max(110, availableWidth);
  const displayedPaperWidth = Math.min(maxPaperWidth, panelWidth);
  const paperScale = displayedPaperWidth / maxPaperWidth;
  const marginSpaces = Math.max(0, Math.min(6, job.profile.receiptLeftMarginSpaces ?? 0));
  const feedLines = Math.max(0, Math.min(5, job.profile.receiptTopFeedLines ?? 0));
  const columns = paper === 58 ? 32 : 48;
  const columnWidth = ((maxPaperWidth - 24) / columns) * paperScale;
  const formatted = useMemo(() => formatPrinterJob(job, PREVIEW_DATE), [job]);
  const textBytes = useMemo(() => formatPrinterJobBytes(job, PREVIEW_DATE), [job]);
  const decoded = useMemo(
    () => job.profile.fontMode === "simplified-gbk" ? decodeGBK(textBytes) : decodeBig5(textBytes),
    [job.profile.fontMode, textBytes],
  );
  const lines = useMemo(() => parseEscPos(decoded, marginSpaces), [decoded, marginSpaces]);
  const [rasterImage, setRasterImage] = useState<RasterImage | null>(null);
  const [rasterNotice, setRasterNotice] = useState("");
  useEffect(() => {
    let current = true;
    setRasterImage(null);
    setRasterNotice("");
    if (job.profile.fontMode !== "raster" || Platform.OS !== "android") return () => { current = false; };
    previewEscPosRaster(formatted, paper)
      .then((base64) => {
        if (current) setRasterImage(parseRasterBytes(Uint8Array.from(Buffer.from(base64, "base64"))));
      })
      .catch((error: unknown) => {
        if (current) setRasterNotice(error instanceof Error ? error.message : String(error));
      });
    return () => { current = false; };
  }, [formatted, job.profile.fontMode, paper]);

  return <View style={{ width: stacked ? "100%" : "50%", minWidth: 0, alignItems: "center", gap: 5 }}>
    <Text allowFontScaling={false} style={{ alignSelf: "stretch", color: ink, textAlign: "center", fontSize: 10, fontWeight: "900" }}>{title}</Text>
    <View style={{ width: displayedPaperWidth, maxWidth: "100%", minHeight: 210, borderWidth: 1, borderColor: "#DED9D1", borderRadius: 4, backgroundColor: "#FFF", paddingTop: 10 * paperScale + feedLines * 14 * paperScale, paddingBottom: 42 * paperScale, paddingLeft: 12 * paperScale + marginSpaces * columnWidth, paddingRight: 12 * paperScale, overflow: "hidden", elevation: 1 }}>
      {rasterImage?.path ? (
        <Svg width="100%" height={rasterImage.height * (displayedPaperWidth / rasterImage.width)} viewBox={`0 0 ${rasterImage.width} ${rasterImage.height}`} preserveAspectRatio="none">
          <Path d={rasterImage.path} fill={ink} />
        </Svg>
      ) : lines.map((line, index) => {
        const lineScaleY = Math.max(1, ...line.runs.map((run) => getEscPosPreviewMetrics(run.size).rowHeightScale));
        const lineScaleX = Math.max(1, ...line.runs.map((run) => getEscPosPreviewMetrics(run.size).fontScaleX));
        const blockScaleY = lineScaleY / lineScaleX;
        const lineSpacingPixels = line.lineSpacingDots * (maxPaperWidth / paper / 8) * paperScale;
        const baseFontSize = columnWidth / 0.6;
        const rowHeightPixels = getEscPosPreviewLineHeight(lineSpacingPixels, baseFontSize, lineScaleY);
        return <View key={`${index}-${line.runs.map((run) => run.text).join("")}`} style={{ minHeight: rowHeightPixels, justifyContent: "center", overflow: "visible" }}>
          <View style={{ width: "100%", transform: [{ scaleY: blockScaleY }] }}>
            <Text allowFontScaling={false} numberOfLines={1} ellipsizeMode="clip" style={{ alignSelf: "stretch", textAlign: line.alignment, color: ink, fontFamily: "monospace", fontSize: baseFontSize * lineScaleX, lineHeight: baseFontSize * 1.2 * lineScaleX, fontWeight: "500", includeFontPadding: false }}>
              {line.runs.map((run, runIndex) => {
                const scale = getEscPosPreviewMetrics(run.size);
                return <Text allowFontScaling={false} key={`${runIndex}-${run.text}`} style={{ color: ink, fontFamily: "monospace", fontSize: baseFontSize * scale.fontScaleX, lineHeight: baseFontSize * 1.2 * scale.fontScaleX, fontWeight: run.bold ? "800" : "500", includeFontPadding: false }}>{run.text}</Text>;
              })}
            </Text>
          </View>
        </View>;
      })}
    </View>
    {job.profile.fontMode === "raster" && Platform.OS === "android" && !rasterImage ? <Text allowFontScaling={false} style={{ color: safeRed, fontSize: 8, textAlign: "center" }}>{rasterNotice || "正在解析原生 GS v 0 點陣預覽…"}</Text> : null}
  </View>;
}

type TsplText = { x: number; y: number; sx: number; sy: number; text: string; bold: boolean };
type TsplRule = { x: number; y: number; width: number; height: number };
function parseTspl(payload: string): TsplText[] {
  const parsed: TsplText[] = [];
  for (const command of payload.split("\r\n")) {
    const match = command.match(/^TEXT (-?\d+),(-?\d+),"[^"]+",0,(\d+),(\d+),"([^"]*)"$/);
    if (!match) continue;
    const entry: TsplText = { x: Number(match[1]), y: Number(match[2]), sx: Number(match[3]), sy: Number(match[4]), text: match[5]!, bold: false };
    const duplicate = parsed.find((item) => item.text === entry.text && item.y === entry.y && item.sx === entry.sx && item.sy === entry.sy && Math.abs(item.x - entry.x) <= 1);
    if (duplicate) duplicate.bold = true;
    else parsed.push(entry);
  }
  return parsed;
}
function parseTsplRules(payload: string): TsplRule[] {
  return payload.split("\r\n").flatMap((command) => {
    const match = command.match(/^BAR (-?\d+),(-?\d+),(\d+),(\d+)$/);
    return match ? [{ x: Number(match[1]), y: Number(match[2]), width: Number(match[3]), height: Number(match[4]) }] : [];
  });
}

export function PrinterLayoutPreview({ profile, merchantProfile, sourceLabel = "桌邊掃碼" }: { profile: PrinterProfile; merchantProfile?: MerchantProfile; sourceLabel?: PrinterOrderSource }) {
  const [availableWidth, setAvailableWidth] = useState(0);
  const stacked = shouldStackPrinterPreviewCards(availableWidth);
  const panelAvailableWidth = availableWidth
    ? stacked ? availableWidth : (availableWidth - 4) / 2
    : 300;
  const receiptJob = useMemo(() => createPrinterSandboxJob({ ...profile, printFullOrder: true }, merchantProfile, sourceLabel), [profile, merchantProfile, sourceLabel]);
  const kitchenJob = useMemo(() => createPrinterSandboxJob({ ...profile, printFullOrder: false }, merchantProfile, sourceLabel), [profile, merchantProfile, sourceLabel]);
  if (profile.mode === "escpos") {
    try {
      return <View onLayout={(event) => setAvailableWidth(event.nativeEvent.layout.width)} style={{ width: "100%", maxWidth: "100%", alignItems: "stretch", gap: 7, overflow: "hidden" }}>
        <View style={{ width: "100%", flexDirection: stacked ? "column" : "row", alignItems: "flex-start", gap: stacked ? 10 : 4 }}>
          <EscPosSlipPreview job={receiptJob} title="櫃檯收據單" availableWidth={panelAvailableWidth} stacked={stacked} />
          <EscPosSlipPreview job={kitchenJob} title="廚房／吧台製作單" availableWidth={panelAvailableWidth} stacked={stacked} />
        </View>
        <Text allowFontScaling={false} style={{ color: muted, fontSize: 9, textAlign: "center" }}>窄螢幕上下排列、平板左右並排 · 直接解析 formatter 產生的 ESC/POS bytes（ESC 3、GS !、ESC a、ESC E 字重） · Big5／GBK 依實際字節解碼</Text>
      </View>;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return <View style={{ width: "100%", maxWidth: "100%", borderWidth: 1, borderColor: "#E8B8AE", borderRadius: 8, padding: 10, backgroundColor: "#FFF5F2" }}>
        <Text style={{ color: "#A33A2F", fontSize: 10, fontWeight: "800" }}>目前字級設定無法產生預覽</Text>
        <Text style={{ color: "#7B514A", fontSize: 9, marginTop: 4 }}>{message}</Text>
      </View>;
    }
  }
  let tsplPayload = "";
  try {
    const labelJob = createPrinterSandboxJob(profile, merchantProfile, sourceLabel);
    const bytes = formatPrinterJobBytes(labelJob, PREVIEW_DATE);
    tsplPayload = decodeBig5(bytes);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return <View style={{ width: "100%", maxWidth: "100%", borderWidth: 1, borderColor: "#E8B8AE", borderRadius: 8, padding: 10, backgroundColor: "#FFF5F2" }}>
      <Text style={{ color: "#A33A2F", fontSize: 10, fontWeight: "800" }}>目前字級與貼紙高度無法排入所有區塊</Text>
      <Text style={{ color: "#7B514A", fontSize: 9, marginTop: 4 }}>{message}</Text>
    </View>;
  }
  const width = Math.max(1, profile.labelWidthMm ?? 35);
  const height = Math.max(1, profile.labelHeightMm ?? 25);
  const widthDots = width * 8;
  const heightDots = height * 8;
  const displayedWidth = availableWidth ? Math.min(widthDots, availableWidth) : widthDots;
  const displayScale = displayedWidth / widthDots;
  const safeMargin = 16;
  const texts = parseTspl(tsplPayload);
  const rules = parseTsplRules(tsplPayload);
  return <View onLayout={(event) => setAvailableWidth(event.nativeEvent.layout.width)} style={{ width: "100%", maxWidth: "100%", alignItems: "center", gap: 7, overflow: "hidden" }}>
    <View style={{ width: "100%", maxWidth: widthDots, aspectRatio: width / height, borderWidth: 1, borderColor: "#BDB6AC", borderRadius: 4, backgroundColor: "#FFF", overflow: "hidden", position: "relative", elevation: 1 }}>
      {rules.map((rule, index) => <View key={`rule-${index}-${rule.x}-${rule.y}`} pointerEvents="none" style={{ position: "absolute", left: rule.x * displayScale, top: rule.y * displayScale, width: rule.width * displayScale, height: Math.max(1, rule.height * displayScale), backgroundColor: ink }} />)}
      {texts.map((item, index) => {
        const horizontalPosition = (item.x / widthDots) * 100;
        const verticalPosition = (item.y / heightDots) * 100;
        const remainingWidth = Math.max(0, Math.min(100, ((widthDots - item.x) / widthDots) * 100));
        return <Text allowFontScaling={false} key={`${index}-${item.x}-${item.y}-${item.text}`} numberOfLines={1} ellipsizeMode="clip" style={{ position: "absolute", left: `${horizontalPosition}%`, top: `${verticalPosition}%`, maxWidth: `${remainingWidth}%`, color: ink, fontFamily: "monospace", fontWeight: item.bold || item.sx > 1 || item.sy > 1 ? "800" : "600", fontSize: 18 * item.sx * displayScale, lineHeight: 24 * item.sx * displayScale, includeFontPadding: false, transform: [{ scaleY: item.sy / item.sx }] }}>{item.text}</Text>;
      })}
      <View pointerEvents="none" style={{ position: "absolute", left: `${(safeMargin / widthDots) * 100}%`, top: `${(safeMargin / heightDots) * 100}%`, right: `${(safeMargin / widthDots) * 100}%`, bottom: `${(safeMargin / heightDots) * 100}%`, borderWidth: 1, borderStyle: "dashed", borderColor: safeRed }} />
    </View>
    <Text allowFontScaling={false} style={{ color: muted, fontSize: 9, textAlign: "center" }}>共用 formatter 視覺預覽 · {width} × {height} mm · 1 mm = 8 dots · 間距 {profile.labelGapMm ?? 2} mm · X {profile.labelXOffsetMm ?? 0} / Y {profile.labelYOffsetMm ?? 0} mm</Text>
    <Text allowFontScaling={false} style={{ color: safeRed, fontSize: 9 }}>紅色虛線為安全邊界；偏移或放大可能使內容接近邊界</Text>
  </View>;
}
