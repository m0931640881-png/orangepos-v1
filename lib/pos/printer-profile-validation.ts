import type { PrinterProfile } from "./types";

export function getPrinterProfileValidationError(
  profile: PrinterProfile,
  pickupTicketPrinterId?: string,
  hasValidTemporaryDelegate = false,
): string | undefined {
  if (!profile.name.trim()) return "請輸入「打印機名稱」";
  if (!hasValidTemporaryDelegate) {
    if (profile.connection === "bluetooth-spp" && !profile.bluetoothAddress?.trim()) {
      return "請先掃描並選擇「藍牙印表機裝置」";
    }
    if (profile.connection === "usb" && !profile.usbDeviceId?.trim()) {
      return "請先掃描並授權「USB 印表機裝置」";
    }
    if (profile.connection === "network" && !profile.host?.trim()) {
      return "請輸入「印表機 IP 位址」";
    }
  }
  const hasPrintPurpose =
    profile.printFullOrder === true ||
    (profile.categoryIds?.length ?? 0) > 0 ||
    profile.mode === "tspl" ||
    profile.id === pickupTicketPrinterId;
  if (!hasPrintPurpose) return "請至少勾選一項「列印單據用途」";
  return undefined;
}
