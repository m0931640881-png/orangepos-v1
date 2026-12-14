import type { LanOrderServerHandle, LanOrderServerHandlers } from "./lan-order-server.types";

export function isLanOrderBackgroundTaskActive(): boolean {
  return false;
}

export async function startRemoteOrderBackgroundPolling(_run: () => Promise<void>): Promise<() => Promise<void>> {
  throw new Error("共享資料夾背景接單僅支援 Android 原生 POS 自訂建置。");
}

export async function startLanOrderBackgroundService(
  _handlers: LanOrderServerHandlers,
  _port = 8899,
): Promise<LanOrderServerHandle> {
  throw new Error("背景掃碼點餐前景服務只支援 Android 收銀平板；iOS 不會啟動區網伺服器。");
}
