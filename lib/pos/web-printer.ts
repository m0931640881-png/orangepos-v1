export const WEB_PRINTER_MAX_PAYLOAD_BYTES = 4 * 1024 * 1024;
const USB_TRANSFER_CHUNK_BYTES = 64 * 1024;

interface SerialWriterLike {
  write(data: Uint8Array): Promise<void>;
  releaseLock(): void;
}

interface SerialWritableLike {
  getWriter(): SerialWriterLike;
}

interface SerialPortLike {
  readonly writable?: SerialWritableLike | null;
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  getInfo?(): { usbVendorId?: number; usbProductId?: number };
}

interface SerialApiLike {
  requestPort(options?: unknown): Promise<SerialPortLike>;
}

interface UsbEndpointLike {
  endpointNumber: number;
  direction: "in" | "out";
  type: "bulk" | "interrupt" | "isochronous";
}

interface UsbAlternateLike {
  alternateSetting: number;
  endpoints: UsbEndpointLike[];
}

interface UsbInterfaceLike {
  interfaceNumber: number;
  alternates: UsbAlternateLike[];
}

interface UsbConfigurationLike {
  configurationValue: number;
  interfaces: UsbInterfaceLike[];
}

interface UsbTransferOutResultLike {
  status: string;
  bytesWritten: number;
}

interface UsbDeviceLike {
  readonly productName?: string;
  readonly manufacturerName?: string;
  readonly configuration?: UsbConfigurationLike | null;
  readonly configurations?: UsbConfigurationLike[];
  open(): Promise<void>;
  selectConfiguration(configurationValue: number): Promise<void>;
  claimInterface(interfaceNumber: number): Promise<void>;
  selectAlternateInterface?(interfaceNumber: number, alternateSetting: number): Promise<void>;
  transferOut(endpointNumber: number, data: Uint8Array): Promise<UsbTransferOutResultLike>;
  releaseInterface(interfaceNumber: number): Promise<void>;
  close(): Promise<void>;
}

interface UsbApiLike {
  requestDevice(options: { filters: Array<{ classCode?: number; vendorId?: number }> }): Promise<UsbDeviceLike>;
}

interface WebNavigatorLike {
  serial?: SerialApiLike;
  usb?: UsbApiLike;
}

interface WebGlobalLike {
  isSecureContext?: boolean;
  navigator?: WebNavigatorLike;
}

export interface WebPrinterSupport {
  secureContext: boolean;
  serialAvailable: boolean;
  usbAvailable: boolean;
  limitations: string;
}

export interface WebPrinterSession {
  kind: "serial" | "usb";
  name: string;
  send(bytes: Uint8Array): Promise<number>;
  close(): Promise<void>;
}

function webGlobal(): WebGlobalLike {
  return globalThis as typeof globalThis & WebGlobalLike;
}

function isSecureContext(): boolean {
  return webGlobal().isSecureContext === true;
}

function requireSecureContext(): void {
  if (!isSecureContext()) {
    throw new Error("Web 列印需要安全環境：請以 HTTPS 開啟 POS（localhost 僅供本機開發），並確認瀏覽器允許此頁面使用裝置。");
  }
}

function requireSerialApi(): SerialApiLike {
  const serial = webGlobal().navigator?.serial;
  if (!serial || typeof serial.requestPort !== "function") {
    throw new Error("此瀏覽器未提供 Web Serial。請使用支援的桌面 Chrome，或在 Android Chrome 138+ 確認印表機支援 SPP；瀏覽器及裝置相容性不保證。");
  }
  return serial;
}

function requireUsbApi(): UsbApiLike {
  const usb = webGlobal().navigator?.usb;
  if (!usb || typeof usb.requestDevice !== "function") {
    throw new Error("此瀏覽器未提供 WebUSB。請使用支援 WebUSB 的 Chrome HTTPS 頁面，並確認裝置介面可由瀏覽器存取；瀏覽器、USB 介面與印表機相容性不保證。");
  }
  return usb;
}

function validatePayload(bytes: Uint8Array): void {
  if (!(bytes instanceof Uint8Array)) {
    throw new TypeError("列印資料必須是 Uint8Array。");
  }
  if (bytes.byteLength === 0) {
    throw new Error("列印資料不可為空。");
  }
  if (bytes.byteLength > WEB_PRINTER_MAX_PAYLOAD_BYTES) {
    throw new Error("單次列印資料不可超過 4 MiB，請分批送出。");
  }
}

function serialName(port: SerialPortLike): string {
  const info = port.getInfo?.();
  if (info?.usbVendorId !== undefined && info.usbProductId !== undefined) {
    return `Web Serial 印表機 (${info.usbVendorId.toString(16).padStart(4, "0")}:${info.usbProductId.toString(16).padStart(4, "0")})`;
  }
  return "Web Serial 印表機";
}

/**
 * 回報目前執行環境的 Web 列印能力。這只檢查 API 是否存在，不代表裝置或印表機相容。
 */
export function getWebPrinterSupport(): WebPrinterSupport {
  const runtime = webGlobal();
  return {
    secureContext: runtime.isSecureContext === true,
    serialAvailable: typeof runtime.navigator?.serial?.requestPort === "function",
    usbAvailable: typeof runtime.navigator?.usb?.requestDevice === "function",
    limitations:
      "Web 列印需 HTTPS、安全環境與使用者手勢授權。Android Chrome 的 Web Serial SPP 僅在 Chrome 138+ 等受支援環境適用；WebUSB 受裝置介面／瀏覽器封鎖規則限制。裝置與 ESC/POS 相容性不保證；傳輸成功僅代表資料已交給傳輸 API，不代表實際出紙。",
  };
}

