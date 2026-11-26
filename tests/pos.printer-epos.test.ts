import { describe, expect, it } from "vitest";
import { buildEposPrintXml, buildEposReceiptXml } from "../lib/pos/printer-epos";
import { createDefaultPrinterLayout, type Order } from "../lib/pos/types";

const order: Order = {
  id: "order-1",
  number: "001",
  createdAt: "2026-11-26T12:00:00.000Z",
  mode: "內用",
  lines: [{
    id: "line-1",
    productId: "product-1",
    name: "紅燒牛肉麵",
    unitPrice: 180,
    quantity: 1,
    choices: [{ groupId: "group-1", groupName: "加料", optionId: "egg", optionName: "加蛋", unitPrice: 15, quantity: 2 }],
  }],
  subtotal: 210,
  payments: [{ method: "現金", amount: 210 }],
  received: 210,
  change: 0,
  note: "",
};

describe("Epson ePOS XML 版面", () => {
  it("套用 small 的 font_b 及商品／客製各自字級設定", () => {
    const layout = { ...createDefaultPrinterLayout(), fontSize: "medium" as const, productFontSize: "small" as const, customizationFontSize: "large" as const };
    const xml = buildEposReceiptXml(order, "測試店", layout, "80");
    expect(xml).toContain('font="font_b"');
    expect(xml).toContain('font="font_a"');
    expect(xml).toContain('width="2" height="2"');
  });

  it("依選定紙寬自動換行，而不是把紙寬保存成無效設定", () => {
    const text = "橘".repeat(16);
    const narrow = buildEposPrintXml([{ text }], false, "58");
    const wide = buildEposPrintXml([{ text }], false, "80");
    expect(narrow).toContain(`>${"橘".repeat(15)}</text>`);
    expect(narrow).toContain(">橘</text>");
    expect(wide).toContain(`>${text}</text>`);
  });
});
