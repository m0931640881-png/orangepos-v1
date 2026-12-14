import BackgroundService from "react-native-background-actions";
import { startLanOrderServer } from "./lan-order-server";
import { LAN_ORDER_PORT, type LanOrderServerHandle, type LanOrderServerHandlers } from "./lan-order-server.types";

const BACKGROUND_INTERVAL_MS = 2000;
const delay = (milliseconds: number) => new Promise<void>((resolve) => setTimeout(resolve, milliseconds));
const runners = new Map<string, () => Promise<void>>();
let starting: Promise<void> | null = null;

async function ensureServiceStarted(): Promise<void> {
  if (BackgroundService.isRunning()) return;
  if (starting) return starting;
  starting = BackgroundService.start(async () => {
    while (BackgroundService.isRunning()) {
      const cycleStarted = Date.now();
      const activeRunners = [...runners.values()];
      await Promise.all(activeRunners.map(async (run) => {
        try { await run(); }
        catch (error) { console.warn("OrangePOS 背景同步工作發生錯誤，下一輪會重試：", error); }
      }));
      const remaining = BACKGROUND_INTERVAL_MS - (Date.now() - cycleStarted);
      if (remaining > 0) await delay(remaining);
    }
  }, {
    taskName: "OrangePOSBackgroundSync",
    taskTitle: "橘點 POS 背景資料服務運作中",
    taskDesc: "本機接單與已啟用的共享資料夾訂單同步服務",
    taskIcon: { name: "ic_launcher", type: "mipmap" },
    color: "#F15A24",
    foregroundServiceType: ["connectedDevice", "dataSync"],
  }).then(() => undefined).finally(() => { starting = null; });
  return starting;
}

async function registerBackgroundRunner(key: string, run: () => Promise<void>): Promise<() => Promise<void>> {
  runners.set(key, run);
  try {
    await ensureServiceStarted();
  } catch (error) {
    if (runners.get(key) === run) runners.delete(key);
    throw error;
  }
  let released = false;
  return async () => {
    if (released) return;
    released = true;
    if (runners.get(key) === run) runners.delete(key);
    if (!runners.size && BackgroundService.isRunning()) await BackgroundService.stop();
  };
}

/** True only when the LAN ordering server has registered its own keep-alive runner. */
export function isLanOrderBackgroundTaskActive(): boolean {
  return BackgroundService.isRunning() && runners.has("lan-order-server");
}

/** Register the SAF incoming-order scanner in the shared Android foreground task. */
export function startRemoteOrderBackgroundPolling(run: () => Promise<void>): Promise<() => Promise<void>> {
  return registerBackgroundRunner("remote-shared-folder-orders", run);
}

export async function startLanOrderBackgroundService(
  handlers: LanOrderServerHandlers,
  port = LAN_ORDER_PORT,
): Promise<LanOrderServerHandle> {
  const server = await startLanOrderServer(handlers, port);
  let releaseRunner: (() => Promise<void>) | null = null;
  try {
    releaseRunner = await registerBackgroundRunner("lan-order-server", async () => undefined);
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
      try { await releaseRunner?.(); }
      catch (error) { stopError = error; }
      try { await server.close(); }
      catch (error) { if (!stopError) stopError = error; }
      if (stopError) throw stopError;
    },
  };
}
