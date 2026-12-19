import { useCallback, useRef, useState } from "react";
import {
  Modal,
  StyleSheet,
  TextInputProps,
  View,
} from "react-native";
import { AdaptiveText as Text, AdaptiveTextInput as TextInput } from "@/components/pos/AdaptiveTypography";
import { FeedbackPressable } from "@/components/pos/FeedbackPressable";

type InputMode = "integer" | "decimal" | "signed" | "phone";
type Props = Omit<TextInputProps, "value" | "onChangeText" | "showSoftInputOnFocus"> & {
  value?: string;
  onChangeText?: (value: string) => void;
  mode?: InputMode;
  keypadTitle?: string;
};

function getMode(keyboardType: TextInputProps["keyboardType"]): InputMode {
  if (keyboardType === "decimal-pad") return "decimal";
  if (keyboardType === "phone-pad") return "phone";
  if (keyboardType === "numbers-and-punctuation") return "signed";
  return "integer";
}

export function AppNumericInput({
  value = "",
  onChangeText = () => undefined,
  keyboardType,
  mode = getMode(keyboardType),
  keypadTitle,
  accessibilityLabel,
  placeholder,
  placeholderTextColor,
  maxLength,
  secureTextEntry = false,
  editable = true,
  autoFocus,
  selectTextOnFocus,
  onFocus,
  onBlur,
  onPressIn,
  onSubmitEditing,
  style,
  ...inputProps
}: Props) {
  const [visible, setVisible] = useState(false);
  const [draft, setDraft] = useState(value);
  const visibleRef = useRef(false);
  const replaceNextRef = useRef(false);

  const openKeyboard = useCallback(() => {
    if (!editable || visibleRef.current) return;
    visibleRef.current = true;
    replaceNextRef.current = Boolean(selectTextOnFocus);
    setDraft(value);
    setVisible(true);
  }, [editable, selectTextOnFocus, value]);

  const closeKeyboard = useCallback((submit: boolean) => {
    visibleRef.current = false;
    setVisible(false);
    if (submit) {
      onChangeText(draft);
      onBlur?.({} as never);
      onSubmitEditing?.({ nativeEvent: { text: draft, eventCount: 0, target: 0 } } as never);
    }
  }, [draft, onBlur, onChangeText, onSubmitEditing]);

  const updateDraft = useCallback((next: string) => {
    const limited = maxLength === undefined ? next : next.slice(0, maxLength);
    setDraft(limited);
    onChangeText(limited);
  }, [maxLength, onChangeText]);

  const pressKey = useCallback((key: string) => {
    let current = draft;
    if (replaceNextRef.current && key !== "⌫" && key !== "清除") current = "";
    replaceNextRef.current = false;

    if (key === "清除") {
      updateDraft("");
      return;
    }
    if (key === "⌫") {
      updateDraft(current.slice(0, -1));
      return;
    }
    if (key === "−") {
      updateDraft(current.startsWith("-") ? current.slice(1) : `-${current}`);
      return;
    }
    if (key === "+") {
      if (mode === "phone" && !current.includes("+")) updateDraft(`+${current.replace(/^\+/, "")}`);
      return;
    }
    if (key === ".") {
      if ((mode === "decimal" || mode === "signed") && !current.includes(".")) updateDraft(`${current || "0"}.`);
      return;
    }
    if (/^\d$/.test(key)) updateDraft(`${current}${key}`);
  }, [draft, mode, updateDraft]);

  const title = keypadTitle ?? accessibilityLabel ?? placeholder ?? "輸入數字";
  const rows = mode === "phone"
    ? [["1", "2", "3"], ["4", "5", "6"], ["7", "8", "9"], ["+", "0", "⌫"]]
    : [["1", "2", "3"], ["4", "5", "6"], ["7", "8", "9"], [mode === "decimal" ? "." : mode === "signed" ? "−" : "清除", "0", "⌫"]];

  return <>
    <TextInput
      {...inputProps}
      value={value}
      onChangeText={() => undefined}
      keyboardType={keyboardType ?? "number-pad"}
      showSoftInputOnFocus={false}
      editable={editable}
      autoFocus={autoFocus}
      secureTextEntry={secureTextEntry}
      maxLength={maxLength}
      placeholder={placeholder}
      placeholderTextColor={placeholderTextColor}
      accessibilityLabel={accessibilityLabel ?? title}
      style={style}
      onPressIn={(event) => { onPressIn?.(event); openKeyboard(); }}
      onFocus={(event) => { onFocus?.(event); openKeyboard(); }}
      onBlur={() => undefined}
    />
    <Modal visible={visible} transparent animationType="fade" onRequestClose={() => closeKeyboard(false)}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Text style={styles.heading} numberOfLines={1}>{title}</Text>
          <View style={styles.display}>
            <Text accessibilityLabel={secureTextEntry ? "已輸入數字，內容已遮罩" : draft || "尚未輸入"} style={styles.displayText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65}>
              {secureTextEntry ? "•".repeat(draft.length) || "　" : draft || "0"}
            </Text>
          </View>
          <View style={styles.keypad}>
            {rows.map((row, rowIndex) => <View key={`row-${rowIndex}`} style={styles.keyRow}>
              {row.map((key) => <FeedbackPressable
                key={key}
                accessibilityRole="button"
                accessibilityLabel={key === "⌫" ? "退格" : key === "清除" ? "清除數字" : key}
                disabled={key === "清除" && mode !== "integer"}
                onPress={() => pressKey(key)}
                style={[styles.key, (key === "清除" || key === "⌫") && styles.utilityKey, key === "清除" && mode !== "integer" && styles.emptyKey]}
              ><Text style={[styles.keyText, (key === "清除" || key === "⌫") && styles.utilityText]}>{key}</Text></FeedbackPressable>)}
            </View>)}
          </View>
          {mode === "phone" && <View style={styles.phoneExtras}><FeedbackPressable accessibilityRole="button" accessibilityLabel="清除電話號碼" onPress={() => pressKey("清除")} style={styles.clearButton}><Text style={styles.utilityText}>清除</Text></FeedbackPressable><FeedbackPressable accessibilityRole="button" onPress={() => pressKey("⌫")} style={styles.clearButton}><Text style={styles.utilityText}>退格</Text></FeedbackPressable></View>}
          <View style={styles.actions}>
            {mode !== "integer" && mode !== "phone" && <FeedbackPressable accessibilityRole="button" onPress={() => pressKey("清除")} style={styles.cancelButton}><Text style={styles.cancelText}>清除</Text></FeedbackPressable>}
            <FeedbackPressable accessibilityRole="button" onPress={() => closeKeyboard(false)} style={styles.cancelButton}><Text style={styles.cancelText}>返回</Text></FeedbackPressable>
            <FeedbackPressable accessibilityRole="button" onPress={() => closeKeyboard(true)} style={styles.doneButton}><Text style={styles.doneText}>確認</Text></FeedbackPressable>
          </View>
        </View>
      </View>
    </Modal>
  </>;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(25, 23, 21, 0.58)", alignItems: "center", justifyContent: "center", padding: 16 },
  card: { width: "100%", maxWidth: 460, maxHeight: "94%", borderRadius: 18, borderWidth: 1, borderColor: "#E5D8C8", backgroundColor: "#FFFDF9", padding: 16, gap: 10, elevation: 12 },
  heading: { color: "#292724", fontSize: 17, fontWeight: "900", textAlign: "center" },
  display: { minHeight: 58, borderWidth: 1, borderColor: "#E2DED7", borderRadius: 11, backgroundColor: "white", alignItems: "center", justifyContent: "center", paddingHorizontal: 12 },
  displayText: { color: "#292724", fontSize: 28, fontWeight: "900", letterSpacing: 3 },
  keypad: { gap: 7 },
  keyRow: { flexDirection: "row", gap: 7 },
  key: { flex: 1, minHeight: 56, borderWidth: 1, borderColor: "#E2DED7", borderRadius: 10, backgroundColor: "white", alignItems: "center", justifyContent: "center" },
  utilityKey: { backgroundColor: "#F3EADF" },
  emptyKey: { opacity: 0 },
  keyText: { color: "#292724", fontSize: 22, fontWeight: "900" },
  utilityText: { color: "#655C52", fontSize: 15, fontWeight: "900" },
  phoneExtras: { flexDirection: "row", gap: 8 },
  clearButton: { flex: 1, minHeight: 42, borderRadius: 9, backgroundColor: "#F3EADF", alignItems: "center", justifyContent: "center" },
  actions: { flexDirection: "row", gap: 8, paddingTop: 2 },
  cancelButton: { flex: 1, minHeight: 48, borderWidth: 1, borderColor: "#E2DED7", borderRadius: 10, backgroundColor: "#F4F2EF", alignItems: "center", justifyContent: "center" },
  cancelText: { color: "#51463D", fontSize: 14, fontWeight: "800" },
  doneButton: { flex: 1.3, minHeight: 48, borderRadius: 10, backgroundColor: "#F15A24", alignItems: "center", justifyContent: "center" },
  doneText: { color: "white", fontSize: 15, fontWeight: "900" },
});
