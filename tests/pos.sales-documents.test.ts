import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import {
  addCalendarMonthsClamped,
  filterSalesDocumentsByDateRange,
  getDefaultSalesDocumentDateRange,
  getMaximumSalesDocumentEndDate,
  getSalesDocumentOrders,
} from "../lib/pos/sales-documents-query";
import {
  buildSalesDocumentWorkbook,
  getSalesDocumentEmailBody,
  getSalesDocumentEmailSubject,
  getSalesDocumentFileName,
} from "../lib/pos/sales-documents-workbook";
import type { Order } from "../lib/pos/types";

const localIso = (year: number, month: number, day: number, hour = 12) =>
  new Date(year, month - 1, day, hour, 0, 0, 0).toISOString();

function makeOrder(overrides: Partial<Order> & Pick<Order, "id" | "number" | "createdAt" | "subtotal">): Order {
  const { id, number, createdAt, subtotal, ...optionalFields } = overrides;
  return {
    id,
    number,
    createdAt,
    mode: "外帶",
    pickupNumber: "T001",
    lines: [{
      id: "item-tea",
      productId: "tea",
      name: "冬瓜茶",
      unitPrice: 50,
      quantity: 2,
      choices: [{ groupId: "sugar", groupName: "甜度", optionId: "half", optionName: "半糖", unitPrice: 0, quantity: 1 }],
    }],
    subtotal,
    payments: [{ method: "現金", amount: subtotal }],
    received: subtotal,
    change: 0,
    note: "外帶",
    ...optionalFields,
  };
}

describe("銷售單據日期範圍查詢", () => {
  it("排除待接單與已接單未收款 QR 訂單，保留已付款 QR 歷史及一般 POS 訂單", () => {
    const pendingQr = makeOrder({ id: "qr-pending", number: "Q001", createdAt: localIso(2025, 6, 10), subtotal: 100, source: "qr", status: "待接單", payments: [], received: 0 });
    const acceptedQr = makeOrder({ id: "qr-accepted", number: "Q002", createdAt: localIso(2025, 6, 10), subtotal: 200, source: "qr", status: "已接單", payments: [], received: 0 });
    const paidQr = makeOrder({ id: "qr-paid", number: "Q003", createdAt: localIso(2025, 6, 10), subtotal: 300, source: "qr", status: "已結帳" });
    const posOrder = makeOrder({ id: "pos-order", number: "T001", createdAt: localIso(2025, 6, 10), subtotal: 400, source: "pos", status: "已結帳" });

    expect(getSalesDocumentOrders([pendingQr, acceptedQr, paidQr, posOrder]).map((order) => order.id))
      .toEqual(["qr-paid", "pos-order"]);
  });

  it("預設當月與前兩個月，依裝置本地日期切分起迄日", () => {
    const range = getDefaultSalesDocumentDateRange(new Date(2025, 5, 18, 20, 15));
    expect(range.startDate).toEqual(new Date(2025, 3, 1));
    expect(range.endDate).toEqual(new Date(2025, 5, 18));
  });

  it("以日曆月份夾取月底，將查詢上限限制在最多三個月", () => {
    expect(addCalendarMonthsClamped(new Date(2025, 0, 31), 1)).toEqual(new Date(2025, 1, 28));
    expect(getMaximumSalesDocumentEndDate(new Date(2025, 0, 31))).toEqual(new Date(2025, 3, 29));
  });

  it("起迄日皆納入查詢，排除下一日及無效建立時間", () => {
    const first = makeOrder({ id: "first", number: "A001", createdAt: localIso(2025, 6, 10, 0), subtotal: 100 });
    const last = makeOrder({ id: "last", number: "A002", createdAt: localIso(2025, 6, 11, 23), subtotal: 200 });
    const nextDay = makeOrder({ id: "next", number: "A003", createdAt: localIso(2025, 6, 12, 0), subtotal: 300 });
    const invalid = makeOrder({ id: "invalid", number: "A004", createdAt: "not-a-date", subtotal: 400 });

    const result = filterSalesDocumentsByDateRange([first, last, nextDay, invalid], new Date(2025, 5, 10), new Date(2025, 5, 11));
    expect(result.map((order) => order.id)).toEqual(["first", "last"]);
    expect(filterSalesDocumentsByDateRange([first], new Date(2025, 5, 12), new Date(2025, 5, 10))).toEqual([]);
  });
});

