import { deflateSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_PRINT_TEMPLATES, PRINT_TEMPLATE_CACHE_KEY, parsePrintTemplateDocument, refreshPrintTemplateCache, setPrintTemplateSnapshotForTests, type PrintTemplateSnapshot, type PrintTicketTemplate, type PrintTicketType } from "../lib/pos/print-template-cache";
import { buildRasterDocuments, encodeGsV0Raster, pngBase64ToGsV0, rasterizePrinterBatchJobs, wrapWholeTokens } from "../lib/pos/print-raster";
import type { PrinterBatchJob } from "../lib/pos/types";

const cacheTestState = vi.hoisted(() => ({ remoteContent: null as string | null, storage: new Map<string, string>() }));
vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: async (key: string) => cacheTestState.storage.get(key) ?? null,
    setItem: async (key: string, value: string) => { cacheTestState.storage.set(key, value); },
  },
}));
vi.mock("../lib/pos/remote-order-storage", () => ({ readRemotePrintTemplatesFile: async () => cacheTestState.remoteContent }));

const baseJob: PrinterBatchJob = {
  id: "raster-order-1",
  profile: { id: "counter", name: "櫃檯收據機", purpose: "receipt", mode: "escpos", connection: "network", paperWidth: 58 },
  order: {
    id: "order-1", number: "A01", createdAt: "2026-12-23T02:30:00.000Z", mode: "外帶", pickupNumber: "007",
    phoneNumber: "", customerName: "", pickupTime: "", note: "", received: 500, change: 100, subtotal: 400,
    discountAmount: 0, discountLabel: "", totalAmount: 400, storeName: "橘點餐廳", sourceLabel: "現場點餐",
  },
  lines: [{ id: "line-1", productId: "p1", name: "牛肉丼飯", unitPrice: 200, quantity: 2, choices: [{ groupId: "g1", groupName: "辣度", optionId: "mild", optionName: "微辣完整客製詞組", unitPrice: 0, quantity: 1 }] }],
  printFullOrder: true,
};

function snapshotFor(kind: PrintTicketType, update: Partial<PrintTicketTemplate>): PrintTemplateSnapshot {
  return {
    ...DEFAULT_PRINT_TEMPLATES,
    templates: {
      ...DEFAULT_PRINT_TEMPLATES.templates,
      [kind]: { ...DEFAULT_PRINT_TEMPLATES.templates[kind], ...update },
    },
  } as PrintTemplateSnapshot;
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = new TextEncoder().encode(type);
  const body = new Uint8Array(typeBytes.length + data.length);
  body.set(typeBytes);
  body.set(data, typeBytes.length);
  const chunk = new Uint8Array(12 + data.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length);
  chunk.set(body, 4);
  view.setUint32(8 + data.length, crc32(body));
  return chunk;
}
function onePixelPngBase64(): string {
  const signature = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Uint8Array.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]);
  const image = Uint8Array.from([0, 0, 0, 0, 255]);
  const chunks = [signature, pngChunk("IHDR", ihdr), pngChunk("IDAT", new Uint8Array(deflateSync(image))), pngChunk("IEND", new Uint8Array())];
  const output = new Uint8Array(chunks.reduce((sum, item) => sum + item.length, 0));
  let offset = 0;
  for (const chunk of chunks) { output.set(chunk, offset); offset += chunk.length; }
  return Buffer.from(output).toString("base64");
}

