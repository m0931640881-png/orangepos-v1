import { Buffer } from "buffer";
import { describe, expect, it, vi } from "vitest";
vi.mock("react-native", () => ({ Platform: { OS: "android" }, Linking: { canOpenURL: vi.fn(), openURL: vi.fn() } }));
import { buildRawBtBase64Uri, buildRawBtTextUri, dispatchRawBtUri, formatReceiptText } from "../lib/pos/rawbt";
import { buildTsplLabels } from "../lib/pos/printer-commands";

describe("RawBT URI bridge", () => {
  it("preserves Traditional Chinese as UTF-8 Base64 ESC/POS bytes", () => {
    const bytes = Buffer.from("橘點 POS\n\n\n", "utf8");
    const uri = buildRawBtBase64Uri(bytes);
    expect(uri).toBe(`rawbt:base64,${bytes.toString("base64")}`);
    expect(Buffer.from(uri.slice("rawbt:base64,".length), "base64").toString("utf8")).toBe("橘點 POS\n\n\n");
  });
  it("wraps a Traditional Chinese TSPL product label in RawBT raw-byte Base64 URI", async () => {
    const bytes = await buildTsplLabels([{ name: "珍珠奶茶", choices: ["半糖", "加珍珠 × 2"] }], {
      size: "40x30",
      encoding: "UTF-8",
      template: { showProductName: true, showPrice: false, showBarcode: false, fontSize: "small", alignment: "left" },
      encoder: async (text) => new TextEncoder().encode(text),
    });
    const uri = buildRawBtBase64Uri(bytes);
    expect(uri.startsWith("rawbt:base64,")).toBe(true);
    const decoded = Buffer.from(uri.slice("rawbt:base64,".length), "base64").toString("utf8");
    expect(decoded).toContain("SIZE 40 mm, 30 mm");
    expect(decoded).toContain("GAP 2 mm, 0");
    expect(decoded).toContain('"珍珠奶茶"');
    expect(decoded).toContain('"客製：半糖、加珍珠 × 2"');
    expect(decoded).toContain("PRINT 1\n");
  });
  it("formats store, table, details, totals, payment, and required feed newlines", () => {
    const order = { id: "1", number: "D001", createdAt: "2026-01-02T03:04:05.000Z", mode: "內用" as const, tableName: "A3", pickupNumber: "001", lines: [{ id: "l1", productId: "p1", name: "珍珠奶茶", unitPrice: 60, quantity: 2, choices: [{ groupId: "g", groupName: "甜度", optionId: "o", optionName: "半糖", unitPrice: 0, quantity: 1 }] }], subtotal: 120, payments: [{ method: "現金", amount: 150 }], received: 150, change: 30, note: "" };
    const text = formatReceiptText(order, "橘點測試店");
    expect(text).toContain("橘點測試店");
    expect(text).toContain("A3");
    expect(text).toContain("珍珠奶茶 x2");
    expect(text).toContain("半糖");
    expect(text).toContain("NT$ 120");
    expect(text.endsWith("\n\n\n")).toBe(true);
  });
  it("URL-encodes text and preserves trailing receipt feed newlines", () => {
    const uri = buildRawBtTextUri("店名\n品項\n\n\n");
    expect(uri.startsWith("rawbt:")).toBe(true);
    expect(decodeURIComponent(uri.slice("rawbt:".length))).toBe("店名\n品項\n\n\n");
  });
  it("checks scheme availability before opening and gives actionable failure", async () => {
    const openURL = vi.fn(async () => undefined);
    const canOpenURL = vi.fn(async () => true);
    await dispatchRawBtUri("rawbt:test", { platform: "android", canOpenURL, openURL });
    expect(canOpenURL).toHaveBeenCalledWith("rawbt:");
    expect(openURL).toHaveBeenCalledWith("rawbt:test");
    await expect(dispatchRawBtUri("rawbt:test", { platform: "android", canOpenURL: async () => false, openURL })).rejects.toThrow("無法開啟 RawBT");
  });
});
