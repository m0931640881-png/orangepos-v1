import { describe, expect, it } from "vitest";
import { cartTotal, createDefaultDeliverySmartRoutingSettings, emptyPosState, lineUnitTotal, normalizePosState, type Order, type PrinterProfile, type Product } from "../lib/pos/types";
import {
  createEInvoicePrinterJob,
  createPickupTicketJob,
  createPrinterBatchJobs,
  filterCheckoutJobsForDineIn,
  resolvePrinterProfileEndpoint,
  selectPrinterForEInvoice,
  selectPrinterForPickupTicket,
  selectPrinterForShiftReport,
  selectPrintersForReprint,
} from "../lib/pos/printer-routing";

const products: Product[] = [
  {
    id: "tea",
    name: "冬瓜茶",
    subtitle: "",
    price: 50,
    categoryId: "drink",
    groupIds: [],
    active: true,
  },
  {
    id: "noodle",
    name: "牛肉麵",
    subtitle: "",
    price: 120,
    categoryId: "hot",
    groupIds: [],
    active: true,
  },
];
const order: Order = {
  id: "order-1",
  number: "T018",
  createdAt: "2026-12-01T00:00:00.000Z",
  mode: "外帶",
  pickupNumber: "018",
  lines: [
    {
      id: "line-tea",
      productId: "tea",
      name: "冬瓜茶",
      unitPrice: 50,
      quantity: 3,
      choices: [],
    },
    {
      id: "line-noodle",
      productId: "noodle",
      name: "牛肉麵",
      unitPrice: 120,
      quantity: 1,
      choices: [],
    },
  ],
  subtotal: 270,
  payments: [{ method: "現金", amount: 270 }],
  received: 270,
  change: 0,
  note: "少冰",
};
const profile = (overrides: Partial<PrinterProfile>): PrinterProfile => ({
  id: "printer-a",
  name: "機器",
  mode: "escpos",
  connection: "network",
  host: "192.168.1.30",
  port: 9100,
  ...overrides,
});

