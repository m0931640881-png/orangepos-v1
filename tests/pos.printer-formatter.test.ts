import { describe, expect, it } from "vitest";
import {
  formatPrinterJob,
  formatPrinterJobBytes,
  preparePrinterBatch,
} from "../lib/pos/printer-formatter";
import { decodeBig5 } from "../lib/pos/big5-codec";
import type { PrinterBatchJob } from "../lib/pos/types";

const baseJob: PrinterBatchJob = {
  id: "job-1",
  profile: {
    id: "counter",
    name: "櫃檯總單機",
    mode: "escpos",
    connection: "network",
    paperWidth: 58,
  },
  order: {
    id: "order-1",
    number: "A-102",
    createdAt: "2026-11-27T12:30:00.000Z",
    mode: "內用",
    tableName: "A03",
    phoneNumber: "0912345678",
    pickupNumber: "07",
    note: "少辣",
    received: 500,
    change: 190,
    totalAmount: 310,
    storeName: "橘點餐廳",
    storePhone: "02-12345678",
    storeAddress: "台北市中山區",
  },
  lines: [
    {
      id: "line-1",
      productId: "tea",
      name: "珍珠奶茶",
      unitPrice: 75,
      quantity: 2,
      choices: [
        {
          groupId: "ice",
          groupName: "冰量",
          optionId: "less",
          optionName: "少冰",
          unitPrice: 0,
          quantity: 1,
        },
      ],
    },
  ],
  printFullOrder: true,
};

