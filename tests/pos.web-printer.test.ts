import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getWebPrinterSupport,
  requestWebSerialPrinter,
  requestWebUsbPrinter,
  WEB_PRINTER_MAX_PAYLOAD_BYTES,
} from "../lib/pos/web-printer";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Web printer adapter", () => {
  it("reports support without assuming browser globals exist", () => {
    vi.stubGlobal("navigator", undefined);
    vi.stubGlobal("isSecureContext", undefined);

    expect(getWebPrinterSupport()).toMatchObject({
      secureContext: false,
      serialAvailable: false,
      usbAvailable: false,
    });
    expect(getWebPrinterSupport().limitations).toContain("HTTPS");
  });

  it("rejects insecure contexts with actionable HTTPS guidance before requesting permission", async () => {
    const requestPort = vi.fn();
    vi.stubGlobal("isSecureContext", false);
    vi.stubGlobal("navigator", { serial: { requestPort } });

    await expect(requestWebSerialPrinter()).rejects.toThrow("HTTPS");
    expect(requestPort).not.toHaveBeenCalled();
  });

  it("rejects when Web Serial or WebUSB APIs are unavailable", async () => {
    vi.stubGlobal("isSecureContext", true);
    vi.stubGlobal("navigator", {});

    await expect(requestWebSerialPrinter()).rejects.toThrow("未提供 Web Serial");
    await expect(requestWebUsbPrinter()).rejects.toThrow("未提供 WebUSB");
  });

  it("opens serial at 9600 baud and writes bytes while releasing the writer lock and closing idempotently", async () => {
    const releaseLock = vi.fn();
    const write = vi.fn(async () => undefined);
    const port = {
      open: vi.fn(async () => undefined),
      close: vi.fn(async () => undefined),
      writable: { getWriter: vi.fn(() => ({ write, releaseLock })) },
      getInfo: () => ({ usbVendorId: 0x1234, usbProductId: 0xabcd }),
    };
    const requestPort = vi.fn(async () => port);
    vi.stubGlobal("isSecureContext", true);
    vi.stubGlobal("navigator", { serial: { requestPort } });

    const session = await requestWebSerialPrinter();
    expect(session).toMatchObject({ kind: "serial", name: "Web Serial 印表機 (1234:abcd)" });
    expect(port.open).toHaveBeenCalledWith({ baudRate: 9600 });
    const bytes = new Uint8Array([0x1b, 0x40, 0x80]);
    await expect(session.send(bytes)).resolves.toBe(bytes.byteLength);
    expect(write).toHaveBeenCalledWith(bytes);
    expect(releaseLock).toHaveBeenCalledOnce();

    await session.close();
    await session.close();
    expect(port.close).toHaveBeenCalledOnce();
    await expect(session.send(bytes)).rejects.toThrow("已關閉");
  });

  it("requests USB Printer Class devices by default and claims a Bulk OUT endpoint", async () => {
    const endpoint = { endpointNumber: 2, direction: "out" as const, type: "bulk" as const };
    const device = {
      productName: "Receipt Printer",
      manufacturerName: "Example",
      configuration: {
        configurationValue: 1,
        interfaces: [{ interfaceNumber: 3, alternates: [{ alternateSetting: 0, endpoints: [endpoint] }] }],
      },
      open: vi.fn(async () => undefined),
      selectConfiguration: vi.fn(async () => undefined),
      claimInterface: vi.fn(async () => undefined),
      transferOut: vi.fn(async (_endpointNumber: number, data: Uint8Array) => ({ status: "ok", bytesWritten: data.byteLength })),
      releaseInterface: vi.fn(async () => undefined),
      close: vi.fn(async () => undefined),
    };
    const requestDevice = vi.fn(async () => device);
    vi.stubGlobal("isSecureContext", true);
    vi.stubGlobal("navigator", { usb: { requestDevice } });

    const session = await requestWebUsbPrinter();
    expect(requestDevice).toHaveBeenCalledWith({ filters: [{ classCode: 7 }] });
    expect(session).toMatchObject({ kind: "usb", name: "Example Receipt Printer" });
    expect(device.open).toHaveBeenCalledOnce();
    expect(device.selectConfiguration).not.toHaveBeenCalled();
    expect(device.claimInterface).toHaveBeenCalledWith(3);
    await expect(session.send(new Uint8Array([1, 2, 3]))).resolves.toBe(3);
    expect(device.transferOut).toHaveBeenCalledWith(2, expect.any(Uint8Array));

    await session.close();
    await session.close();
    expect(device.releaseInterface).toHaveBeenCalledWith(3);
    expect(device.releaseInterface).toHaveBeenCalledOnce();
    expect(device.close).toHaveBeenCalledOnce();
  });

  it("uses a four-digit VID filter and selects configuration 1 when needed", async () => {
    const device = {
      configuration: null,
      configurations: [{
        configurationValue: 1,
        interfaces: [{ interfaceNumber: 0, alternates: [{ alternateSetting: 0, endpoints: [
          { endpointNumber: 1, direction: "out" as const, type: "bulk" as const },
        ] }] }],
      }],
      open: vi.fn(async () => undefined),
      selectConfiguration: vi.fn(async () => undefined),
      claimInterface: vi.fn(async () => undefined),
      transferOut: vi.fn(async (_endpointNumber: number, data: Uint8Array) => ({ status: "ok", bytesWritten: data.byteLength })),
      releaseInterface: vi.fn(async () => undefined),
      close: vi.fn(async () => undefined),
    };
    const requestDevice = vi.fn(async () => device);
    vi.stubGlobal("isSecureContext", true);
    vi.stubGlobal("navigator", { usb: { requestDevice } });

    const session = await requestWebUsbPrinter("04b8");
    expect(requestDevice).toHaveBeenCalledWith({ filters: [{ vendorId: 0x04b8 }] });
    expect(device.selectConfiguration).toHaveBeenCalledWith(1);
    expect(device.claimInterface).toHaveBeenCalledWith(0);
    await session.close();

    await expect(requestWebUsbPrinter("4b8")).rejects.toThrow("4 位十六進位");
  });

  it("rejects a selected USB device without a Bulk OUT endpoint and closes it", async () => {
    const device = {
      configuration: {
        configurationValue: 1,
        interfaces: [{ interfaceNumber: 0, alternates: [{ alternateSetting: 0, endpoints: [
          { endpointNumber: 1, direction: "in" as const, type: "bulk" as const },
        ] }] }],
      },
      open: vi.fn(async () => undefined),
      selectConfiguration: vi.fn(async () => undefined),
      claimInterface: vi.fn(async () => undefined),
      transferOut: vi.fn(),
      releaseInterface: vi.fn(async () => undefined),
      close: vi.fn(async () => undefined),
    };
    vi.stubGlobal("isSecureContext", true);
    vi.stubGlobal("navigator", { usb: { requestDevice: vi.fn(async () => device) } });

    await expect(requestWebUsbPrinter()).rejects.toThrow("Bulk OUT");
    expect(device.close).toHaveBeenCalledOnce();
    expect(device.claimInterface).not.toHaveBeenCalled();
  });

  it("checks WebUSB transfer status and still allows the session to close", async () => {
    const device = {
      configuration: {
        configurationValue: 1,
        interfaces: [{ interfaceNumber: 0, alternates: [{ alternateSetting: 0, endpoints: [
          { endpointNumber: 5, direction: "out" as const, type: "bulk" as const },
        ] }] }],
      },
      open: vi.fn(async () => undefined),
      selectConfiguration: vi.fn(async () => undefined),
      claimInterface: vi.fn(async () => undefined),
      transferOut: vi.fn(async () => ({ status: "stall", bytesWritten: 0 })),
      releaseInterface: vi.fn(async () => undefined),
      close: vi.fn(async () => undefined),
    };
    vi.stubGlobal("isSecureContext", true);
    vi.stubGlobal("navigator", { usb: { requestDevice: vi.fn(async () => device) } });

    const session = await requestWebUsbPrinter();
    await expect(session.send(new Uint8Array([1]))).rejects.toThrow("stall");
    await session.close();
    expect(device.close).toHaveBeenCalledOnce();
  });

  it("sends the 4 MiB boundary in chunks and rejects empty or oversized payloads", async () => {
    const device = {
      configuration: {
        configurationValue: 1,
        interfaces: [{ interfaceNumber: 0, alternates: [{ alternateSetting: 0, endpoints: [
          { endpointNumber: 1, direction: "out" as const, type: "bulk" as const },
        ] }] }],
      },
      open: vi.fn(async () => undefined),
      selectConfiguration: vi.fn(async () => undefined),
      claimInterface: vi.fn(async () => undefined),
      transferOut: vi.fn(async (_endpointNumber: number, data: Uint8Array) => ({ status: "ok", bytesWritten: data.byteLength })),
      releaseInterface: vi.fn(async () => undefined),
      close: vi.fn(async () => undefined),
    };
    vi.stubGlobal("isSecureContext", true);
    vi.stubGlobal("navigator", { usb: { requestDevice: vi.fn(async () => device) } });

    const session = await requestWebUsbPrinter();
    const boundary = new Uint8Array(WEB_PRINTER_MAX_PAYLOAD_BYTES);
    await expect(session.send(boundary)).resolves.toBe(WEB_PRINTER_MAX_PAYLOAD_BYTES);
    expect(device.transferOut).toHaveBeenCalledTimes(64);
    expect(Math.max(...device.transferOut.mock.calls.map((call) => call[1].byteLength))).toBeLessThanOrEqual(64 * 1024);
    await expect(session.send(new Uint8Array())).rejects.toThrow("不可為空");
    await expect(session.send(new Uint8Array(WEB_PRINTER_MAX_PAYLOAD_BYTES + 1))).rejects.toThrow("4 MiB");
    expect(device.transferOut).toHaveBeenCalledTimes(64);
    await session.close();
  });
});
