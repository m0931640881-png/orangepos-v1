import type { LanOrderServerHandle, LanOrderServerHandlers } from "./lan-order-server.types";

export const isLanOrderServerSupported = false;

export async function getLanIPv4(): Promise<string> {
  throw new Error("同 Wi‑Fi 掃碼點餐伺服器只支援 Android 原生 POS；Web 預覽不會啟動區網服務或查詢外部 IP。");
}

export async function startLanOrderServer(_handlers: LanOrderServerHandlers, _port?: number): Promise<LanOrderServerHandle> {
  throw new Error("此平台不支援本機掃碼點餐伺服器。請在包含原生 TCP 模組的 Android 自訂建置中使用。");
}
