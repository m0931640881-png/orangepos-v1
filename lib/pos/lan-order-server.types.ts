import type { Order, PosState } from "./types";

export type LanOrderServerHandlers = {
  getState: () => PosState | null;
  submitOrder: (payload: unknown) => Promise<Order>;
};

export type LanOrderServerHandle = {
  isListening: () => boolean;
  close: () => Promise<void>;
};

export const LAN_ORDER_PORT = 8765;

export function isPrivateLanIPv4(value: string): boolean {
  if (!/^(?:\d{1,3}\.){3}\d{1,3}$/.test(value)) return false;
  const octets = value.split(".").map(Number);
  if (octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  return octets[0] === 10
    || (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31)
    || (octets[0] === 192 && octets[1] === 168);
}
