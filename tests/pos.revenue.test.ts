import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { buildHandoverWorkbook, getHandoverEmailBody } from "../lib/pos/handover-workbook";
import { buildCurrentShiftReport, buildHandoverReport, getRevenuePeriodBounds } from "../lib/pos/revenue";
import type { Order } from "../lib/pos/types";

const localTime = (year: number, month: number, day: number, hour = 12) =>
  new Date(year, month - 1, day, hour, 0, 0, 0).toISOString();

function makeOrder(overrides: Partial<Order> & Pick<Order, "id" | "number" | "createdAt" | "subtotal">): Order {
  const { id, number, createdAt, subtotal, ...optionalFields } = overrides;
  return {
    id,
    number,
    createdAt,
    mode: "外帶",
    lines: [{
      id: "item-tea",
      productId: "tea",
      name: "冬瓜茶",
      unitPrice: 50,
      quantity: 2,
      choices: [],
    }, {
      id: "item-bowl",
      productId: "bowl",
      name: "牛肉丼飯",
      unitPrice: 200,
      quantity: 1,
      choices: [],
    }],
    subtotal,
    payments: [{ method: "現金", amount: subtotal }],
    received: subtotal,
    change: 0,
    note: "",
    ...optionalFields,
  };
}

describe("本機交接班營收彙總", () => {
  const saleAt = localTime(2025, 6, 10, 10);
  const returnAt = localTime(2025, 6, 11, 13);
  const reversalAt = localTime(2025, 6, 12, 14);
  const reversedOrder = makeOrder({
    id: "order-reversed",
    number: "T001",
    createdAt: saleAt,
    subtotal: 300,
    status: "已反結帳",
    statusHistory: [
      { status: "已結帳", changedAt: saleAt },
      { status: "已反結帳", changedAt: reversalAt },
    ],
    itemReturns: [{ lineId: "item-tea", quantity: 1, returnedAt: returnAt }],
  });

  it("按本地事件日期分別統計銷售、品項退貨與反結帳", () => {
    const sale = buildHandoverReport([reversedOrder], "day", new Date(2025, 5, 10));
    expect(sale.salesAmount).toBe(300);
    expect(sale.settledOrderCount).toBe(1);
    expect(sale.productQuantity).toBe(3);
    expect(sale.netRevenue).toBe(300);

    const returned = buildHandoverReport([reversedOrder], "day", new Date(2025, 5, 11));
    expect(returned.salesAmount).toBe(0);
    expect(returned.itemReturnAmount).toBe(50);
    expect(returned.netRevenue).toBe(-50);

    const reversal = buildHandoverReport([reversedOrder], "day", new Date(2025, 5, 12));
    expect(reversal.reversalAmount).toBe(250);
    expect(reversal.reversalCount).toBe(1);
    expect(reversal.netRevenue).toBe(-250);
  });

  it("依指定的日報日期與月報月份彙總所選期間", () => {
    const june10 = makeOrder({ id: "selected-day", number: "D010", createdAt: localTime(2025, 6, 10), subtotal: 100 });
    const june11 = makeOrder({ id: "other-day", number: "D011", createdAt: localTime(2025, 6, 11), subtotal: 200 });
    const july1 = makeOrder({ id: "other-month", number: "M001", createdAt: localTime(2025, 7, 1), subtotal: 300 });

    const selectedDay = buildHandoverReport([june10, june11, july1], "day", new Date(2025, 5, 10));
    const selectedMonth = buildHandoverReport([june10, june11, july1], "month", new Date(2025, 5, 27));

    expect(selectedDay.periodLabel).toBe("2025 年 06 月 10 日");
    expect(selectedDay.salesAmount).toBe(100);
    expect(selectedMonth.periodLabel).toBe("2025 年 06 月");
    expect(selectedMonth.salesAmount).toBe(300);
  });

  it("依訂單來源分列掃碼與前台銷售金額，總額等於兩者相加", () => {
    const frontCounter = makeOrder({ id: "front-counter", number: "P001", createdAt: saleAt, subtotal: 100 });
    const qrOrder = makeOrder({ id: "qr-sale", number: "Q001", createdAt: saleAt, subtotal: 225, source: "qr" });
    const report = buildHandoverReport([frontCounter, qrOrder], "day", new Date(2025, 5, 10));

    expect(report.posSalesAmount).toBe(100);
    expect(report.qrSalesAmount).toBe(225);
    expect(report.salesAmount).toBe(325);
    expect(report.events.map((event) => event.source)).toEqual(["pos", "qr"]);
  });

  it("逐商品彙總銷售數量及含客製加價的商品總金額", () => {
    const order = makeOrder({
      id: "product-breakdown",
      number: "P010",
      createdAt: saleAt,
      subtotal: 250,
      lines: [{
        id: "tea-1",
        productId: "tea",
        name: "冬瓜茶",
        unitPrice: 50,
        quantity: 2,
        choices: [{ groupId: "size", groupName: "加料", optionId: "pearls", optionName: "珍珠", unitPrice: 10, quantity: 2 }],
      }, {
        id: "tea-2",
        productId: "tea",
        name: "冬瓜茶",
        unitPrice: 50,
        quantity: 1,
        choices: [],
      }, {
        id: "other-tea",
        productId: "tea-special",
        name: "冬瓜茶",
        unitPrice: 60,
        quantity: 1,
        choices: [],
      }],
    });
    const report = buildHandoverReport([order], "day", new Date(2025, 5, 10));
    expect(report.productSales).toContainEqual({ productId: "tea", productName: "冬瓜茶", quantity: 3, totalAmount: 190 });
    expect(report.productSales).toContainEqual({ productId: "tea-special", productName: "冬瓜茶", quantity: 1, totalAmount: 60 });
  });

  it("反結帳會扣除反結帳前已退品項價值，避免同一金額重複扣除", () => {
    const report = buildHandoverReport([reversedOrder], "month", new Date(2025, 5, 20));
    expect(report.salesAmount).toBe(300);
    expect(report.itemReturnAmount).toBe(50);
    expect(report.reversalAmount).toBe(250);
    expect(report.netRevenue).toBe(0);
    expect(report.events.map((event) => event.kind)).toEqual(["銷售", "品項退貨", "反結帳"]);
  });

  it("將缺少狀態欄位的舊訂單視為已結帳，並依本地日界線分桶", () => {
    const legacy = makeOrder({ id: "legacy", number: "L001", createdAt: localTime(2025, 6, 30, 23), subtotal: 300 });
    delete legacy.status;
    delete legacy.statusHistory;
    const lastDay = buildHandoverReport([legacy], "day", new Date(2025, 5, 30));
    const nextDay = buildHandoverReport([legacy], "day", new Date(2025, 6, 1));
    expect(lastDay.settledOrderCount).toBe(1);
    expect(nextDay.settledOrderCount).toBe(0);
    expect(lastDay.periodLabel).toBe("2025 年 06 月 30 日");
  });

  it("建立本地月／年起訖邊界", () => {
    const month = getRevenuePeriodBounds(new Date(2025, 1, 28, 18), "month");
    expect(month.start.getFullYear()).toBe(2025);
    expect(month.start.getMonth()).toBe(1);
    expect(month.start.getDate()).toBe(1);
    expect(month.end.getMonth()).toBe(2);
    const year = getRevenuePeriodBounds(new Date(2025, 7, 9), "year");
    expect(year.start.getMonth()).toBe(0);
    expect(year.start.getDate()).toBe(1);
    expect(year.end.getFullYear()).toBe(2026);
  });

  it("依本機記錄時間統計日／月／年交接班次數", () => {
    const records = [
      { id: "handover-1", recordedAt: localTime(2025, 6, 10, 9), reportPeriod: "day" as const, reportLabel: "2025 年 06 月 10 日" },
      { id: "handover-2", recordedAt: localTime(2025, 6, 10, 18), reportPeriod: "day" as const, reportLabel: "2025 年 06 月 10 日" },
      { id: "handover-3", recordedAt: localTime(2025, 7, 1, 10), reportPeriod: "month" as const, reportLabel: "2025 年 07 月" },
    ];
    expect(buildHandoverReport([], "day", new Date(2025, 5, 10), records).handoverCount).toBe(2);
    expect(buildHandoverReport([], "month", new Date(2025, 5, 1), records).handoverCount).toBe(2);
    expect(buildHandoverReport([], "year", new Date(2025, 0, 1), records).handoverCount).toBe(3);
    expect(buildHandoverReport([], "month", new Date(2025, 6, 1), records).handoverRecords[0]?.id).toBe("handover-3");
  });

  it("交班後只計算新班營收，且保留完整歷史日營收與交易", () => {
    const beforeHandover = makeOrder({ id: "shift-old", number: "S001", createdAt: localTime(2025, 6, 10, 9), subtotal: 100 });
    const afterHandover = makeOrder({ id: "shift-new", number: "S002", createdAt: localTime(2025, 6, 10, 13), subtotal: 200 });
    const handoverRecords = [{ id: "shift-close", recordedAt: localTime(2025, 6, 10, 12), reportPeriod: "day" as const, reportLabel: "2025 年 06 月 10 日" }];
    const orders = [beforeHandover, afterHandover];

    const currentShift = buildCurrentShiftReport(orders, new Date(2025, 5, 10, 15), handoverRecords);
    const justClosedShift = buildCurrentShiftReport(orders, new Date(2025, 5, 10, 12), handoverRecords);
    const dayHistory = buildHandoverReport(orders, "day", new Date(2025, 5, 10));
    expect(currentShift.netRevenue).toBe(200);
    expect(currentShift.settledOrderCount).toBe(1);
    expect(currentShift.productQuantity).toBe(3);
    expect(justClosedShift.netRevenue).toBe(0);
    expect(justClosedShift.productQuantity).toBe(0);
    expect(dayHistory.netRevenue).toBe(300);
    expect(dayHistory.settledOrderCount).toBe(2);
    expect(orders).toHaveLength(2);
  });

  it("輸出可重新讀取的 XLSX 活頁簿，含摘要、交易明細與交接班記錄", () => {
    const handoverRecords = [{ id: "handover-1", recordedAt: saleAt, reportPeriod: "month" as const, reportLabel: "2025 年 06 月", qrSalesAmount: 75, posSalesAmount: 200, totalSalesAmount: 275, productSales: [{ productId: "tea", productName: "冬瓜茶", quantity: 3, totalAmount: 150 }], attendanceDetails: [{ employeeId: "e1", employeeName: "王小明", clockIn: "09:00", clockOut: "18:00", workDate: "2025-06-10" }] }];
    const qrOrder = makeOrder({ id: "qr-sale", number: "Q001", createdAt: saleAt, subtotal: 125, source: "qr", status: "已結帳" });
    const report = buildHandoverReport([reversedOrder, qrOrder], "month", new Date(2025, 5, 20), handoverRecords);
    const bytes = buildHandoverWorkbook(report);
    const workbook = XLSX.read(bytes, { type: "array" });
    expect(workbook.SheetNames).toEqual(["交接班摘要", "商品銷售彙總", "交易明細", "交接班記錄", "交班商品明細", "交班人員出勤"]);
    const summary = XLSX.utils.sheet_to_json(workbook.Sheets["交接班摘要"], { header: 1 }) as unknown[][];
    expect(summary).toContainEqual(["前台訂單金額（NT$）", 300]);
    expect(summary).toContainEqual(["掃碼訂單金額（NT$）", 125]);
    expect(summary).toContainEqual(["總銷售金額（NT$）", 425]);
    expect(summary).toContainEqual(["反結帳金額（NT$）", 250]);
    expect(summary).toContainEqual(["交接班記錄次數", 1]);
    const productSummary = XLSX.utils.sheet_to_json(workbook.Sheets["商品銷售彙總"], { header: 1 }) as unknown[][];
    expect(productSummary).toContainEqual(["冬瓜茶", "tea", 4, 200]);
    expect(productSummary).toContainEqual(["牛肉丼飯", "bowl", 2, 400]);
    expect(getHandoverEmailBody(report)).toContain("掃碼訂單金額：NT$ 125");
    expect(getHandoverEmailBody(report)).toContain("前台訂單金額：NT$ 300");
    expect(getHandoverEmailBody(report)).toContain("總銷售金額：NT$ 425");
    expect(getHandoverEmailBody(report)).toContain("冬瓜茶：4 件，總金額 NT$ 200");
    const details = XLSX.utils.sheet_to_json(workbook.Sheets["交易明細"], { header: 1 }) as unknown[][];
    expect(details).toHaveLength(5);
    expect(details[1]?.[1]).toBe("銷售");
    expect(details[1]?.[6]).toBe("前台訂單");
    expect(details[2]?.[6]).toBe("掃碼訂單");
    const handovers = XLSX.utils.sheet_to_json(workbook.Sheets["交接班記錄"], { header: 1 }) as unknown[][];
    expect(handovers[1]?.[1]).toContain("2025");
    expect(handovers[1]?.slice(3)).toEqual([75, 200, 275]);
    const handoverProducts = XLSX.utils.sheet_to_json(workbook.Sheets["交班商品明細"], { header: 1 }) as unknown[][];
    expect(handoverProducts[1]?.slice(3)).toEqual(["tea", "冬瓜茶", 3, 150]);
    const attendance = XLSX.utils.sheet_to_json(workbook.Sheets["交班人員出勤"], { header: 1 }) as unknown[][];
    expect(attendance[1]?.slice(2)).toEqual(["王小明", "09:00", "18:00"]);
    expect(getHandoverEmailBody(report)).toContain("王小明：09:00 ~ 18:00");
  });

  it("將交班當下的本班淨營收封存在 Excel 摘要與郵件內容", () => {
    const report = {
      ...buildHandoverReport([], "day", new Date(2025, 5, 10)),
      shiftQrSalesAmount: 100,
      shiftPosSalesAmount: 200,
      shiftSalesAmount: 300,
      shiftNetRevenue: 275,
      shiftProductSales: [{ productId: "tea", productName: "冬瓜茶", quantity: 3, totalAmount: 150 }],
    };
    const workbook = XLSX.read(buildHandoverWorkbook(report), { type: "array" });
    const summary = XLSX.utils.sheet_to_json(workbook.Sheets["交接班摘要"], { header: 1 }) as unknown[][];
    expect(summary).toContainEqual(["本班掃碼訂單金額（NT$）", 100]);
    expect(summary).toContainEqual(["本班前台訂單金額（NT$）", 200]);
    expect(summary).toContainEqual(["本班總銷售金額（NT$）", 300]);
    expect(summary).toContainEqual(["本班淨營收（NT$）", 275]);
    expect(getHandoverEmailBody(report)).toContain("本班總銷售金額：NT$ 300");
    expect(getHandoverEmailBody(report)).toContain("本班各商品銷售數量與金額：");
    expect(getHandoverEmailBody(report)).toContain("冬瓜茶：3 件，總金額 NT$ 150");
  });
});
