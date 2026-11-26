import type { LanOrderServerHandle, LanOrderServerHandlers } from "./lan-order-server.types";

export const isLanOrderServerSupported = false;

export async function getLanIPv4(): Promise<string> {
  throw new Error("同 Wi‑Fi 掃碼點餐本機伺服器只支援 Android 收銀平板；iOS 不會查詢外部 IP 或啟動服務。");
}

export async function startLanOrderServer(_handlers: LanOrderServerHandlers, _port?: number): Promise<LanOrderServerHandle> {
  throw new Error("此 iOS 平台不支援本機掃碼點餐伺服器。請在包含原生 TCP 模組的 Android 自訂建置中使用。");
}
