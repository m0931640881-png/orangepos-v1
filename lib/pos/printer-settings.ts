import type { PrinterSettings } from "./types";

/** Remove one local printer and every module reference that points to it. */
export function removePrinterDevice(settings: PrinterSettings, deviceId: string): PrinterSettings {
  return {
    ...settings,
    devices: settings.devices.filter((device) => device.id !== deviceId),
    receipt: {
      ...settings.receipt,
      deviceId: settings.receipt.deviceId === deviceId ? null : settings.receipt.deviceId,
    },
    kitchen: {
      ...settings.kitchen,
      routes: settings.kitchen.routes.filter((route) => route.deviceId !== deviceId),
    },
    label: {
      ...settings.label,
      deviceId: settings.label.deviceId === deviceId ? null : settings.label.deviceId,
    },
  };
}
