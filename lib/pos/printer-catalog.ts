import type { PrinterConnectionType, PrinterProtocol } from "./types";

export type PrinterModelPreset = {
  id: string;
  label: string;
  brand: string;
  model: string;
  protocol: PrinterProtocol;
  connection?: PrinterConnectionType;
};

/** Presets are shortcuts only; they do not certify transport or command compatibility. */
export const PRINTER_MODEL_PRESETS: PrinterModelPreset[] = [
  { id: "star-tsp654iibi", label: "Star TSP654IIBI（藍牙）", brand: "Star", model: "TSP654IIBI", protocol: "unknown", connection: "bluetooth" },
  { id: "star-tsp143iiilan", label: "Star TSP143IIILAN（乙太網路）", brand: "Star", model: "TSP143IIILAN", protocol: "unknown", connection: "network" },
  { id: "star-mpop", label: "Star mPOP（藍牙）", brand: "Star", model: "mPOP", protocol: "unknown", connection: "bluetooth" },
  { id: "star-mc-print3", label: "Star mC-Print3", brand: "Star", model: "mC-Print3", protocol: "unknown" },
  { id: "epson-tm-t20ii", label: "Epson TM-T20II（乙太網路）", brand: "Epson", model: "TM-T20II", protocol: "unknown", connection: "network" },
  { id: "epson-tm-t88v", label: "Epson TM-T88V（乙太網路）", brand: "Epson", model: "TM-T88V", protocol: "unknown", connection: "network" },
  { id: "epson-tm-m30", label: "Epson TM-m30", brand: "EPSON", model: "TM-m30", protocol: "epos" },
  { id: "sunmi", label: "Sunmi（選取後填寫完整型號）", brand: "Sunmi", model: "", protocol: "unknown" },
  { id: "posiflex-6900", label: "Posiflex 6900", brand: "Posiflex", model: "6900", protocol: "unknown" },
  { id: "xprinter-xp-q800", label: "XPrinter XP-Q800", brand: "XPrinter", model: "XP-Q800", protocol: "unknown" },
  { id: "gprinter-gp-58130iic", label: "GP-58130IIC", brand: "佳博／Gprinter", model: "GP-58130IIC", protocol: "unknown" },
  { id: "gprinter-gp-u80300i", label: "GP-U80300I", brand: "佳博／Gprinter", model: "GP-U80300I", protocol: "unknown" },
  { id: "gprinter-gp-l80250i", label: "GP-L80250I", brand: "佳博／Gprinter", model: "GP-L80250I", protocol: "unknown" },
  { id: "manual-escpos", label: "手動標記 ESC/POS（需自行核對）", brand: "手動設定", model: "ESC/POS（需核對）", protocol: "escpos" },
  { id: "epson-tm-t20iii", label: "EPSON TM-T20III（核對完整型號）", brand: "EPSON", model: "TM-T20III", protocol: "unknown" },
  { id: "epson-tm-t88vii", label: "EPSON TM-T88VII（核對完整型號）", brand: "EPSON", model: "TM-T88VII", protocol: "unknown" },
  { id: "gprinter-custom", label: "佳博／Gprinter（手動輸入完整型號）", brand: "佳博／Gprinter", model: "", protocol: "unknown" },
  { id: "gprinter-gp-2120tu", label: "佳博 GP-2120TU（ESC/POS／TSPL；接口依實機）", brand: "佳博／Gprinter", model: "GP-2120TU", protocol: "tspl" },
  { id: "xprinter-custom", label: "Xprinter（手動輸入完整型號）", brand: "Xprinter", model: "", protocol: "unknown" },
  { id: "xprinter-xp-200b", label: "芯烨 XP-200B（協定／接口依實際 SKU 確認）", brand: "芯烨／Xprinter", model: "XP-200B", protocol: "unknown" },
  { id: "other-custom", label: "其他型號／手動輸入品牌與型號", brand: "", model: "", protocol: "unknown" },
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
