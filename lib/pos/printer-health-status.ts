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
  if (!result) {
    return {
      tone: "unknown",
      label: "尚未檢查",
      accessibilityLabel: `尚未檢查${connection === "network" ? " TCP" : connection === "usb" ? " USB" : " Bluetooth SPP"} 連線狀態`,
    };
  }

  if (result.error === "檢查中") {
    return {
      tone: "checking",
      label: "檢查中",
      accessibilityLabel: `正在檢查${connection === "network" ? " TCP" : connection === "usb" ? " USB" : " Bluetooth SPP"} 連線狀態`,
    };
  }

  if (result.success) {
    if (connection === "usb") {
      return {
        tone: "healthy",
        label: "正常",
        detail: "USB 已授權／輸出端點可用",
        accessibilityLabel: "USB 設備已連接且已授權，輸出端點可用",
      };
    }
    if (connection === "bluetooth-spp") {
      return {
        tone: "healthy",
        label: "正常",
        detail: `SPP ${result.elapsedMs}ms`,
        accessibilityLabel: `Bluetooth SPP 連線正常，耗時 ${result.elapsedMs} 毫秒`,
      };
    }
    return {
      tone: "healthy",
      label: "正常",
      detail: `TCP ${result.elapsedMs}ms`,
      accessibilityLabel: `TCP 連線正常，耗時 ${result.elapsedMs} 毫秒`,
    };
  }

  const error = result.error || "連線失敗";
  const transport = connection === "network" ? "TCP" : connection === "usb" ? "USB" : "Bluetooth SPP";
  return {
    tone: "disconnected",
    label: "斷線",
    detail: error,
    accessibilityLabel:
      connection === "network"
        ? `TCP 連線斷線：${error}`
        : `${transport} 連線檢查失敗：${error}`,
  };
}
