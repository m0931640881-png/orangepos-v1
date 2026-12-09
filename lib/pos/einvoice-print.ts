export type InvoicePrintLine = { name: string; quantity: number; amount: number };

export type InvoicePrintData = {
  /** Explicitly marks a printer-management layout sample; never a service-issued invoice. */
  testSample?: boolean;
  sellerName: string;
  invoicePeriod?: string;
  invoiceNumber: string;
  issuedAt: string;
  randomCode: string;
  totalAmount: number;
  sellerTaxId: string;
  buyerTaxId?: string;
  barcodeString: string;
  leftQrString: string;
  rightQrString: string;
  lines?: InvoicePrintLine[];
};

type BarcodeSegment = { x: number; width: number; black: boolean };

const CODE39: Record<string, string> = {
  "0": "nnnwwnwnn", "1": "wnnwnnnnw", "2": "nnwwnnnnw", "3": "wnwwnnnnn", "4": "nnnwwnnnw",
  "5": "wnnwwnnnn", "6": "nnwwwnnnn", "7": "nnnwnnwnw", "8": "wnnwnnwnn", "9": "nnwwnnwnn",
  A: "wnnnnwnnw", B: "nnwnnwnnw", C: "wnwnnwnnn", D: "nnnnwwnnw", E: "wnnnwwnnn",
  F: "nnwnwwnnn", G: "nnnnnwwnw", H: "wnnnnwwnn", I: "nnwnnwwnn", J: "nnnnwwwnn",
  K: "wnnnnnnww", L: "nnwnnnnww", M: "wnwnnnnwn", N: "nnnnwnnww", O: "wnnnwnnwn",
  P: "nnwnwnnwn", Q: "nnnnnnwww", R: "wnnnnnwwn", S: "nnwnnnwwn", T: "nnnnwnwwn",
  U: "wwnnnnnnn", V: "nwwnnnnnw", W: "wwwnnnnnn", X: "nwnnwnnwn", Y: "wwnnwnnnn",
  Z: "nwwnwnnnn", "-": "nwnnnnwnw", ".": "wwnnnwnnn", " ": "nwwnnnwnn",
  "$": "nwnwnwnnn", "/": "nwnwnnnwn", "+": "nwnnnwnwn", "%": "nnnwnwnwn", "*": "nwnnwnwnn",
};

export function buildCode39Segments(value: string): { width: number; segments: BarcodeSegment[] } | null {
  const normalized = value.trim().toUpperCase().replaceAll("*", "");
  if (!normalized || [...normalized].some((character) => !CODE39[character])) return null;
  const encoded = `*${normalized}*`;
  const segments: BarcodeSegment[] = [];
  let x = 0;
  for (let characterIndex = 0; characterIndex < encoded.length; characterIndex += 1) {
    const pattern = CODE39[encoded[characterIndex]];
    for (let index = 0; index < pattern.length; index += 1) {
      const width = pattern[index] === "w" ? 3 : 1;
      segments.push({ x, width, black: index % 2 === 0 });
      x += width;
    }
    if (characterIndex < encoded.length - 1) {
      segments.push({ x, width: 1, black: false });
      x += 1;
    }
  }
  return { width: x, segments };
}
