import { findOpenAttendanceRecord } from "./attendance";
import { createInvoiceCheckoutDraft, validateInvoiceCheckoutDraft } from "./einvoice-ui";
import { mergeHeldOrders, splitHeldOrder } from "./held-order-operations";
import { isFeatureAuthorizationCodeValid, getFeatureAuthorizationForPanel } from "./feature-authorization";
import { getDateAuthorizationCode, getMachineBoundAuthorizationCode } from "./license-code";
import { syncModifierGroupProducts } from "./modifier-products";
import { returnOrderLine, transitionSettledOrder } from "./orders";
import { createPrinterBatchJobs } from "./printer-routing";
import { reorderCatalog, upsertCategory, upsertProduct } from "./product-settings";
import { buildShiftReport } from "./shift-report-formatter";
import { cartTotal, emptyPosState, type CartLine, type Category, type HeldOrder, type Order, type Product } from "./types";

export type QaSelfTestResult = {
  id: string;
  title: string;
  passed: boolean;
  detail: string;
};

type TestCase = { id: string; title: string; run: () => string };

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const sampleProduct = (id: string, categoryId: string, name = "QA 試飲") : Product => ({
  id,
  name,
  subtitle: "隔離樣本",
  price: 100,
  categoryId,
  groupIds: [],
  active: true,
});

const sampleLine = (id: string, productId: string, quantity = 1): CartLine => ({
  id,
  productId,
  name: "QA 試飲",
  unitPrice: 100,
  quantity,
  choices: [],
});

const sampleOrder = (lines: CartLine[]): Order => ({
  id: "qa-order",
  number: "QA-001",
  createdAt: "2026-12-05T09:00:00.000Z",
  mode: "外帶",
  status: "已結帳",
  lines,
  subtotal: cartTotal(lines),
  payments: [{ method: "現金", amount: cartTotal(lines) }],
  received: cartTotal(lines),
  change: 0,
  note: "QA 樣本，不會保存",
});

