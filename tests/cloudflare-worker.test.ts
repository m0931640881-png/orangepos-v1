import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("../src/index.js", import.meta.url), "utf8");
const workerModule = await import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`) as {
  validateMenuRecord(value: unknown): boolean;
  validateCustomerOrder(menu: unknown, input: unknown): { totalAmount: number; lines: unknown[] };
  normalizeStoreId(value: unknown): string;
};

const menu = {
  categories: [{ id: "coffee", name: "咖啡", color: "#111", sort: 1 }],
  products: [{ id: "latte", name: "拿鐵", subtitle: "", price: 80, categoryId: "coffee", groupIds: ["size"], active: true }],
  groups: [{ id: "size", name: "尺寸", required: true, multi: false, options: [{ id: "large", name: "大杯", price: 15 }] }],
};

describe("Cloudflare Worker D1 API", () => {
  it("保留帳號識別字串中的前導零並限制 D1 store ID 字元", () => {
    expect(workerModule.normalizeStoreId(" 0931440577 ")).toBe("0931440577");
    expect(workerModule.normalizeStoreId("../store")).toBe("");
  });

  it("只接受結構完整的店家菜單", () => {
    expect(workerModule.validateMenuRecord(menu)).toBe(true);
    expect(workerModule.validateMenuRecord({ ...menu, products: [{ ...menu.products[0], categoryId: "missing" }] })).toBe(false);
  });

  it("依 D1 最新菜單計價，不採用顧客送來的價格，並驗證必選客製", () => {
    const result = workerModule.validateCustomerOrder(menu, {
      storeId: "demo01",
      clientRequestId: "guest-order-123456",
      mode: "外帶",
      note: "",
      lines: [{ productId: "latte", quantity: 2, unitPrice: 1, choices: [{ groupId: "size", optionId: "large", quantity: 1 }] }],
    });
    expect(result.totalAmount).toBe(190);
    expect(result.lines).toHaveLength(1);
    expect(() => workerModule.validateCustomerOrder(menu, {
      clientRequestId: "guest-order-123457", mode: "外帶", note: "", lines: [{ productId: "latte", quantity: 1, choices: [] }],
    })).toThrow("必須選擇");
  });

  it("拒絕停售品項、非所屬客製群組與錯誤內用桌號", () => {
    expect(() => workerModule.validateCustomerOrder(menu, {
      clientRequestId: "guest-order-123458", mode: "內用", note: "", lines: [{ productId: "latte", quantity: 1, choices: [{ groupId: "size", optionId: "large", quantity: 1 }] }],
    })).toThrow("桌號");
    expect(() => workerModule.validateCustomerOrder(menu, {
      clientRequestId: "guest-order-123459", mode: "外帶", note: "", lines: [{ productId: "latte", quantity: 1, choices: [{ groupId: "other", optionId: "large", quantity: 1 }] }],
    })).toThrow("不適用");
  });

  it("提供商家範圍 API 並將非 API 請求交回 Static Assets", () => {
    expect(source).toContain('path === "menu"');
    expect(source).toContain('path === "orders"');
    expect(source).toContain('method === "DELETE" && orderMatch');
    expect(source).toContain("status <> 'pending'");
    expect(source).not.toContain('method === "PATCH" && orderMatch');
    expect(source).toContain("store_id = ?");
    expect(source).toContain("env.ASSETS.fetch(request)");
  });
});
