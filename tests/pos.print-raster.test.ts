import { describe, expect, it, vi } from "vitest";
import { decodeBig5 } from "../lib/pos/big5-codec";
import { DEFAULT_PRINT_TEMPLATES, PRINT_TEMPLATE_CACHE_KEY, importPrintTemplateDocument, parsePrintTemplateDocument, refreshPrintTemplateCache, setPrintTemplateSnapshotForTests, type PrintTemplateSnapshot, type PrintTicketTemplate, type PrintTicketType } from "../lib/pos/print-template-cache";
import { buildPrintTemplateDocuments, materializePrinterBatchJobs, wrapWholeTokens } from "../lib/pos/print-raster";
import { formatPrinterJobBytes } from "../lib/pos/printer-formatter";
import { emptyPosState, normalizePosState, type PrinterBatchJob } from "../lib/pos/types";

const cacheTestState = vi.hoisted(() => ({ remoteContent: null as string | null, storage: new Map<string, string>() }));
vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: async (key: string) => cacheTestState.storage.get(key) ?? null,
    setItem: async (key: string, value: string) => { cacheTestState.storage.set(key, value); },
  },
}));
vi.mock("../lib/pos/remote-order-storage", () => ({ readRemotePrintTemplatesFile: async () => cacheTestState.remoteContent }));

