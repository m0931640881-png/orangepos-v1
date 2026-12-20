import { describe, expect, it } from "vitest";
import { decodeBig5 } from "../lib/pos/big5-codec";
import {
  buildShiftReport,
  createShiftReportSample,
  type ShiftSettlementReport,
} from "../lib/pos/shift-report-formatter";

function displayWidth(text: string): number {
  return Array.from(text).reduce((width, character) => {
    const codepoint = character.codePointAt(0) ?? 0;
    return (
      width +
      (/[\u1100-\u11ff\u2000-\u206f\u2e80-\u303f\ua000-\ua4cf\uac00-\ud7af\uf900-\ufaff\ufe10-\ufe6f\uff00-\uff60\uffe0-\uffe6]/u.test(
        character,
      ) || codepoint > 0xffff
        ? 2
        : 1)
    );
  }, 0);
}

function visibleText(text: string): string {
  return text
    .replace(/\x1b@|\x1bM.|\x1b!.|\x1b[aEd].|\x1d!.|\x1dV..|\x1c&/g, "")
    .replace(/[\u0000-\u001f\u007f]/g, "");
}

function visibleLines(text: string): string[] {
  return text.split("\n").map(visibleText).filter(Boolean);
}

function pairValueRightEdge(decoded: string, label: string, value: string): number {
  const line = decoded.split("\n").find((candidate) => candidate.includes(label) && candidate.includes(value));
  expect(line, `missing report row: ${label} / ${value}`).toBeTruthy();
  const valueStart = line!.indexOf(value);
  return displayWidth(visibleText(line!.slice(0, valueStart))) + displayWidth(value);
}