describe("結帳多機分單", () => {
  it("贈送品項只折抵本體，客製加料仍按數量計價，時價設定經本機正規化保留", () => {
    const giftedLine = { id: "gifted", productId: "pudding", name: "[贈]布丁", unitPrice: 0, baseUnitPrice: 45, gifted: true, quantity: 2, choices: [{ groupId: "extra", groupName: "加料", optionId: "cream", optionName: "鮮奶油", unitPrice: 15, quantity: 1 }] };
    expect(lineUnitTotal(giftedLine)).toBe(15);
    expect(cartTotal([giftedLine])).toBe(30);
    const normalized = normalizePosState({ ...emptyPosState, products: [{ ...products[0]!, isVariablePrice: true }] });
    expect(normalized.products[0]?.isVariablePrice).toBe(true);
  });

  it("依 productId 對應 Product.categoryId 分單，空單與停用設備略過", () => {
    const jobs = createPrinterBatchJobs(
      order,
      [
        profile({ id: "drink", categoryIds: ["drink"] }),
        profile({ id: "empty", categoryIds: ["dessert"] }),
        profile({ id: "disabled", enabled: false, printFullOrder: true }),
      ],
      products,
    );
    expect(jobs).toHaveLength(1);
    expect(jobs[0].lines.map((line) => line.productId)).toEqual(["tea"]);
    expect(jobs[0].order.totalAmount).toBe(150);
    expect(jobs[0].printFullOrder).toBe(false);
  });

  it("遠端外送未知品項依字尾分類派送至指定廚房機和標籤機", () => {
    const settings = createDefaultDeliverySmartRoutingSettings();
    const soup = settings.rules.find((rule) => rule.id === "soup-hotpot")!;
    soup.kitchenPrinterIds = ["soup-kitchen"];
    soup.labelPrinterIds = ["soup-label"];
    soup.printLabel = true;
    const remoteOrder: Order = {
      ...order,
      sourceType: "remote",
      lines: [{ id: "delivery-line", productId: "__delivery__1", name: "招牌酸辣湯", unitPrice: 85, quantity: 1, choices: [] }],
    };
    const jobs = createPrinterBatchJobs(remoteOrder, [
      profile({ id: "soup-kitchen", purpose: "kitchen", categoryIds: [] }),
      profile({ id: "soup-label", mode: "tspl", purpose: "label", categoryIds: [] }),
      profile({ id: "other-kitchen", purpose: "kitchen", categoryIds: [] }),
    ], [], undefined, undefined, undefined, [], false, settings);
    expect(jobs.map((job) => job.profile.id)).toEqual(["soup-kitchen", "soup-label"]);
    expect(jobs[0]?.lines[0]).toMatchObject({ name: "招牌酸辣湯", categoryName: "湯／鍋" });
  });

  it("只拆遠端外送組合品項並保留套餐標記與純口味備註，逐項送到設定廚房機", () => {
    const settings = createDefaultDeliverySmartRoutingSettings();
    settings.rules.find((rule) => rule.id === "rice-staples")!.kitchenPrinterIds = ["rice-kitchen"];
    settings.rules.find((rule) => rule.id === "drinks")!.kitchenPrinterIds = ["drink-kitchen"];
    const combo: Order = {
      ...order,
      sourceType: "remote",
      lines: [{ id: "combo", productId: "__delivery__1", name: "排骨飯+紅茶", unitPrice: 180, quantity: 1, choices: [{ groupId: "__external_text_modifier__", groupName: "", optionId: "note-1", optionName: "去冰", unitPrice: 0, quantity: 1, displayText: "去冰" }] }],
    };
    const jobs = createPrinterBatchJobs(combo, [
      profile({ id: "rice-kitchen", purpose: "kitchen", categoryIds: [] }),
      profile({ id: "drink-kitchen", purpose: "kitchen", categoryIds: [] }),
    ], [], undefined, undefined, undefined, [], false, settings);
    expect(jobs.map((job) => job.lines[0]?.name)).toEqual(["排骨飯 (套餐拆單)", "紅茶 (套餐拆單)"]);
    expect(jobs[1]?.lines[0]?.choices[0]?.displayText).toBe("去冰");
    expect(jobs[0]?.lines[0]?.unitPrice).toBe(180);
    expect(jobs[1]?.lines[0]?.unitPrice).toBe(0);
  });

  it("完整結帳總單開啟時忽略分類，完整保留品項與訂單金額", () => {
    const jobs = createPrinterBatchJobs(
      order,
      [profile({ printFullOrder: true, categoryIds: ["drink"] })],
      products,
    );
    expect(jobs[0].lines.map((line) => line.productId)).toEqual([
      "tea",
      "noodle",
    ]);
    expect(jobs[0].order.totalAmount).toBe(270);
    expect(jobs[0].printFullOrder).toBe(true);
  });

  it("只標記明確反結帳列印或已反結帳／全退貨訂單的工作", () => {
    const profileWithReceipt = profile({ printFullOrder: true });
    const normalJob = createPrinterBatchJobs(order, [profileWithReceipt], products)[0]!;
    const reversalJob = createPrinterBatchJobs(order, [profileWithReceipt], products, undefined, undefined, undefined, [], true)[0]!;
    const returnedOrderJob = createPrinterBatchJobs({ ...order, status: "已退貨" }, [profileWithReceipt], products)[0]!;
    expect(normalJob.isReversal).toBeUndefined();
    expect(reversalJob.isReversal).toBe(true);
    expect(returnedOrderJob.isReversal).toBe(true);
  });

  it("收據及廚房單依目前分類 sort 動態排序，同分類維持點餐順序且無分類最後", () => {
    const giftLine = { ...order.lines[0]!, name: "[贈]冬瓜茶", unitPrice: 0, choices: [{ groupId: "addon", groupName: "加料", optionId: "pearls", optionName: "珍珠", unitPrice: 20, quantity: 1 }] };
    const extendedOrder: Order = {
      ...order,
      lines: [giftLine, order.lines[1]!, { ...order.lines[0]!, id: "line-tea-second", name: "冬瓜茶第二杯" }, { ...order.lines[0]!, id: "line-uncategorized", productId: "missing-product", name: "未分類商品" }],
    };
    const jobs = createPrinterBatchJobs(extendedOrder, [
      profile({ id: "receipt", purpose: "receipt", printFullOrder: true }),
      profile({ id: "kitchen", purpose: "kitchen", printFullOrder: false, categoryIds: ["drink", "hot", ""] }),
    ], products, undefined, undefined, undefined, [
      { id: "drink", name: "飲品", color: "#fff", sort: 8 },
      { id: "hot", name: "主食", color: "#fff", sort: 2 },
    ]);
    for (const job of jobs) {
      expect(job.lines.map((line) => line.name)).toEqual(["牛肉麵", "[贈]冬瓜茶", "冬瓜茶第二杯", "未分類商品"]);
      expect(job.lines.map((line) => line.categoryName)).toEqual(["主食", "飲品", "飲品", undefined]);
      expect(job.lines[1]?.unitPrice).toBe(0);
      expect(job.lines[1]?.choices[0]?.optionName).toBe("珍珠");
    }
  });

  it("TSPL 設備也按被分配品項保留每行數量快照", () => {
    const jobs = createPrinterBatchJobs(
      order,
      [profile({ mode: "tspl", categoryIds: ["drink"] })],
      products,
    );
    expect(jobs[0].lines[0].quantity).toBe(3);
  });

  it("電子發票機不參與一般結帳分單，只能由發票專用路由選取", () => {
    const invoicePrinter = profile({ id: "invoice", purpose: "einvoice", printFullOrder: true, paperWidth: 58 });
    expect(createPrinterBatchJobs(order, [invoicePrinter], products)).toEqual([]);
    expect(selectPrinterForEInvoice([invoicePrinter], "invoice")).toMatchObject({ purpose: "einvoice", paperWidth: 58 });
    expect(selectPrinterForEInvoice([profile({ id: "receipt", printFullOrder: true })], "receipt")).toBeUndefined();

    const job = createEInvoicePrinterJob({
      sellerName: "橘點餐廳",
      invoiceNumber: "AB12345678",
      issuedAt: "2026-12-01T00:00:00.000Z",
      randomCode: "1234",
      totalAmount: 270,
      sellerTaxId: "12345678",
      barcodeString: "AB1234567811512011234270",
      leftQrString: "",
      rightQrString: "",
    }, invoicePrinter);
    expect(job.profile).toMatchObject({ mode: "escpos", purpose: "einvoice", paperWidth: 58 });
    expect(job.einvoice?.invoiceNumber).toBe("AB12345678");
  });

  it("只有已開立且有真實發票號碼時，才把發票摘要路由到客戶收據工作", () => {
    const receiptProfile = profile({ id: "receipt", purpose: "receipt", printFullOrder: true });
    const issuedOrder: Order = {
      ...order,
      einvoice: {
        provider: "amego",
        environment: "test",
        issueStatus: "issued",
        mode: "carrier",
        carrierCode: "/ABC1234",
        invoiceNumber: "AE-30053194",
      },
    };
    const issuedJob = createPrinterBatchJobs(issuedOrder, [receiptProfile], products)[0]!;
    expect(issuedJob.order.invoiceReceipt).toMatchObject({
      issueStatus: "issued",
      invoiceNumber: "AE-30053194",
      mode: "carrier",
      carrierCode: "/ABC1234",
    });

    const failedJob = createPrinterBatchJobs({
      ...issuedOrder,
      einvoice: { ...issuedOrder.einvoice!, issueStatus: "rejected", invoiceNumber: undefined },
    }, [receiptProfile], products)[0]!;
    expect(failedJob.order.invoiceReceipt).toBeUndefined();
  });

  it("臨時代印只替換實體傳輸端點，保留原站分類、版型與來源標記；移除轉派即回復", () => {
    const source = profile({
      id: "kitchen-2",
      name: "原廚房 2 站",
      host: "192.168.1.204",
      categoryIds: ["drink"],
      temporaryDelegateToId: "counter",
    });
    const target = profile({
      id: "counter",
      name: "櫃檯機",
      host: "192.168.1.201",
      categoryIds: ["hot"],
    });
    const redirected = createPrinterBatchJobs(
      order,
      [source, target],
      products,
    )[0]!;
    expect(redirected.profile).toMatchObject({
      id: "kitchen-2",
      name: "原廚房 2 站",
      host: "192.168.1.201",
      categoryIds: ["drink"],
    });
    expect(redirected.delegatedFromName).toBe("原廚房 2 站");
    expect(redirected.lines.map((line) => line.productId)).toEqual(["tea"]);
    const restored = createPrinterBatchJobs(
      order,
      [{ ...source, temporaryDelegateToId: undefined }, target],
      products,
    )[0]!;
    expect(restored.profile.host).toBe("192.168.1.204");
    expect(restored.delegatedFromName).toBeUndefined();
  });

  it("停用或列印模式不相容的轉派目標不會被採用", () => {
    const source = profile({
      id: "source",
      categoryIds: ["drink"],
      temporaryDelegateToId: "backup",
    });
    const backup = profile({
      id: "backup",
      host: "192.168.1.31",
      enabled: false,
    });
    const result = createPrinterBatchJobs(
      order,
      [source, backup],
      products,
    )[0]!;
    expect(result.profile.host).toBe("192.168.1.30");
    expect(result.delegatedFromName).toBeUndefined();
    const mismatchedMode = profile({
      id: "wrong-mode",
      mode: "tspl",
      host: "192.168.1.99",
    });
    expect(resolvePrinterProfileEndpoint(source, [source, mismatchedMode])).toEqual(source);
  });

  it.each([
    {
      name: "network",
      connection: "network" as const,
      endpoint: {
        host: "10.0.0.21",
        port: 9200,
        bluetoothName: undefined,
        bluetoothAddress: undefined,
        usbDeviceId: undefined,
        usbDeviceName: undefined,
        usbVendorId: undefined,
        usbProductId: undefined,
      },
    },
    {
      name: "Bluetooth SPP",
      connection: "bluetooth-spp" as const,
      endpoint: {
        host: undefined,
        port: undefined,
        bluetoothName: "BT Kitchen",
        bluetoothAddress: "AA:BB:CC:DD:EE:FF",
        usbDeviceId: undefined,
        usbDeviceName: undefined,
        usbVendorId: undefined,
        usbProductId: undefined,
      },
    },
    {
      name: "USB",
      connection: "usb" as const,
      endpoint: {
        host: undefined,
        port: undefined,
        bluetoothName: undefined,
        bluetoothAddress: undefined,
        usbDeviceId: "usb-17",
        usbDeviceName: "USB Kitchen",
        usbVendorId: 1118,
        usbProductId: 2049,
      },
    },
  ])("代印完整套用 $name 端點，仍保留來源列印用途及版型", ({ connection, endpoint }) => {
    const source = profile({
      id: "source",
      name: "來源廚房機",
      categoryIds: ["drink"],
      mode: "escpos",
      connection: "network",
      host: "192.168.1.30",
      port: 9100,
      bluetoothName: "stale Bluetooth",
      bluetoothAddress: "00:00:00:00:00:00",
      usbDeviceId: "stale-usb",
      usbDeviceName: "stale USB",
      usbVendorId: 1,
      usbProductId: 2,
      paperWidth: 58,
      lineSpacingDots: 42,
      temporaryDelegateToId: "target",
    });
    const target = profile({
      id: "target",
      name: "實體備援機",
      mode: "escpos",
      connection,
      ...endpoint,
      paperWidth: 80,
      lineSpacingDots: 30,
      categoryIds: ["hot"],
    });
    const routed = createPrinterBatchJobs(order, [source, target], products)[0]!;

    expect(routed.profile).toMatchObject({
      id: "source",
      name: "來源廚房機",
      connection,
      ...endpoint,
      categoryIds: ["drink"],
      paperWidth: 58,
      lineSpacingDots: 42,
    });
    expect(routed.delegatedFromName).toBe("來源廚房機");
    expect(routed.lines.map((line) => line.productId)).toEqual(["tea"]);
  });

  it("叫號單結帳選取透過共用解析器代印，保留來源機用途設定", () => {
    const source = profile({
      id: "ticket-source",
      name: "叫號來源",
      printFullOrder: true,
      temporaryDelegateToId: "ticket-target",
      host: "192.168.1.50",
      port: 9100,
      paperWidth: 58,
    });
    const target = profile({
      id: "ticket-target",
      name: "叫號目標",
      host: "192.168.1.55",
      port: 9200,
      paperWidth: 80,
    });
    expect(selectPrinterForPickupTicket([source, target], source.id)).toMatchObject({
      id: source.id,
      name: source.name,
      connection: "network",
      host: target.host,
      port: target.port,
      paperWidth: 58,
      printFullOrder: true,
    });
  });

  it("清除舊版本機資料中的待補印佇列", () => {
    const [request] = createPrinterBatchJobs(
      order,
      [profile({ printFullOrder: true })],
      products,
    );
    const normalized = normalizePosState({
      ...emptyPosState,
      pendingPrinterJobs: [{
        id: request.id,
        request,
        status: "pending",
        queuedAt: order.createdAt,
        attempts: 1,
        lastAttemptAt: order.createdAt,
      }],
    });
    expect(normalized.pendingPrinterJobs).toEqual([]);
  });
});

