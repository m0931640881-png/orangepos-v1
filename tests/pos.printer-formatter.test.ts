import { describe, expect, it } from "vitest";
import {
  formatPrinterJob,
  formatPrinterJobBytes,
  getPrinterDisplayWidth,
  preparePrinterBatch,
} from "../lib/pos/printer-formatter";
import { decodeBig5 } from "../lib/pos/big5-codec";
import { decodeGBK } from "../lib/pos/gbk-codec";
import { createDefaultPrinterLineFontSizes, createDefaultPrinterLineFontWeights, createDefaultPrinterLineVisibility, createDefaultReceiptColumnOffsets, type PrinterBatchJob } from "../lib/pos/types";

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
    subtotal: 310,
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
  it("視覺格數將中文字與全形字元算兩格、半形片假名一格並忽略組合符號", () => {
    expect(getPrinterDisplayWidth("A中Ａｶﾅe\u0301")).toBe(8);
  });

  it("為 58 mm 收據輸出無貨幣符號的中字金額與縮排列印 ESC/POS 命令", () => {
    const receipt = formatPrinterJob(
      baseJob,
      new Date("2026-11-27T12:30:00.000Z"),
    );
    expect(receipt).toContain("\x1b@");
    expect(receipt).toContain("橘點餐廳");
    expect(receipt).toContain("內用  A03");
    expect(receipt).not.toContain("牌號 07");
    expect(receipt).not.toContain("電話：0912345678");
    expect(receipt).toContain("少冰");
    expect(receipt).not.toContain("冰量");
    expect(receipt).toContain("應收：310");
    expect(receipt).toContain("找零：190");
    expect(receipt.replace(/\x1b3./g, "")).not.toContain("$");
    expect(receipt).toMatch(/\x1bE\x01 *珍珠奶茶/);
    const itemRow = receipt.split("\n").find((row) => row.includes("珍珠奶茶"));
    expect(itemRow).toContain("\x1d!\x00");
    expect(itemRow).toContain("珍珠奶茶");
    expect(itemRow).toContain("   2");
    expect(receipt.split("\n").find((row) => row.includes("應收：310"))).toContain("\x1d!\x00");
    expect(receipt.startsWith("\x1b@\x1c&")).toBe(true);
    expect(receipt.endsWith("\x1b\x64\x06\x1d\x56\x42\x00")).toBe(true);
    expect(receipt.match(/\x1d\x56\x42\x00/g)).toHaveLength(1);
    expect(receipt.indexOf("整單備註：少辣")).toBeLessThan(receipt.indexOf("\x1d\x56\x42\x00"));
    expect(receipt).toContain("整單備註：少辣");
    const noNoteReceipt = formatPrinterJob({ ...baseJob, order: { ...baseJob.order, note: "" } });
    expect(noNoteReceipt).not.toContain("整單備註：");
  });

  it("品項小計包含客製加價與各自數量，贈品仍只免商品本體價，且只在整張末端切紙", () => {
    const receipt = formatPrinterJob({
      ...baseJob,
      order: { ...baseJob.order, subtotal: 190, totalAmount: 190, received: 190, change: 0 },
      lines: [
        {
          ...baseJob.lines[0]!,
          id: "paid-modifiers",
          name: "滷味拼盤",
          unitPrice: 120,
          quantity: 1,
          choices: [
            { groupId: "extra", groupName: "加料", optionId: "egg", optionName: "加蛋", unitPrice: 15, quantity: 1 },
            { groupId: "extra", groupName: "加料", optionId: "noodle", optionName: "加冬粉", unitPrice: 20, quantity: 1 },
          ],
        },
        {
          ...baseJob.lines[0]!,
          id: "gift-with-paid-modifier",
          name: "[贈]滷味拼盤",
          unitPrice: 0,
          gifted: true,
          quantity: 1,
          choices: [{ groupId: "extra", groupName: "加料", optionId: "egg", optionName: "加蛋", unitPrice: 35, quantity: 1 }],
        },
      ],
    });
    const rows = receipt.split("\n");
    expect(rows.find((row) => row.includes("滷味拼盤"))).toContain("155");
    expect(rows.find((row) => row.includes("[贈]滷味拼盤"))).toContain("35");
    expect(receipt).toContain("應收：190");
    expect(receipt.match(/\x1d\x56\x42\x00/g)).toHaveLength(1);
    expect(receipt.endsWith("\x1b\x64\x06\x1d\x56\x42\x00")).toBe(true);
  });

  it("收據分類前綴開啟時列印 [分類] 品名，關閉時維持乾淨品名", () => {
    const categorizedLine = { ...baseJob.lines[0]!, name: "梅花豬豬鍋", categoryName: "鍋物" };
    const enabledReceipt = formatPrinterJob({
      ...baseJob,
      profile: { ...baseJob.profile, showCategoryPrefix: true },
      lines: [categorizedLine],
    });
    const disabledReceipt = formatPrinterJob({ ...baseJob, lines: [categorizedLine] });
    expect(enabledReceipt).toContain("[鍋物] 梅花豬豬鍋");
    expect(disabledReceipt).toContain("梅花豬豬鍋");
    expect(disabledReceipt).not.toContain("[鍋物]");
  });

  it("收據客製行預設中字並縮排對齊商品，分類分組不印前綴", () => {
    const receipt = formatPrinterJob({
      ...baseJob,
      profile: { ...baseJob.profile, showCategoryPrefix: false },
      lines: [
        { ...baseJob.lines[0]!, id: "cat-a-1", categoryName: "鍋物", name: "梅花豬鍋" },
        { ...baseJob.lines[0]!, id: "cat-b", categoryName: "小菜", name: "滷味拼盤" },
        { ...baseJob.lines[0]!, id: "cat-a-2", categoryName: "鍋物", name: "牛肉鍋" },
      ],
    });
    expect(createDefaultPrinterLineFontSizes(58).receipt.choices).toBe("doubleHeight");
    expect(createDefaultPrinterLineFontSizes(58).receipt.note).toBe("doubleHeight");
    expect(createDefaultPrinterLineFontSizes(58).receipt.amountSummary).toBe("doubleHeight");
    expect(createDefaultPrinterLineFontSizes(58).receipt.paymentSummary).toBe("doubleHeight");
    expect(createDefaultPrinterLineFontSizes(80).receipt.amountSummary).toBe("doubleHeight");
    expect(createDefaultPrinterLineFontSizes(80).receipt.paymentSummary).toBe("doubleHeight");
    expect(createDefaultPrinterLineFontSizes(80).receipt.note).toBe("doubleHeight");
    expect(receipt).not.toContain("[鍋物]");
    expect(receipt.indexOf("梅花豬鍋")).toBeLessThan(receipt.indexOf("牛肉鍋"));
    expect(receipt.indexOf("牛肉鍋")).toBeLessThan(receipt.indexOf("滷味拼盤"));
    const choiceLine = receipt.split("\n").find((row) => row.includes("少冰"));
    expect(choiceLine).toMatch(/\x1ba\x00\x1d!\x01\x1bE\x00 {3}少冰/);
  });

  it("只收緊商品列與其客製備註間距，不改變不同商品間距", () => {
    const receipt = formatPrinterJob({
      ...baseJob,
      profile: { ...baseJob.profile, lineSpacingDots: 60 },
      lines: [
        baseJob.lines[0]!,
        { ...baseJob.lines[0]!, id: "line-2", name: "青茶", choices: [] },
      ],
    });
    const spacingBefore = (marker: string) => {
      const markerAt = receipt.indexOf(marker);
      const spacingAt = receipt.lastIndexOf("\x1b3", markerAt);
      return receipt.charCodeAt(spacingAt + 2);
    };
    expect(spacingBefore("珍珠奶茶")).toBe(54);
    expect(spacingBefore("少冰")).toBe(60);
    expect(spacingBefore("青茶")).toBe(60);
  });

  it("收據與廚房單皆完整列印外部 modifiers displayText", () => {
    const job = {
      ...baseJob,
      lines: [{
        ...baseJob.lines[0]!,
        choices: [{
          ...baseJob.lines[0]!.choices[0]!,
          optionName: "無糖",
          displayText: "甜度：無糖",
        }],
      }],
    };
    const receipt = formatPrinterJob(job);
    const kitchen = formatPrinterJob({ ...job, printFullOrder: false });
    expect(receipt).toContain("甜度：無糖");
    expect(kitchen).toContain("甜度：無糖");
  });

  it("僅反結帳工作在收據與廚房單最上方顯示標記，收據金額以負數呈現", () => {
    const reversalJob = { ...baseJob, isReversal: true };
    const reversalReceipt = formatPrinterJob(reversalJob);
    const reversalKitchen = formatPrinterJob({ ...reversalJob, printFullOrder: false });
    const ordinaryReceipt = formatPrinterJob(baseJob);

    expect(reversalReceipt.indexOf("【反結帳單】")).toBeLessThan(reversalReceipt.indexOf("橘點餐廳"));
    expect(reversalReceipt).toContain("應收：-310");
    expect(reversalReceipt).toContain("實收：-500");
    expect(reversalReceipt).toContain("找零：-190");
    expect(reversalReceipt).toContain("珍珠奶茶");
    expect(reversalKitchen.indexOf("【反結帳單】")).toBeLessThan(reversalKitchen.indexOf("櫃檯總單機"));
    expect(ordinaryReceipt).not.toContain("【反結帳單】");
    expect(ordinaryReceipt).toContain("應收：310");
  });

  it("應收/實收起點對齊客製欄，總數/找零數字對齊商品數量欄", () => {
    for (const [paperWidth, maxWidth, quantityValueStart, leftColumn] of [[58, 32, 22, 3], [80, 42, 28, 3]] as const) {
      const receipt = formatPrinterJob({
        ...baseJob,
        profile: { ...baseJob.profile, paperWidth },
      });
      const summaryRows = receipt.split("\n").filter((row) => row.includes("總數：") || row.includes("找零："));
      expect(summaryRows).toHaveLength(2);
      for (const row of summaryRows) {
        const visible = row
          .replace(/\x1b3./g, "")
          .replace(/\x1b[aEd]./g, "")
          .replace(/\x1d!.|\x1bE.|\x1b2/g, "");
        const labelAt = visible.indexOf(row.includes("總數：") ? "總數：" : "找零：");
        expect(labelAt).toBeGreaterThan(leftColumn);
        expect(getPrinterDisplayWidth(visible)).toBeLessThanOrEqual(maxWidth);
        const valuePrefix = row.includes("總數：") ? "總數：" : "找零：";
        expect(getPrinterDisplayWidth(visible.slice(0, visible.indexOf(valuePrefix) + valuePrefix.length))).toBe(quantityValueStart);
      }
      for (const row of summaryRows) {
        const visible = row.replace(/\x1b3./g, "").replace(/\x1b[aEd]./g, "").replace(/\x1d!.|\x1bE.|\x1b2/g, "");
        const label = row.includes("總數：") ? "應收：" : "實收：";
        expect(getPrinterDisplayWidth(visible.slice(0, visible.indexOf(label)))).toBe(leftColumn);
      }
    }
  });

  it("摘要字級改變時仍將起點換算至相同實體欄位座標", () => {
    const sizes = createDefaultPrinterLineFontSizes(80);
    sizes.receipt.amountSummary = "doubleHeight";
    sizes.receipt.paymentSummary = "doubleHeight";
    const receipt = formatPrinterJob({ ...baseJob, profile: { ...baseJob.profile, paperWidth: 80, lineFontSizes: sizes } });
    const row = receipt.split("\n").find((value) => value.includes("總數："))!;
    const visible = row.replace(/\x1b3./g, "").replace(/\x1b[aEd]./g, "").replace(/\x1d!.|\x1bE.|\x1b2/g, "");
    expect(getPrinterDisplayWidth(visible)).toBe(29);
    expect(getPrinterDisplayWidth(visible.slice(0, visible.indexOf("應收：")))).toBe(3);
    expect(getPrinterDisplayWidth(visible.slice(0, visible.indexOf("總數：") + "總數：".length))).toBe(28);
    expect(getPrinterDisplayWidth(visible)).toBeLessThanOrEqual(42);
  });

  it("已開立發票的客戶收據將發票資訊以標準小字放在收據最下方", () => {
    const lineFontSizes = createDefaultPrinterLineFontSizes(58);
    lineFontSizes.receipt.time = "doubleWidthHeight";
    const carrierReceipt = formatPrinterJob({
      ...baseJob,
      profile: { ...baseJob.profile, lineFontSizes },
      order: {
        ...baseJob.order,
        invoiceReceipt: { issueStatus: "issued", invoiceNumber: "AE-30053194", mode: "carrier", carrierCode: "/ABC1234" },
      },
    });
    expect(carrierReceipt).toContain("電子發票：AE-30053194");
    expect(carrierReceipt).toContain("載具：/ABC1234");
    expect(carrierReceipt.indexOf("電子發票：")).toBeGreaterThan(carrierReceipt.indexOf("實收："));
    expect(carrierReceipt.indexOf("載具：")).toBeGreaterThan(carrierReceipt.indexOf("整單備註：少辣"));
    expect(carrierReceipt.split("\n").find((row) => row.includes("時間："))).toContain("\x1d!\x00");
    const invoiceLine = carrierReceipt.split("\n").find((row) => row.includes("電子發票："))!;
    expect(invoiceLine).toContain("\x1d!\x01\x1bE\x01");
    expect(carrierReceipt.lastIndexOf(` ${"-".repeat(30)}`, carrierReceipt.indexOf("電子發票："))).toBeGreaterThan(carrierReceipt.indexOf("找零："));
    expect(carrierReceipt.split("\n").find((row) => row.includes("電子發票："))).toContain("\x1d!\x00");
    expect(carrierReceipt.split("\n").find((row) => row.includes("載具："))).toContain("\x1d!\x00");

    const businessReceipt = formatPrinterJob({
      ...baseJob,
      order: {
        ...baseJob.order,
        invoiceReceipt: { issueStatus: "issued", invoiceNumber: "AB12345678", mode: "business", buyerTaxId: "12345678" },
      },
    });
    expect(businessReceipt).toContain("電子發票：AB-12345678");
    expect(businessReceipt).toContain("統編：12345678");
    expect(businessReceipt.indexOf("統編：")).toBeGreaterThan(businessReceipt.indexOf("找零："));
  });

  it("大字絕對欄位完整輸出 180／120，長品名省略裁切且不推擠數量或小計", () => {
    const defaults = createDefaultPrinterLineFontSizes(80);
    const profile = {
      ...baseJob.profile,
      paperWidth: 80 as const,
      fontMode: "utf8" as const,
      receiptColumnOffsets: createDefaultReceiptColumnOffsets(80),
      receiptColumnOffsetsVersion: 2 as const,
      lineVisibility: createDefaultPrinterLineVisibility(),
      lineFontSizes: {
        ...defaults,
        receipt: { ...defaults.receipt, header: "doubleWidthHeight" as const, items: "doubleWidthHeight" as const },
      },
    };
    const receipt = formatPrinterJob({
      ...baseJob,
      profile,
      order: { ...baseJob.order, received: 500, change: 200, totalAmount: 300 },
      lines: [
        { ...baseJob.lines[0]!, name: "超級長商品名稱測試款", unitPrice: 180, quantity: 1, choices: [] },
        { ...baseJob.lines[0]!, id: "line-2", name: "青茶", unitPrice: 120, quantity: 1, choices: [] },
      ],
    });
    const visibleRows = receipt.split("\n").map((row) => row.replace(/\x1b(?:3.|a.|M.|!.|E.|2)|\x1d!./g, "").replace(/\x1c&/g, "")).filter(Boolean);
    for (const amount of ["180", "120"]) {
      const rows = visibleRows.filter((row) => row.includes(amount));
      expect(rows).toHaveLength(1);
      expect(getPrinterDisplayWidth(rows[0]!.slice(0, rows[0]!.indexOf(amount)))).toBe(17);
    }
    expect(visibleRows.some((row) => row.includes("超級長商品") && row.includes("180"))).toBe(true);
    expect(visibleRows.some((row) => row.includes("超級長商品") && row.includes("…") && row.includes("180"))).toBe(true);
    expect(receipt).toContain("\x1d!\x11");
  });

  it("58mm 收據與廚房長繁中品名、置中行及 divider 均保留 30 欄安全內容", () => {
    const longName = "極致炙燒安格斯牛肉豪華招牌丼飯特製套餐";
    const longStore = "超級美味招牌餐館限定品牌測試長店名";
    const longJob: PrinterBatchJob = {
      ...baseJob,
      order: { ...baseJob.order, storeName: longStore },
      lines: [{ ...baseJob.lines[0]!, name: longName, quantity: 3, unitPrice: 987, choices: [] }],
    };
    const visible = (row: string) => row.replace(/\x1b(?:3.|a.|M.|!.|E.|2)|\x1d!./g, "").replace(/\x1c&/g, "");
    const receipt = formatPrinterJob(longJob);
    const receiptRows = receipt.split("\n");
    const item = receiptRows.find((row) => row.includes("…") && row.includes("2961"));
    expect(item).toBeTruthy();
    expect(visible(item!)).toMatch(/^ /);
    expect(getPrinterDisplayWidth(visible(item!))).toBeLessThanOrEqual(31);
    expect(item).toContain("3");
    expect(receipt).toContain(longStore.slice(0, 7));
    expect(receipt).not.toContain(longStore);
    expect(receiptRows.some((row) => row.includes(` ${"-".repeat(30)}`))).toBe(true);
    expect(receipt).not.toContain("-".repeat(32));

    const kitchen = formatPrinterJob({ ...longJob, profile: { ...longJob.profile, name: longStore }, printFullOrder: false });
    const kitchenItem = kitchen.split("\n").find((row) => row.includes("…") && row.includes("x 3"));
    expect(kitchenItem).toBeTruthy();
    expect(visible(kitchenItem!)).toMatch(/^ /);
    expect(getPrinterDisplayWidth(visible(kitchenItem!))).toBeLessThanOrEqual(31);
    expect(kitchen).toContain(longStore.slice(0, 7));
    expect(kitchen).not.toContain(longStore);
    expect(kitchen.split("\n").some((row) => row.includes(` ${"-".repeat(30)}`))).toBe(true);
    expect(kitchen).not.toContain("-".repeat(32));
  });

  it("80 mm 結帳收據與叫號單維持 42 格原生文字指令，不含 GS v 0 圖片資料", () => {
    const receipt = formatPrinterJob({ ...baseJob, profile: { ...baseJob.profile, paperWidth: 80 } });
    expect(receipt).toContain("訂單來源：現場點餐");
    expect(receipt).toContain("時間：11/27 12:30");
    expect(receipt).toContain("應收：310");
    expect(receipt).not.toContain("\x1dv0");
    const visibleRows = receipt.split("\n").map((row) => row.replace(/\x1b(?:3.|a.|M.|!.|E.|2)|\x1d!./g, "").replace(/\x1c&/g, "")).filter((row) => /商品名稱|珍珠奶茶/.test(row));
    expect(visibleRows.every((row) => getPrinterDisplayWidth(row) <= 42)).toBe(true);
    const ticket = formatPrinterJob({
      ...baseJob,
      profile: { ...baseJob.profile, paperWidth: 80, fontMode: "traditional-big5" },
      ticketType: "pickup-ticket",
      printFullOrder: false,
    });
    expect(ticket).toContain("橘點餐廳");
    expect(ticket).toContain("桌號 A03");
    expect(ticket.indexOf("橘點餐廳")).toBeLessThan(ticket.indexOf("內用"));
    expect(ticket.indexOf("內用")).toBeLessThan(ticket.indexOf("桌號 A03"));
    expect(ticket.indexOf("桌號 A03")).toBeLessThan(ticket.indexOf("時間："));
    expect(ticket).toContain("請留意叫號取餐，謝謝光臨！");
    expect(ticket).not.toContain("珍珠奶茶");
    expect(ticket).not.toContain("\x1dv0");
    expect(ticket).toContain("\x1d!\x11");
  });

  it("客戶聯、廚房單、叫號單與標籤皆顯示同一筆訂單的用餐類型", () => {
    const order = { ...baseJob.order, mode: "外帶" as const, tableName: undefined };
    const receipt = formatPrinterJob({ ...baseJob, order });
    const kitchen = formatPrinterJob({ ...baseJob, order, printFullOrder: false });
    const ticket = formatPrinterJob({ ...baseJob, order, ticketType: "pickup-ticket", printFullOrder: false });
    const label = formatPrinterJob({
      ...baseJob,
      order,
      profile: { ...baseJob.profile, mode: "tspl" },
      printFullOrder: false,
    });
    for (const output of [receipt, kitchen, ticket, label]) expect(output).toContain("外帶");
  });

  it("遠端掃碼單在收據、廚房單、取餐票與標籤顯示線上點餐牌號，本機流水號格式不變", () => {
    const remoteOrder = {
      ...baseJob,
      order: { ...baseJob.order, mode: "外帶" as const, tableName: undefined, sourceType: "remote" as const, pickupNumber: "001" },
    };
    const receipt = formatPrinterJob(remoteOrder);
    const kitchen = formatPrinterJob({ ...remoteOrder, printFullOrder: false });
    const ticket = formatPrinterJob({ ...remoteOrder, ticketType: "pickup-ticket", printFullOrder: false });
    const label = formatPrinterJob({ ...remoteOrder, profile: { ...baseJob.profile, mode: "tspl" }, printFullOrder: false });
    for (const output of [receipt, kitchen, ticket, label]) expect(output).toContain("線上點餐 001號");

    const localOrder = { ...remoteOrder, order: { ...remoteOrder.order, sourceType: "takeout" as const } };
    expect(formatPrinterJob(localOrder)).toContain("牌號 001");
    expect(formatPrinterJob(localOrder)).not.toContain("線上點餐 001號");
  });

  it("掛單收據清楚標示尚未結帳，不輸出實收或找零金額", () => {
    const receipt = formatPrinterJob({
      ...baseJob,
      order: { ...baseJob.order, sourceLabel: "掛單／未付款", precheckout: true },
    });
    expect(receipt).toContain("掛單／未付款");
    expect(receipt).toContain("付款：尚未結帳");
    expect(receipt).not.toContain("實收：500");
    expect(receipt).not.toContain("找零：190");
  });

  it("左邊距啟用時仍讓收據與廚房分隔線總寬不超出紙寬", () => {
    const profile = { ...baseJob.profile, paperWidth: 80 as const, receiptLeftMarginSpaces: 4 };
    const receipt = formatPrinterJob({ ...baseJob, profile });
    const kitchen = formatPrinterJob({ ...baseJob, profile, printFullOrder: false });
    expect(receipt.split("\n").filter((line) => line.includes("-".repeat(42)))).toHaveLength(3);
    expect(kitchen.split("\n").filter((line) => line.includes("-".repeat(42)))).toHaveLength(3);
    expect(receipt).toContain("\x1ba\x00    ");
    expect(kitchen).toContain("\x1ba\x00    ");
    expect(receipt.split("\n").filter((line) => line.includes("-".repeat(42))).every((line) => line.includes("\x1d!\x00") && line.endsWith("-".repeat(42)))).toBe(true);
  });

  it("收據時間固定標準字級，內文依設定維持比例並避免金額欄溢出", () => {
    const sizes = createDefaultPrinterLineFontSizes(58);
    sizes.receipt.time = "doubleWidthHeight";
    sizes.receipt.items = "doubleWidthHeight";
    sizes.receipt.choices = "doubleHeight";
    sizes.receipt.header = "doubleHeight";
    const profile = { ...baseJob.profile, paperWidth: 58 as const, lineFontSizes: sizes };
    const receipt = formatPrinterJob({ ...baseJob, profile });
    expect(receipt.split("\n").find((row) => row.includes("時間："))).toContain("\x1d!\x00");
    expect(receipt.split("\n").find((row) => row.includes("少冰"))).toContain("\x1d!\x01");
    expect(receipt).toContain("\x1d!\x01");
    const itemRow = receipt.split("\n").find((row) => row.includes("150"));
    expect(itemRow).toBeTruthy();
    expect(itemRow!.indexOf("150")).toBeGreaterThan(itemRow!.indexOf("珍"));
    expect(itemRow!.length).toBeLessThanOrEqual(60);
  });

  it("逐列粗體／細體會輸出對應 ESC/POS ESC E 命令", () => {
    const weights = createDefaultPrinterLineFontWeights();
    weights.receipt.time = "bold";
    weights.receipt.items = "regular";
    weights.kitchen.choices = "bold";
    weights.kitchen.note = "regular";
    const profile = { ...baseJob.profile, lineFontWeights: weights };
    const receipt = formatPrinterJob({ ...baseJob, profile });
    const kitchen = formatPrinterJob({ ...baseJob, profile, printFullOrder: false });
    expect(receipt).toMatch(/\x1d!\x00\x1bE\x00[^\n]*時間：/);
    expect(receipt).toMatch(/\x1bE\x00[^\n]*珍珠奶茶/);
    expect(kitchen).toMatch(/\x1bE\x01[^\n]*少冰/);
    expect(kitchen).toMatch(/\x1bE\x00[^\n]*整單備註：/);
  });

  it("簡體 GBK 模式會先繁轉簡，並輸出可由 GBK 解碼的相同內容", () => {
    const job = {
      ...baseJob,
      profile: { ...baseJob.profile, fontMode: "simplified-gbk" as const },
    };
    const payload = formatPrinterJob(job);
    const bytes = formatPrinterJobBytes(job);
    expect(payload).toContain("橘点餐厅");
    expect(payload).toContain("内用  A03");
    expect(Array.from(bytes.slice(0, 4))).toEqual([0x1b, 0x40, 0x1c, 0x26]);
    expect(decodeGBK(bytes)).toBe(payload);
  });

  it("廚房客製項目會過濾不帶括號的貨幣價格文字", () => {
    const kitchen = formatPrinterJob({
      ...baseJob,
      printFullOrder: false,
      lines: [{
        ...baseJob.lines[0]!,
        choices: [{ ...baseJob.lines[0]!.choices[0]!, optionName: "珍珠 $10", unitPrice: 10 }],
      }],
    });
    expect(kitchen).toContain("珍珠");
    expect(kitchen).not.toContain("$10");
    expect(kitchen).not.toContain("(+10)");
  });

  it("廚房客製排列與收據相同並保留縮排折行，只移除價格", () => {
    const choices = [
      "加頂級雪花牛肉 (+40)",
      "加古早味滷蛋 (+15)",
      "加手工大貢丸 (+20)",
      "加德式香腸 (+25)",
    ].map((optionName, index) => ({
      ...baseJob.lines[0]!.choices[0]!,
      optionId: `topping-${index}`,
      optionName,
      unitPrice: 0,
    }));
    const line = { ...baseJob.lines[0]!, choices };
    const receipt = formatPrinterJob({ ...baseJob, lines: [line] });
    const kitchen = formatPrinterJob({ ...baseJob, printFullOrder: false, lines: [line] });
    const names = ["加頂級雪花牛肉", "加古早味滷蛋", "加手工大貢丸", "加德式香腸"];
    const orderedIndexes = (payload: string) => names.map((name) => payload.indexOf(name));
    const receiptIndexes = orderedIndexes(receipt);
    const kitchenIndexes = orderedIndexes(kitchen);
    expect(receiptIndexes.every((index, i) => index >= 0 && (i === 0 || index > receiptIndexes[i - 1]!))).toBe(true);
    expect(kitchenIndexes.every((index, i) => index >= 0 && (i === 0 || index > kitchenIndexes[i - 1]!))).toBe(true);
    expect(kitchen).not.toMatch(/\(\+\d+\)/);
    const kitchenChoiceRows = kitchen.split("\n").filter((row) => names.some((name) => row.includes(name)));
    expect(kitchenChoiceRows.length).toBeGreaterThan(1);
    expect(kitchenChoiceRows.every((row) => /\x1bE\x00\s{2}/.test(row))).toBe(true);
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
    expect(adjusted).toContain("\x1d!\x01");
    expect(adjusted).toContain("\x1ba\x00   \x1d!\x00");
    expect(adjusted).toContain("時間：");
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

  it("預設與自訂行距都以 ESC 3 n 輸出，並在工作結束復原行距", () => {
    const unchanged = formatPrinterJob(baseJob);
    expect(unchanged).toContain("\x1b3\x22");
    expect(unchanged).toContain("\x1b2");

    const receipt = formatPrinterJob({
      ...baseJob,
      profile: { ...baseJob.profile, lineSpacingDots: 24 },
    });
    expect(receipt).toContain("\x1b@\x1c&\x1b3\x3c");
    expect(receipt).toContain("\x1b3\x20\x1ba\x00");
    expect(receipt).toContain("\x1b3\x20\x1ba\x00");
    expect(receipt).toMatch(/\x1b2\x1bd\x06\x1dVB\x00$/);

    const kitchen = formatPrinterJob({
      ...baseJob,
      profile: { ...baseJob.profile, lineSpacingDots: 24 },
      printFullOrder: false,
    });
    expect(kitchen).toContain("\x1b3\x20");
    expect(kitchen).toContain("\x1b3\x3c");
    expect(kitchen).toMatch(/\x1b2\x1bd\x06\x1dVB\x00$/);
  });

  it("逐行以 LF 結束、放大行使用足夠行距並在換行後重置 ESC ! 與 GS !", () => {
    const kitchen = formatPrinterJob({
      ...baseJob,
      profile: { ...baseJob.profile, paperWidth: 80, lineSpacingDots: 24 },
      printFullOrder: false,
    });
    expect(kitchen).toContain("\x1b3\x3c\x1ba\x01");
    expect(kitchen).toMatch(/珍珠奶茶[ ]+x 2[ ]*\n\x1d!\x00\x1bE\x00/);
    expect(kitchen.match(/\n/g)?.length).toBeGreaterThan(6);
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

    expect(receipt).toMatch(/\x1d!\x11\x1bE\x01[^\n]*橘點餐廳\n\x1d!\x00\x1bE\x00/);
    expect(receipt).toMatch(/\x1d!\x01\x1bE\x01[^\n]*珍珠奶茶[^\n]*\n\x1d!\x00\x1bE\x00/);
  });

  it("廚房單隱藏價格並保留客製內容與數量", () => {
    const kitchen = formatPrinterJob({
      ...baseJob,
      profile: { ...baseJob.profile, name: "吧台機" },
      printFullOrder: false,
    });
    expect(kitchen).toContain("吧台機");
    expect(kitchen).toContain("牌號 07");
    expect(kitchen).toMatch(/珍珠奶茶[ ]+x 2/);
    expect(kitchen).toContain("少冰");
    expect(kitchen.replace(/\x1b3./g, "")).not.toContain("$");
    expect(kitchen).not.toContain("$75");
    expect(kitchen).not.toContain("應收");
    expect(kitchen).not.toContain("實收");
    expect(kitchen).not.toContain("找零");
    expect(kitchen).not.toContain("(+");
  });

  it("廚房單保留贈送標記與加料，並於切紙前以粗體放大列出份數總計", () => {
    const kitchen = formatPrinterJob({
      ...baseJob,
      printFullOrder: false,
      lines: [
        ...baseJob.lines,
        { id: "gift-line", productId: "pudding", name: "[贈]布丁", unitPrice: 0, baseUnitPrice: 45, gifted: true, quantity: 3, choices: [{ groupId: "extra", groupName: "加料", optionId: "cream", optionName: "鮮奶油", unitPrice: 15, quantity: 1 }] },
      ],
    });
    expect(kitchen).toContain("[贈]布丁");
    expect(kitchen).toContain("鮮奶油");
    expect(kitchen).toContain("商品總數：5 份");
    expect(kitchen).toMatch(/\x1d!\x11\x1bE\x01商品總數：5 份/);
    expect(kitchen).toMatch(/商品總數：5 份[^]*\x1b\x64\x06\x1d\x56\x42\x00$/);
  });

  it("Big5 完整位元組流保留中文字與 ASCII x 數量，不讓控制碼穿插拆寫", () => {
    const job = { ...baseJob, profile: { ...baseJob.profile, paperWidth: 80 as const }, printFullOrder: false };
    const command = formatPrinterJob(job);
    const bytes = formatPrinterJobBytes(job);
    expect(decodeBig5(bytes)).toBe(command);
    const needle = [0x78, 0x20, 0x32];
    const index = bytes.findIndex((value, offset) => needle.every((byte, i) => bytes[offset + i] === byte));
    expect(index).toBeGreaterThan(0);
    expect(Array.from(bytes.slice(index, index + needle.length))).toEqual(needle);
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
    expect(receipt).toMatch(/\x1bE\x00 *珍珠奶茶/);
    expect(kitchen).toMatch(/\x1bE\x00 *吧台機/);
    expect(kitchen).toMatch(/\x1bE\x00[^\n]*珍珠奶茶[ ]+x 2/);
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
        lineSpacingDots: 24,
      },
    });
    expect(tspl.startsWith("SIZE 40 mm,30 mm\r\nGAP 2 mm,0 mm\r\n")).toBe(true);
    expect(tspl).not.toContain("電話：02-12345678");
    expect(tspl).toContain('"內用 牌號：07"');
    expect(tspl).toContain(',1,2,"75"');
    expect(tspl).not.toContain("$");
    expect(tspl).not.toContain("NT$");
    expect(tspl).toContain("BAR ");
    expect(tspl).not.toContain("地址：");
    expect(tspl).toContain("(1/2)");
    expect(tspl).toContain("(2/2)");
    expect(tspl.match(/PRINT 1,1\r\n/g)).toHaveLength(2);
    expect(tspl.replace(/\r\n/g, "")).not.toContain("\n");
    expect(tspl).not.toContain("\x1b3");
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

  it("收據與廚房單完整智慧折行所有客製並保留縮排；Big5 bytes 與預覽文字一致", () => {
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
    const choiceNames = receipt.split("\n").filter((line) => line.includes("珍珠") || line.includes("布丁") || line.includes("加大份量") || line.includes("指定甜度"));
    expect(choiceNames.length).toBeGreaterThan(0);
    expect(receipt).toContain("珍珠雙倍加量");
    expect(receipt).toContain("布丁加料微冰");
    expect(receipt).toContain("加大份量鮮奶茶去冰");
    expect(receipt).toContain("指定甜度微糖不加冰塊");

    const kitchen = formatPrinterJob({ ...receiptJob, printFullOrder: false });
    expect(kitchen).toContain("珍珠雙倍加量");
    expect(kitchen).toContain("布丁加料微冰");
    expect(kitchen).toContain("加大份量鮮奶茶去冰");
    expect(kitchen).toContain("指定甜度微糖不加冰塊");
    expect(kitchen).not.toContain("(+10)");
    const textOnly = (payload: string) => payload.replace(/\x1b(?:3.|a.|M.|!.|E.|2)|\x1d!./g, "");
    const flavorRows = textOnly(kitchen).split("\n").filter((row) =>
      /珍珠雙倍加量|布丁加料微冰|加大份量鮮奶茶去冰|指定甜度微糖不加冰塊/.test(row),
    );
    expect(flavorRows.length).toBeGreaterThan(1);
    expect(flavorRows.every((row) => row.startsWith("  "))).toBe(true);

    const bytes = formatPrinterJobBytes(receiptJob);
    expect(Array.from(bytes.slice(0, 4))).toEqual([0x1b, 0x40, 0x1c, 0x26]);
    expect(decodeBig5(bytes)).toBe(receipt);
  });

  it("收據與廚房的每個單行開關分別略過對應 Big5 輸出", () => {
    const defaults = createDefaultPrinterLineVisibility();
    const hiddenReceipt = formatPrinterJob({
      ...baseJob,
      profile: { ...baseJob.profile, lineVisibility: { ...defaults, receipt: { ...defaults.receipt, storeName: false, choices: false, amountSummary: false } } },
    });
    expect(hiddenReceipt).not.toContain("橘點餐廳");
    expect(hiddenReceipt).not.toContain("少冰");
    expect(hiddenReceipt).not.toContain("應收：310");

    const hiddenKitchen = formatPrinterJob({
      ...baseJob,
      profile: { ...baseJob.profile, lineVisibility: { ...defaults, kitchen: { ...defaults.kitchen, printerName: false, items: false, note: false } } },
      printFullOrder: false,
    });
    expect(hiddenKitchen).not.toContain("櫃檯總單機");
    expect(hiddenKitchen).not.toContain("珍珠奶茶");
    expect(hiddenKitchen).not.toContain("少辣");
    expect(hiddenKitchen).not.toContain("150");
  });

  it("遠端收據包含取餐、聯絡、付款末五碼與品項，且 UTF-8 bytes 可還原", () => {
    const remoteOrder = {
      ...baseJob,
      profile: { ...baseJob.profile, paperWidth: 80 as const, fontMode: "utf8" as const },
      order: {
        ...baseJob.order, mode: "外帶" as const, tableName: undefined, customerName: "王小明",
        pickupNumber: "A01", pickupTime: "12:45", phoneNumber: "0912345678",
        p2pOrder: true, paymentInfo: "銀行轉帳 末五碼 54321", sourceLabel: "線上點餐",
      },
    };
    const command = formatPrinterJob(remoteOrder);
    const bytes = formatPrinterJobBytes(remoteOrder);
    expect(command).toContain("王小明");
    expect(command).toContain("取餐號");
    expect(command).toContain("電話：0912345678");
    expect(command).toContain("預計取餐：12:45");
    expect(command).toContain("付款方式：銀行轉帳 末五碼 54321");
    expect(command).toContain("珍珠奶茶");
    expect(new TextDecoder("utf-8").decode(bytes)).toBe(command);
    expect(command.startsWith("\x1b@" )).toBe(true);
  });

  it("UTF-8 印表機不送 Big5 繁體字庫切換指令", () => {
    const utf8 = formatPrinterJob({ ...baseJob, profile: { ...baseJob.profile, fontMode: "utf8" } });
    expect(utf8.startsWith("\x1b@\x1c&")).toBe(false);
  });

  it("電子發票機輸出 58mm 證明聯、Code39 與兩組 QR，並保留非正式測試標記", () => {
    const invoiceJob: PrinterBatchJob = {
      ...baseJob,
      id: "invoice-test",
      profile: { ...baseJob.profile, purpose: "einvoice", paperWidth: 58 },
      einvoice: {
        preview: true,
        sellerName: "橘點餐廳",
        invoicePeriod: "115年 11-12月",
        invoiceNumber: "AB12345678",
        issuedAt: "2026-12-09T01:02:00.000Z",
        randomCode: "1234",
        totalAmount: 310,
        sellerTaxId: "12345678",
        buyerTaxId: "87654321",
        barcodeString: "11512AB123456781234",
        leftQrString: `AB1234567811512091234${"0".repeat(56)}`,
        rightQrString: "**珍珠奶茶:2:155",
        lines: [{ name: "珍珠奶茶", quantity: 2, amount: 310 }],
      },
    };
    const payload = formatPrinterJob(invoiceJob);
    expect(payload).toContain("電子發票證明聯");
    expect(payload).toContain("AB-12345678");
    expect(payload).toContain("隨機碼");
    expect(payload).toContain("總計：310");
    expect(payload).toContain("測試示意資料．非正式發票");
    expect(payload).toContain("[Code39 一維條碼]");
    expect(payload).toContain("[左右雙 QR Code]");
    expect(payload).not.toContain("珍珠奶茶");
    expect(payload).not.toContain("155");
    expect(payload).not.toContain("11512AB123456781234");
    expect(payload).not.toContain("**珍珠奶茶:2:155");
    expect(payload).toMatch(/\x1bd\x04\x1d\x56\x42\x00$/);

    const rawJob = { ...invoiceJob, einvoice: { ...invoiceJob.einvoice!, preview: false } };
    const originalInvoiceBytes = formatPrinterJobBytes(rawJob);
    expect(formatPrinterJobBytes({ ...rawJob, payloadBytesOverride: Uint8Array.from([0x01, 0x02, 0x03]) })).toEqual(originalInvoiceBytes);
    const bytes = Array.from(formatPrinterJobBytes(rawJob));
    const hasSequence = (sequence: number[]) => bytes.some((_, index) => sequence.every((byte, offset) => bytes[index + offset] === byte));
    expect(hasSequence([0x1d, 0x6b, 0x04])).toBe(true);
    expect(hasSequence([0x1d, 0x68, 0x2e, 0x1d, 0x77, 0x02, 0x1d, 0x48, 0x00, 0x1d, 0x6b, 0x04])).toBe(true);
    expect(hasSequence([...Array.from("11512AB123456781234", (char) => char.charCodeAt(0)), 0x00, 0x0a])).toBe(true);
    expect(hasSequence([0x1d, 0x76, 0x30, 0x00])).toBe(true);
    const qrOffset = bytes.findIndex((byte, index) => byte === 0x1d && bytes[index + 1] === 0x76 && bytes[index + 2] === 0x30 && bytes[index + 3] === 0x00);
    expect(bytes.filter((byte, index) => byte === 0x1d && bytes[index + 1] === 0x76 && bytes[index + 2] === 0x30 && bytes[index + 3] === 0x00)).toHaveLength(1);
    const qrWidthBytes = bytes[qrOffset + 4]! + (bytes[qrOffset + 5]! << 8);
    const qrHeight = bytes[qrOffset + 6]! + (bytes[qrOffset + 7]! << 8);
    const raster = bytes.slice(qrOffset + 8, qrOffset + 8 + qrWidthBytes * qrHeight);
    const darkBounds = (fromX: number, toX: number) => {
      let minX = toX;
      let maxX = fromX - 1;
      let minY = qrHeight;
      let maxY = -1;
      for (let y = 0; y < qrHeight; y += 1) {
        for (let x = fromX; x < toX; x += 1) {
          const pixel = raster[y * qrWidthBytes + Math.floor(x / 8)]! & (0x80 >> (x % 8));
          if (pixel) {
            minX = Math.min(minX, x);
            maxX = Math.max(maxX, x);
            minY = Math.min(minY, y);
            maxY = Math.max(maxY, y);
          }
        }
      }
      return { width: maxX - minX + 1, height: maxY - minY + 1 };
    };
    expect(darkBounds(0, 180)).toEqual(darkBounds(204, 384));
    expect(bytes.slice(-7)).toEqual([0x1b, 0x64, 0x04, 0x1d, 0x56, 0x42, 0x00]);
    expect(preparePrinterBatch([invoiceJob]).failures[0]?.error).toContain("測試示意發票禁止送至實體印表機");
  });

  it("拒絕把電子發票工作送到收據機或使用無效條碼/QR 資料", () => {
    const invoice = {
      sellerName: "橘點餐廳", invoiceNumber: "AB12345678", issuedAt: "2026-12-09T01:02:00.000Z",
      randomCode: "1234", totalAmount: 310, sellerTaxId: "12345678", barcodeString: "11512AB123456781234",
      leftQrString: `AB1234567811512091234${"0".repeat(56)}`, rightQrString: "**珍珠奶茶:2:155",
      lines: [{ name: "珍珠奶茶", quantity: 2, amount: 310 }],
    };
    expect(() => formatPrinterJob({ ...baseJob, einvoice: invoice })).toThrow("ESC/POS 電子發票機");
    const dedicated = { ...baseJob, profile: { ...baseJob.profile, purpose: "einvoice" as const }, einvoice: invoice };
    expect(() => formatPrinterJob({ ...dedicated, einvoice: { ...invoice, barcodeString: "含有中文" } })).toThrow("Code39");
    expect(() => formatPrinterJob({ ...dedicated, einvoice: { ...invoice, leftQrString: "含中文" } })).toThrow("QR");
    expect(() => formatPrinterJob({ ...dedicated, einvoice: undefined })).toThrow("有效的電子發票");
  });
});
