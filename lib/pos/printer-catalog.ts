import type { PrinterProtocol } from "./types";

export type PrinterModelPreset = {
  id: string;
  label: string;
  brand: string;
  model: string;
  protocol: PrinterProtocol;
};

/** Presets are shortcuts only; they do not certify transport or command compatibility. */
export const PRINTER_MODEL_PRESETS: PrinterModelPreset[] = [
  { id: "manual-escpos", label: "手動標記 ESC/POS（需自行核對）", brand: "手動設定", model: "ESC/POS（需核對）", protocol: "escpos" },
  { id: "epson-tm-m30", label: "EPSON TM-m30（核對完整型號）", brand: "EPSON", model: "TM-m30", protocol: "unknown" },
  { id: "epson-tm-t20iii", label: "EPSON TM-T20III（核對完整型號）", brand: "EPSON", model: "TM-T20III", protocol: "unknown" },
  { id: "epson-tm-t88vii", label: "EPSON TM-T88VII（核對完整型號）", brand: "EPSON", model: "TM-T88VII", protocol: "unknown" },
  { id: "ck-710", label: "CK-710（核對命令集）", brand: "CK", model: "CK-710", protocol: "unknown" },
  { id: "gprinter-custom", label: "佳博／Gprinter（手動輸入完整型號）", brand: "佳博／Gprinter", model: "", protocol: "unknown" },
  { id: "xprinter-custom", label: "Xprinter（手動輸入完整型號）", brand: "Xprinter", model: "", protocol: "unknown" },
  { id: "other-custom", label: "其他品牌／手動輸入型號", brand: "", model: "", protocol: "unknown" },
];

export const DEFAULT_NETWORK_PRINTER_PORT = 9100;

export function isValidIpv4Address(value: string): boolean {
  const parts = value.trim().split(".");
  return parts.length === 4 && parts.every((part) => /^(0|[1-9]\d{0,2})$/.test(part) && Number(part) <= 255);
}

export function isValidPrinterPort(value: number | null): boolean {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 65535;
}

export function validateNetworkPrinterAddress(address: string, port: number | null): string | null {
  if (!isValidIpv4Address(address)) return "請輸入有效的 IPv4 位址，例如 192.168.1.50。";
  if (!isValidPrinterPort(port)) return "TCP 埠必須介於 1 到 65535。";
  return null;
}
