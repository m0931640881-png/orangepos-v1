import { beforeEach, describe, expect, it, vi } from "vitest";
import iconv from "iconv-lite";
import { buildPrinterTestPayload, testPrinterDevice, type PrinterTestKind, type PrinterTestRequest } from "../lib/pos/printer-jobs";
import { createDefaultPrinterLayout, type PrinterDevice } from "../lib/pos/types";

const { sendEpsonEposXml, sendRawPrinterBytes } = vi.hoisted(() => ({
  sendEpsonEposXml: vi.fn(),
  sendRawPrinterBytes: vi.fn(),
}));

vi.mock("../lib/pos/printer-transport", () => ({ sendEpsonEposXml, sendRawPrinterBytes }));

const now = new Date("2026-11-27T02:00:00.000Z");
const layout = createDefaultPrinterLayout();
const request = (kind: PrinterTestKind): PrinterTestRequest => ({ kind, businessName: "橘點測試店", layout, labelSize: "40x30" });
function device(patch: Partial<PrinterDevice> = {}): PrinterDevice {
  return {
    id: "printer-test", name: "測試印表機", brand: "Xprinter", model: "XP-200B", paperWidth: "80",
    connection: "network", protocol: "escpos", address: "192.168.1.50", port: 9100, ...patch,
  };
}

describe("實際測試列印工作", () => {
  beforeEach(() => vi.clearAllMocks());

  it("產生含示範訂單與 Big5 的收據並送入 Raw 傳輸", async () => {
    const printer = device();
    const payload = buildPrinterTestPayload(printer, request("receipt"), now);
    expect(payload.transport).toBe("raw");
    if (payload.transport !== "raw") throw new Error("預期 ESC/POS Raw 輸出");
    expect(Buffer.from(payload.bytes).includes(iconv.encode("招牌牛肉麵", "big5"))).toBe(true);
    expect(Buffer.from(payload.bytes).includes(iconv.encode("總金額：310", "big5"))).toBe(true);
    sendRawPrinterBytes.mockResolvedValue(456);
    await expect(testPrinterDevice(printer, request("receipt"))).resolves.toContain("收據測試資料已傳送 456 bytes");
    expect(sendRawPrinterBytes).toHaveBeenCalledWith(printer, expect.any(Uint8Array));
  });

  it("產生實際廚房單內容，保留品項與客製備註 Big5 bytes", () => {
    const payload = buildPrinterTestPayload(device(), request("kitchen"), now);
    expect(payload.transport).toBe("raw");
    if (payload.transport !== "raw") throw new Error("預期 ESC/POS Raw 輸出");
    expect(Buffer.from(payload.bytes).includes(iconv.encode("廚房測試單", "big5"))).toBe(true);
    expect(Buffer.from(payload.bytes).includes(iconv.encode("加蛋", "big5"))).toBe(true);
    expect(Buffer.from(payload.bytes).includes(iconv.encode("半糖", "big5"))).toBe(true);
  });

  it("依標籤設定產生 TSPL 實際商品標籤與 GB18030 bytes", () => {
    const payload = buildPrinterTestPayload(device({ protocol: "tspl" }), request("label"), now);
    expect(payload.transport).toBe("raw");
    if (payload.transport !== "raw") throw new Error("預期 TSPL Raw 輸出");
    const output = Buffer.from(payload.bytes);
    expect(output.toString("ascii")).toContain("SIZE 40 mm,30 mm");
    expect(output.includes(iconv.encode("橘點測試店", "gb18030"))).toBe(true);
    expect(output.includes(iconv.encode("招牌牛肉麵", "gb18030"))).toBe(true);
    expect(output.toString("ascii")).toContain("PRINT 1,1");
  });

  it("產生 Epson ePOS 收據 XML 並交由 ePOS 網路介面傳送", async () => {
    const printer = device({ brand: "Epson", model: "TM-m30", protocol: "epos" });
    const payload = buildPrinterTestPayload(printer, request("receipt"), now);
    expect(payload.transport).toBe("epos");
    if (payload.transport !== "epos") throw new Error("預期 ePOS XML 輸出");
    expect(payload.xml).toContain("招牌牛肉麵");
    expect(payload.xml).toContain("應收：310");
    sendEpsonEposXml.mockResolvedValue("印表機回報列印成功");
    await expect(testPrinterDevice(printer, request("receipt"))).resolves.toContain("印表機回報列印成功");
    expect(sendEpsonEposXml).toHaveBeenCalledWith(printer, expect.stringContaining("招牌牛肉麵"));
  });

  it("產生 Epson ePOS 廚房測試單並交由 ePOS 網路介面傳送", async () => {
    const printer = device({ brand: "Epson", model: "TM-m30", protocol: "epos" });
    const payload = buildPrinterTestPayload(printer, request("kitchen"), now);
    expect(payload.transport).toBe("epos");
    if (payload.transport !== "epos") throw new Error("預期 ePOS XML 輸出");
    expect(payload.xml).toContain("廚房測試單");
    expect(payload.xml).toContain("珍珠奶茶");
    sendEpsonEposXml.mockResolvedValue("印表機回報列印成功");
    await expect(testPrinterDevice(printer, request("kitchen"))).resolves.toContain("印表機回報列印成功");
    expect(sendEpsonEposXml).toHaveBeenCalledWith(printer, expect.stringContaining("廚房測試單"));
  });

  it("拒絕用非 TSPL 設定列印標籤，且不嘗試送出資料", async () => {
    await expect(testPrinterDevice(device(), request("label"))).rejects.toThrow("標籤實測列印需先將指令集設定為 TSPL");
    expect(sendRawPrinterBytes).not.toHaveBeenCalled();
  });
});
