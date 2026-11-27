import TcpSocket from "react-native-tcp-socket";
import type { PrinterDevice } from "./types";
import { probePrinterTcpEndpoint } from "./printer-network-probe";
import { createKeyedSingleFlight } from "./async-task-queue";

const CONNECT_TIMEOUT_MS = 5000;
const runNetworkProbe = createKeyedSingleFlight<string, string>();

/** Confirms only that the configured TCP port accepts a connection; it does not send a print job. */
export function testPrinterNetworkConnection(device: PrinterDevice): Promise<string> {
  const port = device.port ?? (device.protocol === "epos" ? 80 : 9100);
  const key = `${device.connection}|${device.protocol}|${device.address}|${port}`;
  return runNetworkProbe(key, () => probePrinterTcpEndpoint(
    device,
    (options, onConnected) => TcpSocket.createConnection(options, onConnected),
    CONNECT_TIMEOUT_MS,
  ));
}
