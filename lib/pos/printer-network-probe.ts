import type { PrinterDevice } from "./types";
import { validateNetworkPrinterAddress } from "./printer-catalog";

type TcpProbeSocket = {
  on: (event: "error", listener: (error: Error) => void) => unknown;
  destroy: () => void;
};

type TcpConnect = (
  options: { host: string; port: number; connectTimeout: number },
  onConnected: () => void,
) => TcpProbeSocket;

export function probePrinterTcpEndpoint(
  device: PrinterDevice,
  connect: TcpConnect,
  timeoutMs = 5000,
): Promise<string> {
  if (device.connection !== "network") return Promise.reject(new Error("請先選擇區域網路 IP 連線方式。"));
  const port = device.port ?? (device.protocol === "epos" ? 80 : 9100);
  const addressError = validateNetworkPrinterAddress(device.address, port);
  if (addressError) return Promise.reject(new Error(addressError));

  return new Promise((resolve, reject) => {
    let settled = false;
    let connectedBeforeSocketReady = false;
    let socket: TcpProbeSocket | null = null;
    const timer = setTimeout(() => {
      finish(new Error("連線逾時；請確認平板與印表機位於同一區網，且 IP／埠設定正確。"));
    }, timeoutMs);
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { socket?.destroy(); } catch { /* A cleanup error must not mask the connection result. */ }
      if (error) reject(error);
      else resolve(`TCP 埠 ${device.address}:${port} 可達；尚未驗證印表機協定或實際出紙。`);
    };

    try {
      socket = connect({ host: device.address, port, connectTimeout: timeoutMs }, () => {
        if (!socket) {
          connectedBeforeSocketReady = true;
          return;
        }
        finish();
      });
      socket.on("error", (error) => finish(new Error(`連線失敗：${error.message}。請確認 IP、埠及同一 Wi-Fi／區網。`)));
      if (connectedBeforeSocketReady) finish();
    } catch (error) {
      const message = error instanceof Error ? error.message : "無法建立 TCP 連線。";
      finish(new Error(`連線失敗：${message}。請確認 IP、埠及同一 Wi-Fi／區網。`));
    }
  });
}
