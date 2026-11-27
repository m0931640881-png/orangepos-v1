import { afterEach, describe, expect, it, vi } from "vitest";
import { probePrinterTcpEndpoint } from "../lib/pos/printer-network-probe";
import { createDefaultPrinterSettings } from "../lib/pos/types";

function createNetworkPrinter(address = "192.168.1.50") {
  return {
    ...createDefaultPrinterSettings().devices[0],
    connection: "network" as const,
    protocol: "escpos" as const,
    address,
    port: 9100,
  };
}

function createSocket() {
  let errorListener: ((error: Error) => void) | undefined;
  const socket = {
    on: vi.fn((_event: "error", listener: (error: Error) => void) => { errorListener = listener; }),
    destroy: vi.fn(),
    emitError: (error: Error) => errorListener?.(error),
  };
  return socket;
}

afterEach(() => vi.useRealTimers());

describe("網路印表機 TCP 連線探測", () => {
  it("連線成功後只回報 TCP 可達並關閉 Socket", async () => {
    const socket = createSocket();
    const connect = vi.fn((_options, onConnected: () => void) => {
      queueMicrotask(onConnected);
      return socket;
    });

    await expect(probePrinterTcpEndpoint(createNetworkPrinter(), connect)).resolves.toContain("TCP 埠 192.168.1.50:9100 可達");
    expect(connect).toHaveBeenCalledWith({ host: "192.168.1.50", port: 9100, connectTimeout: 5000 }, expect.any(Function));
    expect(socket.destroy).toHaveBeenCalledTimes(1);
  });

  it("同步成功回呼也安全關閉 Socket，不會遇到未初始化 timer／socket", async () => {
    const socket = createSocket();
    const connect = vi.fn((_options, onConnected: () => void) => {
      onConnected();
      return socket;
    });

    await expect(probePrinterTcpEndpoint(createNetworkPrinter(), connect)).resolves.toContain("尚未驗證印表機協定");
    expect(socket.destroy).toHaveBeenCalledTimes(1);
  });

  it("拒絕錯誤 IP 或非網路介面且不建立 Socket", async () => {
    const connect = vi.fn();
    await expect(probePrinterTcpEndpoint(createNetworkPrinter("192.168.1.999"), connect)).rejects.toThrow("IPv4");
    await expect(probePrinterTcpEndpoint({ ...createNetworkPrinter(), connection: "bluetooth" }, connect)).rejects.toThrow("區域網路");
    expect(connect).not.toHaveBeenCalled();
  });

  it("Socket 連線錯誤時回報清楚訊息並釋放資源", async () => {
    const socket = createSocket();
    const connect = vi.fn(() => {
      queueMicrotask(() => socket.emitError(new Error("ECONNREFUSED")));
      return socket;
    });

    await expect(probePrinterTcpEndpoint(createNetworkPrinter(), connect)).rejects.toThrow("ECONNREFUSED");
    expect(socket.destroy).toHaveBeenCalledTimes(1);
  });

  it("逾時會拒絕結果、清除連線資源，不會永久卡住", async () => {
    vi.useFakeTimers();
    const socket = createSocket();
    const result = probePrinterTcpEndpoint(createNetworkPrinter(), () => socket, 25);
    const rejection = expect(result).rejects.toThrow("連線逾時");

    await vi.advanceTimersByTimeAsync(25);
    await rejection;
    expect(socket.destroy).toHaveBeenCalledTimes(1);
  });

  it("同步 socket 建立例外會轉成一般連線錯誤", async () => {
    await expect(probePrinterTcpEndpoint(createNetworkPrinter(), () => {
      throw new Error("native module unavailable");
    })).rejects.toThrow("native module unavailable");
  });
});