describe("共享模板和 GS v 0 光柵單據", () => {
  it("收據支援 58/80mm，空欄連同前綴隱藏並保留 66% 虛線與應收明細", () => {
    for (const paperWidthMm of [58, 80] as const) {
      const result = buildRasterDocuments(baseJob, snapshotFor("receipt", { paperWidthMm }));
      expect(result?.kind).toBe("receipt");
      const document = result!.documents[0]!;
      expect(document.widthDots).toBe(paperWidthMm === 58 ? 384 : 576);
      expect(document.rows.some((row) => row.type === "rule" && row.widthRatio === 0.66)).toBe(true);
      expect(document.rows.some((row) => row.text?.includes("牛肉丼飯"))).toBe(true);
      expect(document.rows.some((row) => row.text?.includes("NT$ 400"))).toBe(true);
      expect(document.rows.some((row) => row.text?.startsWith("電話："))).toBe(false);
      expect(document.rows.some((row) => row.text?.startsWith("取餐人："))).toBe(false);
    }
    expect(buildRasterDocuments(baseJob, DEFAULT_PRINT_TEMPLATES)?.documents[0]?.widthDots).toBe(384);
    expect(buildRasterDocuments({ ...baseJob, profile: { ...baseJob.profile, paperWidth: 80 } }, DEFAULT_PRINT_TEMPLATES)?.documents[0]?.widthDots).toBe(576);
  });

  it("掛單無條碼，明確列印付款未結帳；廚房含印表機名稱與總數且支援每品一切", () => {
    const hold = buildRasterDocuments({ ...baseJob, order: { ...baseJob.order, precheckout: true } }, snapshotFor("hold", {}));
    expect(hold?.kind).toBe("hold");
    expect(hold?.documents[0]?.rows.some((row) => row.text === "付款：尚未結帳")).toBe(true);
    expect(hold?.documents[0]?.rows.some((row) => row.text?.includes("條碼"))).toBe(false);

    const kitchenJob = {
      ...baseJob,
      profile: { ...baseJob.profile, id: "kitchen", name: "熱炒廚房機", purpose: "kitchen" as const },
      printFullOrder: false,
    };
    const whole = buildRasterDocuments(kitchenJob, snapshotFor("kitchen", {}));
    expect(whole?.documents).toHaveLength(1);
    expect(whole?.documents[0]?.rows.some((row) => row.text?.includes("熱炒廚房機"))).toBe(true);
    expect(whole?.documents[0]?.rows.some((row) => row.text?.includes("商品總數：2 份"))).toBe(true);
    const each = buildRasterDocuments(kitchenJob, snapshotFor("kitchen", { cutMode: "one-item-one-cut" }));
    expect(each?.documents).toHaveLength(2);
    expect(each?.documents.every((document) => document.rows.some((row) => row.text?.includes("×1")))).toBe(true);
  });

  it("叫號單顯示店名、牌號、應收與時間，牌號字級特大且置中", () => {
    const result = buildRasterDocuments({ ...baseJob, ticketType: "pickup-ticket" }, snapshotFor("callNumber", {}));
    expect(result?.kind).toBe("callNumber");
    const texts = result!.documents[0]!.rows.filter((row) => row.type === "text");
    expect(texts.some((row) => row.text === "橘點餐廳")).toBe(true);
    expect(texts.some((row) => row.text === "取餐號 007" && row.align === "center" && (row.fontSize ?? 0) >= 60)).toBe(true);
    expect(texts.some((row) => row.text?.includes("應收總數：NT$ 400"))).toBe(true);
    expect(texts.some((row) => row.text?.startsWith("時間："))).toBe(true);
  });

  it("標籤支援三種尺寸、單品金額與 (1/5) 序號", () => {
    for (const [labelWidthMm, labelHeightMm] of [[40, 30], [50, 30], [35, 25]] as const) {
      const job = {
        ...baseJob,
        profile: { ...baseJob.profile, id: "label", name: "貼紙機", purpose: "label" as const, mode: "tspl" as const, labelWidthMm, labelHeightMm },
        printFullOrder: false,
        lines: [{ ...baseJob.lines[0]!, quantity: 5 }],
      };
      const result = buildRasterDocuments(job, snapshotFor("label", { labelWidthMm, labelHeightMm }));
      expect(result?.documents).toHaveLength(5);
      expect(result?.documents[0]?.widthDots).toBe(labelWidthMm * 8);
      expect(result?.documents[0]?.heightDots).toBe(labelHeightMm * 8);
      expect(result?.documents[0]?.rows.some((row) => row.text === "(1/5)")).toBe(true);
      expect(result?.documents[4]?.rows.some((row) => row.text === "(5/5)")).toBe(true);
      expect(result?.documents[0]?.rows.some((row) => row.text === "NT$ 200")).toBe(true);
    }
  });

  it("客製詞組只在 token 邊界換行，不會拆開超寬 token", () => {
    const tokens = ["微辣完整客製詞組", "少冰", "加珍珠"];
    const rows = wrapWholeTokens(tokens, 100, 16);
    expect(rows.map((row) => row.text)).toEqual(["微辣完整客製詞組", "少冰、加珍珠"]);
    expect(wrapWholeTokens(["整個客製詞組"], 20, 16)[0]?.text).toBe("整個客製詞組");
  });

  it("GS v 0 header 以 little-endian rowBytes/height 編碼，點陣列以 MSB-first 並補齊至 byte", () => {
    const rgba = new Uint8Array(9 * 4);
    for (let x = 0; x < 9; x += 1) { rgba[x * 4] = 255; rgba[x * 4 + 1] = 255; rgba[x * 4 + 2] = 255; rgba[x * 4 + 3] = 255; }
    for (const x of [0, 8]) { rgba[x * 4] = 0; rgba[x * 4 + 1] = 0; rgba[x * 4 + 2] = 0; }
    const bytes = encodeGsV0Raster(9, 1, rgba, 0);
    expect(Array.from(bytes.slice(0, 8))).toEqual([0x1d, 0x76, 0x30, 0x00, 2, 0, 1, 0]);
    expect(Array.from(bytes.slice(8))).toEqual([0x80, 0x80]);
  });

  it("PNG decode 到 GS v 0 從 SVG renderer 回傳的 base64 可直接完成純 JS 編碼", () => {
    expect(Array.from(pngBase64ToGsV0(onePixelPngBase64(), 0))).toEqual([0x1d, 0x76, 0x30, 0x00, 1, 0, 1, 0, 0x80]);
  });

  it("整合 raster materializer 輸出 GS v 0 原始 payload、每張走紙切紙且不改 transport", async () => {
    const [job] = await rasterizePrinterBatchJobs([baseJob], DEFAULT_PRINT_TEMPLATES, async () => onePixelPngBase64());
    expect(job?.payloadOverride).toBe("[GS v 0 raster]");
    expect(job?.payloadBytesOverride).toBeInstanceOf(Uint8Array);
    expect(Array.from(job!.payloadBytesOverride!.slice(0, 2))).toEqual([0x1b, 0x40]);
    expect(Array.from(job!.payloadBytesOverride!.slice(2, 6))).toEqual([0x1d, 0x76, 0x30, 0x00]);
    expect(Array.from(job!.payloadBytesOverride!.slice(-7))).toEqual([0x1b, 0x64, 0x04, 0x1d, 0x56, 0x42, 0x00]);
  });

  it("共享模板解析保留 separators；updatedAt/hash 變更刷新快取，缺檔時沿用最後有效快取", async () => {
    const parsed = parsePrintTemplateDocument({ updatedAt: 7, templates: { receipt: { rows: ["storeName", "divider", "items", "divider", "amountDue"] } } });
    expect(parsed?.templates.receipt.rows).toEqual(["storeName", "divider", "items", "divider", "amountDue"]);

    setPrintTemplateSnapshotForTests(DEFAULT_PRINT_TEMPLATES);
    cacheTestState.storage.clear();
    cacheTestState.remoteContent = JSON.stringify({ updatedAt: 100, templates: { receipt: { paperWidthMm: 58 } } });
    const first = await refreshPrintTemplateCache();
    expect(first.updatedAt).toBe(100);
    expect(first.templates.receipt.paperWidthMm).toBe(58);
    expect(cacheTestState.storage.has(PRINT_TEMPLATE_CACHE_KEY)).toBe(true);

    cacheTestState.remoteContent = JSON.stringify({ updatedAt: 100, templates: { receipt: { paperWidthMm: 58, footerFreeText: "新版" } } });
    const changed = await refreshPrintTemplateCache();
    expect(changed.contentHash).not.toBe(first.contentHash);
    expect(changed.templates.receipt.footerFreeText).toBe("新版");

    cacheTestState.remoteContent = null;
    await expect(refreshPrintTemplateCache()).resolves.toEqual(changed);
  });
});
