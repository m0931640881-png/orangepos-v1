import { describe, expect, it } from "vitest";
import { buildEscPosReceipt, buildTsplLabels } from "../lib/pos/printer-commands";

const testEncoder = async (text: string) => new TextEncoder().encode(text);

describe("Android printer payload builders", () => {
  it("builds 58 mm ESC/POS receipt bytes with aligned summary and feed/cut commands", async () => {
    const result = await buildEscPosReceipt({
      title: "收據",
      storeName: "橘點小館",
      orderNumber: "A001",
      lines: [{ name: "紅燒牛肉麵", quantity: 2, amount: 360 }],
      total: 360,
      received: 500,
      change: 140,
    }, { paperWidth: 58, encoder: testEncoder });
    const text = new TextDecoder().decode(result);
    expect(result.slice(0, 2)).toEqual(Uint8Array.from([0x1b, 0x40]));
    expect(text).toContain("橘點小館");
    expect(text).toContain("總計：360");
    expect(text).toContain("找零：140");
    expect(Array.from(result.slice(-3))).toEqual([0x1d, 0x56, 0]);
  });

  it("creates a kitchen ticket without item prices or receipt total", async () => {
    const result = await buildEscPosReceipt({
      title: "廚房單",
      lines: [{ name: "雞腿便當", quantity: 1, amount: 120 }],
      total: 120,
      mode: "外帶",
      tableOrPickup: "A03",
    }, { paperWidth: 80, cut: false, encoder: testEncoder });
    const text = new TextDecoder().decode(result);
    expect(text).toContain("雞腿便當");
    expect(text).not.toContain("$120");
    expect(text).not.toContain("總計");
    expect(Array.from(result.slice(-3))).not.toEqual([0x1d, 0x56, 0]);
  });

  it("rejects invalid ESC/POS code pages", async () => {
    await expect(buildEscPosReceipt({ title: "收據", lines: [] }, { paperWidth: 58, codePage: 999, encoder: testEncoder })).rejects.toThrow("code page");
  });

  it("builds TSPL labels for the supported label sizes and escapes command newlines", async () => {
    const result = await buildTsplLabels([{ name: '豆漿\nPRINT 9,9', price: 25, barcode: "12345" }], {
      size: "35x25",
      encoding: "Big5",
      encoder: testEncoder,
    });
    const text = new TextDecoder().decode(result);
    expect(text).toContain("SIZE 35 mm, 25 mm");
    expect(text).toContain("CODEPAGE 950");
    expect(text).toContain("豆漿 PRINT 9,9");
    expect(text).toContain('BARCODE 16,154,"128"');
    expect(text).toContain("PRINT 1");
  });

  it("applies label template visibility, font size, and alignment to TSPL", async () => {
    const result = await buildTsplLabels([{ name: "豆漿", price: 25, barcode: "12345" }], {
      size: "40x30",
      template: {
        showProductName: true,
        showPrice: false,
        showBarcode: true,
        fontSize: "medium",
        alignment: "center",
      },
      encoder: testEncoder,
    });
    const text = new TextDecoder().decode(result);
    expect(text).toContain('TEXT 112,16,"TSS24.BF2",0,2,2,"豆漿"');
    expect(text).not.toContain('$25');
    expect(text).toContain('BARCODE 112,70,"128"');
  });

  it("prints a right-aligned NT dollar price when the product name and barcode are hidden", async () => {
    const result = await buildTsplLabels([{ name: "豆漿", price: 25, barcode: "12345" }], {
      size: "40x30",
      template: {
        showProductName: false,
        showPrice: true,
        showBarcode: false,
        fontSize: "small",
        alignment: "right",
      },
      encoder: testEncoder,
    });
    const text = new TextDecoder().decode(result);
    expect(text).toContain('TEXT 232,16,"TSS24.BF2",0,1,1,"NT$ 25"');
    expect(text).not.toContain("豆漿");
    expect(text).not.toContain("12345");
  });

  it("reports a label template that cannot fit the selected size", async () => {
    const template = {
      showProductName: true,
      showPrice: true,
      showBarcode: true,
      fontSize: "large" as const,
      alignment: "left" as const,
    };
    await expect(buildTsplLabels([{ name: "橘點 POS 測試商品", price: 100, barcode: "TEST-001" }], {
      size: "35x25",
      template,
      encoder: testEncoder,
    })).rejects.toThrow("超出標籤");
  });

  it("builds the requested 40 × 30 mm TSPL label with customer choices and quantity copies", async () => {
    const result = await buildTsplLabels([{
      name: "珍珠奶茶",
      choices: ["少糖", "加珍珠 × 2"],
      quantity: 2,
    }], {
      size: "40x30",
      gapMm: 2,
      encoding: "UTF-8",
      template: {
        showProductName: true,
        showPrice: false,
        showBarcode: false,
        fontSize: "small",
        alignment: "left",
      },
      encoder: testEncoder,
    });
    const text = new TextDecoder().decode(result);
    expect(text).toContain("SIZE 40 mm, 30 mm\nGAP 2 mm, 0\nCLS\n");
    expect(text).toContain('TEXT 16,16,"TSS24.BF2",0,1,1,"珍珠奶茶"');
    expect(text).toContain('TEXT 16,44,"TSS24.BF2",0,1,1,"客製：少糖、加珍珠 × 2"');
    expect(text.match(/PRINT 1\n/g)).toHaveLength(2);
    expect(text).not.toContain("PRINT 1,1");
  });

  it("rejects non-positive or non-integer label quantities", async () => {
    await expect(buildTsplLabels([{ name: "商品", quantity: 0 }], { size: "40x30", encoder: testEncoder })).rejects.toThrow("正整數");
    await expect(buildTsplLabels([{ name: "商品", quantity: 1.5 }], { size: "40x30", encoder: testEncoder })).rejects.toThrow("正整數");
  });

  it("rejects empty or oversized label batches", async () => {
    await expect(buildTsplLabels([], { size: "40x30", encoder: testEncoder })).rejects.toThrow("至少需要一項");
    await expect(buildTsplLabels(Array.from({ length: 501 }, () => ({ name: "商品" })), { size: "40x30", encoder: testEncoder })).rejects.toThrow("500 張");
  });
});
