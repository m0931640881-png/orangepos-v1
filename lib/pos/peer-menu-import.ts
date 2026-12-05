import * as XLSX from "xlsx";
import type { PeerEditableMenu } from "./peer-ordering";

export type PeerMenuImportMode = "replace" | "merge";
export type ImportedOption = { name: string; price: number };
export type ImportedGroup = { name: string; options: ImportedOption[] };
export type ParsedMenuRow = {
  rowNumber: number;
  categoryName: string;
  productName: string;
  price: number;
  groups: ImportedGroup[];
};
export type MenuImportIssue = { rowNumber: number; message: string };
export type MenuImportPreviewRow = ParsedMenuRow & { action: "新增" | "更新" };
export type MenuImportResult = {
  menu: PeerEditableMenu;
  rows: MenuImportPreviewRow[];
  addedCount: number;
  updatedCount: number;
  removedCount: number;
};

const trimCell = (value: unknown): string => value === null || value === undefined ? "" : String(value).trim();
const normalizeName = (value: string): string => value.trim().toLocaleLowerCase("zh-Hant");

function parsePrice(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 && value <= 1_000_000_000 ? value : null;
  const raw = trimCell(value).replace(/[,$\s]/g, "");
  if (!raw || !/^\d+(?:\.\d+)?$/.test(raw)) return null;
  const amount = Number(raw);
  return Number.isFinite(amount) && amount <= 1_000_000_000 ? amount : null;
}

function parseCustomizationSpec(value: unknown): { groups: ImportedGroup[]; issue?: string } {
  const raw = trimCell(value);
  if (!raw) return { groups: [] };
  const groups: ImportedGroup[] = [];
  const parts = raw.split(";").map((item) => item.trim());
  if (parts.some((part) => !part)) return { groups: [], issue: "客製化規格不可包含空白群組片段；請移除多餘的分號。" };
  if (parts.length > 200) return { groups: [], issue: "單項商品最多匯入 200 組客製化規格。" };
  for (const part of parts) {
    const colon = part.indexOf(":");
    if (colon <= 0 || colon === part.length - 1) return { groups: [], issue: `客製化規格「${part}」格式錯誤，請用「群組:選項/選項」表示。` };
    const name = part.slice(0, colon).trim();
    const optionsText = part.slice(colon + 1).trim();
    if (!name || name.length > 120) return { groups: [], issue: "客製群組名稱不可空白且最多 120 字。" };
    const options: ImportedOption[] = [];
    const optionParts = optionsText.split("/").map((item) => item.trim());
    if (optionParts.some((option) => !option)) return { groups: [], issue: `客製群組「${name}」含空白選項；請移除多餘的斜線。` };
    if (optionParts.length > 200) return { groups: [], issue: `客製群組「${name}」最多匯入 200 個選項。` };
    for (const optionText of optionParts) {
      const match = optionText.match(/^(.*?)(?:\s*\+\s*(\d+(?:\.\d+)?))?$/);
      const optionName = match?.[1]?.trim() ?? "";
      const price = match?.[2] === undefined ? 0 : parsePrice(match[2]);
      if (!optionName || optionName.length > 120 || price === null || (optionText.includes("+") && match?.[2] === undefined)) return { groups: [], issue: `客製選項「${optionText}」格式錯誤；加價須為非負數，例如「起司+15」。` };
      const existingOption = options.find((item) => normalizeName(item.name) === normalizeName(optionName));
      if (existingOption) existingOption.price = price;
      else options.push({ name: optionName, price });
    }
    if (!options.length) return { groups: [], issue: `客製群組「${name}」至少要有一個選項。` };
    const existingGroup = groups.find((item) => normalizeName(item.name) === normalizeName(name));
    if (existingGroup) {
      for (const option of options) {
        const existing = existingGroup.options.find((item) => normalizeName(item.name) === normalizeName(option.name));
        if (existing) existing.price = option.price;
        else existingGroup.options.push(option);
      }
    } else groups.push({ name, options });
  }
  return { groups };
}

const HEADER_ALIASES: Record<string, string[]> = {
  category: ["分類", "商品分類", "category"],
  product: ["商品名稱", "品名", "商品", "product", "name"],
  price: ["價格", "售價", "單價", "price"],
  customization: ["客製化規格", "客製規格", "規格", "客製", "customization", "options"],
};

