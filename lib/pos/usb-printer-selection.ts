import type { PrinterDevice } from "./types";

export type UsbPrinterCandidateIdentity = {
  deviceName: string;
  vendorId: number;
  productId: number;
  serialNumber?: string;
};

type UsbPrinterSelection = Pick<PrinterDevice,
  "connection" | "usbDeviceName" | "usbVendorId" | "usbProductId" | "usbSerialNumber"
>;

export function hasUsbPrinterSelectionChanged(
  current: UsbPrinterSelection,
  candidate: UsbPrinterCandidateIdentity,
): boolean {
  return current.connection !== "usb" ||
    current.usbDeviceName !== candidate.deviceName ||
    current.usbVendorId !== candidate.vendorId ||
    current.usbProductId !== candidate.productId ||
    current.usbSerialNumber !== candidate.serialNumber;
}
