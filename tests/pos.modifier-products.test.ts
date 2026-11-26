import { describe, expect, it } from "vitest";
import { syncModifierGroupProducts } from "../lib/pos/modifier-products";
import type { Product } from "../lib/pos/types";

const products: Product[] = [
  { id: "no-group", name: "商品甲", subtitle: "", price: 30, categoryId: "drink", groupIds: [], active: true },
  { id: "has-group", name: "商品乙", subtitle: "", price: 40, categoryId: "food", groupIds: ["spicy", "size"], active: true },
  { id: "other-group", name: "商品丙", subtitle: "", price: 50, categoryId: "food", groupIds: ["size"], active: true },
];

describe("客製群組套用商品", () => {
  it("新增勾選商品的關聯，移除取消勾選商品的關聯，並保留其他群組", () => {
    const result = syncModifierGroupProducts(products, "spicy", ["no-group", "other-group"]);

    expect(result.map((product) => product.groupIds)).toEqual([
      ["spicy"],
      ["size"],
      ["size", "spicy"],
    ]);
    expect(products[1]?.groupIds).toEqual(["spicy", "size"]);
  });

  it("重複保存不會產生重複群組關聯", () => {
    const first = syncModifierGroupProducts(products, "spicy", ["has-group"]);
    const second = syncModifierGroupProducts(first, "spicy", ["has-group"]);

    expect(second[1]?.groupIds).toEqual(["spicy", "size"]);
    expect(second[1]).toBe(first[1]);
  });

  it("忽略不存在的商品 ID，並保留未變更商品的參照", () => {
    const result = syncModifierGroupProducts(products, "spicy", ["missing", "other-group"]);

    expect(result[2]?.groupIds).toEqual(["size", "spicy"]);
    expect(result[0]).toBe(products[0]);
  });
});
