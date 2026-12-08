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
      "10,300",
    ]) {
      expect(decoded).toContain(text);
    }
  });

  it("商品總銷售數將數字與份單位緊貼輸出在同一行", () => {
    const report = { ...createShiftReportSample(), totalProductQuantity: 4 };
    const decoded = decodeBig5(buildShiftReport(report));
    const totalLine = decoded.split("\n").find((line) => line.includes("商品總銷售數"));
    expect(totalLine).toBeTruthy();
    expect(visibleText(totalLine!)).toContain("4份");
    expect(visibleText(totalLine!)).not.toContain("4 份");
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
        ["錢箱應有現金", "$10,300"],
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
    expect(rawLines[titleIndex]).toContain("\x1d!\x11\x1bE\x01");
    expect(rawLines[titleIndex]).toMatch(/\x1ba\x01/);
    expect(rawLines[titleIndex].indexOf("【交接班結算報表】")).toBeGreaterThan(
      0,
    );
  });

  it("金額欄右貼齊，付款與錢箱細項用標準字，淨額及應有現金保持標準比例粗體", () => {
    const decoded = decodeBig5(buildShiftReport(createShiftReportSample()));
    const lines = decoded.split("\n");
    for (const amount of [
      "$12,850",
      "-$350",
      "-$180",
      "$7,500",
      "$3,120",
      "$1,700",
      "$3,000",
      "$10,300",
    ]) {
      const line = lines.find((candidate) => candidate.includes(amount));
      expect(line, `missing ${amount}`).toBeTruthy();
      const visible = visibleText(line!);
      expect(visible.endsWith(amount)).toBe(true);
      expect(displayWidth(visible)).toBeLessThanOrEqual(42);
    }
    for (const value of ["$7,500", "$3,120", "$1,700", "$3,000"]) {
      const line = lines.find((candidate) => candidate.includes(value))!;
      expect(line).not.toContain("\x1d!\x00\x1bE\x01");
    }
    expect(lines.find((line) => line.includes("$10,300"))).toContain("\x1d!\x00");
    expect(lines.find((line) => line.includes("$10,300"))).toContain("\x1bE\x01");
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

  it("列印錢箱實點金額與現金短溢差額", () => {
    const report = { ...createShiftReportSample(), cashCounted: 10_250, cashDifference: -50 };
    const decoded = decodeBig5(buildShiftReport(report));
    expect(decoded).toContain("實際點鈔金額");
    expect(decoded).toContain("$10,250");
    expect(decoded).toContain("現金短溢差額");
    expect(decoded).toContain("-$50");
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
    expect(decoded).toContain("[ 錢箱現金盤點 ]");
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
