import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { buildSharedMenuWorkbook, parseSharedMenuWorkbook } from "./shared-menu-spreadsheet";
import type { FirebaseSharedMenu } from "./firebase-realtime-model";

const menu: FirebaseSharedMenu = {
  categories: [{ id: "cat-drink", name: "飲料", color: "#fff", sort: 0 }],
  products: [{ id: "p-tea", name: "紅茶", subtitle: "", price: 35, categoryId: "cat-drink", imageUri: "file:///private/local.jpg", groupIds: ["g-sugar"], active: true }],
  groups: [{ id: "g-sugar", name: "甜度", required: true, multi: false, options: [{ id: "o-half", name: "半糖", price: 0 }, { id: "o-extra", name: "加料", price: 10 }] }],
};

describe("shared menu XLSX", () => {
  it("round-trips category, item price, modifier choice, and keeps images out", () => {
    const imported = parseSharedMenuWorkbook(buildSharedMenuWorkbook(menu), menu);
    expect(imported.categories.map(({ name }) => name)).toEqual(["飲料"]);
    expect(imported.products[0]).toMatchObject({ name: "紅茶", price: 35, groupIds: ["g-sugar"] });
    expect(imported.products[0]).not.toHaveProperty("imageUri");
    expect(imported.groups[0]).toMatchObject({ name: "甜度", required: true, multi: false });
    expect(imported.groups[0].options.map((option) => [option.name, option.price])).toEqual([["半糖", 0], ["加料", 10]]);
  });

  it("imports legacy branch sheets with only category, product and amount", () => {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([["分類", "商品", "金額"], ["主食", "炒飯", 90]]), "商品清單");
    const bytes = XLSX.write(workbook, { bookType: "xlsx", type: "array" }) as ArrayBuffer;
    const imported = parseSharedMenuWorkbook(new Uint8Array(bytes));
    expect(imported.products[0]).toMatchObject({ name: "炒飯", price: 90 });
    expect(imported.groups).toEqual([]);
  });
});
