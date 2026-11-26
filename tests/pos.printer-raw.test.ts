import { describe, expect, it } from "vitest";
import iconv from "iconv-lite";
import { buildEscposKitchenBytes, buildEscposReceiptBytes } from "../lib/pos/printer-escpos";
import { buildTsplLabelJob, buildTsplTestLabel } from "../lib/pos/printer-label";
import { createDefaultPrinterLayout, type Order } from "../lib/pos/types";

const order: Order = {
  id: "order-1", number: "A001", createdAt: "2026-11-27T01:00:00.000Z", mode: "外帶", pickupNumber: "001",
  lines: [{ id: "line-1", productId: "product-1", name: "招牌奶茶", unitPrice: 75, quantity: 2, choices: [{ groupId: "g1", groupName: "甜度", optionId: "o1", optionName: "半糖", unitPrice: 0, quantity: 1 }] }],
  subtotal: 150, payments: [{ method: "現金", amount: 200 }], received: 200, change: 50, note: "少冰",
};

describe("raw printer command builders", () => {
  it("produces GB18030 TSPL test label bytes", () => {
    const output = Buffer.from(buildTsplTestLabel("35x25", new Date("2026-11-27T00:00:00.000Z")));
    expect(output.toString("ascii")).toContain("SIZE 35 mm,25 mm");
    expect(output.includes(iconv.encode("橘點 POS 測試標籤", "gb18030"))).toBe(true);
    expect(output.toString("ascii")).toContain("PRINT 1,1");
  });

  it("creates one TSPL print command for every labelled product unit", () => {
    const output = Buffer.from(buildTsplLabelJob(order, order.lines, "40x30", createDefaultPrinterLayout(), "橘點"));
    expect(output.toString("ascii").match(/PRINT 1,1/g)).toHaveLength(2);
    expect(output.toString("ascii")).toContain("SIZE 40 mm,30 mm");
  });

  it("builds non-empty ESC/POS receipt and kitchen jobs without claiming device output", () => {
    const layout = createDefaultPrinterLayout();
    const receipt = Buffer.from(buildEscposReceiptBytes(order, "橘點", layout, "80"));
    const kitchen = Buffer.from(buildEscposKitchenBytes(order, order.lines, "熱廚", layout, "58"));
    expect(receipt.length).toBeGreaterThan(20);
    expect(kitchen.length).toBeGreaterThan(20);
    expect(receipt.includes(iconv.encode("招牌奶茶", "gb18030"))).toBe(true);
    expect(kitchen.includes(iconv.encode("半糖", "gb18030"))).toBe(true);
  });
});
