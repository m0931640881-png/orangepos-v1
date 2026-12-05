import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import { useRef, useState } from "react";
import { captureRef } from "react-native-view-shot";
import * as Sharing from "expo-sharing";
import { PixelRatio, Platform, Text, View, type ViewInstance } from "react-native";
import {
  getLabelImageCaptureSize,
  LABEL_IMAGE_MIME_TYPE,
} from "@/lib/pos/label-image";

type Props = { disabled?: boolean };

const C = {
  ink: "#171614",
  muted: "#77716A",
  orange: "#C94B1D",
  line: "#DAD5CE",
  paper: "#FFFFFF",
};

export function LabelPngTest({ disabled = false }: Props) {
  const cardRef = useRef<ViewInstance | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const pixelRatio = PixelRatio.get();
  const captureSize = getLabelImageCaptureSize(pixelRatio);

  const sharePngLabel = async () => {
    if (busy || disabled) return;
    if (Platform.OS !== "android") {
      setNotice("PNG 圖形列印目前只支援 Android。");
      return;
    }
    if (!cardRef.current) {
      setNotice("標籤卡片尚未完成繪製，請稍後重試。");
      return;
    }

    setBusy(true);
    setNotice("");
    try {
      if (!(await Sharing.isAvailableAsync())) {
        throw new Error("Android 分享功能目前不可用。");
      }
      const imageUri = await captureRef(cardRef.current, {
        format: "png",
        result: "tmpfile",
        width: captureSize.width,
        height: captureSize.height,
      });
      await Sharing.shareAsync(imageUri, {
        mimeType: LABEL_IMAGE_MIME_TYPE,
        dialogTitle: "選擇列印 PNG 標籤",
      });
      setNotice("PNG 已交由 Android 分享流程處理；請選擇列印應用程式並確認實際出紙。");
    } catch {
      setNotice("PNG 標籤未能交給 Android 分享流程，請重試。");
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ gap: 8, alignItems: "flex-start" }}>
      <Text style={{ color: C.ink, fontSize: 11, fontWeight: "900" }}>
        PNG 圖形模式測試 · 40 × 30 mm
      </Text>
      <View
        ref={cardRef}
        collapsable={false}
        style={{
          width: 220,
          maxWidth: "100%",
          aspectRatio: 4 / 3,
          paddingHorizontal: 13,
          paddingVertical: 10,
          justifyContent: "center",
          gap: 6,
          overflow: "hidden",
          borderWidth: 1,
          borderColor: C.line,
          borderRadius: 6,
          backgroundColor: C.paper,
        }}
      >
        <Text
          numberOfLines={2}
          style={{ color: C.ink, fontSize: 15, lineHeight: 19, fontWeight: "900" }}
        >
          手作豆漿
        </Text>
        <View style={{ height: 1, backgroundColor: C.line }} />
        <Text numberOfLines={1} style={{ color: C.orange, fontSize: 11, fontWeight: "800" }}>
          客製：少糖
        </Text>
        <Text numberOfLines={1} style={{ color: C.ink, fontSize: 11, fontWeight: "700" }}>
          加珍珠 × 2
        </Text>
      </View>
      <Text style={{ color: C.muted, fontSize: 9, lineHeight: 14 }}>
        卡片以 203 dpi 產生 320 × 240 px PNG。此路徑會開啟 Android 分享選單，請選擇列印應用程式；它與 TSPL 原始資料列印分開，紙張尺寸及濃度由列印應用程式或打印機設定決定。
      </Text>
      <FeedbackPressable
        accessibilityRole="button"
        disabled={disabled || busy}
        onPress={() => void sharePngLabel()}
        style={{
          minHeight: 38,
          borderRadius: 9,
          paddingHorizontal: 12,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "#FFF0E8",
          borderWidth: 1,
          borderColor: "#F4B297",
          opacity: disabled || busy ? 0.55 : 1,
        }}
      >
        <Text style={{ color: C.orange, fontSize: 10, fontWeight: "900" }}>
          {busy ? "正在產生 PNG…" : "分享 PNG 圖形測試"}
        </Text>
      </FeedbackPressable>
      {!!notice && (
        <Text accessibilityLiveRegion="polite" style={{ color: C.muted, fontSize: 9, lineHeight: 14 }}>
          {notice}
        </Text>
      )}
    </View>
  );
}
