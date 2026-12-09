import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { buildSharedMenuTemplate, buildSharedMenuWorkbook, parseSharedMenuWorkbook } from "./shared-menu-spreadsheet";
import type { FirebaseSharedMenu } from "./firebase-realtime-model";

const menu: FirebaseSharedMenu = {
  categories: [{ id: "cat-drink", name: "飲料", color: "#fff", sort: 0 }],
  products: [{ id: "p-tea", name: "紅茶", subtitle: "", price: 35, categoryId: "cat-drink", imageUri: "file:///private/local.jpg", groupIds: ["g-sugar"], active: true }],
  groups: [{ id: "g-sugar", name: "甜度", required: true, multi: true, maxSelect: 2, options: [{ id: "o-half", name: "半糖", price: 0 }, { id: "o-extra", name: "加料", price: 10 }] }],
};

describe("shared menu XLSX", () => {
  it("round-trips category, item price, modifier choice, and keeps images out", () => {
    const imported = parseSharedMenuWorkbook(buildSharedMenuWorkbook(menu), menu);
    expect(imported.categories.map(({ name }) => name)).toEqual(["飲料"]);
    expect(imported.products[0]).toMatchObject({ name: "紅茶", price: 35, groupIds: ["g-sugar"] });
    expect(imported.products[0]).not.toHaveProperty("imageUri");
    expect(imported.groups[0]).toMatchObject({ name: "甜度", required: true, multi: true, maxSelect: 2 });
    expect(imported.groups[0].options.map((option) => [option.name, option.price])).toEqual([["半糖", 0], ["加料", 10]]);
    const workbook = XLSX.read(buildSharedMenuWorkbook(menu), { type: "array" });
    const modifierRows = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets["客製選項"], { header: 1 });
    expect(modifierRows[0]).toContain("最多可選數量");
    expect(modifierRows.slice(1).every((row) => row[5] === 2)).toBe(true);
  });

  it("imports zero as unlimited and keeps existing limits when reading an older sheet without the column", () => {
    const workbook = XLSX.read(buildSharedMenuWorkbook(menu), { type: "array" });
    const sheet = workbook.Sheets["客製選項"];
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1 });
    rows.forEach((row) => row.splice(5, 1));
    workbook.Sheets["客製選項"] = XLSX.utils.aoa_to_sheet(rows);
    const legacyBytes = XLSX.write(workbook, { bookType: "xlsx", type: "array" }) as ArrayBuffer;
    expect(parseSharedMenuWorkbook(new Uint8Array(legacyBytes), menu).groups[0].maxSelect).toBe(2);

    const currentWorkbook = XLSX.read(buildSharedMenuWorkbook(menu), { type: "array" });
    const currentRows = XLSX.utils.sheet_to_json<unknown[]>(currentWorkbook.Sheets["客製選項"], { header: 1 });
    currentRows.slice(1).forEach((row) => { row[5] = 0; });
    currentWorkbook.Sheets["客製選項"] = XLSX.utils.aoa_to_sheet(currentRows);
    const unlimitedBytes = XLSX.write(currentWorkbook, { bookType: "xlsx", type: "array" }) as ArrayBuffer;
    expect(parseSharedMenuWorkbook(new Uint8Array(unlimitedBytes), menu).groups[0]).not.toHaveProperty("maxSelect");
  });

  it("rejects fractional or negative maxSelect values from Excel", () => {
    const workbook = XLSX.read(buildSharedMenuWorkbook(menu), { type: "array" });
    const rows = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets["客製選項"], { header: 1 });
    rows[1]![5] = 1.5;
    workbook.Sheets["客製選項"] = XLSX.utils.aoa_to_sheet(rows);
    const bytes = XLSX.write(workbook, { bookType: "xlsx", type: "array" }) as ArrayBuffer;
    expect(() => parseSharedMenuWorkbook(new Uint8Array(bytes), menu)).toThrow("最多可選數量");
  });

  it("imports legacy branch sheets with only category, product and amount", () => {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([["分類", "商品", "金額"], ["主食", "炒飯", 90]]), "商品清單");
    const bytes = XLSX.write(workbook, { bookType: "xlsx", type: "array" }) as ArrayBuffer;
    const imported = parseSharedMenuWorkbook(new Uint8Array(bytes));
    expect(imported.products[0]).toMatchObject({ name: "炒飯", price: 90 });
    expect(imported.groups).toEqual([]);
  });

  it("builds a downloadable example template with 15 products, categories, and customizations", () => {
    const bytes = buildSharedMenuTemplate();
    const imported = parseSharedMenuWorkbook(bytes);
    const workbook = XLSX.read(bytes, { type: "array" });
    const productRows = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets["商品清單"], { header: 1 });

    expect(imported.categories).toHaveLength(3);
    expect(imported.products).toHaveLength(15);
    expect(productRows).toHaveLength(16);
    expect(imported.groups.map((group) => group.name)).toEqual(["甜度", "冰塊", "加料（可複選）"]);
    expect(imported.groups.find((group) => group.name === "加料（可複選）")).toMatchObject({ required: false, multi: true });
    expect(imported.products.every((product) => product.groupIds.length === 3)).toBe(true);
  });
});
