import TcpSocket from "react-native-tcp-socket";
import type { PrinterDevice } from "./types";
import { validateNetworkPrinterAddress } from "./printer-catalog";

const CONNECT_TIMEOUT_MS = 5000;

/** Confirms only that the configured TCP port accepts a connection; it does not send a print job. */
export function testPrinterNetworkConnection(device: PrinterDevice): Promise<string> {
  if (device.connection !== "network") return Promise.reject(new Error("請先選擇區域網路 IP 連線方式。"));
  const port = device.port ?? (device.protocol === "epos" ? 80 : 9100);
  const addressError = validateNetworkPrinterAddress(device.address, port);
  if (addressError) return Promise.reject(new Error(addressError));

  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      if (error) reject(error);
      else resolve(`TCP 埠 ${device.address}:${port} 可達；尚未驗證印表機協定或實際出紙。`);
    };
    const socket = TcpSocket.createConnection({ host: device.address, port, connectTimeout: CONNECT_TIMEOUT_MS }, () => finish());
    const timer = setTimeout(() => finish(new Error("連線逾時；請確認平板與印表機位於同一區網，且 IP／埠設定正確。")), CONNECT_TIMEOUT_MS);
    socket.on("error", (error: Error) => finish(new Error(`連線失敗：${error.message}。請確認 IP、埠及同一 Wi-Fi／區網。`)));
  });
}
