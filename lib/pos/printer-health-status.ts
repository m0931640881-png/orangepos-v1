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
      accessibilityLabel: `尚未檢查${connection === "network" ? "網路設定" : connection === "usb" ? " USB 裝置" : " Bluetooth 配對"}；不會建立列印連線`,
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
        label: "已就緒",
        detail: "USB 列舉／權限資訊",
        accessibilityLabel: "USB 裝置已列舉且權限可用；未開啟列印連線",
      };
    }
    if (connection === "bluetooth-spp") {
      return {
        tone: "healthy",
        label: "已配對",
        detail: "不占用 SPP 連線",
        accessibilityLabel: "Android 藍牙已開啟且設備已配對；未建立 SPP 連線",
      };
    }
    return {
      tone: "healthy",
      label: "設定完成",
      detail: "送印時才連線",
      accessibilityLabel: "網路印表機 IP 與連接埠已設定；TCP 僅於送印時連線",
    };
  }

  const error = result.error || "設備資訊未就緒";
  const transport = connection === "network" ? "網路設定" : connection === "usb" ? "USB" : "Bluetooth 配對";
  return {
    tone: "disconnected",
    label: "未就緒",
    detail: error,
    accessibilityLabel:
      `${transport} 狀態檢查失敗：${error}`,
  };
}