/** Parse the first worksheet from .xlsx, .xls or CSV input without mutating the destination menu. */
export function parsePeerMenuSpreadsheet(input: ArrayBuffer | Uint8Array | string): { rows: ParsedMenuRow[]; issues: MenuImportIssue[] } {
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(input, typeof input === "string" ? { type: "string", raw: true } : { type: "array", raw: true });
  } catch (cause) {
    throw new Error(cause instanceof Error ? `無法讀取試算表：${cause.message}` : "無法讀取試算表檔案。");
  }
  const sheetName = workbook.SheetNames[0];
  const sheet = sheetName ? workbook.Sheets[sheetName] : undefined;
  if (!sheet) throw new Error("檔案中找不到工作表或 CSV 資料。");
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "", raw: false });
  if (matrix.length < 2) throw new Error("菜單檔至少需要一列欄位標題及一筆商品資料。");
  if (matrix.length > 10_001) throw new Error("工作表資料列超過 10,000 列，請刪除空白或多餘列後再匯入。");
  const headers = matrix[0].map((cell) => trimCell(cell).replace(/^\uFEFF/, "").toLocaleLowerCase("zh-Hant"));
  const indexFor = (key: keyof typeof HEADER_ALIASES) => headers.findIndex((header) => HEADER_ALIASES[key].some((alias) => header === alias.toLocaleLowerCase("zh-Hant")));
  const indexes = { category: indexFor("category"), product: indexFor("product"), price: indexFor("price"), customization: indexFor("customization") };
  const missing = (["category", "product", "price", "customization"] as const).filter((key) => indexes[key] < 0);
  if (missing.length) throw new Error(`缺少必要欄位：${missing.map((key) => ({ category: "分類", product: "商品名稱", price: "價格", customization: "客製化規格" })[key]).join("、")}。請使用標準範本欄位。`);

  const rows: ParsedMenuRow[] = [];
  const issues: MenuImportIssue[] = [];
  const seenProducts = new Set<string>();
  const seenCategories = new Set<string>();
  let importedGroupCount = 0;
  let nonEmptyRowCount = 0;
  for (let index = 1; index < matrix.length; index += 1) {
    const cells = matrix[index] ?? [];
    const rowNumber = index + 1;
    if (cells.every((cell) => trimCell(cell) === "")) continue;
    nonEmptyRowCount += 1;
    if (nonEmptyRowCount > 500) throw new Error("單次最多匯入 500 筆商品；請拆成多個檔案匯入。");
    const categoryName = trimCell(cells[indexes.category]);
    const productName = trimCell(cells[indexes.product]);
    let invalid = false;
    if (!categoryName || categoryName.length > 120) { issues.push({ rowNumber, message: "分類不可空白且最多 120 字。" }); invalid = true; }
    if (!productName || productName.length > 120) { issues.push({ rowNumber, message: "商品名稱不可空白且最多 120 字。" }); invalid = true; }
    const productKey = `${normalizeName(categoryName)}\u0000${normalizeName(productName)}`;
    if (categoryName && productName && seenProducts.has(productKey)) { issues.push({ rowNumber, message: `「${categoryName}／${productName}」在檔案內重複，請合併成一列。` }); invalid = true; }
    if (categoryName && productName) seenProducts.add(productKey);
    const price = parsePrice(cells[indexes.price]);
    if (price === null) { issues.push({ rowNumber, message: `價格「${trimCell(cells[indexes.price]) || "（空白）"}」不是有效的非負數字。` }); invalid = true; }
    const parsedSpec = parseCustomizationSpec(cells[indexes.customization]);
    if (parsedSpec.issue) { issues.push({ rowNumber, message: parsedSpec.issue }); invalid = true; }
    const categoryKey = normalizeName(categoryName);
    if (categoryName && !seenCategories.has(categoryKey) && seenCategories.size >= 300) { issues.push({ rowNumber, message: "單次最多匯入 300 個分類。" }); invalid = true; }
    if (!invalid && importedGroupCount + parsedSpec.groups.length > 200) { issues.push({ rowNumber, message: "單次最多匯入 200 組商品客製化群組。" }); invalid = true; }
    if (!invalid && price !== null) {
      rows.push({ rowNumber, categoryName, productName, price, groups: parsedSpec.groups });
      importedGroupCount += parsedSpec.groups.length;
      seenCategories.add(categoryKey);
    }
  }
  if (!rows.length && !issues.length) throw new Error("檔案中沒有可匯入的商品資料。");
  return { rows, issues };
}

