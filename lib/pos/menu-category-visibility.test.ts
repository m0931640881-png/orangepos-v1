import { describe, expect, it } from "vitest";
import { isProductVisibleInCategory } from "./menu-category-visibility";

describe("商品分類缺漏防呆", () => {
  it("空白、未設定或空白字串分類歸入全部，不混入特定分類", () => {
    expect(isProductVisibleInCategory({}, "all")).toBe(true);
    expect(isProductVisibleInCategory({ categoryId: "" }, "meal")).toBe(false);
    expect(isProductVisibleInCategory({ categoryId: "   " }, "drink")).toBe(false);
    expect(isProductVisibleInCategory({ categoryId: undefined }, "meal")).toBe(false);
  });

  it("有分類商品仍只出現在全部或其所屬分類", () => {
    expect(isProductVisibleInCategory({ categoryId: "meal" }, "all")).toBe(true);
    expect(isProductVisibleInCategory({ categoryId: "meal" }, "meal")).toBe(true);
    expect(isProductVisibleInCategory({ categoryId: "meal" }, "drink")).toBe(false);
  });
});
