import { describe, expect, it } from "vitest";
import iconv from "iconv-lite";
import { buildEscposKitchenBytes, buildEscposReceiptBytes, buildEscposSimulationPreview, padEscposReceiptColumns } from "../lib/pos/printer-escpos";
import { buildTsplLabelJob, buildTsplTestLabel } from "../lib/pos/printer-label";
import { createDefaultPrinterLayout, type Order } from "../lib/pos/types";

const order: Order = {
  id: "order-1", number: "A001", createdAt: "2026-11-27T01:00:00.000Z", mode: "外帶", pickupNumber: "001",
  lines: [{ id: "line-1", productId: "product-1", name: "招牌奶茶", unitPrice: 75, quantity: 2, choices: [{ groupId: "g1", groupName: "甜度", optionId: "o1", optionName: "半糖", unitPrice: 0, quantity: 1 }] }],
  subtotal: 150, payments: [{ method: "現金", amount: 200 }], received: 200, change: 50, note: "少冰",
};

function displayColumns(value: string): number {
  return Array.from(value).reduce((sum, character) => sum + (/[^\u0000-\u00ff]/u.test(character) ? 2 : 1), 0);
}

describe("raw printer command builders", () => {
  it("produces GB18030 TSPL test label bytes", () => {
    const output = Buffer.from(buildTsplTestLabel("35x25", new Date("2026-11-27T00:00:00.000Z")));
    expect(output.toString("ascii")).toContain("SIZE 35 mm,25 mm");
    expect(output.includes(iconv.encode("橘點 POS 測試標籤", "gb18030"))).toBe(true);
    expect(output.toString("ascii")).toContain("PRINT 1,1");
  });

  it("creates one TSPL print command for every labelled product unit", () => {
    const output = Buffer.from(buildTsplLabelJob(order, order.lines, "40x30", createDefaultPrinterLayout(), "橘點", { phone: "02-12345678", address: "桃園市大溪區" }));
    expect(output.toString("ascii").match(/PRINT 1,1/g)).toHaveLength(2);
    expect(output.toString("ascii")).toContain("SIZE 40 mm,30 mm");
    expect(output.includes(iconv.encode("橘點", "gb18030"))).toBe(true);
    expect(output.includes(iconv.encode("牌號：001", "gb18030"))).toBe(true);
    expect(output.includes(iconv.encode("招牌奶茶", "gb18030"))).toBe(true);
    expect(output.includes(iconv.encode("半糖", "gb18030"))).toBe(true);
    expect(output.includes(iconv.encode("$75", "gb18030"))).toBe(true);
    expect(output.includes(iconv.encode("訂購電話：02-12345678", "gb18030"))).toBe(true);
    expect(output.includes(iconv.encode("地址：桃園市大溪區", "gb18030"))).toBe(true);
  });

  it("builds non-empty ESC/POS receipt and kitchen jobs without claiming device output", () => {
    const layout = createDefaultPrinterLayout();
    const receipt = Buffer.from(buildEscposReceiptBytes(order, "橘點", layout, "80", 42));
    const kitchen = Buffer.from(buildEscposKitchenBytes(order, order.lines, "熱廚", layout, "58", 42));
    expect(receipt.length).toBeGreaterThan(20);
    expect(kitchen.length).toBeGreaterThan(20);
    expect(receipt.includes(iconv.encode("招牌奶茶", "big5"))).toBe(true);
    expect(receipt.includes(iconv.encode("商品名稱", "big5"))).toBe(true);
    expect(receipt.includes(iconv.encode("總金額：150", "big5"))).toBe(true);
    expect(receipt.includes(iconv.encode("實收：200", "big5"))).toBe(true);
    expect(receipt.includes(iconv.encode("找零：50", "big5"))).toBe(true);
    expect(receipt.includes(iconv.encode("備註：少冰", "big5"))).toBe(true);
    expect(kitchen.includes(iconv.encode("半糖", "big5"))).toBe(true);
    expect(kitchen.includes(iconv.encode("熱廚", "big5"))).toBe(true);
    expect(kitchen.includes(iconv.encode("單號：A001", "big5"))).toBe(true);
    expect(kitchen.includes(iconv.encode("外帶／牌號 001", "big5"))).toBe(true);
    expect(kitchen.includes(iconv.encode("時間：", "big5"))).toBe(true);
    expect(receipt.subarray(0, 5)).toEqual(Buffer.from([0x1b, 0x40, 0x1b, 0x74, 42]));
    expect(receipt.includes(Buffer.from([0x1b, 0x61, 1, 0x1d, 0x21, 0x11]))).toBe(true);
    expect(receipt.includes(Buffer.from([0x1d, 0x21, 0, 0x1b, 0x61, 0, 0x0a, 0x0a]))).toBe(true);
    expect(receipt.includes(Buffer.from([0x1d, 0x56, 0x00]))).toBe(true);
  });

  it("right-aligns item quantity and amount at 58 mm and 80 mm widths", () => {
    const narrow = padEscposReceiptColumns("奶茶", "x2", "$150", 32);
    const wide = padEscposReceiptColumns("奶茶", "x2", "$150", 48);
    expect(displayColumns(narrow)).toBe(32);
    expect(displayColumns(wide)).toBe(48);
    expect(narrow.endsWith("    $150")).toBe(true);
    expect(wide.endsWith("    $150")).toBe(true);
    const shortAmount = padEscposReceiptColumns("Tea", "x2", "$1", 32);
    const longAmount = padEscposReceiptColumns("Tea", "x2", "$150", 32);
    expect(shortAmount.indexOf("$1") + 2).toBe(longAmount.indexOf("$150") + 4);
  });

  it("aligns receipt count and change at a shared center-right column in Big5 output", () => {
    for (const paperWidth of ["58", "80"] as const) {
      const totalColumns = paperWidth === "58" ? 32 : 48;
      const targetStart = Math.floor(totalColumns * 0.54);
      const firstRow = `總金額：150${" ".repeat(targetStart - 11)}總數：2`;
      const secondRow = `實收：200${" ".repeat(targetStart - 9)}找零：50`;
      const receipt = Buffer.from(buildEscposReceiptBytes(order, "橘點", createDefaultPrinterLayout(), paperWidth, 42));
      expect(receipt.includes(iconv.encode(firstRow, "big5"))).toBe(true);
      expect(receipt.includes(iconv.encode(secondRow, "big5"))).toBe(true);
    }
  });

  it("wraps large summary text safely on 58 mm paper without changing Big5 encoding", () => {
    const layout = { ...createDefaultPrinterLayout(), fontSize: "large" as const };
    const receipt = Buffer.from(buildEscposReceiptBytes(order, "橘點", layout, "58", 42));
    expect(receipt.includes(iconv.encode("總金額：150", "big5"))).toBe(true);
    expect(receipt.includes(iconv.encode(`${" ".repeat(8)}總數：2`, "big5"))).toBe(true);
    expect(receipt.includes(iconv.encode("實收：200", "big5"))).toBe(true);
    expect(receipt.includes(iconv.encode(`${" ".repeat(8)}找零：50`, "big5"))).toBe(true);
  });

  it("creates a readable no-device simulation with shop name, time, three dishes and total", () => {
    const preview = buildEscposSimulationPreview(new Date("2026-11-27T01:00:00.000Z"), "橘點示範店", createDefaultPrinterLayout(), "80");
    expect(preview).toContain("橘點示範店");
    expect(preview).toContain("2026");
    expect(preview).toContain("招牌牛肉麵");
    expect(preview).toContain("珍珠奶茶");
    expect(preview).toContain("滷味拼盤");
    expect(preview).toContain("總金額：490");
    expect(preview).not.toContain("\u001b");
    expect(preview).toContain("置中／雙倍字");
  });
});
