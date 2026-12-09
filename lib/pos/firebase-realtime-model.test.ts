import { describe, expect, it } from "vitest";
import { seedState } from "./seed";
import { classifyDeviceBinding, findStoreByCredentials, findStoreByLoginIdentifier, hasActiveConnections, isStoreAccountActive, isValidSharedMenu, mergeRemoteMenuPreservingLocalImages, needsDefaultSharedMenu, normalizeBoundDevices, parseSharedMenuJson, projectMenuOnly, sharedMenuRevisionMatches, type FirebaseSharedMenu } from "./firebase-realtime-model";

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

  it("matches storeId, username, account or loginAccount while trimming surrounding spaces", () => {
    const stores = {
      "merchant-node": { storeId: "0931640881", username: "Cashier-31", loginAccount: "pos-login", account: "legacy-account", id: "legacy-id", password: "local-pass", isActive: true },
    };
    expect(findStoreByLoginIdentifier(stores, " Cashier-31 ")?.[0]).toBe("merchant-node");
    expect(findStoreByLoginIdentifier(stores, " 0931640881 ")?.[0]).toBe("merchant-node");
    expect(findStoreByLoginIdentifier(stores, " POS-LOGIN ")?.[0]).toBe("merchant-node");
    expect(findStoreByLoginIdentifier(stores, "LEGACY-ACCOUNT")?.[0]).toBe("merchant-node");
    expect(findStoreByLoginIdentifier(stores, " legacy-id ")?.[0]).toBe("merchant-node");
    expect(findStoreByLoginIdentifier(stores, "merchant-node")?.[0]).toBe("merchant-node");
    expect(findStoreByLoginIdentifier(stores, " 0931640881 ")?.[1].storeId).toBe("0931640881");
    expect(findStoreByCredentials(stores, " cashier-31 ", "local-pass")?.[0]).toBe("merchant-node");
    expect(findStoreByCredentials(stores, "Cashier-31", "wrong")).toBeUndefined();
  });

  it("derives online state from all active connection children", () => {
    expect(hasActiveConnections(null)).toBe(false);
    expect(hasActiveConnections({})).toBe(false);
    expect(hasActiveConnections({ "conn-one": { connectedAt: 1 } })).toBe(true);
    expect(hasActiveConnections({ "conn-one": { connectedAt: 1 }, "conn-two": { connectedAt: 2 } })).toBe(true);
  });

  it("requires isActive=true and ignores the legacy enabled flag", () => {
    expect(isStoreAccountActive({ isActive: true })).toBe(true);
    expect(isStoreAccountActive({ isActive: true, expiry_date: "2000-01-01" })).toBe(true);
    expect(isStoreAccountActive({ enabled: true })).toBe(false);
    expect(isStoreAccountActive({ isActive: true, enabled: false })).toBe(true);
    expect(isStoreAccountActive({ isActive: false, enabled: true })).toBe(false);
    expect(isStoreAccountActive({ isActive: false })).toBe(false);
    expect(isStoreAccountActive(null)).toBe(false);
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

  it("classifies unbound stores, the same device and a different device", () => {
    expect(classifyDeviceBinding(null, "device-a")).toBe("unbound");
    expect(classifyDeviceBinding("", "device-a")).toBe("unbound");
    expect(classifyDeviceBinding("device-a", "device-a")).toBe("same-device");
    expect(classifyDeviceBinding("device-b", "device-a")).toBe("other-device");
    expect(classifyDeviceBinding(42, "device-a")).toBe("other-device");
  });

  it("normalizes current and legacy device bindings", () => {
    expect(normalizeBoundDevices({ bound_device_id: "legacy-device", bound_device_at: 123 })).toEqual([
      { deviceId: "legacy-device", deviceName: "舊版已綁定裝置", boundAt: 123 },
    ]);
    expect(normalizeBoundDevices({ bound_devices: [{ device_id: "tablet-1", device_name: "櫃台機", bound_at: 456 }] })).toEqual([
      { deviceId: "tablet-1", deviceName: "櫃台機", boundAt: 456 },
    ]);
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
    expect(payload.products[0]).not.toHaveProperty("imageUri");
    expect(payload.products[0].price).toBe(seedState.products[0].price);
    expect(payload.groups[0].options[0]).toHaveProperty("price");
    expect(JSON.stringify(payload)).not.toContain("must-not-sync");
    expect(JSON.stringify(payload)).not.toContain("salesAmount");
  });

  it("validates and preserves modifier maxSelect in shared-menu synchronization", () => {
    const limitedMenu = { ...defaultMenu, groups: defaultMenu.groups.map((group) => ({ ...group, maxSelect: 2 })) };
    expect(isValidSharedMenu(limitedMenu)).toBe(true);
    expect(projectMenuOnly(limitedMenu).groups[0].maxSelect).toBe(2);
    expect(isValidSharedMenu({ ...limitedMenu, groups: [{ ...limitedMenu.groups[0], maxSelect: 1.5 }] })).toBe(false);
    expect(isValidSharedMenu({ ...limitedMenu, groups: [{ ...limitedMenu.groups[0], maxSelect: -1 }] })).toBe(false);
  });

  it("preserves local image by ID first and category/name as fallback", () => {
    const categories = [{ id: "c1", name: "飲料", color: "#fff", sort: 0 }];
    const local = [
      { id: "old-id", name: "紅茶", categoryId: "c1", imageUri: "file:///tea.jpg" },
      { id: "p2", name: "奶茶", categoryId: "c1", imageUri: "file:///milk.jpg" },
    ];
    const remote = [
      { id: "old-id", name: "紅茶改名", categoryId: "c1" },
      { id: "new-id", name: "奶茶", categoryId: "c1" },
    ];
    expect(mergeRemoteMenuPreservingLocalImages(local, remote, categories, categories).map((product) => (product as { imageUri?: string }).imageUri))
      .toEqual(["file:///tea.jpg", "file:///milk.jpg"]);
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
