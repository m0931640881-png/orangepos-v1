import { Buffer } from "buffer";
import { describe, expect, it } from "vitest";
import iconv from "iconv-lite";
import { splitBlePrinterBytes } from "../lib/pos/printer-ble-bytes";
import { buildEscposTestPrint } from "../lib/pos/printer-escpos";
import { buildTsplTestLabel } from "../lib/pos/printer-label";

describe("BLE printer byte transport", () => {
  it("splits bytes into default-MTU-safe chunks without changing byte order or payload", () => {
    const payload = Uint8Array.from({ length: 97 }, (_, index) => index);
    const chunks = splitBlePrinterBytes(payload);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk) => chunk.byteLength <= 20)).toBe(true);
    expect(Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)))).toEqual(Buffer.from(payload));
  });

  it("keeps Big5 ESC/POS bytes unchanged across BLE chunks", () => {
    const encoded = buildEscposTestPrint(new Date("2026-11-27T00:00:00.000Z"), 42);
    const reassembled = Buffer.concat(splitBlePrinterBytes(encoded).map((chunk) => Buffer.from(chunk)));
    expect(reassembled).toEqual(Buffer.from(encoded));
    expect(reassembled.includes(iconv.encode("橘點 POS 測試列印", "big5"))).toBe(true);
  });

  it("keeps GB18030 TSPL label bytes unchanged across BLE chunks", () => {
    const encoded = buildTsplTestLabel("35x25", new Date("2026-11-27T00:00:00.000Z"));
    const reassembled = Buffer.concat(splitBlePrinterBytes(encoded).map((chunk) => Buffer.from(chunk)));
    expect(reassembled).toEqual(Buffer.from(encoded));
    expect(reassembled.includes(iconv.encode("橘點 POS 測試標籤", "gb18030"))).toBe(true);
  });
});
