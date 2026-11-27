import type { PrinterDevice } from "./types";

export type CashDrawerPin = "drawer_1" | "drawer_2";
export type CashDrawerProtocol = "epos" | "escpos" | "unsupported";

/** ESC/POS ESC p command, using 2 ms units. drawer_1 selects pin 2 on the kick connector. */
export function buildEscposCashDrawerPulse(pin: CashDrawerPin = "drawer_1", onUnits = 25, offUnits = 250): Uint8Array {
  if (!Number.isInteger(onUnits) || onUnits < 0 || onUnits > 255 || !Number.isInteger(offUnits) || offUnits < 0 || offUnits > 255) {
    throw new RangeError("ESC/POS pulse time values must be integers from 0 to 255.");
  }
  return Uint8Array.of(0x1b, 0x70, pin === "drawer_1" ? 0x00 : 0x01, onUnits, offUnits);
}

export function getCashDrawerProtocol(device?: PrinterDevice): CashDrawerProtocol {
  if (!device) return "unsupported";
  if (device.protocol === "epos" && device.connection === "network" && /epson/i.test(`${device.brand} ${device.model}`)) return "epos";
  if (device.protocol === "escpos" && ["network", "bluetooth", "bluetooth-ble", "usb"].includes(device.connection)) return "escpos";
  return "unsupported";
}

export function shouldOpenCashDrawerAfterReceipt(autoPrintEnabled: boolean, receiptSent: boolean): boolean {
  return autoPrintEnabled && receiptSent;
}
