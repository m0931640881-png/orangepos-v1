import * as XLSX from "xlsx";
import type { Category, ModifierGroup, Product } from "./types";
import type { FirebaseSharedMenu } from "./firebase-realtime-model";

const COLORS = ["#F5B341", "#F7CD79", "#C6DED0", "#E9C9AF"];
const slug = (value: string) => value.trim().toLowerCase().normalize("NFKD").replace(/[^a-z0-9\u3400-\u9fff]+/g, "-").replace(/^-|-$/g, "").slice(0, 54) || "item";
const bool = (value: unknown) => [true, 1, "1", "true", "是", "Y", "yes"].includes(typeof value === "string" ? value.trim().toLowerCase() : value as never);

export function buildSharedMenuWorkbook(menu: Pick<FirebaseSharedMenu, "categories" | "products" | "groups">): Uint8Array {
  const categoryName = new Map(menu.categories.map((item) => [item.id, item.name]));
  const groupName = new Map(menu.groups.map((item) => [item.id, item.name]));
  const productSheet = XLSX.utils.aoa_to_sheet([
    ["分類", "品項名稱", "售價", "客製群組"],
    ...menu.products.map((product) => [categoryName.get(product.categoryId) ?? "未分類", product.name, product.price, product.groupIds.map((id) => groupName.get(id)).filter(Boolean).join("、")]),
  ]);
  productSheet["!cols"] = [{ wch: 22 }, { wch: 30 }, { wch: 12 }, { wch: 34 }];
  const modifierRows: (string | number)[][] = [["客製群組", "選項名稱", "加價", "必選", "多選", "適用商品"]];
  for (const group of menu.groups) for (const option of group.options) {
    const linkedProducts = menu.products.filter((product) => product.groupIds.includes(group.id)).map((product) => product.name).join("、");
    modifierRows.push([group.name, option.name, option.price, group.required ? "是" : "否", group.multi ? "是" : "否", linkedProducts]);
  }
  const modifierSheet = XLSX.utils.aoa_to_sheet(modifierRows);
  modifierSheet["!cols"] = [{ wch: 24 }, { wch: 24 }, { wch: 12 }, { wch: 10 }, { wch: 10 }, { wch: 48 }];
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, productSheet, "商品清單");
  XLSX.utils.book_append_sheet(workbook, modifierSheet, "客製選項");
  const output = XLSX.write(workbook, { bookType: "xlsx", type: "array", compression: true });
  return output instanceof ArrayBuffer ? new Uint8Array(output) : new Uint8Array(output as Uint8Array);
}