describe("內用結帳免印偏好", () => {
  const dineInOrder: Order = { ...order, mode: "內用", tableName: "A03" };
  const receipt = profile({ id: "receipt", printFullOrder: true });
  const kitchen = profile({ id: "kitchen", categoryIds: ["drink", "hot"] });
  const label = profile({ id: "label", mode: "tspl", printFullOrder: true });
  const checkoutJobs = (checkoutOrder: Order) => [
    ...createPrinterBatchJobs(checkoutOrder, [receipt, kitchen, label], products),
    createPickupTicketJob(checkoutOrder, receipt),
  ];

  it("啟用兩個獨立開關時，只在內用結帳略過叫號單與 TSPL 標籤", () => {
    const filtered = filterCheckoutJobsForDineIn(checkoutJobs(dineInOrder), {
      skipDineInPickupTicket: true,
      skipDineInProductLabels: true,
    });
    expect(filtered.map((job) => job.profile.id)).toEqual(["receipt", "kitchen"]);
    expect(filtered.every((job) => job.ticketType !== "pickup-ticket")).toBe(true);
  });

  it("外帶訂單即使兩開關開啟仍保留收據、廚房、標籤及叫號單", () => {
    const takeawayJobs = checkoutJobs({ ...dineInOrder, mode: "外帶", tableName: undefined });
    const filtered = filterCheckoutJobsForDineIn(takeawayJobs, {
      skipDineInPickupTicket: true,
      skipDineInProductLabels: true,
    });
    expect(filtered).toEqual(takeawayJobs);
    expect(filtered.some((job) => job.profile.mode === "tspl")).toBe(true);
    expect(filtered.some((job) => job.ticketType === "pickup-ticket")).toBe(true);
  });

  it("預設關閉時，內用各列印工作仍全部保留", () => {
    const jobs = checkoutJobs(dineInOrder);
    expect(filterCheckoutJobsForDineIn(jobs, {})).toEqual(jobs);
    expect(jobs.every((job) => job.order.mode === dineInOrder.mode)).toBe(true);
  });
});

