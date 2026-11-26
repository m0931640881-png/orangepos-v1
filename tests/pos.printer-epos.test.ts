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

  it("依照片輸出店名、取餐號碼、時間、商品欄與收款摘要", () => {
    const photoOrder: Order = { ...order, mode: "外帶", pickupNumber: "08", received: 210, change: 0 };
    const xml = buildEposReceiptXml(photoOrder, "一番茶", createDefaultPrinterLayout(), "80");
    expect(xml).toContain("一番茶");
    expect(xml).toContain("外帶");
    expect(xml).toContain("取餐號碼：08");
    expect(xml).toMatch(/時間：\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/);
    expect(xml).toContain("商品名稱");
    expect(xml).toContain("數量");
    expect(xml).toContain("小計");
    expect(xml).toContain("加蛋 x2($30)");
    expect(xml).toContain("應收：210");
    expect(xml).toContain("總數：1");
    expect(xml).toContain("實收：210");
    expect(xml).toContain("找零：0");
    expect(xml).not.toContain("謝謝光臨");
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