describe("交接班報表 Big5 ESC/POS formatter", () => {
  it("先初始化並立即切換 Big5；輸出完整繁體示範報表與 Big5 bytes", () => {
    const bytes = buildShiftReport(createShiftReportSample());
    expect(Array.from(bytes.slice(0, 4))).toEqual([0x1b, 0x40, 0x1c, 0x26]);
    expect(decodeBig5(bytes)).toMatch(/^\x1b@\x1c&/);
    const decoded = decodeBig5(bytes);

    for (const text of [
      "橘點 POS",
      "【交接班結算報表】",
      "SH-20261203-01",
      "陳店長",
      "12/03 08:00",
      "12/03 16:00",
      "班別單號",
      "總交易筆數",
      "現金收款",
      "當日銷售商品數量統計",
      "珍珠奶茶",
      "商品總銷售數",
      "36份",
      "現場點餐",
      "線上點餐",
      "12,850",
      "12,320",
      "LINE Pay",
      "桌邊掃碼",
    ]) {
      expect(decoded).toContain(text);
    }
    expect(decoded).not.toContain("錢箱現金盤點");
  });

  it("帳務聯只含帳務欄位並有簽名欄，商品統計聯依分類排序且每張獨立切紙", () => {
    const report: ShiftSettlementReport = {
      ...createShiftReportSample(),
      productSales: [
        { name: "烏龍茶", quantity: 2, categoryId: "drink", categoryName: "飲品", categorySort: 20 },
        { name: "牛肉鍋", quantity: 1, categoryId: "hotpot", categoryName: "鍋物", categorySort: 1 },
        { name: "豆腐", quantity: 1, categoryId: "hotpot", categoryName: "鍋物", categorySort: 1, gifted: true },
        { name: "紙袋", quantity: 1 },
      ],
      totalProductQuantity: 5,
    };
    const accountBytes = buildShiftReport(report, { reportPart: "accounts" });
    const account = decodeBig5(accountBytes);
    expect(account).toContain("【交接班結算報表 - 帳務聯】");
    const accountTitleLine = account.split("\n").find((line) => line.includes("【交接班結算報表 - 帳務聯】"));
    expect(accountTitleLine).toBeTruthy();
    expect(accountTitleLine).toContain("\x1d!\x01");
    expect(displayWidth(visibleText(accountTitleLine!))).toBeLessThanOrEqual(42);
    expect(account).toContain("營業總覽");
    expect(account).toContain("付款方式明細");
    expect(account).toContain("訂單來源統計");
    expect(account).not.toContain("錢箱現金盤點");
    expect(account).toContain("交班人員簽名：");
    expect(account).not.toContain("烏龍茶");
    expect(Array.from(accountBytes.slice(-7))).toEqual([0x1b, 0x64, 0x05, 0x1d, 0x56, 0x42, 0x00]);

    const productBytes = buildShiftReport(report, { reportPart: "products" });
    const products = decodeBig5(productBytes);
    expect(products).toContain("【交接班結算報表 - 商品統計】");
    const productTitleLine = products.split("\n").find((line) => line.includes("【交接班結算報表 - 商品統計】"));
    expect(productTitleLine).toBeTruthy();
    expect(productTitleLine).toContain("\x1d!\x01");
    expect(displayWidth(visibleText(productTitleLine!))).toBeLessThanOrEqual(42);
    expect(products).toContain("【鍋物】");
    expect(products).toContain("【飲品】");
    expect(products).toContain("【其他】");
    expect(products.indexOf("【鍋物】")).toBeLessThan(products.indexOf("【飲品】"));
    expect(products.indexOf("【飲品】")).toBeLessThan(products.indexOf("【其他】"));
    expect(products).toContain("[贈] 豆腐");
    expect(products).toContain("商品總銷售數");
    expect(products).not.toContain("營業總覽");
    expect(products).not.toContain("現金收款");
    expect(Array.from(productBytes.slice(-7))).toEqual([0x1b, 0x64, 0x05, 0x1d, 0x56, 0x42, 0x00]);
  });

  it("商品行與總數依中英文字寬及倍寬字級貼齊相同右邊界", () => {
    const report: ShiftSettlementReport = {
      ...createShiftReportSample(),
      handoverStaff: "店主",
      productSales: [
        { name: "Tea 紅茶", quantity: 1 },
        { name: "較長商品Tea", quantity: 234 },
      ],
      totalProductQuantity: 235,
    };
    for (const [fontSize, expectedEdge] of [["normal", 32], ["doubleWidth", 16]] as const) {
      const decoded = decodeBig5(buildShiftReport(report, { reportPart: "products", fontSize }));
      const productLines = decoded.split("\n").filter((line) => line.includes("× "));
      expect(productLines).toHaveLength(2);
      expect(pairValueRightEdge(decoded, "Tea 紅茶", "× 1")).toBe(expectedEdge);
      expect(pairValueRightEdge(decoded, "較長商品Tea", "× 234")).toBe(expectedEdge);
      expect(pairValueRightEdge(decoded, "商品總銷售數", "235 份")).toBe(expectedEdge);
    }
  });

  it("只在帳務聯簽名欄底部加入動態電子發票提醒，不污染商品統計聯", () => {
    const report: ShiftSettlementReport = {
      ...createShiftReportSample(),
      invoiceReminderLines: ["【提醒】雙月底快到了，請於月底前登入後台確認下一期字軌。", "【警告】電子發票字軌僅剩 12 張！請盡快增配。"],
    };
    const account = decodeBig5(buildShiftReport(report, { reportPart: "accounts" }));
    const products = decodeBig5(buildShiftReport(report, { reportPart: "products" }));
    expect(account).toContain("【提醒】雙月底快到了");
    expect(account).toContain("【警告】電子發票字軌僅剩 12 張");
    expect(account.indexOf("【提醒】雙月底快到了")).toBeGreaterThan(account.indexOf("交班人員簽名："));
    expect(products).not.toContain("電子發票字軌");
  });

  it("商品總銷售數將數字與份單位緊貼輸出在同一行", () => {
    const report = { ...createShiftReportSample(), totalProductQuantity: 4 };
    const decoded = decodeBig5(buildShiftReport(report));
    const totalLine = decoded.split("\n").find((line) => line.includes("商品總銷售數"));
    expect(totalLine).toBeTruthy();
    expect(visibleText(totalLine!)).toContain("4份");
    expect(visibleText(totalLine!)).not.toContain("4 份");
  });

  it("淨數量為零的商品列與商品總數不列印", () => {
    const report: ShiftSettlementReport = {
      ...createShiftReportSample(),
      productSales: [{ name: "已全數退貨商品", quantity: 0, categoryId: "returned", categoryName: "退貨分類", categorySort: 1 }],
      totalProductQuantity: 0,
    };
    const decoded = decodeBig5(buildShiftReport(report, { reportPart: "products" }));
    expect(decoded).not.toContain("已全數退貨商品");
    expect(decoded).not.toContain("退貨分類");
    expect(decoded).not.toContain("商品總銷售數");
  });

  it("full 日結維持舊商品數量排序、商品名稱與無分隔線總數行", () => {
    const report: ShiftSettlementReport = {
      ...createShiftReportSample(),
      productSales: [
        { name: "未分類商品", quantity: 1 },
        { name: "大量商品", quantity: 5, categoryId: "drink", categoryName: "飲品", categorySort: 20 },
        { name: "贈送商品", quantity: 3, categoryId: "food", categoryName: "主食", categorySort: 1, gifted: true },
      ],
      totalProductQuantity: 9,
    };
    const decoded = decodeBig5(buildShiftReport(report));
    const lines = decoded.split("\n");
    const visible = visibleLines(decoded);
    const highIndex = visible.findIndex((line) => line.includes("大量商品"));
    const giftedIndex = visible.findIndex((line) => line.includes("贈送商品"));
    const lowIndex = visible.findIndex((line) => line.includes("未分類商品"));
    const totalIndex = visible.findIndex((line) => line.includes("商品總銷售數"));

    expect(highIndex).toBeLessThan(giftedIndex);
    expect(giftedIndex).toBeLessThan(lowIndex);
    expect(decoded).not.toContain("【飲品】");
    expect(decoded).not.toContain("【主食】");
    expect(visible[totalIndex]).toContain("9份");
    expect(visible[totalIndex - 1]).toContain("未分類商品");
    expect(lines.find((line) => line.includes("商品總銷售數"))).not.toContain("\x1bE\x01");
  });

  it("日期與報表數值共用固定右錨點；中字輸出仍保持同列比例", () => {
    const report = createShiftReportSample();
    for (const fontSize of ["normal", "doubleHeight"] as const) {
      const decoded = decodeBig5(buildShiftReport(report, { paperWidth: 80, fontSize }));
      expect(pairValueRightEdge(decoded, "開班時間", "12/03 08:00")).toBe(38);
      expect(pairValueRightEdge(decoded, "開班時間", "12/03 08:00") - displayWidth(" 08:00")).toBe(32);
      for (const [label, value] of [
        ["交班人員", "陳店長"],
        ["總交易筆數", "48 筆"],
        ["銷售總額", "$12,850"],
        ["折扣與折讓", "-$350"],
        ["商品總銷售數", "36份"],
      ]) {
        expect(pairValueRightEdge(decoded, label, value)).toBe(32);
      }
      if (fontSize === "doubleHeight") {
        const staffLine = decoded.split("\n").find((line) => line.includes("陳店長"));
        expect(staffLine).toContain("\x1d!\x01");
      }
    }
  });

  it("將當班出勤姓名與上下班時間列印在固定對齊的單行", () => {
    const report = {
      ...createShiftReportSample(),
      attendanceDetails: [{ employeeName: "王小明", clockIn: "09:00", clockOut: "18:00" }],
    };
    for (const fontSize of ["normal", "doubleHeight"] as const) {
      const decoded = decodeBig5(buildShiftReport(report, { fontSize }));
      expect(decoded).toContain("[ 當班人員出勤紀錄 ]");
      expect(pairValueRightEdge(decoded, "王小明", "09:00 ~ 18:00")).toBe(32);
      const attendanceLine = decoded.split("\n").find((line) => line.includes("王小明"))!;
      expect(visibleText(attendanceLine)).toContain("09:00 ~ 18:00");
    }
  });

  it("80 mm 所有列不逾 42 格，店名為 2x2 粗體，報表標題為等比例放大粗體置中", () => {
    const decoded = decodeBig5(
      buildShiftReport(createShiftReportSample(), { paperWidth: 80 }),
    );
    const rawLines = decoded.split("\n");
    const contentLines = visibleLines(decoded);
    expect(contentLines.length).toBeGreaterThan(20);
    for (const line of contentLines)
      expect(displayWidth(line)).toBeLessThanOrEqual(42);

    const titleIndex = rawLines.findIndex((line) =>
      line.includes("【交接班結算報表】"),
    );
    expect(rawLines[0]).toMatch(/^\x1b@\x1c&/);
    expect(rawLines[0]).toContain("\x1d!\x11\x1bE\x01");
    expect(rawLines[titleIndex]).toContain("\x1d!\x01\x1bE\x01");
    expect(rawLines[titleIndex]).toMatch(/\x1ba\x01/);
    expect(rawLines[titleIndex].indexOf("【交接班結算報表】")).toBeGreaterThan(
      0,
    );
  });

  it("帳務金額欄右貼齊，付款細項使用標準字、淨額維持標準比例粗體", () => {
    const decoded = decodeBig5(buildShiftReport(createShiftReportSample()));
    const lines = decoded.split("\n");
    for (const amount of [
      "$12,850",
      "-$350",
      "-$180",
      "$7,500",
      "$3,120",
      "$1,700",
    ]) {
      const line = lines.find((candidate) => candidate.includes(amount));
      expect(line, `missing ${amount}`).toBeTruthy();
      const visible = visibleText(line!);
      expect(visible.endsWith(amount)).toBe(true);
      expect(displayWidth(visible)).toBeLessThanOrEqual(42);
    }
    for (const value of ["$7,500", "$3,120", "$1,700"]) {
      const line = lines.find((candidate) => candidate.includes(value))!;
      expect(line).not.toContain("\x1d!\x00\x1bE\x01");
    }
    expect(lines.find((line) => line.includes("$12,320"))).toContain("\x1d!\x00");
    expect(lines.find((line) => line.includes("$12,320"))).toContain("\x1bE\x01");
    expect(lines.find((line) => line.includes("-$350"))).toContain(
      "折扣與折讓",
    );
    expect(lines.find((line) => line.includes("-$180"))).toContain(
      "作廢／退單 (1筆)",
    );
    expect(lines.find((line) => line.includes("$7,500"))).toContain(
      "現金收款 (30筆)",
    );
    expect(lines.find((line) => line.includes("$5,400"))).toContain(
      "現場點餐 (22單)",
    );
  });

  it("完全不輸出錢箱現金盤點區塊或其明細", () => {
    const report = { ...createShiftReportSample(), cashCounted: 10_250, cashDifference: -50 };
    const decoded = decodeBig5(buildShiftReport(report));
    for (const text of ["錢箱現金盤點", "開班備用金", "現金銷售收入", "現金退款／支出", "實際點鈔金額", "現金短溢差額", "$10,250", "-$50"]) {
      expect(decoded).not.toContain(text);
    }
  });

  it("依動態付款方式與訂單來源陣列逐項列印", () => {
    const report = createShiftReportSample();
    report.paymentMethods.push({ name: "行動支付", count: 2, amount: 540 });
    report.orderSources.push({ name: "電話預訂", count: 1, amount: 330 });
    const decoded = decodeBig5(buildShiftReport(report));
    expect(decoded).toContain("行動支付");
    expect(decoded).toContain("$540");
    expect(decoded).toContain("電話預訂");
    expect(decoded).toContain("$330");
    expect(
      visibleLines(decoded).every((line) => displayWidth(line) <= 42),
    ).toBe(true);
  });

  it("以—表示未記錄欄位，安全清理 CR/LF/tab 並截斷過長左欄而不切半中文字", () => {
    const report: ShiftSettlementReport = {
      ...createShiftReportSample(),
      shiftNumber: `${"交班編號".repeat(30)}\r\n注入行\t尾`,
      paymentMethods: [
        {
          name: `${"超長付款名稱".repeat(12)}\n偽造`,
          count: 1,
          amount: undefined,
        },
      ],
      orderSources: [
        {
          name: `${"超長來源名稱".repeat(10)}\t後綴`,
          count: 1,
          amount: undefined,
        },
      ],
      salesTotal: undefined,
      openingCash: undefined,
    };
    const decoded = decodeBig5(buildShiftReport(report));
    expect(decoded).toContain("—");
    expect(decoded).not.toContain("注入行");
    expect(decoded).not.toContain("偽造");
    expect(decoded).not.toContain("\t");
    expect(
      visibleLines(decoded).every((line) => displayWidth(line) <= 42),
    ).toBe(true);
  });

  it("包含簽名欄位與指定進紙、切紙結尾", () => {
    const decoded = decodeBig5(buildShiftReport(createShiftReportSample()));
    expect(decoded).toContain("交班人簽名：");
    expect(decoded).toContain("接班人簽名：");
    expect(decoded).toContain("_".repeat(12));
    expect(decoded).toContain("[ 營業總覽 ]");
    expect(decoded).toContain("[ 付款方式明細 ]");
    expect(decoded).toContain("[ 當日銷售商品數量統計 ]");
    expect(decoded).toContain("[ 訂單來源統計 ]");
    expect(decoded).not.toContain("錢箱現金盤點");
    expect(decoded.endsWith("\x1bd\x05\x1dV\x42\x00")).toBe(true);
  });

  it("紙寬與標題/基礎字級可配置，雙寬列會相應縮短可用字格", () => {
    const normal = decodeBig5(
      buildShiftReport(createShiftReportSample(), { paperWidth: 58 }),
    );
    const doubleWidth = decodeBig5(
      buildShiftReport(createShiftReportSample(), {
        paperWidth: 80,
        fontSize: "doubleWidth",
        titleSize: "doubleHeight",
      }),
    );
    expect(visibleLines(normal).every((line) => displayWidth(line) <= 42)).toBe(
      true,
    );
    const shiftLine = doubleWidth
      .split("\n")
      .find((line) => line.includes("SH-20261203-01"))!;
    expect(shiftLine).toContain("\x1d!\x11");
    expect(doubleWidth.split("\n")[0]).toContain("\x1d!\x01");
    expect(doubleWidth.split("\n")[0]).toContain("\x1bE\x01");
    expect(pairValueRightEdge(doubleWidth, "交班人員", "陳店長")).toBe(16);
  });

  it("交接班報表套用自訂 ESC/POS 行距，字型維持等比例並在列後與結尾復原", () => {
    const decoded = decodeBig5(buildShiftReport(createShiftReportSample(), { lineSpacingDots: 28 }));
    expect(decoded).toContain("\x1b3\x38\x1ba\x01\x1d!\x11");
    expect(decoded).toContain("\x1b3\x1c\x1ba\x00\x1d!\x00");
    expect(decoded).toContain("\x1b2");
    expect(decoded.endsWith("\x1b2\x1bd\x05\x1dV\x42\x00")).toBe(true);
    const legacy = decodeBig5(buildShiftReport(createShiftReportSample()));
    expect(legacy).not.toContain("\x1b3");
  });
});
