import { describe, expect, it } from "vitest";
import type { Order } from "./types";
import { createSalesReportCsv, createSalesReportFileName } from "./usb-sales-report";

const baseOrder: Order = {
  id: "o1",
  number: "A-001",
  createdAt: "2026-12-11T08:00:00.000Z",
  mode: "內用",
  tableName: "A1",
  status: "已結帳",
  lines: [{ id: "l1", productId: "p1", name: "牛肉麵", unitPrice: 120, quantity: 1, gifted: false, choices: [{ groupId: "g1", groupName: "辣度", optionId: "m1", optionName: "小辣", unitPrice: 0, quantity: 1 }] }],
  subtotal: 120,
  discountAmount: 20,
  payments: [{ method: "cash", amount: 100 }],
  received: 100,
  change: 0,
  note: "",
  einvoice: { provider: "amego", environment: "production", issueStatus: "issued", invoiceNumber: "AB12345678" },
};

describe("全機營業報表 CSV", () => {
  it("輸出指定欄位、UTF-8 BOM、折扣後總額與發票快照", () => {
    const csv = createSalesReportCsv([baseOrder]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain("結帳時間,單據編號,訂單類型,桌號,餐點內容摘要,付款方式,總金額,電子發票號碼,發票狀態");
    expect(csv).toContain("A-001,內用,A1,牛肉麵 × 1（小辣）,現金,100,AB12345678,已開立");
  });

  it("訂單含已結帳狀態歷程時以其時間作為結帳時間", () => {
    const checkedOutAt = "2026-12-10T18:30:00.000Z";
    const csv = createSalesReportCsv([{ ...baseOrder, statusHistory: [{ status: "已結帳", changedAt: checkedOutAt }] }]);

    expect(csv).toContain(new Date(checkedOutAt).toLocaleString("zh-TW", { hour12: false }));
    expect(csv).not.toContain(new Date(baseOrder.createdAt).toLocaleString("zh-TW", { hour12: false }));
  });

  it("反結帳與退貨以負數記錄，未結帳 QR 訂單排除", () => {
    const csv = createSalesReportCsv([
      { ...baseOrder, id: "reversal", number: "A-002", status: "已反結帳" },
      { ...baseOrder, id: "pending", number: "A-003", status: "待接單" },
    ]);
    expect(csv).toContain("A-002,內用,A1,牛肉麵 × 1（小辣）,現金,-100,AB12345678,已開立");
    expect(csv).not.toContain("A-003");
  });

  it("以本地日期建立固定名稱", () => {
    expect(createSalesReportFileName(new Date(2026, 11, 11))).toBe("OrangePOS_營業報表明細_20261211.csv");
  });
});
