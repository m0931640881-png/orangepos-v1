import { describe, expect, it } from "vitest";
import { seedState } from "./seed";
import { getMissingRequiredModifierGroup, getProductModifierGroups, hasRequiredModifierGroup } from "./modifier-groups";
import type { Category, ModifierGroup, Product } from "./types";

describe("商品客製群組篩選", () => {
  it("飲料只顯示甜度和冰塊，不帶入辣度／不辣預設值", () => {
    const drink = seedState.products.find((product) => product.id === "p7")!;
    const groups = getProductModifierGroups(drink, seedState.categories, seedState.groups);

    expect(groups.map((group) => group.id)).toEqual(["g-sweet", "g-ice"]);
    expect(groups.flatMap((group) => group.options.map((option) => option.name))).not.toContain("不辣");
  });

  it("舊菜單即使曾把辣度群組套到飲品，也只提供飲料客製群組", () => {
    const categories: Category[] = [{ id: "beverages", name: "飲料", color: "#fff", sort: 0 }];
    const product: Product = {
      id: "old-tea", name: "珍珠奶茶", subtitle: "", price: 70,
      categoryId: "beverages", groupIds: ["spicy", "sweet", "ice"], active: true,
    };
    const groups: ModifierGroup[] = [
      { id: "spicy", name: "辣度", required: true, multi: false, options: [{ id: "no", name: "不辣", price: 0 }] },
      { id: "sweet", name: "甜度", required: true, multi: false, options: [{ id: "half", name: "半糖", price: 0 }] },
      { id: "ice", name: "冰塊", required: true, multi: false, options: [{ id: "less", name: "少冰", price: 0 }] },
    ];

    expect(getProductModifierGroups(product, categories, groups).map((group) => group.id)).toEqual(["sweet", "ice"]);
  });

  it("非飲料商品仍保留辣度選擇", () => {
    const product = seedState.products.find((item) => item.id === "p1")!;
    expect(getProductModifierGroups(product, seedState.categories, seedState.groups).map((group) => group.id)).toContain("g-spicy");
  });
});


describe("必選客製化選擇狀態", () => {
  it("必選群組要求開啟選擇視窗，但不自動替第一個選項預選", () => {
    const groups: ModifierGroup[] = [{ id: "spicy", name: "辣度", required: true, multi: false, options: [{ id: "mild", name: "微辣", price: 0 }] }];
    expect(hasRequiredModifierGroup(groups)).toBe(true);
    expect(getMissingRequiredModifierGroup(groups, [])?.name).toBe("辣度");
    expect(getMissingRequiredModifierGroup(groups, [{ groupId: "spicy" }])).toBeUndefined();
  });

  it("沒有可選項目的必選群組不會造成無法完成的選擇流程", () => {
    const groups: ModifierGroup[] = [{ id: "empty", name: "辣度", required: true, multi: false, options: [] }];
    expect(hasRequiredModifierGroup(groups)).toBe(false);
    expect(getMissingRequiredModifierGroup(groups, [])).toBeUndefined();
  });
});
