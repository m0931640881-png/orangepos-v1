import { describe, expect, it, vi } from "vitest";
import { createEInvoicePrinterJob, createEInvoiceTestSampleJob } from "../lib/pos/printer-routing";
import { formatEInvoicePrinterJobBytes, formatPrinterJob } from "../lib/pos/printer-formatter";

const bridge = vi.hoisted(() => ({
  encodePrinterPayload: vi.fn((bytes: Uint8Array) => bytes),
  sendPrinterBytes: vi.fn(async (_target: unknown, bytes: Uint8Array) => ({ success: true, bytesSent: bytes.length })),
}));

vi.mock("@/modules/orangepos-printer/src", () => bridge);

import { sendRawBytesToBridge } from "../lib/pos/send-raw-printer-bytes";

const printer = {
  id: "invoice-printer",
  name: "電子發票機",
  mode: "escpos" as const,
  purpose: "einvoice" as const,
  connection: "network" as const,
  host: "192.168.1.88",
  port: 9100,
  paperWidth: 58 as const,
};

const proof = {
  sellerName: "橘點餐廳",
  invoiceNumber: "AE30053187",
  issuedAt: "2026-12-09 12:00:00",
  randomCode: "4821",
  totalAmount: 190,
  sellerTaxId: "12345678",
  buyerTaxId: "",
  barcodeString: "11512AE300531874821",
  leftQrString: `AE300531871151209482100000000000000be0000000012345678${"0".repeat(24)}`,
  rightQrString: "**紅茶:2:95",
  lines: [{ name: "紅茶", quantity: 2, amount: 190 }],
};

describe("電子發票證明聯 Raw Bytes dispatch", () => {
  it("sends a validated real-proof job to the selected invoice printer through the raw byte bridge", async () => {
    bridge.encodePrinterPayload.mockClear();
    bridge.sendPrinterBytes.mockClear();
    const job = createEInvoicePrinterJob(proof, printer);
    const bytes = formatEInvoicePrinterJobBytes(job);
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(Array.from(bytes)).toContain(0x1d);
    await expect(sendRawBytesToBridge(printer, bytes)).resolves.toMatchObject({ success: true, bytesSent: bytes.length });
    expect(bridge.encodePrinterPayload).toHaveBeenCalledWith(bytes);
    expect(bridge.sendPrinterBytes).toHaveBeenCalledWith(
      { connection: "network", host: "192.168.1.88", port: 9100 },
      bytes,
    );
  });

  it("does not dispatch incomplete proof data", async () => {
    bridge.sendPrinterBytes.mockClear();
    const job = createEInvoicePrinterJob({ ...proof, leftQrString: "" }, printer);
    expect(() => formatEInvoicePrinterJobBytes(job)).toThrow(/QR/);
    expect(bridge.sendPrinterBytes).not.toHaveBeenCalled();
  });

  it("prints a clearly labeled test-only sample with Code39 and a paired QR raster", async () => {
    bridge.encodePrinterPayload.mockClear();
    bridge.sendPrinterBytes.mockClear();
    const job = createEInvoiceTestSampleJob(printer);
    expect(job.id).toMatch(/^einvoice-test-sample:/);
    expect(job.einvoice).toMatchObject({
      testSample: true,
      invoiceNumber: "AB11223344",
      randomCode: "9999",
      barcodeString: "10206AB112233449999",
      sellerTaxId: "12345678",
    });
    expect(job.einvoice?.leftQrString.slice(0, 77)).toHaveLength(77);
    expect(job.einvoice?.rightQrString).toMatch(/^\*\*/);
    expect(formatPrinterJob(job)).toContain("【出單機排版測試樣張】");

    const bytes = formatEInvoicePrinterJobBytes(job);
    expect(Array.from(bytes)).toContain(0x1d);
    expect(Array.from(bytes)).toContain(0x6b);
    expect(Array.from(bytes)).toContain(0x76);
    await expect(sendRawBytesToBridge(printer, bytes)).resolves.toMatchObject({ success: true, bytesSent: bytes.length });
    expect(bridge.sendPrinterBytes).toHaveBeenCalledWith(
      { connection: "network", host: "192.168.1.88", port: 9100 },
      bytes,
    );
  });
});