function buildCases(): TestCase[] {
  return [
    {
      id: "catalog-create",
      title: "新增分類與菜單商品（隔離樣本）",
      run: () => {
        const category: Category = { id: "qa-category", name: "QA 測試分類", color: "#F5B341", sort: 0 };
        const categories = upsertCategory([], category);
        const product = sampleProduct("qa-product", category.id);
        const products = upsertProduct([], product);
        const edited = upsertProduct(products, { ...product, name: "QA 已修改商品", price: 120 });
        assert(categories.length === 1 && categories[0]?.id === category.id, "分類新增結果不正確。");
        assert(products.length === 1 && products[0]?.categoryId === category.id, "商品新增／分類關聯不正確。");
        assert(edited.length === 1 && edited[0]?.price === 120 && edited[0]?.name === "QA 已修改商品", "商品編輯應更新原項目而非重複新增。");
        return "新增分類、商品及同筆商品編輯均通過；僅使用記憶體樣本。";
      },
    },
    {
      id: "catalog-sort",
      title: "分類與商品排列",
      run: () => {
        const categories: Category[] = [
          { id: "qa-a", name: "QA A", color: "#fff", sort: 0 },
          { id: "qa-b", name: "QA B", color: "#fff", sort: 1 },
        ];
        const products = [sampleProduct("qa-a1", "qa-a"), sampleProduct("qa-b1", "qa-b"), sampleProduct("qa-a2", "qa-a")];
        const next = reorderCatalog(categories, products, ["qa-b", "qa-a"], ["qa-a2", "qa-a1", "qa-b1"]);
        assert(next.categories.map((item) => item.id).join(",") === "qa-b,qa-a", "分類順序未按要求更新。");
        assert(next.products.map((item) => item.id).join(",") === "qa-b1,qa-a2,qa-a1", "分類內商品順序不正確。");
        assert(next.categories.every((item, index) => item.sort === index), "分類排序索引未重新編號。");
        return "分類次序及分類內商品次序均正確。";
      },
    },
    {
      id: "modifier-cart-total",
      title: "客製選項套用與應收金額",
      run: () => {
        const products = [sampleProduct("qa-product", "qa-category")];
        const assigned = syncModifierGroupProducts(products, "qa-modifier", ["qa-product"]);
        const line: CartLine = {
          ...sampleLine("qa-line", "qa-product", 2),
          choices: [{ groupId: "qa-modifier", groupName: "QA 加料", optionId: "qa-extra", optionName: "QA 加料", unitPrice: 20, quantity: 2 }],
        };
        assert(assigned[0]?.groupIds.includes("qa-modifier"), "客製群組沒有套用到指定商品。");
        assert(cartTotal([line]) === 280, `預期應收 280，實際為 ${cartTotal([line])}。`);
        return "客製群組關聯成功；商品 2 份、加料每份 2 份的應收計算為 280。";
      },
    },
    {
      id: "held-merge-split",
      title: "掛單並單與分單",
      run: () => {
        const base: HeldOrder = { id: "qa-held-1", heldAt: "2026-12-05T09:00:00.000Z", mode: "外帶", note: "", lines: [sampleLine("qa-line-1", "qa-product", 3)] };
        const other: HeldOrder = { ...base, id: "qa-held-2", lines: [sampleLine("qa-line-2", "qa-product", 1)] };
        const merged = mergeHeldOrders([base, other], "2026-12-05T09:01:00.000Z", () => "qa-line-duplicate");
        assert(merged.lines.length === 2, "並單後品項數量不正確。");
        const result = splitHeldOrder(merged, { "qa-line-1": 1 }, "qa-held-split", "2026-12-05T09:02:00.000Z", () => "qa-line-split");
        assert(result.split.lines.reduce((sum, line) => sum + line.quantity, 0) === 1, "分出數量不正確。");
        assert(result.remaining.lines.reduce((sum, line) => sum + line.quantity, 0) === 3, "原掛單剩餘數量不正確。");
        return "兩筆掛單可合併；分出 1 件後原單保留 3 件。";
      },
    },
    {
      id: "sales-return-void",
      title: "銷售單據品項退貨與反結帳狀態",
      run: () => {
        const order = sampleOrder([sampleLine("qa-line", "qa-product")]);
        const returned = returnOrderLine(order, "qa-line", "2026-12-05T09:03:00.000Z");
        const reversed = transitionSettledOrder(order, "2026-12-05T09:04:00.000Z");
        assert(returned.status === "已退貨" && returned.itemReturns?.[0]?.quantity === 1, "全數退貨狀態或數量不正確。");
        assert(reversed.status === "已反結帳", "反結帳狀態轉換不正確。");
        return "全數退貨及反結帳均產生預期狀態；未寫入訂單資料庫。";
      },
    },
    {
      id: "printer-routing",
      title: "列印分類分單規則（不連設備）",
      run: () => {
        const order = sampleOrder([sampleLine("qa-print-1", "qa-product"), sampleLine("qa-print-2", "other-product")]);
        const profile = {
          id: "qa-printer", name: "QA 廚房機", enabled: true, printFullOrder: false,
          categoryIds: ["qa-category"], mode: "escpos" as const, connection: "network" as const,
          host: "127.0.0.1", port: 9100,
        };
        const jobs = createPrinterBatchJobs(order, [profile], [sampleProduct("qa-product", "qa-category"), sampleProduct("other-product", "other-category")]);
        assert(jobs.length === 1 && jobs[0]?.lines.length === 1, "分類篩選沒有只保留指定商品。");
        assert(jobs[0]?.lines[0]?.productId === "qa-product", "分單錯誤包含其他分類商品。");
        return "分單只產生本機任務資料，未開網路／藍牙／USB 連線、未實際列印。";
      },
    },
    {
      id: "attendance-lookup",
      title: "員工打卡狀態查找",
      run: () => {
        const records = [
          { id: "qa-closed", employeeId: "qa-employee", clockIn: "2026-12-05T08:00:00.000Z", clockOut: "2026-12-05T09:00:00.000Z" },
          { id: "qa-open", employeeId: "qa-employee", clockIn: "2026-12-05T10:00:00.000Z" },
        ];
        assert(findOpenAttendanceRecord(records, "qa-employee")?.id === "qa-open", "未能識別尚未下班的打卡紀錄。");
        assert(findOpenAttendanceRecord(records, "other-employee") === undefined, "錯誤回傳其他員工打卡紀錄。");
        return "能找到指定員工未完成的打卡紀錄，沒有修改考勤資料。";
      },
    },
    {
      id: "invoice-auth-rules",
      title: "電子發票輸入與功能授權規則",
      run: () => {
        const carrier = { ...createInvoiceCheckoutDraft(), mode: "carrier" as const, carrierCode: "/ABC1234" };
        const badCarrier = { ...carrier, carrierCode: "ABC" };
        const today = new Date(2026, 11, 5);
        const machineCode = "1234";
        const code = getMachineBoundAuthorizationCode(getDateAuthorizationCode(today), machineCode);
        assert(validateInvoiceCheckoutDraft(carrier) === null, "有效手機條碼未通過驗證。");
        assert(validateInvoiceCheckoutDraft(badCarrier) !== null, "無效手機條碼未被拒絕。");
        assert(getFeatureAuthorizationForPanel("einvoice") === "e-invoice", "電子發票面板授權映射錯誤。");
        assert(isFeatureAuthorizationCodeValid(code, today, machineCode), "純邏輯授權碼格式檢查失敗。");
        return "發票輸入與授權映射規則通過；沒有保存／啟用授權、沒有呼叫外部 API。";
      },
    },
    {
      id: "shift-report-bytes",
      title: "交接班報表 formatter",
      run: () => {
        const bytes = buildShiftReport({
          storeName: "QA POS",
          shiftNumber: "QA-001",
          handoverStaff: "QA 員工",
          transactionCount: 2,
          salesTotal: 300,
          netRevenue: 300,
          paymentMethods: [{ name: "現金", count: 2, amount: 300 }],
          orderSources: [{ name: "現場點餐", count: 2, amount: 300 }],
        });
        assert(bytes.length > 50, "報表 formatter 未產生完整資料。");
        assert(bytes[0] === 0x1b && bytes[1] === 0x40 && bytes[2] === 0x1c && bytes[3] === 0x26, "報表初始化／繁體字碼命令不正確。");
        return `報表 formatter 產生 ${bytes.length} bytes；只建立記憶體列印資料，未送印。`;
      },
    },
    {
      id: "isolated-state",
      title: "樣本狀態隔離",
      run: () => {
        const sample = { ...emptyPosState, categories: [], products: [], orders: [] };
        const originalCategoryCount = emptyPosState.categories.length;
        const changed = upsertCategory(sample.categories, { id: "qa-isolation", name: "QA 隔離", color: "#F5B341", sort: 0 });
        assert(sample.categories.length === 0 && emptyPosState.categories.length === originalCategoryCount, "QA 樣本意外修改來源狀態。");
        assert(changed.length === 1, "隔離樣本操作未產生預期結果。");
        return "測試只操作新建的記憶體 fixture，未呼叫本機資料層。";
      },
    },
  ];
}

export function runPosQaSelfTests(): QaSelfTestResult[] {
  return buildCases().map(({ id, title, run }) => {
    try {
      return { id, title, passed: true, detail: run() };
    } catch (error) {
      return {
        id,
        title,
        passed: false,
        detail: error instanceof Error ? error.message : String(error),
      };
    }
  });
}
