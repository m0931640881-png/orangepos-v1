import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { buildProductWorkbook, mergeProductSpreadsheet, parseProductWorkbook } from "../lib/pos/product-catalog-spreadsheet";
import { emptyPosState, type Category, type Product } from "../lib/pos/types";

const categories: Category[] = [{ id: "cat-drink", name: "飲料", color: "#F5B341", sort: 0 }];
const existing: Product = {
  id: "tea-1",
  name: "冬瓜茶",
  subtitle: "固定甜度",
  price: 45,
  categoryId: "cat-drink",
  imageUri: "file://tea.jpg",
  groupIds: ["sugar"],
  active: false,
};

function workbookBytes(rows: unknown[][]): Uint8Array {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), "商品清單");
  const output = XLSX.write(workbook, { bookType: "xlsx", type: "array" });
  return output instanceof ArrayBuffer ? new Uint8Array(output) : new Uint8Array(output as Uint8Array);
}

describe("商品 Excel 匯入與匯出", () => {
  it("匯出精簡共用菜單商品與客製工作表", () => {
    const bytes = buildProductWorkbook([existing], categories);
    const workbook = XLSX.read(bytes, { type: "array" });
    expect(workbook.SheetNames).toEqual(["商品清單", "客製選項"]);
    const rows = XLSX.utils.sheet_to_json(workbook.Sheets["商品清單"], { header: 1 }) as unknown[][];
    expect(rows[0]).toEqual(["分類", "品項名稱", "售價", "客製群組"]);
    expect(rows[1]).toEqual(["飲料", "冬瓜茶", 45, ""]);
    expect(workbook.Sheets["客製選項"]).toBeDefined();
  });

  it("解析所需欄位、金額文字與空白列，拒絕缺漏和重複資料", () => {
    expect(parseProductWorkbook(workbookBytes([
      ["分類", "商品", "金額"],
      ["飲料", "冬瓜茶", "NT$ 1,250"],
      ["", "", ""],
    ]))).toEqual([{ category: "飲料", product: "冬瓜茶", amount: 1250 }]);
    expect(() => parseProductWorkbook(workbookBytes([["分類", "商品"], ["飲料", "冬瓜茶"]]))).toThrow("必須包含");
    expect(() => parseProductWorkbook(workbookBytes([["分類", "商品", "金額"], ["飲料", "冬瓜茶", 20], ["飲料", "冬瓜茶", 30]]))).toThrow("重複");
    expect(() => parseProductWorkbook(workbookBytes([["分類", "商品", "金額"], ["飲料", "冬瓜茶", -1]]))).toThrow("大於或等於 0");
  });

  it("同分類同商品只更新價格，新增缺少分類／商品並保留未匯入商品", () => {
    let id = 0;
    const result = mergeProductSpreadsheet({ ...emptyPosState, categories, products: [existing] }, [
      { category: "飲料", product: "冬瓜茶", amount: 50 },
      { category: "點心", product: "紅豆餅", amount: 35 },
    ], () => `new-${++id}`);

    expect(result.createdCount).toBe(1);
    expect(result.updatedCount).toBe(1);
    expect(result.state.categories.map((category) => category.name)).toEqual(["飲料", "點心"]);
    expect(result.state.products).toHaveLength(2);
    expect(result.state.products[0]).toMatchObject({ id: "tea-1", price: 50, subtitle: "固定甜度", imageUri: "file://tea.jpg", groupIds: ["sugar"], active: false });
    expect(result.state.products[1]).toMatchObject({ name: "紅豆餅", price: 35, categoryId: "new-1", active: true });
  });
});