/** 必須由明確的 UI 使用者手勢直接呼叫，才能顯示瀏覽器的裝置授權對話框。 */
export async function requestWebSerialPrinter(): Promise<WebPrinterSession> {
  requireSecureContext();
  const serial = requireSerialApi();
  // requestPort 在任何 await 前呼叫，以保留使用者手勢授權狀態。
  const port = await serial.requestPort();
  try {
    await port.open({ baudRate: 9600 });
  } catch (error) {
    try {
      await port.close();
    } catch {
      // 開啟失敗後盡力清理；保留原始錯誤。
    }
    throw error;
  }

  let closed = false;
  return {
    kind: "serial",
    name: serialName(port),
    async send(bytes: Uint8Array): Promise<number> {
      validatePayload(bytes);
      if (closed) throw new Error("Web Serial 連線已關閉。");
      const writable = port.writable;
      if (!writable) throw new Error("Web Serial 印表機目前沒有可寫入的資料通道。");
      const writer = writable.getWriter();
      try {
        await writer.write(bytes);
        return bytes.byteLength;
      } finally {
        writer.releaseLock();
      }
    },
    async close(): Promise<void> {
      if (closed) return;
      closed = true;
      await port.close();
    },
  };
}

function findBulkOutEndpoint(device: UsbDeviceLike): {
  interfaceNumber: number;
  alternateSetting: number;
  endpointNumber: number;
} {
  const configuration = device.configuration;
  const configurations = configuration
    ? [configuration]
    : device.configurations ?? [];
  for (const candidate of configurations) {
    for (const usbInterface of candidate.interfaces) {
      for (const alternate of usbInterface.alternates) {
        const endpoint = alternate.endpoints.find((item) => item.direction === "out" && item.type === "bulk");
        if (endpoint) {
          return {
            interfaceNumber: usbInterface.interfaceNumber,
            alternateSetting: alternate.alternateSetting,
            endpointNumber: endpoint.endpointNumber,
          };
        }
      }
    }
  }
  throw new Error("所選 USB 裝置沒有可用的 Bulk OUT 印表機端點；請確認裝置介面／驅動程式與 WebUSB 權限設定。");
}

/** 必須由明確的 UI 使用者手勢直接呼叫，才能顯示瀏覽器的裝置授權對話框。 */
export async function requestWebUsbPrinter(vendorIdHex?: string): Promise<WebPrinterSession> {
  requireSecureContext();
  const usb = requireUsbApi();

  let filters: Array<{ classCode?: number; vendorId?: number }>;
  if (vendorIdHex === undefined) {
    filters = [{ classCode: 7 }];
  } else {
    if (!/^[0-9a-fA-F]{4}$/.test(vendorIdHex)) {
      throw new Error("USB 廠商識別碼必須是 4 位十六進位數字（例如 04b8）。");
    }
    filters = [{ vendorId: Number.parseInt(vendorIdHex, 16) }];
  }

  // requestDevice 在任何 await 前呼叫，以保留使用者手勢授權狀態。
  const device = await usb.requestDevice({ filters });
  let opened = false;
  let claimedInterface: number | undefined;
  try {
    await device.open();
    opened = true;
    if (!device.configuration || device.configuration.configurationValue !== 1) {
      await device.selectConfiguration(1);
    }
    const endpoint = findBulkOutEndpoint(device);
    await device.claimInterface(endpoint.interfaceNumber);
    claimedInterface = endpoint.interfaceNumber;
    if (endpoint.alternateSetting !== 0 && device.selectAlternateInterface) {
      await device.selectAlternateInterface(endpoint.interfaceNumber, endpoint.alternateSetting);
    }

    let closed = false;
    return {
      kind: "usb",
      name: device.productName
        ? `${device.manufacturerName ? `${device.manufacturerName} ` : ""}${device.productName}`
        : "WebUSB 印表機",
      async send(bytes: Uint8Array): Promise<number> {
        validatePayload(bytes);
        if (closed) throw new Error("WebUSB 連線已關閉。");
        let bytesWritten = 0;
        for (let offset = 0; offset < bytes.byteLength; offset += USB_TRANSFER_CHUNK_BYTES) {
          const chunk = bytes.subarray(offset, Math.min(offset + USB_TRANSFER_CHUNK_BYTES, bytes.byteLength));
          const result = await device.transferOut(endpoint.endpointNumber, chunk);
          if (result.status !== "ok") {
            throw new Error(`WebUSB 傳輸失敗（狀態：${result.status}）；已傳送 ${bytesWritten} bytes。`);
          }
          bytesWritten += result.bytesWritten;
        }
        return bytesWritten;
      },
      async close(): Promise<void> {
        if (closed) return;
        closed = true;
        try {
          await device.releaseInterface(endpoint.interfaceNumber);
        } finally {
          await device.close();
        }
      },
    };
  } catch (error) {
    if (opened) {
      try {
        if (claimedInterface !== undefined) {
          try {
            await device.releaseInterface(claimedInterface);
          } finally {
            await device.close();
          }
        } else {
          await device.close();
        }
      } catch {
        // 連線設定失敗時盡力釋放資源；保留原始錯誤。
      }
    }
    throw error;
  }
}
