import { Buffer } from "buffer";
import type { PrinterDevice } from "./types";
import { validateNetworkPrinterAddress } from "./printer-catalog";

type TcpRawSocket = {
  on: (event: "error", listener: (error: Error) => void) => unknown;
  write: (data: Buffer, encoding: "binary", callback: (error?: Error | null) => void) => unknown;
  destroy: () => void;
};

type TcpConnect = (
  options: { host: string; port: number; connectTimeout: number },
  onConnected: () => void,
) => TcpRawSocket;

export function sendPrinterTcpRawBytes(
  device: PrinterDevice,
  bytes: Uint8Array,
  connect: TcpConnect,
  timeoutMs = 10000,
): Promise<number> {
  const port = device.port ?? 9100;
  const addressError = validateNetworkPrinterAddress(device.address, port);
  if (addressError) return Promise.reject(new Error(addressError));

  return new Promise((resolve, reject) => {
    let settled = false;
    let connectedBeforeSocketReady = false;
    let socket: TcpRawSocket | null = null;
    const timer = setTimeout(() => {
      finish(new Error("TCP Raw 傳輸逾時；資料是否由印表機處理或出紙仍未確認。"));
    }, timeoutMs);
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { socket?.destroy(); } catch { /* Preserve the transport result when cleanup fails. */ }
      if (error) reject(error);
      else resolve(bytes.byteLength);
    };
    const writePayload = () => {
      if (settled || !socket) return;
      try {
        socket.write(Buffer.from(bytes), "binary", (error) => {
          if (error) finish(new Error(`TCP raw 寫入失敗：${error.message}`));
          else finish();
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : "無法寫入 TCP Socket。";
        finish(new Error(`TCP raw 寫入失敗：${message}`));
      }
    };

    try {
      socket = connect({ host: device.address, port, connectTimeout: timeoutMs }, () => {
        if (!socket) {
          connectedBeforeSocketReady = true;
          return;
        }
        writePayload();
      });
      socket.on("error", (error) => finish(new Error(`TCP Raw 連線／傳輸失敗：${error.message}`)));
      if (connectedBeforeSocketReady) writePayload();
    } catch (error) {
      const message = error instanceof Error ? error.message : "無法建立 TCP 連線。";
      finish(new Error(`TCP Raw 連線／傳輸失敗：${message}`));
    }
  });
}
