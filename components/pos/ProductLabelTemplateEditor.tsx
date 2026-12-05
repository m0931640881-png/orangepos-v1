import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import type { ReactNode } from "react";
import { Text, View } from "react-native";
import {
  getProductLabelTemplateFitError,
  type LabelSize,
} from "@/lib/pos/printer-commands";
import type { ProductLabelTemplate } from "@/lib/pos/types";

type Props = {
  value: ProductLabelTemplate;
  size: LabelSize;
  onChange: (value: ProductLabelTemplate) => void;
};

const C = {
  ink: "#292724",
  muted: "#8A8580",
  line: "#E2DED7",
  orange: "#F15A24",
  orangeDark: "#CE4B1D",
  pale: "#FFF0E8",
  paper: "#FFFEFC",
  warning: "#FFF6F2",
};

const FONT_SIZES: {
  value: ProductLabelTemplate["fontSize"];
  label: string;
  preview: number;
}[] = [
  { value: "small", label: "小字", preview: 10 },
  { value: "medium", label: "中字", preview: 13 },
  { value: "large", label: "大字", preview: 16 },
];
const ALIGNMENTS: {
  value: ProductLabelTemplate["alignment"];
  label: string;
}[] = [
  { value: "left", label: "靠左" },
  { value: "center", label: "置中" },
  { value: "right", label: "靠右" },
];
const BAR_PATTERN = [
  1, 0, 1, 1, 0, 1, 0, 0, 1, 1, 1, 0, 1, 0, 1, 0, 1, 1, 0, 0, 1, 0, 1, 1, 1, 0,
  0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 1, 0,
];

function Choice({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <FeedbackPressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={{
        minHeight: 34,
        borderWidth: 1,
        borderColor: selected ? "#F4B297" : C.line,
        backgroundColor: selected ? C.pale : "white",
        borderRadius: 9,
        paddingHorizontal: 11,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Text
        style={{
          color: selected ? C.orangeDark : C.ink,
          fontSize: 10,
          fontWeight: "800",
        }}
      >
        {label}
      </Text>
    </FeedbackPressable>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ color: C.ink, fontSize: 10, fontWeight: "900" }}>
        {title}
      </Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        {children}
      </View>
    </View>
  );
}

export function ProductLabelTemplateEditor({ value, size, onChange }: Props) {
  const alignment = value.alignment;
  const fontSize =
    FONT_SIZES.find((item) => item.value === value.fontSize)?.preview ?? 10;
  const aspectRatio = size === "35x25" ? 35 / 25 : 40 / 30;
  const fitError = getProductLabelTemplateFitError(size, value, {
    name: "橘點 POS 測試商品",
    choices: ["少糖", "加珍珠 × 2"],
    price: 100,
    barcode: "TEST-001",
  });
  const patch = (next: Partial<ProductLabelTemplate>) =>
    onChange({ ...value, ...next });

  return (
    <View style={{ gap: 10 }}>
      <View style={{ gap: 5, alignItems: "center" }}>
        <Text style={{ color: C.muted, fontSize: 9, fontWeight: "700" }}>
          {size.replace("x", " × ")} mm · 比例示意
        </Text>
        <View
          style={{
            width: 220,
            maxWidth: "100%",
            aspectRatio,
            borderRadius: 7,
            borderWidth: 1,
            borderColor: "#D7D0C7",
            backgroundColor: C.paper,
            paddingHorizontal: 12,
            paddingVertical: 9,
            gap: 4,
            justifyContent: "center",
            overflow: "hidden",
            shadowColor: "#463C33",
            shadowOpacity: 0.08,
            shadowRadius: 5,
            shadowOffset: { width: 0, height: 2 },
            elevation: 1,
          }}
        >
          {value.showProductName ? (
            <Text
              numberOfLines={2}
              style={{
                color: C.ink,
                fontSize,
                fontWeight: "800",
                textAlign: alignment,
              }}
            >
              橘點 POS 測試商品
            </Text>
          ) : null}
          <Text
            numberOfLines={1}
            style={{ color: C.muted, fontSize: Math.max(7, fontSize - 4), textAlign: alignment }}
          >
            客製：少糖、加珍珠 × 2
          </Text>
          {value.showPrice ? (
            <Text
              numberOfLines={1}
              style={{
                color: C.orangeDark,
                fontSize,
                fontWeight: "900",
                textAlign: alignment,
              }}
            >
              NT$ 100
            </Text>
          ) : null}
          {value.showBarcode ? (
            <View
              style={{
                alignItems:
                  alignment === "left"
                    ? "flex-start"
                    : alignment === "right"
                      ? "flex-end"
                      : "center",
                gap: 2,
              }}
            >
              <View style={{ flexDirection: "row", height: 24, gap: 1 }}>
                {BAR_PATTERN.map((bar, index) => (
                  <View
                    key={`${index}-${bar}`}
                    style={{
                      width: bar ? (index % 4 === 0 ? 3 : 2) : 1,
                      height: "100%",
                      backgroundColor: bar ? "#252320" : "transparent",
                    }}
                  />
                ))}
              </View>
              <Text style={{ color: C.ink, fontSize: 8, letterSpacing: 1 }}>
                TEST-001
              </Text>
            </View>
          ) : null}
          {!value.showProductName && !value.showPrice && !value.showBarcode ? (
            <Text
              style={{
                color: C.muted,
                fontSize: 10,
                textAlign: "center",
              }}
            >
              尚未選擇欄位
            </Text>
          ) : null}
        </View>
        <Text style={{ color: C.muted, fontSize: 9 }}>
          示意預覽，不代表實際字型、定位或出紙結果
        </Text>
      </View>

      {fitError ? (
        <View
          style={{
            borderRadius: 9,
            borderWidth: 1,
            borderColor: "#F0C7B9",
            backgroundColor: C.warning,
            padding: 9,
          }}
        >
          <Text style={{ color: C.orangeDark, fontSize: 10, lineHeight: 15 }}>
            {fitError}
          </Text>
        </View>
      ) : null}

      <Group title="標籤顯示欄位">
        <Choice
          label="商品名稱"
          selected={value.showProductName}
          onPress={() => patch({ showProductName: !value.showProductName })}
        />
        <Choice
          label="價格"
          selected={value.showPrice}
          onPress={() => patch({ showPrice: !value.showPrice })}
        />
        <Choice
          label="條碼"
          selected={value.showBarcode}
          onPress={() => patch({ showBarcode: !value.showBarcode })}
        />
      </Group>

      <Group title="文字字級">
        {FONT_SIZES.map((item) => (
          <Choice
            key={item.value}
            label={item.label}
            selected={value.fontSize === item.value}
            onPress={() => patch({ fontSize: item.value })}
          />
        ))}
      </Group>

      <Group title="文字及條碼對齊">
        {ALIGNMENTS.map((item) => (
          <Choice
            key={item.value}
            label={item.label}
            selected={value.alignment === item.value}
            onPress={() => patch({ alignment: item.value })}
          />
        ))}
      </Group>
    </View>
  );
}
