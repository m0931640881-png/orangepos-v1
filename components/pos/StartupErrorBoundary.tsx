import React, { Component, type ErrorInfo, type ReactNode } from "react";
import { AdaptiveText as Text } from "@/components/pos/AdaptiveTypography";
import { ScrollView, StyleSheet, View } from "react-native";

type Props = { children: ReactNode };
type State = { error: Error | null; isFatal: boolean };
type ErrorHandler = (error: Error, isFatal?: boolean) => void;
type RuntimeErrorUtils = {
  getGlobalHandler?: () => ErrorHandler;
  setGlobalHandler?: (handler: ErrorHandler) => void;
};

/**
 * Catches render/lifecycle errors and surfaces otherwise-unhandled JS errors
 * on-device. A native process crash cannot be recovered by a JS boundary.
 */
export class StartupErrorBoundary extends Component<Props, State> {
  state: State = { error: null, isFatal: false };
  private restoreGlobalErrorHandler?: () => void;

  constructor(props: Props) {
    super(props);
    const errorUtils = (globalThis as typeof globalThis & { ErrorUtils?: RuntimeErrorUtils }).ErrorUtils;
    if (typeof errorUtils?.setGlobalHandler === "function") {
      const previousHandler = errorUtils.getGlobalHandler?.();
      const installedHandler: ErrorHandler = (error, isFatal = false) => {
        const visibleError = error instanceof Error ? error : new Error(String(error));
        this.setState({ error: visibleError, isFatal });
        console.error("[OrangePOS] Unhandled JavaScript error", visibleError);

        // Preserve ordinary non-fatal reporting. Do not delegate a fatal JS
        // error to RN's default handler, which would close the app before the
        // diagnostic screen can be read. The UI may still be in a bad state.
        if (!isFatal) previousHandler?.(error, false);
      };
      errorUtils.setGlobalHandler(installedHandler);
      this.restoreGlobalErrorHandler = () => {
        if (typeof errorUtils.setGlobalHandler === "function") {
          errorUtils.setGlobalHandler(previousHandler ?? ((error) => console.error(error)));
        }
      };
    }
  }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error, isFatal: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("[OrangePOS] React render error", error, info.componentStack);
  }

  componentWillUnmount(): void {
    this.restoreGlobalErrorHandler?.();
  }

  render(): ReactNode {
    const { error, isFatal } = this.state;
    if (!error) return this.props.children;

    return (
      <View style={styles.screen}>
        <Text style={styles.title}>OrangePOS 發生 JavaScript 啟動錯誤</Text>
        <Text style={styles.notice}>
          {isFatal
            ? "錯誤已攔截；畫面可能無法繼續操作。請將下方錯誤內容提供給維護人員。"
            : "發生未處理的 JavaScript 錯誤。請將下方內容提供給維護人員。"}
        </Text>
        <ScrollView style={styles.details} contentContainerStyle={styles.detailsContent}>
          <Text selectable style={styles.errorText}>
            {error.stack || `${error.name}: ${error.message}`}
          </Text>
        </ScrollView>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#FFF7F7", padding: 20, paddingTop: 36 },
  title: { color: "#B00020", fontSize: 20, fontWeight: "900", marginBottom: 10 },
  notice: { color: "#7F1D1D", fontSize: 14, lineHeight: 21, marginBottom: 12 },
  details: { flex: 1, borderWidth: 1, borderColor: "#E6A5A5", borderRadius: 8, backgroundColor: "#FFFFFF" },
  detailsContent: { padding: 12 },
  errorText: { color: "#B00020", fontFamily: "monospace", fontSize: 12, lineHeight: 18 },
});
