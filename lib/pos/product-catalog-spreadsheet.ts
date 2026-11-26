import * as XLSX from "xlsx";
import type { Category, PosState, Product } from "./types";

export type ProductSpreadsheetRow = { category: string; product: string; amount: number };
export type ProductImportSummary = { state: PosState; createdCount: number; updatedCount: number };

const CATEGORY_COLORS = ["#F5B341", "#F7CD79", "#C6DED0", "#E9C9AF"];

export function buildProductWorkbook(products: Product[], categories: Category[]): Uint8Array {
  const categoryNames = new Map(categories.map((category) => [category.id, category.name]));
  const rows: (string | number)[][] = [
    ["分類", "商品", "金額"],
    ...products.map((product) => [categoryNames.get(product.categoryId) ?? "未分類", product.name, product.price]),
  ];
  const worksheet = XLSX.utils.aoa_to_sheet(rows);
  worksheet["!cols"] = [{ wch: 24 }, { wch: 32 }, { wch: 16 }];
  for (let row = 2; row <= rows.length; row += 1) {
    const amount = worksheet[`C${row}`];
    if (amount) amount.z = "#,##0.00;[Red]-#,##0.00";
  }
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "商品清單");
  const output = XLSX.write(workbook, { bookType: "xlsx", type: "array", compression: true });
  return output instanceof ArrayBuffer ? new Uint8Array(output) : new Uint8Array(output as Uint8Array);
}

export function parseProductWorkbook(bytes: Uint8Array): ProductSpreadsheetRow[] {
  const workbook = XLSX.read(bytes, { type: "array" });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) throw new Error("Excel 檔沒有工作表。");
  const values = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[sheetName], { header: 1, raw: true, defval: "" });
  if (!values.length) throw new Error("Excel 商品清單是空的。");
  const headers = (values[0] ?? []).map((value) => String(value ?? "").trim());
  const categoryIndex = headers.indexOf("分類");
  const productIndex = headers.indexOf("商品");
  const amountIndex = headers.indexOf("金額");
  if (categoryIndex < 0 || productIndex < 0 || amountIndex < 0) {
    throw new Error("Excel 第一列必須包含「分類」、「商品」、「金額」欄位。");
  }

  const rows: ProductSpreadsheetRow[] = [];
  const seen = new Set<string>();
  values.slice(1).forEach((row, index) => {
    const category = String(row[categoryIndex] ?? "").trim();
    const product = String(row[productIndex] ?? "").trim();
    const rawAmount = row[amountIndex];
    if (!category && !product && (rawAmount === "" || rawAmount === undefined || rawAmount === null)) return;
    if (!category || !product) throw new Error(`第 ${index + 2} 列缺少分類或商品名稱。`);
    const amount = typeof rawAmount === "number" ? rawAmount : Number(String(rawAmount).replace(/[NT$,$\s]/g, ""));
    if (!Number.isFinite(amount) || amount < 0) throw new Error(`第 ${index + 2} 列金額必須是大於或等於 0 的數字。`);
    const key = `${category.toLocaleLowerCase()}\u0000${product.toLocaleLowerCase()}`;
    if (seen.has(key)) throw new Error(`Excel 第 ${index + 2} 列與其他列的分類及商品重複：${category}／${product}。`);
    seen.add(key);
    rows.push({ category, product, amount });
  });
  if (!rows.length) throw new Error("Excel 商品清單沒有可匯入的商品列。");
  return rows;
}

export function mergeProductSpreadsheet(state: PosState, rows: ProductSpreadsheetRow[], createId: () => string): ProductImportSummary {
  const categories = [...state.categories];
  const products = [...state.products];
  let createdCount = 0;
  let updatedCount = 0;

  for (const row of rows) {
    const normalizedCategory = row.category.trim().toLocaleLowerCase();
    let category = categories.find((item) => item.name.trim().toLocaleLowerCase() === normalizedCategory);
    if (!category) {
      category = {
        id: createId(),
        name: row.category.trim(),
        color: CATEGORY_COLORS[categories.length % CATEGORY_COLORS.length] ?? "#E9C9AF",
        sort: categories.length,
      };
      categories.push(category);
    }

    const normalizedProduct = row.product.trim().toLocaleLowerCase();
    const existing = products.find((item) => item.categoryId === category?.id && item.name.trim().toLocaleLowerCase() === normalizedProduct);
    if (existing) {
      const index = products.findIndex((item) => item.id === existing.id);
      products[index] = { ...existing, price: row.amount };
      updatedCount += 1;
    } else {
      products.push({
        id: createId(),
        name: row.product.trim(),
        subtitle: "",
        price: row.amount,
        categoryId: category.id,
        groupIds: [],
        active: true,
      });
      createdCount += 1;
    }
  }
  return { state: { ...state, categories, products }, createdCount, updatedCount };
}
