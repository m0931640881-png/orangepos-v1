import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { applyPeerMenuImport, parsePeerMenuSpreadsheet, PEER_MENU_TEMPLATE_CSV } from "../lib/pos/peer-menu-import";
import { validatePeerEditableMenu, type PeerEditableMenu } from "../lib/pos/peer-ordering";

const existing: PeerEditableMenu = {
  protocolVersion: 1,
  categories: [{ id: "cat-drink", name: "飲料", color: "#111111", sort: 0 }, { id: "cat-old", name: "舊分類", color: "#222222", sort: 1 }],
  products: [
    { id: "prod-tea", name: "珍珠奶茶", subtitle: "舊副標", price: 55, categoryId: "cat-drink", groupIds: [], active: true },
    { id: "prod-old", name: "保留商品", subtitle: "", price: 10, categoryId: "cat-old", groupIds: [], active: true },
  ],
  groups: [],
};

describe("Peer HQ batch menu import", () => {
  it("parses the UTF-8 BOM CSV template and its customization groups", () => {
    const parsed = parsePeerMenuSpreadsheet(PEER_MENU_TEMPLATE_CSV);
    expect(parsed.issues).toEqual([]);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0]).toMatchObject({ categoryName: "飲料", productName: "珍珠奶茶", price: 65 });
    expect(parsed.rows[0].groups).toEqual([
      { name: "甜度", options: [{ name: "正常", price: 0 }, { name: "半糖", price: 0 }, { name: "微糖", price: 0 }] },
      { name: "加料", options: [{ name: "珍珠", price: 10 }, { name: "椰果", price: 10 }] },
    ]);
  });

  it("reads .xlsx worksheet rows using the same contract", () => {
    const workbook = XLSX.utils.book_new();
    const sheet = XLSX.utils.aoa_to_sheet([
      ["分類", "商品名稱", "價格", "客製化規格"],
      ["主餐", "牛肉飯", 120, "辣度:不辣/小辣; 加料:加蛋+15"],
    ]);
    XLSX.utils.book_append_sheet(workbook, sheet, "菜單");
    const bytes = XLSX.write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
    const parsed = parsePeerMenuSpreadsheet(bytes);
    expect(parsed.issues).toEqual([]);
    expect(parsed.rows[0].groups[1].options[0]).toEqual({ name: "加蛋", price: 15 });
  });

  it("returns row-numbered red-warning-ready errors for nonnumeric price or malformed specs", () => {
    const parsed = parsePeerMenuSpreadsheet("分類,商品名稱,價格,客製化規格\r\n飲料,奶茶,abc,甜度正常\r\n");
    expect(parsed.rows).toEqual([]);
    expect(parsed.issues).toEqual([
      { rowNumber: 2, message: "價格「abc」不是有效的非負數字。" },
      { rowNumber: 2, message: "客製化規格「甜度正常」格式錯誤，請用「群組:選項/選項」表示。" },
    ]);
  });

  it("rejects empty separators and malformed option surcharges instead of treating them as names", () => {
    const parsed = parsePeerMenuSpreadsheet("分類,商品名稱,價格,客製化規格\r\n飲料,奶茶,65,甜度:半糖;\r\n飲料,紅茶,35,加料:起司+abc\r\n飲料,綠茶,30,加料:珍珠//椰果\r\n");
    expect(parsed.rows).toEqual([]);
    expect(parsed.issues.map((issue) => issue.rowNumber)).toEqual([2, 3, 4]);
    expect(parsed.issues[1].message).toContain("起司+abc");
    expect(parsed.issues[2].message).toContain("空白選項");
  });

  it("merge mode updates matching product, appends new products and retains other menu data", () => {
    const rows = parsePeerMenuSpreadsheet("分類,商品名稱,價格,客製化規格\r\n飲料,珍珠奶茶,65,甜度:正常/半糖; 加料:珍珠+10\r\n甜點,布丁,35,\r\n").rows;
    const result = applyPeerMenuImport(existing, rows, "merge");
    expect(result.addedCount).toBe(1);
    expect(result.updatedCount).toBe(1);
    expect(result.rows.map((row) => row.action)).toEqual(["更新", "新增"]);
    expect(result.menu.products.find((product) => product.id === "prod-tea")).toMatchObject({ price: 65, subtitle: "舊副標" });
    expect(result.menu.products.some((product) => product.id === "prod-old")).toBe(true);
    expect(result.menu.groups).toHaveLength(2);
    expect(result.menu.products.find((product) => product.id === "prod-tea")?.groupIds).toHaveLength(2);
    expect(validatePeerEditableMenu(result.menu)).toEqual(result.menu);
  });

  it("replace mode builds a complete standard menu and omits products not in the spreadsheet", () => {
    const rows = parsePeerMenuSpreadsheet("分類,商品名稱,價格,客製化規格\r\n飲料,珍珠奶茶,70,\r\n主餐,牛肉飯,120,加料:加蛋+15\r\n").rows;
    const result = applyPeerMenuImport(existing, rows, "replace");
    expect(result.menu.categories.map((category) => category.name)).toEqual(["飲料", "主餐"]);
    expect(result.menu.products.map((product) => product.name)).toEqual(["珍珠奶茶", "牛肉飯"]);
    expect(result.menu.products[0].id).toBe("prod-tea");
    expect(result.menu.groups).toHaveLength(1);
    expect(result.removedCount).toBe(1);
    expect(result.menu.protocolVersion).toBe(existing.protocolVersion);
  });

  it("keeps identical group names isolated per imported product and does not mutate a shared old group", () => {
    const shared = {
      id: "shared-addons", name: "加料", required: false, multi: true,
      options: [{ id: "old-cheese", name: "舊起司", price: 5 }],
    };
    const current: PeerEditableMenu = {
      ...existing,
      products: existing.products.map((product) => ({ ...product, groupIds: ["shared-addons"] })),
      groups: [shared],
    };
    const parsed = parsePeerMenuSpreadsheet(PEER_MENU_TEMPLATE_CSV);
    const imported = applyPeerMenuImport(current, parsed.rows, "merge");
    const tea = imported.menu.products.find((product) => product.id === "prod-tea")!;
    const burger = imported.menu.products.find((product) => product.name === "起司牛肉堡")!;
    const teaAddons = imported.menu.groups.find((group) => tea.groupIds.includes(group.id) && group.name === "加料")!;
    const burgerAddons = imported.menu.groups.find((group) => burger.groupIds.includes(group.id) && group.name === "加料")!;
    expect(teaAddons.id).not.toBe(burgerAddons.id);
    expect(teaAddons.options.map((option) => option.name)).toEqual(["珍珠", "椰果"]);
    expect(burgerAddons.options.map((option) => option.name)).toEqual(["起司", "加蛋"]);
    expect(imported.menu.groups.find((group) => group.id === shared.id)).toEqual(shared);
    expect(imported.menu.products.find((product) => product.id === "prod-old")?.groupIds).toEqual([shared.id]);
    expect(validatePeerEditableMenu(imported.menu)).toEqual(imported.menu);
  });
});
