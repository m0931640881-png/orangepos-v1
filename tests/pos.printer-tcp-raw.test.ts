import { Buffer } from "buffer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sendPrinterTcpRawBytes } from "../lib/pos/printer-tcp-raw";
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

function createSocket(writeCallback?: (callback: (error?: Error | null) => void) => void) {
  let errorListener: ((error: Error) => void) | undefined;
  const socket = {
    on: vi.fn((_event: "error", listener: (error: Error) => void) => { errorListener = listener; }),
    write: vi.fn((_data: Buffer, _encoding: "binary", callback: (error?: Error | null) => void) => {
      writeCallback?.(callback);
    }),
    destroy: vi.fn(),
    emitError: (error: Error) => errorListener?.(error),
  };
  return socket;
}

afterEach(() => vi.useRealTimers());

describe("網路印表機 RAW 列印 TCP 傳輸", () => {
  it("連線與寫入回呼立即返回時仍安全傳送並關閉 Socket", async () => {
    const payload = Uint8Array.from([0x1b, 0x40, 0x41, 0x42]);
    const socket = createSocket((callback) => callback());
    const connect = vi.fn((_options, onConnected: () => void) => {
      onConnected();
      return socket;
    });

    await expect(sendPrinterTcpRawBytes(createNetworkPrinter(), payload, connect)).resolves.toBe(payload.byteLength);
    expect(socket.write).toHaveBeenCalledTimes(1);
    expect(socket.write.mock.calls[0]?.[0]).toEqual(Buffer.from(payload));
    expect(socket.destroy).toHaveBeenCalledTimes(1);
  });

  it("非同步寫入失敗會回報錯誤且釋放 Socket", async () => {
    const socket = createSocket((callback) => queueMicrotask(() => callback(new Error("broken pipe"))));
    const connect = (_options: unknown, onConnected: () => void) => {
      queueMicrotask(onConnected);
      return socket;
    };

    await expect(sendPrinterTcpRawBytes(createNetworkPrinter(), Uint8Array.from([1]), connect)).rejects.toThrow("broken pipe");
    expect(socket.destroy).toHaveBeenCalledTimes(1);
  });

  it("Socket 連線錯誤會關閉連線，不留下掛起工作", async () => {
    const socket = createSocket();
    const connect = () => {
      queueMicrotask(() => socket.emitError(new Error("ECONNREFUSED")));
      return socket;
    };

    await expect(sendPrinterTcpRawBytes(createNetworkPrinter(), Uint8Array.from([1]), connect)).rejects.toThrow("ECONNREFUSED");
    expect(socket.destroy).toHaveBeenCalledTimes(1);
  });

  it("逾時會關閉 Socket 並拒絕結果", async () => {
    vi.useFakeTimers();
    const socket = createSocket();
    const result = sendPrinterTcpRawBytes(createNetworkPrinter(), Uint8Array.from([1]), () => socket, 50);
    const rejection = expect(result).rejects.toThrow("傳輸逾時");

    await vi.advanceTimersByTimeAsync(50);
    await rejection;
    expect(socket.write).not.toHaveBeenCalled();
    expect(socket.destroy).toHaveBeenCalledTimes(1);
  });

  it("無效 IP 不會建立 TCP Socket", async () => {
    const connect = vi.fn();
    await expect(sendPrinterTcpRawBytes(createNetworkPrinter("192.168.1.999"), Uint8Array.from([1]), connect)).rejects.toThrow("IPv4");
    expect(connect).not.toHaveBeenCalled();
  });

  it("同步建立 Socket 失敗會轉成可處理的 Promise rejection", async () => {
    await expect(sendPrinterTcpRawBytes(createNetworkPrinter(), Uint8Array.from([1]), () => {
      throw new Error("socket unavailable");
    })).rejects.toThrow("socket unavailable");
  });
});