export function parseSharedMenuWorkbook(bytes: Uint8Array, current?: Pick<FirebaseSharedMenu, "categories" | "products" | "groups">): FirebaseSharedMenu {
  const workbook = XLSX.read(bytes, { type: "array" });
  const productSheetName = workbook.SheetNames.find((name) => ["商品清單", "商品"].includes(name)) ?? workbook.SheetNames[0];
  if (!productSheetName) throw new Error("Excel 檔沒有工作表。");
  const productValues = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[productSheetName], { header: 1, raw: true, defval: "" });
  if (!productValues.length) throw new Error("Excel 商品清單是空的。");
  const headers = productValues[0].map((value) => String(value ?? "").trim());
  const catI = headers.indexOf("分類");
  const nameI = headers.findIndex((value) => value === "品項名稱" || value === "商品");
  const priceI = headers.findIndex((value) => value === "售價" || value === "金額" || value === "價格");
  const groupsI = headers.indexOf("客製群組");
  if ([catI, nameI, priceI].some((index) => index < 0)) throw new Error("Excel 商品清單需有「分類、品項名稱、售價」欄位（舊版「商品、金額」亦相容）。");
  const rawProducts = productValues.slice(1).filter((row) => String(row[catI] ?? "").trim() || String(row[nameI] ?? "").trim());
  if (!rawProducts.length) throw new Error("Excel 商品清單沒有可匯入的商品列。");
  const oldCategories = current?.categories ?? [];
  const oldProducts = current?.products ?? [];
  const categories: Category[] = [];
  const products: Product[] = [];
  const groupNamesByProduct = new Map<string, string[]>();
  const seen = new Set<string>();
  for (const [index, row] of rawProducts.entries()) {
    const category = String(row[catI] ?? "").trim();
    const name = String(row[nameI] ?? "").trim();
    const price = typeof row[priceI] === "number" ? row[priceI] as number : Number(String(row[priceI] ?? "").replace(/[NT$,$\s]/g, ""));
    if (!category || !name || !Number.isFinite(price) || price < 0) throw new Error(`第 ${index + 2} 列分類、品項名稱或售價無效。`);
    const key = `${category.toLowerCase()}\u0000${name.toLowerCase()}`;
    if (seen.has(key)) throw new Error(`第 ${index + 2} 列分類與品項名稱重複。`);
    seen.add(key);
    let categoryItem = categories.find((item) => item.name.toLowerCase() === category.toLowerCase());
    if (!categoryItem) {
      const old = oldCategories.find((item) => item.name.toLowerCase() === category.toLowerCase());
      categoryItem = { id: old?.id ?? `cat-${slug(category)}`, name: category, color: old?.color ?? COLORS[categories.length % COLORS.length], sort: categories.length };
      categories.push(categoryItem);
    }
    const old = oldProducts.find((item) => item.name.toLowerCase() === name.toLowerCase() && (oldCategories.find((cat) => cat.id === item.categoryId)?.name.toLowerCase() === category.toLowerCase()));
    const productId = old?.id ?? `product-${slug(category)}-${slug(name)}`;
    const linked = groupsI >= 0 ? String(row[groupsI] ?? "").split(/[、,，;；]/).map((item) => item.trim()).filter(Boolean) : [];
    groupNamesByProduct.set(productId, linked);
    products.push({ id: productId, name, subtitle: old?.subtitle ?? "", price, categoryId: categoryItem.id, groupIds: old?.groupIds ?? [], active: old?.active ?? true });
  }
  const groupsByName = new Map<string, ModifierGroup>();
  const optionSheetName = workbook.SheetNames.find((name) => name === "客製選項" || name === "客製化");
  if (optionSheetName) {
    const rows = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[optionSheetName], { header: 1, raw: true, defval: "" });
    const hs = (rows[0] ?? []).map((value) => String(value ?? "").trim());
    const gi = hs.indexOf("客製群組"), oi = hs.indexOf("選項名稱"), pi = hs.indexOf("加價"), ri = hs.indexOf("必選"), mi = hs.indexOf("多選"), ai = hs.indexOf("適用商品");
    if ([gi, oi, pi].some((index) => index < 0)) throw new Error("客製選項工作表需包含「客製群組、選項名稱、加價」欄位。");
    for (const [index, row] of rows.slice(1).entries()) {
      const name = String(row[gi] ?? "").trim(), optionName = String(row[oi] ?? "").trim();
      if (!name && !optionName) continue;
      const price = typeof row[pi] === "number" ? row[pi] as number : Number(String(row[pi] ?? "").replace(/[NT$,$\s]/g, ""));
      if (!name || !optionName || !Number.isFinite(price) || price < 0) throw new Error(`客製選項第 ${index + 2} 列資料無效。`);
      const old = current?.groups.find((group) => group.name.toLowerCase() === name.toLowerCase());
      let group = groupsByName.get(name.toLowerCase());
      if (!group) { group = { id: old?.id ?? `group-${slug(name)}`, name, required: ri >= 0 ? bool(row[ri]) : false, multi: mi >= 0 ? bool(row[mi]) : false, options: [] }; groupsByName.set(name.toLowerCase(), group); }
      const oldOption = old?.options.find((option) => option.name.toLowerCase() === optionName.toLowerCase());
      group.options.push({ id: oldOption?.id ?? `option-${slug(name)}-${slug(optionName)}`, name: optionName, price });
      const applicable = ai >= 0 ? String(row[ai] ?? "").split(/[、,，;；]/).map((item) => item.trim().toLowerCase()).filter(Boolean) : [];
      for (const product of products) if (applicable.includes(product.name.toLowerCase()) || groupNamesByProduct.get(product.id)?.some((entry) => entry.toLowerCase() === name.toLowerCase())) product.groupIds = [...new Set([...product.groupIds, group.id])];
    }
  }
  const groups = [...groupsByName.values()];
  // Allow simple category/name/price files and product-sheet group mappings without an option sheet.
  for (const product of products) for (const groupName of groupNamesByProduct.get(product.id) ?? []) {
    const group = groups.find((item) => item.name.toLowerCase() === groupName.toLowerCase());
    if (group) product.groupIds = [...new Set([...product.groupIds, group.id])];
  }
  return { categories, products, groups };
}
