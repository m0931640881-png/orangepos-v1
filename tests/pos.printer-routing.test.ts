import { describe, expect, it } from "vitest";
import type { Order, PrinterProfile, Product } from "../lib/pos/types";
import {
  createPrinterBatchJobs,
  enqueuePrinterRequests,
  removePendingPrinterJobsForDeletedProfiles,
  preparePrinterRetry,
  selectPrintersForReprint,
  settlePrinterRequests,
} from "../lib/pos/printer-routing";

const products: Product[] = [
  {
    id: "tea",
    name: "冬瓜茶",
    subtitle: "",
    price: 50,
    categoryId: "drink",
    groupIds: [],
    active: true,
  },
  {
    id: "noodle",
    name: "牛肉麵",
    subtitle: "",
    price: 120,
    categoryId: "hot",
    groupIds: [],
    active: true,
  },
];
const order: Order = {
  id: "order-1",
  number: "T018",
  createdAt: "2026-12-01T00:00:00.000Z",
  mode: "外帶",
  pickupNumber: "018",
  lines: [
    {
      id: "line-tea",
      productId: "tea",
      name: "冬瓜茶",
      unitPrice: 50,
      quantity: 3,
      choices: [],
    },
    {
      id: "line-noodle",
      productId: "noodle",
      name: "牛肉麵",
      unitPrice: 120,
      quantity: 1,
      choices: [],
    },
  ],
  subtotal: 270,
  payments: [{ method: "現金", amount: 270 }],
  received: 270,
  change: 0,
  note: "少冰",
};
const profile = (overrides: Partial<PrinterProfile>): PrinterProfile => ({
  id: "printer-a",
  name: "機器",
  mode: "escpos",
  connection: "network",
  host: "192.168.1.30",
  port: 9100,
  ...overrides,
});

describe("結帳多機分單與補印佇列", () => {
  it("依 productId 對應 Product.categoryId 分單，空單與停用設備略過", () => {
    const jobs = createPrinterBatchJobs(
      order,
      [
        profile({ id: "drink", categoryIds: ["drink"] }),
        profile({ id: "empty", categoryIds: ["dessert"] }),
        profile({ id: "disabled", enabled: false, printFullOrder: true }),
      ],
      products,
    );
    expect(jobs).toHaveLength(1);
    expect(jobs[0].lines.map((line) => line.productId)).toEqual(["tea"]);
    expect(jobs[0].order.totalAmount).toBe(150);
    expect(jobs[0].printFullOrder).toBe(false);
  });

  it("完整結帳總單開啟時忽略分類，完整保留品項與訂單金額", () => {
    const jobs = createPrinterBatchJobs(
      order,
      [profile({ printFullOrder: true, categoryIds: ["drink"] })],
      products,
    );
    expect(jobs[0].lines.map((line) => line.productId)).toEqual([
      "tea",
      "noodle",
    ]);
    expect(jobs[0].order.totalAmount).toBe(270);
    expect(jobs[0].printFullOrder).toBe(true);
  });

  it("TSPL 設備也按被分配品項保留每行數量快照", () => {
    const jobs = createPrinterBatchJobs(
      order,
      [profile({ mode: "tspl", categoryIds: ["drink"] })],
      products,
    );
    expect(jobs[0].lines[0].quantity).toBe(3);
  });

  it("臨時代印只替換實體傳輸端點，保留原站分類、版型與來源標記；移除轉派即回復", () => {
    const source = profile({
      id: "kitchen-2",
      name: "原廚房 2 站",
      host: "192.168.1.204",
      categoryIds: ["drink"],
      temporaryDelegateToId: "counter",
    });
    const target = profile({
      id: "counter",
      name: "櫃檯機",
      host: "192.168.1.201",
      categoryIds: ["hot"],
    });
    const redirected = createPrinterBatchJobs(
      order,
      [source, target],
      products,
    )[0]!;
    expect(redirected.profile).toMatchObject({
      id: "kitchen-2",
      name: "原廚房 2 站",
      host: "192.168.1.201",
      categoryIds: ["drink"],
    });
    expect(redirected.delegatedFromName).toBe("原廚房 2 站");
    expect(redirected.lines.map((line) => line.productId)).toEqual(["tea"]);
    const restored = createPrinterBatchJobs(
      order,
      [{ ...source, temporaryDelegateToId: undefined }, target],
      products,
    )[0]!;
    expect(restored.profile.host).toBe("192.168.1.204");
    expect(restored.delegatedFromName).toBeUndefined();
  });

  it("停用或列印模式不相容的轉派目標不會被採用", () => {
    const source = profile({
      id: "source",
      categoryIds: ["drink"],
      temporaryDelegateToId: "backup",
    });
    const backup = profile({
      id: "backup",
      host: "192.168.1.31",
      enabled: false,
    });
    const result = createPrinterBatchJobs(
      order,
      [source, backup],
      products,
    )[0]!;
    expect(result.profile.host).toBe("192.168.1.30");
    expect(result.delegatedFromName).toBeUndefined();
  });

  it("先持久化 sending 任務，失敗後保留錯誤並可手動重試，成功後移除", () => {
    const [request] = createPrinterBatchJobs(
      order,
      [profile({ printFullOrder: true })],
      products,
    );
    const queuedAt = "2026-12-01T00:01:00.000Z";
    let queue = enqueuePrinterRequests([request], queuedAt);
    expect(queue[0].status).toBe("sending");
    queue = settlePrinterRequests(
      queue,
      [{ id: request.id, success: false, error: "USB disconnected" }],
      "2026-12-01T00:01:01.000Z",
    );
    expect(queue[0].status).toBe("pending");
    expect(queue[0].lastError).toBe("USB disconnected");
    queue = preparePrinterRetry(queue, request.id, "2026-12-01T00:02:00.000Z");
    expect(queue[0].attempts).toBe(2);
    expect(queue[0].status).toBe("sending");
    queue = settlePrinterRequests(
      queue,
      [{ id: request.id, success: true, bytesWritten: 100 }],
      "2026-12-01T00:02:01.000Z",
    );
    expect(queue).toEqual([]);
  });
});

describe("銷售單據補印與印表機刪除", () => {
  const receipt = profile({ id: "receipt", printFullOrder: true });
  const kitchen = profile({ id: "kitchen", printFullOrder: false, categoryIds: ["drink", "hot"] });
  const label = profile({ id: "label", mode: "tspl" });
  const disabledLabel = profile({ id: "disabled-label", mode: "tspl", enabled: false });

  it("依收據機、廚房機及標籤機用途選取已啟用設備", () => {
    const profiles = [receipt, kitchen, label, disabledLabel];
    expect(selectPrintersForReprint(profiles, "receipt").map((item) => item.id)).toEqual(["receipt"]);
    expect(selectPrintersForReprint(profiles, "kitchen").map((item) => item.id)).toEqual(["kitchen"]);
    expect(selectPrintersForReprint(profiles, "label").map((item) => item.id)).toEqual(["label"]);
  });

  it("刪除印表機時只清除其補印任務並保留其他設備任務", () => {
    const profiles = [receipt, kitchen];
    const requests = createPrinterBatchJobs(order, profiles, products);
    const queued = enqueuePrinterRequests(requests, "2026-12-03T00:00:00.000Z");
    const remaining = removePendingPrinterJobsForDeletedProfiles(
      profiles,
      [kitchen],
      queued,
    );
    expect(remaining.map((job) => job.request.profile.id)).toEqual(["kitchen"]);
  });
});
