import { describe, expect, it } from "vitest";
import { assignKitchenPrinters, clearKitchenPrinters, moveId, reorderCatalog, upsertCategory, upsertProduct } from "./product-settings";
import type { Category, Product } from "./types";

const cats: Category[] = [
  { id: "a", name: "A", color: "#fff", sort: 0 },
  { id: "b", name: "B", color: "#eee", sort: 1 },
];
const ps: Product[] = [
  { id: "a2", name: "A2", subtitle: "", price: 2, categoryId: "a", groupIds: ["g"], active: true },
  { id: "b1", name: "B1", subtitle: "", price: 1, categoryId: "b", groupIds: [], active: true, kitchenPrinterIds: ["old"] },
  { id: "a1", name: "A1", subtitle: "", price: 1, categoryId: "a", groupIds: [], active: true },
];

describe("product settings", () => {
  it("moves category or product IDs without mutating the source", () => {
    expect(moveId(["a", "b", "c"], "b", "up")).toEqual(["b", "a", "c"]);
    expect(moveId(["a", "b"], "a", "up")).toEqual(["a", "b"]);
  });
  it("replaces kitchen assignments only for selected products and deduplicates printers", () => {
    const next = assignKitchenPrinters(ps, ["a2", "b1"], ["k1", "k1", "k2"]);
    expect(next.map((p) => p.kitchenPrinterIds)).toEqual([["k1", "k2"], ["old", "k1", "k2"], undefined]);
    expect(clearKitchenPrinters(ps, ["b1"])[1]?.kitchenPrinterIds).toEqual([]);
    expect(ps[1]?.kitchenPrinterIds).toEqual(["old"]);
  });
  it("persists category order and reorders products within each category", () => {
    const next = reorderCatalog(cats, ps, ["b", "a"], ["a1", "b1", "a2"]);
    expect(next.categories.map((c) => [c.id, c.sort])).toEqual([["b", 0], ["a", 1]]);
    expect(next.products.map((p) => p.id)).toEqual(["b1", "a1", "a2"]);
  });
  it("creates and updates categories and products without mutating source arrays", () => {
    const newCategory = { id: "c", name: "C", color: "#abc", sort: 2 };
    const createdCategories = upsertCategory(cats, newCategory);
    expect(createdCategories.map((item) => item.id)).toEqual(["a", "b", "c"]);
    expect(cats.map((item) => item.id)).toEqual(["a", "b"]);

    const newProduct: Product = { id: "c1", name: "C1", subtitle: "", price: 3, categoryId: "c", groupIds: [], active: true };
    const createdProducts = upsertProduct(ps, newProduct);
    const updatedProducts = upsertProduct(createdProducts, { ...newProduct, price: 4 });
    expect(createdProducts.map((item) => item.id)).toEqual(["a2", "b1", "a1", "c1"]);
    expect(updatedProducts.filter((item) => item.id === "c1")).toHaveLength(1);
    expect(updatedProducts.find((item) => item.id === "c1")?.price).toBe(4);
    expect(ps.some((item) => item.id === "c1")).toBe(false);
  });
});