describe("共用印表機 formatter", () => {
  it("為 58 mm 收據輸出無貨幣符號的中字金額與縮排列印 ESC/POS 命令", () => {
    const receipt = formatPrinterJob(
      baseJob,
      new Date("2026-11-27T12:30:00.000Z"),
    );
    expect(receipt).toContain("\x1b@");
    expect(receipt).toContain("橘點餐廳");
    expect(receipt).toContain("桌號 A03");
    expect(receipt).toContain("牌號 07");
    expect(receipt).not.toContain("電話：0912345678");
    expect(receipt).toContain("少冰");
    expect(receipt).not.toContain("冰量");
    expect(receipt).toContain("應收：310");
    expect(receipt).toContain("找零：190");
    expect(receipt).not.toContain("$");
    expect(receipt).toContain("\x1bE\x01珍珠奶茶");
    expect(receipt).toContain("\x1bE\x01   2");
    expect(receipt).toMatch(/\x1d!\x10\x1bE\x01[^\n]*應收：310/);
    expect(receipt.startsWith("\x1b@\x1c&")).toBe(true);
    expect(receipt.endsWith("\x1b\x64\x03\x1d\x56\x42\x00")).toBe(true);
  });

  it("掛單收據標示尚未結帳，不輸出實收或找零金額", () => {
    const receipt = formatPrinterJob({ ...baseJob, order: { ...baseJob.order, precheckout: true } });
    expect(receipt).toContain("付款：尚未結帳");
    expect(receipt).not.toContain("實收：500");
    expect(receipt).not.toContain("找零：190");
  });

  it("只在電話單的收據與廚房單顯示訂單電話", () => {
    const phoneOrder = {
      ...baseJob,
      order: { ...baseJob.order, mode: "電話" as const },
    };
    expect(formatPrinterJob(phoneOrder)).toContain("電話：0912345678");
    expect(
      formatPrinterJob({ ...phoneOrder, printFullOrder: false }),
    ).toContain("電話：0912345678");
    expect(formatPrinterJob(baseJob)).not.toContain("電話：0912345678");
  });

  it("所有客製只列印選項文字，不列印客製群組名稱", () => {
    const spicyJob: PrinterBatchJob = {
      ...baseJob,
      lines: [
        {
          ...baseJob.lines[0],
          choices: [
            {
              ...baseJob.lines[0].choices[0],
              groupName: "辣度",
              optionName: "微辣",
            },
          ],
        },
      ],
    };
    const receipt = formatPrinterJob(spicyJob);
    expect(receipt).toContain("微辣");
    expect(receipt).not.toContain("辣度");
    expect(formatPrinterJob(baseJob)).not.toContain("冰量");

    const label = formatPrinterJob({
      ...spicyJob,
      profile: {
        id: "spicy-label",
        name: "貼紙機",
        mode: "tspl",
        connection: "usb",
        labelWidthMm: 40,
        labelHeightMm: 30,
        labelGapMm: 2,
      },
    });
    expect(label).toContain('"微辣"');
    expect(label).not.toContain("辣度");
    expect(
      formatPrinterJob({
        ...baseJob,
        profile: {
          id: "choices-label",
          name: "貼紙機",
          mode: "tspl",
          connection: "usb",
          labelWidthMm: 40,
          labelHeightMm: 30,
          labelGapMm: 2,
        },
      }),
    ).not.toContain("冰量");
  });

  it("ESC/POS 紙寬、放大字級、左邊距與上方進紙會改變同一 formatter 指令", () => {
    const adjusted = formatPrinterJob({
      ...baseJob,
      profile: {
        ...baseJob.profile,
        paperWidth: 80,
        receiptTitleSize: "doubleWidthHeight",
        receiptItemSize: "doubleHeight",
        receiptLeftMarginSpaces: 3,
        receiptTopFeedLines: 2,
      },
    });
    expect(adjusted).toContain("\x1b@\x1c&\n\n");
    expect(adjusted).toContain("\x1d!\x11");
    expect(adjusted).toContain("\x1d!\x10");
    expect(adjusted).toContain("   時間：");
    expect(adjusted).not.toEqual(
      formatPrinterJob({
        ...baseJob,
        profile: {
          ...baseJob.profile,
          paperWidth: 80,
          receiptTitleSize: "standard",
          receiptItemSize: "standard",
          receiptLeftMarginSpaces: 0,
          receiptTopFeedLines: 0,
        },
      }),
    );
  });

  it("放大標題與品項先依放大高度換行，再復原字級以推移後續 Y 位置", () => {
    const receipt = formatPrinterJob({
      ...baseJob,
      profile: {
        ...baseJob.profile,
        receiptTitleSize: "doubleWidthHeight",
        receiptItemSize: "doubleHeight",
      },
    });

    expect(receipt).toMatch(
      /\x1d!\x11\x1bE\x01[^\n]*橘點餐廳\n\x1d!\x00\x1bE\x00/,
    );
    expect(receipt).toMatch(
      /\x1d!\x10\x1bE\x01[^\n]*珍珠奶茶[^\n]*\n\x1d!\x00\x1bE\x00/,
    );
  });

  it("廚房單隱藏價格並保留客製內容與數量", () => {
    const kitchen = formatPrinterJob({
      ...baseJob,
      profile: { ...baseJob.profile, name: "吧台機" },
      printFullOrder: false,
    });
    expect(kitchen).toContain("吧台機");
    expect(kitchen).toContain("牌號 07");
    expect(kitchen).toContain("珍珠奶茶 x 2");
    expect(kitchen).toContain("少冰");
    expect(kitchen).not.toContain("$");
    expect(kitchen).not.toContain("$75");
  });

  it("外帶 ESC/POS 單保留原有牌號輸出", () => {
    const takeaway = formatPrinterJob({
      ...baseJob,
      order: { ...baseJob.order, mode: "外帶", tableName: undefined },
    });
    expect(takeaway).toContain("外帶");
    expect(takeaway).toContain("牌號 07");
  });

  it("收據與廚房單最上方以放大粗體顯示原站代印標記", () => {
    const delegated = { ...baseJob, delegatedFromName: "原廚房 2 站" };
    const receipt = formatPrinterJob(delegated);
    const kitchen = formatPrinterJob({ ...delegated, printFullOrder: false });
    expect(receipt).toContain("【代印：原廚房 2 站】");
    expect(kitchen).toContain("【代印：原廚房 2 站】");
    expect(receipt.indexOf("【代印：原廚房 2 站】")).toBeLessThan(
      receipt.indexOf("橘點餐廳"),
    );
  });

  it("收據及廚房單可各自以細體輸出標題與品項 ESC/POS 指令", () => {
    const regularProfile = {
      ...baseJob.profile,
      receiptTitleWeight: "regular" as const,
      receiptItemWeight: "regular" as const,
    };
    const receipt = formatPrinterJob({
      ...baseJob,
      profile: regularProfile,
      printFullOrder: true,
    });
    const kitchen = formatPrinterJob({
      ...baseJob,
      profile: { ...regularProfile, name: "吧台機" },
      printFullOrder: false,
    });
    expect(receipt).toMatch(/\x1bE\x00 *橘點餐廳/);
    expect(receipt).toContain("\x1bE\x00珍珠奶茶");
    expect(kitchen).toMatch(/\x1bE\x00 *吧台機/);
    expect(kitchen).toContain("\x1bE\x00珍珠奶茶 x 2");
  });

  it("TSPL 標籤使用可調尺寸及 CRLF，並依商品數量逐張輸出序號", () => {
    const tspl = formatPrinterJob({
      ...baseJob,
      profile: {
        id: "label",
        name: "貼紙機",
        mode: "tspl",
        connection: "usb",
        labelWidthMm: 40,
        labelHeightMm: 30,
        labelGapMm: 2,
        labelXOffsetMm: -1,
        labelYOffsetMm: 2,
      },
    });
    expect(tspl.startsWith("SIZE 40 mm,30 mm\r\nGAP 2 mm,0 mm\r\n")).toBe(true);
    expect(tspl).not.toContain("電話：02-12345678");
    expect(tspl).toContain('"牌號：07"');
    expect(tspl).toContain(',1,2,"75"');
    expect(tspl).not.toContain("$");
    expect(tspl).not.toContain("NT$");
    expect(tspl).toContain("BAR ");
    expect(tspl).not.toContain("地址：");
    expect(tspl).toContain("(1/2)");
    expect(tspl).toContain("(2/2)");
    expect(tspl.match(/PRINT 1,1\r\n/g)).toHaveLength(2);
    expect(tspl.replace(/\r\n/g, "")).not.toContain("\n");
  });

  it("TSPL 的文字與分隔線座標均以 offset mm × 8 dots 偏移，底部同列電話與序號", () => {
    const tspl = formatPrinterJob({
      ...baseJob,
      order: { ...baseJob.order, mode: "電話" },
      profile: {
        id: "label-offset",
        name: "貼紙機",
        mode: "tspl",
        connection: "usb",
        labelWidthMm: 40,
        labelHeightMm: 30,
        labelGapMm: 2,
        labelXOffsetMm: 1,
        labelYOffsetMm: -2,
      },
    });
    expect(tspl).toContain('TEXT 24,0,"TST24.BF2",0,1,1,"橘點餐廳"');
    expect(tspl).toContain('TEXT 24,56,"TST24.BF2",0,1,2,"珍珠奶茶"');
    expect(tspl).toContain('TEXT 24,184,"TST24.BF2",0,1,1,"電話：02-12345678"');
    expect(tspl).toContain('BAR 24,180,6,1\r\n');
    expect(tspl).toContain("DIRECTION 1\r\nCODEPAGE 950\r\nCLS\r\n");
  });

  it("拒絕在貼紙高度不足時默默重疊放大客製與底部欄位", () => {
    expect(() =>
      formatPrinterJob({
        ...baseJob,
        profile: {
          id: "label-too-large",
          name: "貼紙機",
          mode: "tspl",
          connection: "usb",
          labelWidthMm: 35,
          labelHeightMm: 25,
          labelGapMm: 2,
          labelPickupScale: "2x2",
          labelProductScale: "2x2",
          labelChoicesScale: "2x2",
          labelFooterScale: "2x2",
        },
      }),
    ).toThrow("無法容納");
  });

  it("即使沒有客製內容也拒絕低高度或偏移後文字超出標籤邊界", () => {
    const noChoicesJob: PrinterBatchJob = {
      ...baseJob,
      lines: [{ ...baseJob.lines[0]!, choices: [] }],
    };
    expect(() =>
      formatPrinterJob({
        ...noChoicesJob,
        profile: {
          id: "label-too-short",
          name: "貼紙機",
          mode: "tspl",
          connection: "usb",
          labelWidthMm: 40,
          labelHeightMm: 10,
          labelGapMm: 2,
        },
      }),
    ).toThrow(/無法容納|超出紙張範圍/);
    expect(() =>
      formatPrinterJob({
        ...noChoicesJob,
        profile: {
          id: "label-offset-outside",
          name: "貼紙機",
          mode: "tspl",
          connection: "usb",
          labelWidthMm: 40,
          labelHeightMm: 30,
          labelGapMm: 2,
          labelYOffsetMm: 5,
        },
      }),
    ).toThrow("超出紙張範圍");
  });

  it("單台無法排入的 TSPL 版型只進入該台失敗結果，不阻止其他設備格式化", () => {
    const invalidLabel: PrinterBatchJob = {
      ...baseJob,
      id: "invalid-label-job",
      profile: {
        id: "label-too-large",
        name: "貼紙機",
        mode: "tspl",
        connection: "usb",
        labelWidthMm: 35,
        labelHeightMm: 25,
        labelPickupScale: "2x2",
        labelProductScale: "2x2",
        labelChoicesScale: "2x2",
        labelFooterScale: "2x2",
      },
    };
    const prepared = preparePrinterBatch(
      [invalidLabel, baseJob],
      new Date("2026-11-27T12:30:00.000Z"),
    );
    expect(prepared.formatted.map((job) => job.id)).toEqual([baseJob.id]);
    expect(prepared.formatted[0]?.payload).toContain("橘點餐廳");
    expect(prepared.failures).toEqual([
      { id: "invalid-label-job", error: expect.stringContaining("無法容納") },
    ]);
  });

  it("收據超長口味以 ...+2項 單行精簡；廚房單完整 Big5 折行並保留縮排", () => {
    const choices = [
      "珍珠雙倍加量",
      "布丁加料微冰",
      "加大份量鮮奶茶去冰",
      "指定甜度微糖不加冰塊",
    ].map((optionName, index) => ({
      groupId: "custom", groupName: "客製", optionId: String(index),
      optionName, unitPrice: 10 + index, quantity: 1,
    }));
    const receiptJob: PrinterBatchJob = {
      ...baseJob,
      profile: { ...baseJob.profile, paperWidth: 80 },
      lines: [{ ...baseJob.lines[0]!, choices }],
      printFullOrder: true,
    };
    const receipt = formatPrinterJob(receiptJob);
    const compactLines = receipt.split("\n").filter((line) => line.includes("...+2項"));
    expect(compactLines).toHaveLength(1);
    expect(compactLines[0]).toContain("  ");

    const kitchen = formatPrinterJob({ ...receiptJob, printFullOrder: false });
    for (const choice of choices) expect(kitchen).toContain(choice.optionName);
    expect(kitchen).not.toContain("(+10)");
    expect(kitchen).toContain("  ");

    const bytes = formatPrinterJobBytes(receiptJob);
    expect(Array.from(bytes.slice(0, 4))).toEqual([0x1b, 0x40, 0x1c, 0x26]);
    expect(decodeBig5(bytes)).toBe(receipt);
  });
});