function newId(prefix: string): string {
  const random = globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${random}`;
}

/** Build a validated standard UPDATE_MENU payload from parsed rows and current editable menu. */
export function applyPeerMenuImport(existing: PeerEditableMenu, rows: ParsedMenuRow[], mode: PeerMenuImportMode): MenuImportResult {
  if (!rows.length) throw new Error("沒有有效商品可匯入。");
  const base: PeerEditableMenu = mode === "merge"
    ? structuredClone(existing)
    : { protocolVersion: existing.protocolVersion, categories: [], products: [], groups: [] };
  const existingProductKeys = new Set<string>(existing.products.map((product) => {
    const category = existing.categories.find((item) => item.id === product.categoryId)?.name ?? "";
    return `${normalizeName(category)}\u0000${normalizeName(product.name)}`;
  }));
  const existingProductsByKey = new Map<string, PeerEditableMenu["products"][number]>(existing.products.map((product) => {
    const category = existing.categories.find((item) => item.id === product.categoryId)?.name ?? "";
    return [`${normalizeName(category)}\u0000${normalizeName(product.name)}`, product] as const;
  }));
  const existingCategoriesByName = new Map(existing.categories.map((category) => [normalizeName(category.name), category]));
  const categoryIds = new Map(base.categories.map((category) => [normalizeName(category.name), category.id]));
  const previewRows: MenuImportPreviewRow[] = [];

  for (const row of rows) {
    let categoryId = categoryIds.get(normalizeName(row.categoryName));
    if (!categoryId) {
      const previousCategory = existingCategoriesByName.get(normalizeName(row.categoryName));
      categoryId = previousCategory?.id ?? newId("hq-import-category");
      base.categories.push({ id: categoryId, name: row.categoryName, color: previousCategory?.color ?? "#F15A24", sort: base.categories.length });
      categoryIds.set(normalizeName(row.categoryName), categoryId);
    }

    const productKey = `${normalizeName(row.categoryName)}\u0000${normalizeName(row.productName)}`;
    const action = existingProductKeys.has(productKey) ? "更新" as const : "新增" as const;
    const originalProduct = existingProductsByKey.get(productKey);
    const productIndex = originalProduct ? base.products.findIndex((item) => item.id === originalProduct.id) : -1;
    const previousProduct = (productIndex >= 0 ? base.products[productIndex] : undefined) ?? originalProduct;
    const linkedGroupIds: string[] = [];
    for (const importedGroup of row.groups) {
      const previousGroup = existing.groups.find((group) => previousProduct?.groupIds.includes(group.id) && normalizeName(group.name) === normalizeName(importedGroup.name));
      const importedOptions = importedGroup.options.map((option) => ({
        id: previousGroup?.options.find((item) => normalizeName(item.name) === normalizeName(option.name))?.id ?? newId("hq-import-option"),
        name: option.name,
        price: option.price,
      }));
      const group = {
        id: newId("hq-import-group"),
        name: importedGroup.name,
        required: previousGroup?.required ?? false,
        multi: previousGroup?.multi ?? /加料|配料|topping/i.test(importedGroup.name),
        options: importedOptions,
      };
      base.groups.push(group);
      linkedGroupIds.push(group.id);
    }
    const product = {
      ...(previousProduct ?? {}),
      id: previousProduct?.id ?? newId("hq-import-product"),
      name: row.productName,
      subtitle: previousProduct?.subtitle ?? "",
      price: row.price,
      categoryId,
      groupIds: linkedGroupIds,
      active: previousProduct?.active ?? true,
    };
    if (productIndex >= 0) base.products[productIndex] = product;
    else base.products.push(product);
    previewRows.push({ ...row, action });
  }
  const usedGroupIds = new Set(base.products.flatMap((product) => product.groupIds));
  base.groups = base.groups.filter((group) => usedGroupIds.has(group.id));
  const menu: PeerEditableMenu = { ...base, categories: base.categories.map((category, index) => ({ ...category, sort: index })) };
  const importedKeys = new Set<string>(rows.map((row) => `${normalizeName(row.categoryName)}\u0000${normalizeName(row.productName)}`));
  const removedCount = mode === "replace" ? existing.products.filter((product) => {
    const category = existing.categories.find((item) => item.id === product.categoryId)?.name ?? "";
    return !importedKeys.has(`${normalizeName(category)}\u0000${normalizeName(product.name)}`);
  }).length : 0;
  return { menu, rows: previewRows, addedCount: previewRows.filter((row) => row.action === "新增").length, updatedCount: previewRows.filter((row) => row.action === "更新").length, removedCount };
}

export const PEER_MENU_TEMPLATE_CSV = "\uFEFF分類,商品名稱,價格,客製化規格\r\n飲料,珍珠奶茶,65,甜度:正常/半糖/微糖; 加料:珍珠+10/椰果+10\r\n主餐,起司牛肉堡,120,份量:一般/加大+20; 加料:起司+15/加蛋+15\r\n";
