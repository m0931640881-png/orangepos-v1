import type { LanOrderServerHandle, LanOrderServerHandlers } from "./lan-order-server.types";

export function isLanOrderBackgroundTaskActive(): boolean {
  return false;
}

export async function startLanOrderBackgroundService(
  _handlers: LanOrderServerHandlers,
  _port = 8765,
): Promise<LanOrderServerHandle> {
  throw new Error("背景掃碼點餐前景服務只支援 Android 收銀平板；iOS 不會啟動區網伺服器。");
}
