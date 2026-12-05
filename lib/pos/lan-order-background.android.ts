import BackgroundService from "react-native-background-actions";
import { startLanOrderServer } from "./lan-order-server";
import type { LanOrderServerHandle, LanOrderServerHandlers } from "./lan-order-server.types";

const delay = (milliseconds: number) => new Promise<void>((resolve) => setTimeout(resolve, milliseconds));

/** Reports the JavaScript task flag only; it does not query native Android Service state. */
export function isLanOrderBackgroundTaskActive(): boolean {
  return BackgroundService.isRunning();
}

export async function startLanOrderBackgroundService(
  handlers: LanOrderServerHandlers,
  port = 8765,
): Promise<LanOrderServerHandle> {
  const server = await startLanOrderServer(handlers, port);
  try {
    await BackgroundService.start(async () => {
      while (BackgroundService.isRunning()) await delay(5000);
    }, {
      taskName: "OrangePOSLocalOrders",
      taskTitle: "橘點 POS 接單服務運作中",
      taskDesc: "同 Wi‑Fi 訂單接收中；開啟 POS 可查看及收銀",
      taskIcon: { name: "ic_launcher", type: "mipmap" },
      color: "#F15A24",
      foregroundServiceType: ["connectedDevice"],
    });
  } catch (error) {
    await server.close().catch(() => undefined);
    throw new Error(`無法啟動 Android 背景服務：${error instanceof Error ? error.message : "請確認通知權限及自訂建置"}`);
  }

  let closed = false;
  return {
    isListening: () => server.isListening(),
    close: async () => {
      if (closed) return;
      closed = true;
      let stopError: unknown;
      try {
        if (BackgroundService.isRunning()) await BackgroundService.stop();
      } catch (error) {
        stopError = error;
      }
      try {
        await server.close();
      } catch (error) {
        if (!stopError) stopError = error;
      }
      if (stopError) throw stopError;
    },
  };
}