const baseJob: PrinterBatchJob = {
  id: "receipt-order-1",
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

function hasBytes(bytes: Uint8Array, sequence: readonly number[]): boolean {
  return bytes.some((byte, index) => sequence.every((value, offset) => bytes[index + offset] === value));
}
function displayWidth(text: string): number {
  return Array.from(text).reduce((width, char) => width + ((char.codePointAt(0) ?? 0) <= 0xff ? 1 : 2), 0);
}
function plainBig5Text(text: string): string {
  return text
    .replace(/\x1b(?:@|3.|a.|E.|2|d.)|\x1d(?:!.|V..)|\x1c&/g, "")
    .replace(/[\x00-\x1f\x7f]/g, "");
}

const cutOnce = [0x1d, 0x56, 0x42, 0x00] as const;
const feedAndCutTail = [0x1b, 0x64, 0x06, ...cutOnce] as const;
const gsV0 = [0x1d, 0x76, 0x30] as const;

describe("原生 BIG5 模板單據列印", () => {
  it("收據模板支援 58/80mm，虛線、表頭、欄位與空值隱藏", () => {
    for (const paperWidthMm of [58, 80] as const) {
      const result = buildPrintTemplateDocuments(baseJob, snapshotFor("receipt", { paperWidthMm }));
      expect(result?.kind).toBe("receipt");
      const document = result!.documents[0]!;
      expect(document.widthDots).toBe(paperWidthMm === 58 ? 384 : 576);
      expect(document.rows.some((row) => row.type === "rule" && row.widthRatio === 0.66)).toBe(true);
      expect(document.rows.some((row) => row.text?.includes("牛肉丼飯"))).toBe(true);
      expect(document.rows.some((row) => row.text === "應收：400")).toBe(true);
      expect(document.rows.some((row) => row.text?.includes("NT$") || row.text?.includes("×"))).toBe(false);
      expect(document.rows.some((row) => row.text?.startsWith("電話："))).toBe(false);
      expect(document.rows.some((row) => row.text?.startsWith("取餐人："))).toBe(false);
    }
    expect(buildPrintTemplateDocuments(baseJob, DEFAULT_PRINT_TEMPLATES)?.documents[0]?.widthDots).toBe(384);
    expect(buildPrintTemplateDocuments({ ...baseJob, profile: { ...baseJob.profile, paperWidth: 80 } }, DEFAULT_PRINT_TEMPLATES)?.documents[0]?.widthDots).toBe(576);
  });

  it("384-dot 收據與廚房模板在 BIG5 輸出前按 30 安全欄折行並縮進置中/divider", async () => {
    const longName = "極致炙燒安格斯牛肉豪華招牌丼飯特製套餐";
    const longTitle = "超級美味招牌餐館限定品牌測試長店名";
    const receiptJob = {
      ...baseJob,
      order: { ...baseJob.order, storeName: longTitle },
      lines: [{ ...baseJob.lines[0]!, name: longName, quantity: 2 }],
    };
    const receiptTemplate = snapshotFor("receipt", { paperWidthMm: 58, rows: ["storeName", "divider", "items"] });
    const receiptDocument = buildPrintTemplateDocuments(receiptJob, receiptTemplate)!.documents[0]!;
    expect(receiptDocument.widthDots).toBe(384);
    expect(receiptDocument.rows.map((row) => row.text ?? "").join("")).toContain(longName);
    for (const row of receiptDocument.rows) {
      if (row.type !== "text" || !row.text) continue;
      const scale = Math.max(1, Math.min(8, Math.ceil((row.fontSize ?? 18) / 24)));
      const indent = Math.max(0, Math.round((row.indentDots ?? 0) / 12));
      const rightSpace = row.align === "right" ? 1 : 0;
      expect(displayWidth(row.text)).toBeLessThanOrEqual(Math.floor(32 / scale) - 2 - indent - rightSpace);
    }
    const [receiptNative] = await materializePrinterBatchJobs([receiptJob], receiptTemplate);
    const receiptText = decodeBig5(receiptNative!.payloadBytesOverride!);
    expect(receiptText).toContain(` ${"-".repeat(30)}`);
    expect(receiptText).not.toContain("-".repeat(32));
    expect(receiptText).toContain(longTitle.slice(0, 7));
    expect(receiptText).not.toContain(longTitle);

    const kitchenJob = {
      ...receiptJob,
      id: "kitchen-58",
      profile: { ...receiptJob.profile, id: "kitchen", purpose: "kitchen" as const, name: longTitle },
      printFullOrder: false,
    };
    const kitchenTemplate = snapshotFor("kitchen", { rows: ["stationName", "divider", "items"] });
    const kitchenDocument = buildPrintTemplateDocuments(kitchenJob, kitchenTemplate)!.documents[0]!;
    expect(kitchenDocument.widthDots).toBe(384);
    expect(kitchenDocument.rows.map((row) => row.text ?? "").join("")).toContain(longName);
    for (const row of kitchenDocument.rows) {
      if (row.type !== "text" || !row.text) continue;
      const scale = Math.max(1, Math.min(8, Math.ceil((row.fontSize ?? 18) / 24)));
      const indent = Math.max(0, Math.round((row.indentDots ?? 0) / 12));
      expect(displayWidth(row.text)).toBeLessThanOrEqual(Math.floor(32 / scale) - 2 - indent);
    }
    const [kitchenNative] = await materializePrinterBatchJobs([kitchenJob], kitchenTemplate);
    const kitchenText = decodeBig5(kitchenNative!.payloadBytesOverride!);
    expect(kitchenText).toContain(` ${"-".repeat(19)}`);
    expect(kitchenText).not.toContain("-".repeat(32));
    expect(plainBig5Text(kitchenText).replace(/ /g, "")).toContain(longTitle);
  });

  it("正式收據直接共用原生 formatter：置中大字、資訊小字、客製加價與單品備註，空整單備註隱藏", async () => {
    const receiptTemplate = DEFAULT_PRINT_TEMPLATES.templates.receipt;
    const richJob: PrinterBatchJob = {
      ...baseJob,
      order: { ...baseJob.order, totalAmount: 420, subtotal: 420, received: 500, change: 80, note: "" },
      lines: [{
        ...baseJob.lines[0]!,
        note: "不要香菜",
        choices: [{ groupId: "g1", groupName: "加料", optionId: "pearl", optionName: "珍珠 (+10)", unitPrice: 10, quantity: 1 }],
      }],
    };
    const [formalReceipt] = await materializePrinterBatchJobs([richJob], DEFAULT_PRINT_TEMPLATES);
    const directTestFormatterBytes = formatPrinterJobBytes({
      ...richJob,
      profile: { ...richJob.profile, fontMode: "traditional-big5" },
    }, new Date(), receiptTemplate);
    expect(formalReceipt?.payloadBytesOverride).toEqual(directTestFormatterBytes);
    expect(formalReceipt?.payloadOverride).toBe("[Native BIG5 text]");

    const bytes = formalReceipt!.payloadBytesOverride!;
    const text = decodeBig5(bytes);
    expect(text).toContain("橘點餐廳");
    expect(text).toMatch(/外帶\s+牌號 007/);
    expect(text).toContain("訂單來源：現場點餐");
    expect(text).toContain("時間：");
    expect(text).toContain("商品名稱");
    expect(text).toContain("數量");
    expect(text).toContain("小計");
    expect(text).toContain("牛肉丼飯");
    expect(text).toContain("珍珠 (+10)");
    expect(text).toContain("420");
    expect(text).toContain("不要香菜");
    expect(text).toContain("應收：");
    expect(text).toContain("實收：");
    expect(text).toContain("找零：");
    expect(text).not.toContain("整單備註：");
    expect(text).not.toContain("NT$");
    expect(text).not.toContain("×");
    expect(hasBytes(bytes, [0x1d, 0x21, 0x11])).toBe(true);
    expect(Array.from(bytes.slice(-7))).toEqual(feedAndCutTail);
    expect(hasBytes(bytes, gsV0)).toBe(false);
  });

  it("收據格式遵循模板 blocks/fields 排序與可見度", async () => {
    const template = snapshotFor("receipt", {
      rows: ["orderContext", "storeName", "items", "amountDue"],
      fields: { source: false, time: false, totalQuantity: false, received: false, change: false },
    });
    const [job] = await materializePrinterBatchJobs([baseJob], template);
    const text = decodeBig5(job!.payloadBytesOverride!);
    expect(text.indexOf("外帶")).toBeLessThan(text.indexOf("橘點餐廳"));
    expect(text.indexOf("橘點餐廳")).toBeLessThan(text.indexOf("牛肉丼飯"));
    expect(text).not.toContain("訂單來源：");
    expect(text).not.toContain("時間：");
    expect(text).not.toContain("實收：");
    expect(text).not.toContain("找零：");
  });

  it("掛單保留未結帳狀態；廚房整單與每品一切遵循模板總數開關", () => {
    const hold = buildPrintTemplateDocuments({ ...baseJob, order: { ...baseJob.order, precheckout: true } }, snapshotFor("hold", {}));
    expect(hold?.kind).toBe("hold");
    expect(hold?.documents[0]?.rows.some((row) => row.text === "付款：尚未結帳")).toBe(true);
    expect(hold?.documents[0]?.rows.some((row) => row.text?.includes("條碼"))).toBe(false);

    const kitchenJob = {
      ...baseJob,
      profile: { ...baseJob.profile, id: "kitchen", name: "熱炒廚房機", purpose: "kitchen" as const },
      printFullOrder: false,
    };
    const whole = buildPrintTemplateDocuments(kitchenJob, snapshotFor("kitchen", {}));
    expect(whole?.documents).toHaveLength(1);
    expect(whole?.documents[0]?.rows.some((row) => row.text?.includes("熱炒廚房機"))).toBe(true);
    expect(whole?.documents[0]?.rows.some((row) => row.text?.includes("總數量：2"))).toBe(true);
    const hiddenQuantity = buildPrintTemplateDocuments(kitchenJob, snapshotFor("kitchen", { fields: { totalQuantity: false } }));
    expect(hiddenQuantity?.documents[0]?.rows.some((row) => row.text?.includes("總數量："))).toBe(false);
    const each = buildPrintTemplateDocuments(kitchenJob, snapshotFor("kitchen", { cutMode: "one-item-one-cut" }));
    expect(each?.documents).toHaveLength(2);
    expect(each?.documents.every((document) => document.rows.some((row) => row.text?.includes("牛肉丼飯 1")))).toBe(true);
    expect(each?.documents.every((document) => document.rows.some((row) => row.text === "總數量：1"))).toBe(true);
  });

  it("叫號單使用 BIG5 原生 bytes、置中大字與一次走紙切紙", async () => {
    const result = buildPrintTemplateDocuments({ ...baseJob, ticketType: "pickup-ticket" }, snapshotFor("callNumber", {}));
    expect(result?.kind).toBe("callNumber");
    const texts = result!.documents[0]!.rows.filter((row) => row.type === "text");
    expect(texts.some((row) => row.text === "橘點餐廳")).toBe(true);
    expect(texts.some((row) => row.text === "取餐號 007" && row.align === "center" && (row.fontSize ?? 0) >= 60)).toBe(true);
    expect(texts.some((row) => row.text === "應收總數：400")).toBe(true);
    expect(texts.some((row) => row.text?.startsWith("時間："))).toBe(true);
    const [native] = await materializePrinterBatchJobs([{ ...baseJob, ticketType: "pickup-ticket" }], DEFAULT_PRINT_TEMPLATES);
    const bytes = native!.payloadBytesOverride!;
    expect(hasBytes(bytes, [0x1d, 0x21, 0x22])).toBe(true);
    expect(Array.from(bytes.slice(-7))).toEqual(feedAndCutTail);
    expect(hasBytes(bytes, gsV0)).toBe(false);
  });

  it("標籤維持 TSPL 原生文字與單品序號，不混入 ESC/POS 光柵或切紙指令", () => {
    for (const [labelWidthMm, labelHeightMm] of [[40, 30], [50, 30], [35, 25]] as const) {
      const job = {
        ...baseJob,
        profile: { ...baseJob.profile, id: "label", name: "貼紙機", purpose: "label" as const, mode: "tspl" as const, labelWidthMm, labelHeightMm },
        printFullOrder: false,
        lines: [{ ...baseJob.lines[0]!, quantity: 5 }],
      };
      const documents = buildPrintTemplateDocuments(job, snapshotFor("label", { labelWidthMm, labelHeightMm }));
      expect(documents?.documents).toHaveLength(5);
      expect(documents?.documents[0]?.widthDots).toBe(labelWidthMm * 8);
      expect(documents?.documents[0]?.heightDots).toBe(labelHeightMm * 8);
      expect(documents?.documents[0]?.rows.some((row) => row.text === "(1/5)")).toBe(true);
      expect(documents?.documents[4]?.rows.some((row) => row.text === "(5/5)")).toBe(true);
      expect(documents?.documents[0]?.rows.some((row) => row.text === "200")).toBe(true);
    }
  });

  it("客製詞組只在 token 邊界換行，不會拆開超寬 token", () => {
    const tokens = ["微辣完整客製詞組", "少冰", "加珍珠"];
    const rows = wrapWholeTokens(tokens, 100, 16);
    expect(rows.map((row) => row.text)).toEqual(["微辣完整客製詞組", "少冰、加珍珠"]);
    expect(wrapWholeTokens(["整個客製詞組"], 20, 16)[0]?.text).toBe("整個客製詞組");
  });

  it("非 BIG5 字元明確拒印，不存在 GS v 0 renderer fallback", async () => {
    const foreignJob = { ...baseJob, lines: [{ ...baseJob.lines[0]!, name: "牛肉丼飯 ก๋วยเตี๋ยว" }] };
    await expect(materializePrinterBatchJobs([foreignJob], DEFAULT_PRINT_TEMPLATES)).rejects.toThrow("無法以 BIG5 原生文字完整編碼");
  });

  it("per_item 將每份廚房單拆成獨立原生 BIG5 job；總部模板優先於本機後備", async () => {
    const kitchenJob = { ...baseJob, id: "kitchen-per-item", profile: { ...baseJob.profile, id: "kitchen", name: "熱炒廚房機", purpose: "kitchen" as const }, printFullOrder: false };
    const fallbackJobs = await materializePrinterBatchJobs([kitchenJob], DEFAULT_PRINT_TEMPLATES, "one-item-one-cut");
    expect(fallbackJobs).toHaveLength(2);
    expect(fallbackJobs.map((job) => job.id)).toEqual(["kitchen-per-item:ticket:1", "kitchen-per-item:ticket:2"]);
    for (const job of fallbackJobs) {
      const bytes = job.payloadBytesOverride!;
      const text = decodeBig5(bytes);
      expect(text).toContain("熱炒廚房機");
      expect(text).toContain("總數量：1");
      expect(Array.from(bytes.slice(-7))).toEqual(feedAndCutTail);
      expect(hasBytes(bytes, gsV0)).toBe(false);
      let cuts = 0;
      for (let index = 0; index <= bytes.length - cutOnce.length; index += 1) {
        if (cutOnce.every((value, offset) => bytes[index + offset] === value)) cuts += 1;
      }
      expect(cuts).toBe(1);
    }

    const hqSnapshot = parsePrintTemplateDocument({ templates: { kitchen: { cutMode: "whole_order" } } })!;
    expect(hqSnapshot.templates.kitchen.cutModeConfigured).toBe(true);
    const hqJobs = await materializePrinterBatchJobs([kitchenJob], hqSnapshot, "one-item-one-cut");
    expect(hqJobs).toHaveLength(1);
    expect(decodeBig5(hqJobs[0]!.payloadBytesOverride!)).toContain("總數量：2");
  });

  it("模板 enabled 關閉時不物化列印；blocks 與欄位 visibility 可用", async () => {
    const disabledSnapshot = snapshotFor("receipt", { enabled: false });
    await expect(materializePrinterBatchJobs([baseJob], disabledSnapshot)).resolves.toEqual([]);
    const parsed = parsePrintTemplateDocument({
      templates: {
        receipt: {
          blocks: [{ field: "items", enabled: true }, { field: "amountDue", visible: false }],
          fields: { storeName: { enabled: false } },
        },
      },
    });
    expect(parsed?.templates.receipt.rows.slice(0, 2)).toEqual(["items", "amountDue"]);
    expect(parsed?.templates.receipt.fields.storeName).toBe(false);
    expect(parsed?.templates.receipt.fields.amountDue).toBe(false);
  });

  it("共享模板解析保留 separators；updatedAt/hash 變更刷新快取，缺檔時沿用最後有效快取", async () => {
    const parsed = parsePrintTemplateDocument({ updatedAt: 7, templates: { receipt: { rows: ["storeName", "divider", "items", "divider", "amountDue"] }, kitchen: { cutMode: "per_item" } } });
    expect(parsed?.templates.receipt.rows).toEqual(["storeName", "divider", "items", "divider", "amountDue"]);
    expect(parsed?.templates.kitchen.cutMode).toBe("one-item-one-cut");
    expect(parsed?.templates.kitchen.cutModeConfigured).toBe(true);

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

  it("菜單snapshot內嵌printTemplates通過同一解析器並持久化更新", async () => {
    setPrintTemplateSnapshotForTests(DEFAULT_PRINT_TEMPLATES);
    cacheTestState.storage.clear();
    const imported = await importPrintTemplateDocument({
      updatedAt: "2026-12-26T08:00:00.000Z",
      templates: {
        receipt: { enabled: false, paperWidthMm: 58, blocks: ["storeName", "items"] },
        kitchen: { cutMode: "per_item", fields: { totalQuantity: false } },
        hold: { enabled: true }, callNumber: { enabled: true }, label: { enabled: true },
      },
    });
    expect(imported?.templates.receipt).toMatchObject({ enabled: false, paperWidthMm: 58, rows: ["storeName", "items"] });
    expect(imported?.templates.kitchen).toMatchObject({ cutMode: "one-item-one-cut", fields: { totalQuantity: false } });
    expect(cacheTestState.storage.has(PRINT_TEMPLATE_CACHE_KEY)).toBe(true);
    await expect(importPrintTemplateDocument({ unrelated: true })).resolves.toBeNull();
  });

  it("廚房裁切後備為本機持久欄位，舊資料預設整單且 per_item 備份還原保留一品一切", () => {
    expect(normalizePosState(emptyPosState).kitchenCutMode).toBe("whole-order");
    expect(normalizePosState({ ...emptyPosState, kitchenCutMode: "one-item-one-cut" }).kitchenCutMode).toBe("one-item-one-cut");
    expect(normalizePosState({ ...emptyPosState, kitchenCutMode: "per_item" as never }).kitchenCutMode).toBe("one-item-one-cut");
    expect(normalizePosState({ ...emptyPosState, kitchenCutMode: "whole_order" as never }).kitchenCutMode).toBe("whole-order");
  });
});
