import type { PrinterConnection } from "./types";

export type PrinterHealthTone =
  | "healthy"
  | "disconnected"
  | "checking"
  | "unknown";

export type PrinterHealthResult = {
  success: boolean;
  elapsedMs: number;
  error?: string;
};

export type PrinterHealthPresentation = {
  tone: PrinterHealthTone;
  label: string;
  detail?: string;
  accessibilityLabel: string;
};

export function getPrinterHealthPresentation(
  connection: PrinterConnection,
  result?: PrinterHealthResult,
): PrinterHealthPresentation {
  if (connection !== "network") {
    return {
      tone: "unknown",
      label: "TCP 不適用（USB／藍牙）",
      accessibilityLabel: "TCP 連線檢查不適用於 USB 或藍牙印表機",
    };
  }

  if (!result) {
    return {
      tone: "unknown",
      label: "尚未檢查",
      accessibilityLabel: "尚未檢查 TCP 連線狀態",
    };
  }

  if (result.error === "檢查中") {
    return {
      tone: "checking",
      label: "檢查中",
      accessibilityLabel: "正在檢查 TCP 連線狀態",
    };
  }

  if (result.success) {
    return {
      tone: "healthy",
      label: "正常",
      detail: `TCP ${result.elapsedMs}ms`,
      accessibilityLabel: `TCP 連線正常，耗時 ${result.elapsedMs} 毫秒`,
    };
  }

  const error = result.error || "連線失敗";
  return {
    tone: "disconnected",
    label: "斷線",
    detail: error,
    accessibilityLabel: `TCP 連線斷線：${error}`,
  };
}