describe("銷售單據補印", () => {
  const receipt = profile({ id: "receipt", printFullOrder: true });
  const kitchen = profile({ id: "kitchen", printFullOrder: false, categoryIds: ["drink", "hot"] });
  const label = profile({ id: "label", mode: "tspl" });
  const disabledLabel = profile({ id: "disabled-label", mode: "tspl", enabled: false });

  it("依收據機、廚房機及標籤機用途選取已啟用設備", () => {
    const profiles = [receipt, kitchen, label, disabledLabel];
    expect(selectPrintersForReprint(profiles, "receipt").map((item) => item.id)).toEqual(["receipt"]);
    expect(selectPrintersForReprint(profiles, "kitchen").map((item) => item.id)).toEqual(["kitchen"]);
    expect(selectPrintersForReprint(profiles, "label").map((item) => item.id)).toEqual(["label"]);
  });

  it("電子發票補印只會找到明確標記的電子發票機", () => {
    const profiles = [receipt, profile({ id: "invoice", purpose: "einvoice", printFullOrder: true })];
    expect(selectPrintersForReprint(profiles, "einvoice").map((item) => item.id)).toEqual(["invoice"]);
    expect(selectPrintersForReprint(profiles, "receipt").map((item) => item.id)).toEqual(["receipt"]);
  });

});

describe("交接班報表印表機選擇", () => {
  it("優先使用啟用的80mm收據機，且不因訂單全單列印旗標限制報表", () => {
    const disabled = profile({ id: "disabled", enabled: false, paperWidth: 80, printFullOrder: true });
    const kitchen = profile({ id: "kitchen", paperWidth: 80, printFullOrder: false, printHandoverReport: true });
    const receipt = profile({ id: "receipt", paperWidth: 80, printFullOrder: true, printHandoverReport: true });
    expect(selectPrinterForShiftReport([disabled, kitchen, receipt])?.id).toBe("receipt");
    expect(selectPrinterForShiftReport([disabled, kitchen])).toBeUndefined();
  });

  it("沒有收據機勾選交接報表時不會改印至廚房機或標籤機", () => {
    const label = profile({ id: "label", mode: "tspl", paperWidth: 80 });
    const disabled = profile({ id: "disabled", enabled: false, paperWidth: 58 });
    const receipt58 = profile({ id: "receipt-58", paperWidth: 58, printFullOrder: true, printHandoverReport: true });
    expect(selectPrinterForShiftReport([label, disabled, receipt58])?.id).toBe("receipt-58");
    expect(selectPrinterForShiftReport([label, disabled])).toBeUndefined();
  });
});
