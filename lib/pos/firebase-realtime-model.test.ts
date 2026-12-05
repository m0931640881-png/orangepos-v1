import { describe, expect, it } from "vitest";
import { seedState } from "./seed";
import { findStoreByCredentials, hasActiveConnections, isValidSharedMenu, needsDefaultSharedMenu, parseSharedMenuJson, projectMenuOnly, sharedMenuRevisionMatches, type FirebaseSharedMenu } from "./firebase-realtime-model";

const defaultMenu: FirebaseSharedMenu = {
  categories: seedState.categories,
  products: seedState.products,
  groups: seedState.groups,
};

describe("Firebase Realtime Database data model", () => {
  it("matches branch credentials case-insensitively by username and rejects wrong passwords", () => {
    const stores = { "op-a-001": { username: "NorthShop", password: "local-pass", isActive: true } };
    expect(findStoreByCredentials(stores, " northshop ", "local-pass")?.[0]).toBe("op-a-001");
    expect(findStoreByCredentials(stores, "northshop", "wrong")).toBeUndefined();
    expect(findStoreByCredentials(stores, "unknown", "local-pass")).toBeUndefined();
  });

  it("derives online state from all active connection children", () => {
    expect(hasActiveConnections(null)).toBe(false);
    expect(hasActiveConnections({})).toBe(false);
    expect(hasActiveConnections({ "conn-one": { connectedAt: 1 } })).toBe(true);
    expect(hasActiveConnections({ "conn-one": { connectedAt: 1 }, "conn-two": { connectedAt: 2 } })).toBe(true);
  });

  it("seeds only absent or valid empty menus and preserves malformed or populated data", () => {
    expect(needsDefaultSharedMenu(null)).toBe(true);
    expect(needsDefaultSharedMenu({ categories: [], products: [], groups: [] })).toBe(true);
    expect(needsDefaultSharedMenu({ categories: [], products: "invalid", groups: [] })).toBe(false);
    expect(isValidSharedMenu(defaultMenu)).toBe(true);
    expect(needsDefaultSharedMenu(defaultMenu)).toBe(false);
  });

  it("matches menu revisions to prevent stale HQ tabs from overwriting newer edits", () => {
    expect(sharedMenuRevisionMatches({ ...defaultMenu, updatedAt: 10 }, 10)).toBe(true);
    expect(sharedMenuRevisionMatches({ ...defaultMenu }, undefined)).toBe(true);
    expect(sharedMenuRevisionMatches({ ...defaultMenu, updatedAt: 11 }, 10)).toBe(false);
    expect(sharedMenuRevisionMatches({ categories: [], products: "invalid", groups: [] }, undefined)).toBe(false);
  });

  it("serializes only categories, products and modifier groups, excluding POS state and unrelated fields", () => {
    const input = {
      categories: seedState.categories,
      products: [{ ...seedState.products[0], kitchenPrinterIds: ["kitchen-1"] }],
      groups: seedState.groups,
      orders: [{ id: "must-not-sync", subtotal: 990 }],
      salesAmount: 990,
    } as unknown as FirebaseSharedMenu & { orders: unknown[]; salesAmount: number };
    const payload = projectMenuOnly(input);
    expect(Object.keys(payload).sort()).toEqual(["categories", "groups", "products"]);
    expect(payload.products[0]).not.toHaveProperty("kitchenPrinterIds");
    expect(payload.products[0].price).toBe(seedState.products[0].price);
    expect(payload.groups[0].options[0]).toHaveProperty("price");
    expect(JSON.stringify(payload)).not.toContain("must-not-sync");
    expect(JSON.stringify(payload)).not.toContain("salesAmount");
  });

  it("parses direct menu JSON and strips fields outside the Firebase menu whitelist", () => {
    const contents = JSON.stringify({
      ...defaultMenu,
      products: [{ ...defaultMenu.products[0], kitchenPrinterIds: ["private-printer"] }],
      attendanceRecords: [{ employeeName: "private" }],
      orders: [{ customerName: "private" }],
      salesAmount: 123456,
    });
    const parsed = parseSharedMenuJson(contents);
    expect(Object.keys(parsed).sort()).toEqual(["categories", "groups", "products"]);
    expect(parsed.products[0]).not.toHaveProperty("kitchenPrinterIds");
    expect(JSON.stringify(parsed)).not.toContain("private");
    expect(JSON.stringify(parsed)).not.toContain("salesAmount");
    expect(parsed.groups[0].options[0].price).toBe(defaultMenu.groups[0].options[0].price);
  });

  it("accepts a wrapped menu export and validates product category and modifier references", () => {
    expect(parseSharedMenuJson(JSON.stringify({ format: "orangepos-shared-menu", menu: defaultMenu })).products).toHaveLength(defaultMenu.products.length);
    const badCategory = { ...defaultMenu, products: [{ ...defaultMenu.products[0], categoryId: "missing" }] };
    expect(() => parseSharedMenuJson(JSON.stringify(badCategory))).toThrow("不存在的分類");
    const badGroup = { ...defaultMenu, products: [{ ...defaultMenu.products[0], groupIds: ["missing"] }] };
    expect(() => parseSharedMenuJson(JSON.stringify(badGroup))).toThrow("不存在或重複");
  });

  it("rejects malformed JSON, duplicate IDs, empty menus and negative prices", () => {
    expect(() => parseSharedMenuJson("{")).toThrow("有效 JSON");
    expect(() => parseSharedMenuJson(JSON.stringify({ categories: [], products: [], groups: [] }))).toThrow("至少需要一個分類與一項商品");
    const duplicate = { ...defaultMenu, products: [defaultMenu.products[0], { ...defaultMenu.products[0] }] };
    expect(() => parseSharedMenuJson(JSON.stringify(duplicate))).toThrow("商品 ID 不可重複");
    const negative = { ...defaultMenu, products: [{ ...defaultMenu.products[0], price: -1 }] };
    expect(() => parseSharedMenuJson(JSON.stringify(negative))).toThrow("價格不可為負數");
  });
});
