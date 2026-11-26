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
  { id: "epson-tm-m30", label: "EPSON TM-m30（網路 ePOS-Print）", brand: "EPSON", model: "TM-m30", protocol: "epos" },
  { id: "epson-tm-t20iii", label: "EPSON TM-T20III（核對完整型號）", brand: "EPSON", model: "TM-T20III", protocol: "unknown" },
  { id: "epson-tm-t88vii", label: "EPSON TM-T88VII（核對完整型號）", brand: "EPSON", model: "TM-T88VII", protocol: "unknown" },
  { id: "gprinter-custom", label: "佳博／Gprinter（手動輸入完整型號）", brand: "佳博／Gprinter", model: "", protocol: "unknown" },
  { id: "gprinter-gp-2120tu", label: "佳博 GP-2120TU（TSPL 標籤；接口依實機）", brand: "佳博／Gprinter", model: "GP-2120TU", protocol: "tspl" },
  { id: "xprinter-custom", label: "Xprinter（手動輸入完整型號）", brand: "Xprinter", model: "", protocol: "unknown" },
  { id: "xprinter-xp-200b", label: "芯烨 XP-200B（協定／接口依實際 SKU 確認）", brand: "芯烨／Xprinter", model: "XP-200B", protocol: "unknown" },
  { id: "other-custom", label: "其他品牌／手動輸入型號", brand: "", model: "", protocol: "unknown" },
];

export const DEFAULT_NETWORK_PRINTER_PORT = 9100;

export function isValidIpv4Address(value: string): boolean {
  const parts = value.trim().split(".");
  return parts.length === 4 && parts.every((part) => /^(0|[1-9]\d{0,2})$/.test(part) && Number(part) <= 255);
}

export function isPrivateIpv4Address(value: string): boolean {
  if (!isValidIpv4Address(value)) return false;
  const [first, second] = value.trim().split(".").map(Number);
  return first === 10 || (first === 172 && second >= 16 && second <= 31) || (first === 192 && second === 168);
}

export function isValidPrinterPort(value: number | null): boolean {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 65535;
}

export function validateNetworkPrinterAddress(address: string, port: number | null): string | null {
  if (!isPrivateIpv4Address(address)) return "印表機位址必須是私有區域網路 IPv4（10.x、172.16–31.x 或 192.168.x）；不接受公網 IP。";
  if (!isValidPrinterPort(port)) return "TCP 埠必須介於 1 到 65535。";
  return null;
}