describe("銷售單據 Excel 郵件匯出", () => {
  it("建立含查詢條件、狀態、銷售單據及商品明細的可讀取 XLSX", () => {
    const order = makeOrder({
      id: "sale-1",
      number: "T023",
      createdAt: localIso(2025, 6, 10, 14),
      subtotal: 100,
      status: "已結帳",
      einvoice: {
        provider: "amego",
        environment: "test",
        issueStatus: "issued",
        mode: "carrier",
        carrierCode: "/ABC1234",
        invoiceNumber: "AE30053194",
      },
      itemReturns: [{ lineId: "item-tea", quantity: 1, returnedAt: localIso(2025, 6, 11, 9) }],
    });
    const start = new Date(2025, 5, 1);
    const end = new Date(2025, 5, 30);
    const bytes = buildSalesDocumentWorkbook([order], start, end, "已結帳");
    const workbook = XLSX.read(bytes, { type: "array" });

    expect(workbook.SheetNames).toEqual(["查詢摘要", "銷售單據", "商品明細"]);
    const summary = XLSX.utils.sheet_to_json(workbook.Sheets["查詢摘要"], { header: 1 }) as unknown[][];
    expect(summary).toContainEqual(["查詢起日", "2025-06-01"]);
    expect(summary).toContainEqual(["查詢迄日（含）", "2025-06-30"]);
    expect(summary).toContainEqual(["單據狀態篩選", "已結帳"]);
    expect(summary).toContainEqual(["單據筆數", 1]);

    const sales = XLSX.utils.sheet_to_json(workbook.Sheets["銷售單據"], { header: 1 }) as unknown[][];
    expect(sales[1]?.[1]).toBe("T023");
    expect(sales[1]?.[7]).toContain("冬瓜茶 × 2");
    expect(sales[0]).toEqual(expect.arrayContaining(["電子發票號碼", "開立方式", "發票狀態"]));
    expect(sales[1]?.[13]).toBe("AE-30053194");
    expect(sales[1]?.[14]).toBe("手機載具");
    expect(sales[1]?.[15]).toBe("已開立");
    const details = XLSX.utils.sheet_to_json(workbook.Sheets["商品明細"], { header: 1 }) as unknown[][];
    expect(details[1]?.[3]).toBe("冬瓜茶");
    expect(details[1]?.[8]).toBe(1);
    expect(details[0]).toContain("電子發票號碼");
    expect(details[1]?.[9]).toBe("AE-30053194");
    expect(getSalesDocumentFileName(start, end)).toBe("orangepos-sales-2025-06-01-2025-06-30.xlsx");
    expect(getSalesDocumentEmailSubject(start, end)).toContain("2025-06-01 至 2025-06-30");
    expect(getSalesDocumentEmailBody([order], start, end, "已結帳")).toContain("單據狀態篩選：已結帳");
  });

  it("匯出已作廢與開立失敗狀態，不把失敗訂單誤列為已開立發票", () => {
    const voidedOrder = makeOrder({
      id: "sale-voided",
      number: "T024",
      createdAt: localIso(2025, 6, 10, 15),
      subtotal: 80,
      einvoice: {
        provider: "ecpay",
        environment: "production",
        issueStatus: "issued",
        mode: "general",
        invoiceNumber: "AB12345678",
        voidStatus: "voided",
        voidedAt: localIso(2025, 6, 11, 9),
      },
    });
    const rejectedOrder = makeOrder({
      id: "sale-rejected",
      number: "T025",
      createdAt: localIso(2025, 6, 10, 16),
      subtotal: 90,
      einvoice: {
        provider: "amego",
        environment: "test",
        issueStatus: "rejected",
        mode: "donation",
        donationCode: "168001",
        lastMessage: "API rejected",
      },
    });
    const workbook = XLSX.read(buildSalesDocumentWorkbook([voidedOrder, rejectedOrder], new Date(2025, 5, 1), new Date(2025, 5, 30)), { type: "array" });
    const sales = XLSX.utils.sheet_to_json(workbook.Sheets["銷售單據"], { header: 1 }) as unknown[][];
    expect(sales[1]?.[13]).toBe("AB-12345678");
    expect(sales[1]?.[14]).toBe("一般列印");
    expect(String(sales[1]?.[15])).toContain("已作廢");
    expect(sales[2]?.[13]).toBe("");
    expect(sales[2]?.[14]).toBe("愛心捐贈");
    expect(sales[2]?.[15]).toBe("開立失敗");
  });
});
