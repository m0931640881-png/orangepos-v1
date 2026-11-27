import type { PrinterDevice } from "./types";

export type XprinterSdkConnection = {
  connectionType: "usb" | "network" | "bluetooth" | "serial";
  address: string;
  port: number;
  baudRate: string;
};

export function isXprinterOfficialSdkBrand(device: Pick<PrinterDevice, "brand">): boolean {
  const brand = device.brand.trim().toLocaleLowerCase();
  return brand.includes("xprinter") || brand.includes("芯烨") || brand.includes("芯燁");
}

export function shouldUseXprinterOfficialSdk(
  device: Pick<PrinterDevice, "brand" | "connection">,
  platform: string,
): boolean {
  return platform === "android" && isXprinterOfficialSdkBrand(device) && device.connection !== "bluetooth-ble";
}

export function getXprinterSdkConnection(device: PrinterDevice): XprinterSdkConnection | null {
  if (!isXprinterOfficialSdkBrand(device)) return null;

  switch (device.connection) {
    case "usb": {
      const usbPath = device.usbDeviceName?.trim();
      const usbId = device.usbVendorId !== undefined && device.usbProductId !== undefined
        ? `${device.usbVendorId},${device.usbProductId}`
        : "";
      if (!usbPath && !usbId) {
        throw new Error("請重新搜尋並選取芯烨／Xprinter USB 裝置，或保存 USB VID／PID。未送出列印資料。");
      }
      return { connectionType: "usb", address: usbPath || usbId, port: 9100, baudRate: "" };
    }
    case "network": {
      const address = device.address.trim();
      const port = device.port ?? 9100;
      if (!address) throw new Error("請輸入芯烨／Xprinter 印表機 IP 位址。未送出列印資料。");
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error("芯烨／Xprinter 網路埠必須介於 1 到 65535。未送出列印資料。");
      }
      return { connectionType: "network", address, port, baudRate: "" };
    }
    case "bluetooth": {
      const address = device.address.trim();
      if (!address) throw new Error("請搜尋並選取已配對的芯烨／Xprinter Bluetooth Classic 裝置。未送出列印資料。");
      return { connectionType: "bluetooth", address, port: 0, baudRate: "" };
    }
    case "serial": {
      const address = device.serialSettings?.portName.trim() ?? "";
      const baudRate = device.serialSettings?.baudRate.trim() ?? "";
      if (!address || !/^\d{1,9}$/.test(baudRate) || Number(baudRate) <= 0) {
        throw new Error("請設定芯烨／Xprinter 串口名稱與有效波特率。未送出列印資料。");
      }
      return { connectionType: "serial", address, port: 0, baudRate };
    }
    case "bluetooth-ble":
      return null;
    default:
      throw new Error("請先設定芯烨／Xprinter 的 USB、網路、Bluetooth Classic 或串口連線。未送出列印資料。");
  }
}
