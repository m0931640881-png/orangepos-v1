import { describe, expect, it } from "vitest";
import { seedState } from "./seed";
import { findStoreByCredentials, hasActiveConnections, isValidSharedMenu, needsDefaultSharedMenu, projectMenuOnly, type FirebaseSharedMenu } from "./firebase-realtime-model";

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

  it("seeds an absent, malformed or empty menu but preserves a populated menu", () => {
    expect(needsDefaultSharedMenu(null)).toBe(true);
    expect(needsDefaultSharedMenu({ categories: [], products: [], groups: [] })).toBe(true);
    expect(needsDefaultSharedMenu({ categories: [], products: "invalid", groups: [] })).toBe(true);
    expect(isValidSharedMenu(defaultMenu)).toBe(true);
    expect(needsDefaultSharedMenu(defaultMenu)).toBe(false);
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
});
