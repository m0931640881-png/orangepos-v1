import { describe, expect, it } from "vitest";
import type { Order, PrinterProfile, Product } from "../lib/pos/types";
import { createPrinterBatchJobs, enqueuePrinterRequests, preparePrinterRetry, settlePrinterRequests } from "../lib/pos/printer-routing";

const products: Product[] = [
  { id: "tea", name: "冬瓜茶", subtitle: "", price: 50, categoryId: "drink", groupIds: [], active: true },
  { id: "noodle", name: "牛肉麵", subtitle: "", price: 120, categoryId: "hot", groupIds: [], active: true },
];
const order: Order = {
  id: "order-1", number: "T018", createdAt: "2026-12-01T00:00:00.000Z", mode: "外帶", pickupNumber: "018",
  lines: [
    { id: "line-tea", productId: "tea", name: "冬瓜茶", unitPrice: 50, quantity: 3, choices: [] },
    { id: "line-noodle", productId: "noodle", name: "牛肉麵", unitPrice: 120, quantity: 1, choices: [] },
  ],
  subtotal: 270, payments: [{ method: "現金", amount: 270 }], received: 270, change: 0, note: "少冰",
};
const profile = (overrides: Partial<PrinterProfile>): PrinterProfile => ({ id: "printer-a", name: "機器", mode: "escpos", connection: "network", host: "192.168.1.30", port: 9100, ...overrides });

describe("結帳多機分單與補印佇列", () => {
  it("依 productId 對應 Product.categoryId 分單，空單與停用設備略過", () => {
    const jobs = createPrinterBatchJobs(order, [
      profile({ id: "drink", categoryIds: ["drink"] }),
      profile({ id: "empty", categoryIds: ["dessert"] }),
      profile({ id: "disabled", enabled: false, printFullOrder: true }),
    ], products);
    expect(jobs).toHaveLength(1);
    expect(jobs[0].lines.map(line => line.productId)).toEqual(["tea"]);
    expect(jobs[0].order.totalAmount).toBe(150);
    expect(jobs[0].printFullOrder).toBe(false);
  });

  it("完整結帳總單開啟時忽略分類，完整保留品項與訂單金額", () => {
    const jobs = createPrinterBatchJobs(order, [profile({ printFullOrder: true, categoryIds: ["drink"] })], products);
    expect(jobs[0].lines.map(line => line.productId)).toEqual(["tea", "noodle"]);
    expect(jobs[0].order.totalAmount).toBe(270);
    expect(jobs[0].printFullOrder).toBe(true);
  });

  it("TSPL 設備也按被分配品項保留每行數量快照", () => {
    const jobs = createPrinterBatchJobs(order, [profile({ mode: "tspl", categoryIds: ["drink"] })], products);
    expect(jobs[0].lines[0].quantity).toBe(3);
  });

  it("先持久化 sending 任務，失敗後保留錯誤並可手動重試，成功後移除", () => {
    const [request] = createPrinterBatchJobs(order, [profile({ printFullOrder: true })], products);
    const queuedAt = "2026-12-01T00:01:00.000Z";
    let queue = enqueuePrinterRequests([request], queuedAt);
    expect(queue[0].status).toBe("sending");
    queue = settlePrinterRequests(queue, [{ id: request.id, success: false, error: "USB disconnected" }], "2026-12-01T00:01:01.000Z");
    expect(queue[0].status).toBe("pending");
    expect(queue[0].lastError).toBe("USB disconnected");
    queue = preparePrinterRetry(queue, request.id, "2026-12-01T00:02:00.000Z");
    expect(queue[0].attempts).toBe(2);
    expect(queue[0].status).toBe("sending");
    queue = settlePrinterRequests(queue, [{ id: request.id, success: true, bytesWritten: 100 }], "2026-12-01T00:02:01.000Z");
    expect(queue).toEqual([]);
  });
});
