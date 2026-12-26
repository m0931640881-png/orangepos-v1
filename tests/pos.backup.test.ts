import { describe, expect, it } from "vitest";
import { isDeviceLocalBackupTreeUri, parsePosBackup, POS_BACKUP_VERSION, serializePosBackup } from "../lib/pos/backup";
import { getOrderStatus } from "../lib/pos/orders";
import { seedState } from "../lib/pos/seed";
import { createDefaultDeliverySmartRoutingSettings, createDefaultPrinterLineFontWeights, createDefaultPrinterLineVisibility, normalizePosState, normalizePrinterProfiles, type PosState } from "../lib/pos/types";

function createBackup() {
  return JSON.parse(serializePosBackup(structuredClone(seedState), {})) as Record<string, any>;
}

describe("POS local JSON backup", () => {
  it("只接受 Android 本機外部儲存 Provider 的 SAF tree URI", () => {
    expect(isDeviceLocalBackupTreeUri("content://com.android.externalstorage.documents/tree/primary%3ADocuments")).toBe(true);
    expect(isDeviceLocalBackupTreeUri("content://com.google.android.apps.docs.storage/tree/root%3A")).toBe(false);
    expect(isDeviceLocalBackupTreeUri("file:///storage/emulated/0/Documents")).toBe(false);
  });

  it("round-trips complete local POS state", () => {
    const state = structuredClone(seedState);
    state.groups[0] = { ...state.groups[0]!, maxSelect: 3 };
    state.addons = [{ id: "addon-1", name: "加蛋", price: 15 }];
    const parsed = parsePosBackup(serializePosBackup(state, {}));
    expect(parsed.state).toEqual(state);
    expect(parsed.state.addons).toEqual(state.addons);
    expect(parsed.state.groups[0]?.maxSelect).toBe(3);
    expect(parsed.format).toBe("orangepos-local-backup");
    expect(parsed.version).toBe(POS_BACKUP_VERSION);
    expect(parsed.state.merchantProfile).toEqual({ businessName: "", contactName: "", phone: "", email: "", address: "", taxId: "" });
  });

  it("round-trips external delivery smart routing, suffix exclusions, and printer bindings", () => {
    const state = structuredClone(seedState);
    const defaults = createDefaultDeliverySmartRoutingSettings();
    const firstRule = defaults.rules[0]!;
    state.deliverySmartRouting = {
      autoSplitBundles: false,
      rules: [{ ...firstRule, suffixes: ["牛肉湯"], excludeSuffixes: ["-鍋"], kitchenPrinterIds: ["kitchen-1"], labelPrinterIds: ["label-1"], printLabel: true }],
    };
    const parsed = parsePosBackup(serializePosBackup(state, {}));
    expect(parsed.state.deliverySmartRouting).toEqual(state.deliverySmartRouting);
  });

  it("round-trips negative menu modifier prices and selected order choices", () => {
    const state = structuredClone(seedState);
    const group = state.groups[0]!;
    const option = { ...group.options[0]!, price: -20 };
    state.groups[0] = { ...group, options: [option] };
    const product = state.products.find((item) => item.groupIds.includes(group.id)) ?? state.products[0]!;
    const unitPrice = Math.max(0, product.price - 20);
    state.orders.push({
      id: "negative-option-order", number: "N001", createdAt: new Date().toISOString(), mode: "外帶",
      lines: [{
        id: "negative-option-line", productId: product.id, name: product.name, unitPrice, baseUnitPrice: product.price, quantity: 1,
        choices: [{ groupId: group.id, groupName: group.name, optionId: option.id, optionName: option.name, unitPrice: -20, quantity: 1 }],
      }],
      subtotal: unitPrice, payments: [], received: 0, change: 0, note: "",
    });

    const parsed = parsePosBackup(serializePosBackup(state, {}));
    expect(parsed.state.groups[0]?.options[0]?.price).toBe(-20);
    expect(parsed.state.orders.at(-1)?.lines[0]?.choices[0]?.unitPrice).toBe(-20);
  });

  it("backs up normalized defaults and current operational preferences without dropping audit events", () => {
    const state = structuredClone(seedState);
    state.heldOrderReceiptOnly = false;
    state.scanOrderVisualReminderEnabled = false;
    state.lanDataTransferEnabled = true;
    state.scanOrderMode = "automatic";
    state.auditEvents = [{
      id: "attendance-adjust-1",
      occurredAt: new Date().toISOString(),
      employeeId: "manager-1",
      employeeName: "店長",
      role: "manager",
      action: "attendance.adjust",
      summary: "修正員工下班時間",
    }];

    const parsed = parsePosBackup(serializePosBackup(state, {}));

    expect(parsed.state).toMatchObject({
      heldOrderReceiptOnly: false,
      scanOrderVisualReminderEnabled: false,
      lanDataTransferEnabled: true,
      scanOrderMode: "automatic",
      auditEvents: state.auditEvents,
    });
  });

  it("round-trips priced order-note options and still accepts legacy free options", () => {
    const state = structuredClone(seedState);
    state.orderNoteGroups = [{
      id: "extras", name: "常用備註", multi: true,
      options: [{ id: "bag", name: "購物袋", price: 1 }, { id: "no-utensils", name: "免餐具" }],
    }];
    const parsed = parsePosBackup(serializePosBackup(state, {}));
    expect(parsed.state.orderNoteGroups).toEqual(state.orderNoteGroups);

    const legacy = createBackup();
    legacy.state.orderNoteGroups = [{ id: "legacy", name: "舊群組", multi: false, options: [{ id: "free", name: "免餐具" }] }];
    expect(parsePosBackup(JSON.stringify(legacy)).state.orderNoteGroups?.[0]?.options).toEqual([{ id: "free", name: "免餐具" }]);
  });

  it("保存兩個內用免印開關，並讓舊備份預設維持關閉", () => {
    const state = structuredClone(seedState);
    expect(normalizePosState({ ...state, skipDineInPickupTicket: undefined, skipDineInProductLabels: undefined })).toMatchObject({
      skipDineInPickupTicket: false,
      skipDineInProductLabels: false,
    });
    state.skipDineInPickupTicket = true;
    state.skipDineInProductLabels = true;
    const parsed = parsePosBackup(serializePosBackup(state, {}));
    expect(parsed.version).toBe(POS_BACKUP_VERSION);
    expect(parsed.state.skipDineInPickupTicket).toBe(true);
    expect(parsed.state.skipDineInProductLabels).toBe(true);

    const legacy = createBackup();
    legacy.version = 37;
    delete legacy.state.skipDineInPickupTicket;
    delete legacy.state.skipDineInProductLabels;
    const restored = parsePosBackup(JSON.stringify(legacy));
    expect(restored.state.skipDineInPickupTicket).toBe(false);
    expect(restored.state.skipDineInProductLabels).toBe(false);
  });

  it("仍可讀取含舊收據相對座標的 v36 備份", () => {
    const legacy = createBackup();
    legacy.version = 36;
    const parsed = parsePosBackup(JSON.stringify(legacy));
    expect(parsed.version).toBe(36);
  });

  it("round-trips store-configured common electronic-invoice donation codes", () => {
    const state = structuredClone(seedState);
    state.einvoiceSettings = {
      integrationMode: "none",
      providerName: "",
      environment: "test",
      donationCodes: [{ label: "店家常用公益團體", code: "1234567" }],
    };
    const parsed = parsePosBackup(serializePosBackup(state, {}));
    expect(parsed.state.einvoiceSettings?.donationCodes).toEqual([{ label: "店家常用公益團體", code: "1234567" }]);
  });

  it("備份保留電子發票機 purpose 與 58mm 設定，舊 profile 仍按旗標推斷", () => {
    const state = structuredClone(seedState);
    state.printerProfiles = [{ id: "invoice", name: "發票機", mode: "escpos", connection: "network", host: "192.168.1.90", printFullOrder: true, purpose: "einvoice", paperWidth: 58 }];
    const parsed = parsePosBackup(serializePosBackup(state, {}));
    expect(parsed.state.printerProfiles?.[0]).toMatchObject({ purpose: "einvoice", mode: "escpos", paperWidth: 58 });
    expect(normalizePrinterProfiles([{ id: "legacy-receipt", name: "舊收據機", mode: "escpos", connection: "usb", printFullOrder: true }])[0]).toMatchObject({ purpose: "receipt", paperWidth: 80 });
    expect(normalizePrinterProfiles([{ id: "invoice-legacy", name: "發票機", purpose: "einvoice", connection: "usb" }])[0]).toMatchObject({ purpose: "einvoice", mode: "escpos", paperWidth: 58 });
  });

  it("持久保存收據分類前綴開關，且舊 profile 預設關閉", () => {
    const state = structuredClone(seedState);
    state.printerProfiles = [{ id: "receipt", name: "收據機", mode: "escpos", connection: "usb", printFullOrder: true, showCategoryPrefix: true }];
    const restored = parsePosBackup(serializePosBackup(state, {}));
    expect(normalizePrinterProfiles(restored.state.printerProfiles)[0]?.showCategoryPrefix).toBe(true);
    expect(normalizePrinterProfiles([{ id: "legacy", name: "舊收據機", mode: "escpos", connection: "usb", printFullOrder: true }])[0]?.showCategoryPrefix).toBe(false);
  });

  it("保存收據自動列印開關並將 v28 舊備份的缺省偏好設為開啟", () => {
    const state = structuredClone(seedState);
    state.autoPrintReceipt = false;
    expect(parsePosBackup(serializePosBackup(state, {})).state.autoPrintReceipt).toBe(false);

    const legacy = createBackup();
    legacy.version = 28;
    delete legacy.state.autoPrintReceipt;
    expect(parsePosBackup(JSON.stringify(legacy)).state.autoPrintReceipt).toBe(true);
  });

  it("保存四種掃碼新單提示模式，並讓缺少模式的舊備份預設為 voice1", () => {
    for (const scanOrderAlertSoundMode of ["voice1", "voice2", "doorbell", "kitchen"] as const) {
      const state = structuredClone(seedState);
      state.scanOrderAlertSoundMode = scanOrderAlertSoundMode;
      expect(parsePosBackup(serializePosBackup(state, {})).state.scanOrderAlertSoundMode).toBe(scanOrderAlertSoundMode);
    }

    const legacy = createBackup();
    legacy.version = 38;
    delete legacy.state.scanOrderAlertSoundMode;
    expect(parsePosBackup(JSON.stringify(legacy)).state.scanOrderAlertSoundMode).toBe("voice1");

    legacy.state.scanOrderAlertSoundMode = "unsupported";
    expect(() => parsePosBackup(JSON.stringify(legacy))).toThrow("備份欄位或圖片資料不完整");
  });

  it("reads v20 printer state for compatibility, migrates e-invoice settings, and discards device/drawer data", () => {
    const backup = createBackup();
    backup.version = 20;
    const layout = { fontSize: "medium", productFontSize: "medium", customizationFontSize: "medium", alignment: "left", horizontalOffsetMm: 0, verticalOffsetMm: 0 };
    delete backup.state.einvoiceSettings;
    backup.state.printerSettings = {
      devices: [],
      receipt: { deviceId: null, outputMode: "receipt", autoPrintEnabled: false, layout },
      kitchen: { routes: [], layout },
      label: { deviceId: null, size: "35x25", layout },
      invoice: { integrationMode: "turnkey", providerName: "舊服務商", environment: "production" },
    };
    backup.state.cashDrawerCommandCount = 2;
    backup.state.cashDrawerOperations = [{ id: "drawer-op", recordedAt: new Date().toISOString(), trigger: "manual", result: "sent", message: "legacy" }];
    backup.state.products[0].printLabel = true;

    const restored = parsePosBackup(JSON.stringify(backup));
    expect(restored.state.einvoiceSettings).toEqual({ integrationMode: "none", providerName: "", environment: "production", donationCodes: [], invoiceRangeEndNumber: "", invoiceLowWatermark: 50 });
    expect(restored.state).not.toHaveProperty("printerSettings");
    expect(restored.state.cashDrawerCommandCount).toBe(2);
    expect(restored.state).not.toHaveProperty("cashDrawerOperations");
    expect(restored.state.products[0]?.printLabel).toBe(true);

    const exported = JSON.parse(serializePosBackup(restored.state as unknown as PosState, {}));
    expect(exported.version).toBe(POS_BACKUP_VERSION);
    expect(exported.state).not.toHaveProperty("printerSettings");
    expect(exported.state.cashDrawerCommandCount).toBe(2);
    expect(exported.state).not.toHaveProperty("cashDrawerOperations");
    expect(exported.state.products[0].printLabel).toBe(true);
  });

  it("round-trips deleted employee state while retaining historical attendance records", () => {
    const backup = createBackup();
    backup.state.employees = [
      { id: "archived-employee", employeeNumber: "0001", name: "離職員工", active: false },
      { id: "active-employee", employeeNumber: "0001", name: "新員工", active: true },
    ];
    backup.state.attendanceRecords = [{ id: "old-shift", employeeId: "archived-employee", clockIn: new Date("2026-01-02T01:00:00.000Z").toISOString(), clockOut: new Date("2026-01-02T09:00:00.000Z").toISOString() }];
    const parsed = parsePosBackup(JSON.stringify(backup));
    expect(parsed.state.employees?.[0].active).toBe(false);
    expect(parsed.state.attendanceRecords?.[0].employeeId).toBe("archived-employee");
  });
  it("round-trips embedded product images", () => {
    const state = structuredClone(seedState);
    state.products[0].imageUri = "file:///local/photo.png";
    const image = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/SswAAAAASUVORK5CYII=";
    const parsed = parsePosBackup(serializePosBackup(state, { "file:///local/photo.png": image }));
    expect(parsed.state.products[0].imageUri).toBe("file:///local/photo.png");
    expect(parsed.images["file:///local/photo.png"]).toBe(image);
  });

  it("round-trips phone orders with phone and serial fields", () => {
    const backup = createBackup();
    backup.state.orders.push({ id: "phone-1", number: "P001", createdAt: new Date().toISOString(), mode: "電話", phoneNumber: "0912345678", pickupNumber: "001", lines: [], subtotal: 0, payments: [], received: 0, change: 0, note: "" });
    const parsed = parsePosBackup(JSON.stringify(backup));
    expect(parsed.state.orders[0].phoneNumber).toBe("0912345678");
    expect(parsed.state.orders[0].pickupNumber).toBe("001");
  });

  it("round-trips order status and audit history", () => {
    const backup = createBackup();
    const settledAt = new Date().toISOString();
    const changedAt = new Date(Date.now() + 1000).toISOString();
    backup.state.orders.push({ id: "returned-1", number: "T001", createdAt: settledAt, mode: "外帶", pickupNumber: "001", status: "已退貨", statusHistory: [{ status: "已結帳", changedAt: settledAt }, { status: "已退貨", changedAt }], lines: [], subtotal: 100, payments: [{ method: "現金", amount: 100 }], received: 100, change: 0, note: "" });
    const parsed = parsePosBackup(JSON.stringify(backup));
    expect(parsed.state.orders[0].status).toBe("已退貨");
    expect(parsed.state.orders[0].statusHistory).toHaveLength(2);
    expect(parsed.state.orders[0].payments[0].amount).toBe(100);
  });

  it("round-trips item-level return records", () => {
    const backup = createBackup();
    const returnedAt = new Date().toISOString();
    backup.state.orders.push({ id: "item-return-1", number: "T002", createdAt: returnedAt, mode: "外帶", status: "已結帳", itemReturns: [{ lineId: "line-1", quantity: 1, returnedAt }], lines: [{ id: "line-1", productId: "product-1", name: "梅花豬鍋", unitPrice: 260, quantity: 1, choices: [] }], subtotal: 260, payments: [{ method: "現金", amount: 260 }], received: 260, change: 0, note: "" });
    const parsed = parsePosBackup(JSON.stringify(backup));
    expect(parsed.state.orders[0].itemReturns).toEqual([{ lineId: "line-1", quantity: 1, returnedAt }]);
  });

  it("round-trips local handover records", () => {
    const state = structuredClone(seedState);
    state.handoverRecords = [{ id: "handover-1", recordedAt: new Date().toISOString(), reportPeriod: "day", reportLabel: "2025 年 06 月 10 日", qrSalesAmount: 125, posSalesAmount: 300, totalSalesAmount: 425, productSales: [{ productId: "tea", productName: "冬瓜茶", quantity: 3, totalAmount: 150 }] }];
    const parsed = parsePosBackup(serializePosBackup(state, {}));
    expect(parsed.state.handoverRecords).toEqual(state.handoverRecords);
  });

  it("round-trips full handover account and categorized-product reprint snapshots", () => {
    const state = structuredClone(seedState);
    const recordedAt = new Date().toISOString();
    const productSales = [{ productId: "tea", productName: "冬瓜茶", quantity: 2, totalAmount: 100, categoryId: "drinks", categoryName: "飲品", categorySort: 10, gifted: true }];
    state.handoverRecords = [{
      id: "handover-snapshot",
      recordedAt,
      reportPeriod: "day",
      reportLabel: "2026 年 12 月 09 日",
      productSales,
      productQuantity: 2,
      settlementSnapshot: {
        storeName: "橘點小館", shiftNumber: "SH-20261209-01", handoverStaff: "王小明", shiftStart: "12/09 08:00", shiftEnd: "12/09 16:00",
        transactionCount: 2, salesTotal: 150, discountTotal: 0, reversalCount: 0, reversalAmount: 0, netRevenue: 150,
        paymentMethods: [{ name: "現金", count: 2, amount: 150 }], orderSources: [{ name: "現場點餐", count: 2, amount: 150 }],
        productSales, totalProductQuantity: 2, openingCash: 1000, cashSales: 150, cashRefunds: 0, expectedCash: 1150, cashCounted: 1150, cashDifference: 0,
      },
    }];
    const parsed = parsePosBackup(serializePosBackup(state, {}));
    expect(parsed.state.handoverRecords?.[0].settlementSnapshot).toEqual(state.handoverRecords[0].settlementSnapshot);
  });

  it("round-trips handover backup mode and attendance snapshots", () => {
    for (const handoverBackupMode of ["usb-email", "usb-only"] as const) {
      const state = structuredClone(seedState);
      state.handoverBackupMode = handoverBackupMode;
      state.handoverRecords = [{
        id: `handover-${handoverBackupMode}`,
        recordedAt: new Date().toISOString(),
        reportPeriod: "day",
        reportLabel: "2026 年 12 月 08 日",
        attendanceDetails: [{ employeeId: "employee-1", employeeName: "王小明", clockIn: "09:00", clockOut: "18:00", workDate: "2026-12-08" }],
      }];
      const parsed = parsePosBackup(serializePosBackup(state, {}));
      expect(parsed.state.handoverBackupMode).toBe(handoverBackupMode);
      expect(parsed.state.handoverRecords?.[0].attendanceDetails).toEqual(state.handoverRecords[0].attendanceDetails);
    }
  });

  it("仍可讀取 v12 舊交班記錄，保留沒有來源金額快照的狀態", () => {
    const backup = createBackup();
    backup.version = 12;
    backup.state.handoverRecords = [{ id: "old-handover", recordedAt: new Date().toISOString(), reportPeriod: "day", reportLabel: "2025 年 06 月 10 日" }];
    const parsed = parsePosBackup(JSON.stringify(backup));
    expect(parsed.version).toBe(12);
    expect(normalizePosState(parsed.state as PosState).handoverRecords?.[0]).toEqual(backup.state.handoverRecords[0]);
  });

  it("仍可讀取 v14 交班記錄，且不把舊件數快照補成零", () => {
    const backup = createBackup();
    backup.version = 14;
    backup.state.handoverRecords = [{ id: "v14-handover", recordedAt: new Date().toISOString(), reportPeriod: "day", reportLabel: "2025 年 06 月 10 日", qrSalesAmount: 125, posSalesAmount: 300, totalSalesAmount: 425 }];
    const parsed = parsePosBackup(JSON.stringify(backup));
    expect(parsed.version).toBe(14);
    expect(normalizePosState(parsed.state as PosState).handoverRecords?.[0].productQuantity).toBeUndefined();
  });

  it("仍可讀取 v15 舊件數快照，且不誤當逐商品明細", () => {
    const backup = createBackup();
    backup.version = 15;
    backup.state.handoverRecords = [{ id: "v15-handover", recordedAt: new Date().toISOString(), reportPeriod: "day", reportLabel: "2025 年 06 月 10 日", productQuantity: 3 }];
    const parsed = parsePosBackup(JSON.stringify(backup));
    const record = normalizePosState(parsed.state as PosState).handoverRecords?.[0];
    expect(parsed.version).toBe(15);
    expect(record?.productQuantity).toBe(3);
    expect(record?.productSales).toBeUndefined();
  });

  it("rejects partial handover amount snapshots instead of interpreting missing amounts as zero", () => {
    const backup = createBackup();
    backup.state.handoverRecords = [{ id: "partial-handover", recordedAt: new Date().toISOString(), reportPeriod: "day", reportLabel: "2025 年 06 月 10 日", qrSalesAmount: 125, totalSalesAmount: 425 }];
    expect(() => parsePosBackup(JSON.stringify(backup))).toThrow("備份欄位或圖片資料不完整");
  });

  it("rejects invalid handover product quantity snapshots", () => {
    const backup = createBackup();
    backup.state.handoverRecords = [{ id: "invalid-quantity", recordedAt: new Date().toISOString(), reportPeriod: "day", reportLabel: "2025 年 06 月 10 日", productQuantity: -1 }];
    expect(() => parsePosBackup(JSON.stringify(backup))).toThrow("備份欄位或圖片資料不完整");
  });

  it("rejects invalid per-product handover quantity and amount snapshots", () => {
    const baseRecord = { id: "invalid-product-sale", recordedAt: new Date().toISOString(), reportPeriod: "day" as const, reportLabel: "2025 年 06 月 10 日" };
    for (const productSale of [
      { productId: "tea", productName: "冬瓜茶", quantity: 0, totalAmount: 50 },
      { productId: "tea", productName: "冬瓜茶", quantity: 1, totalAmount: -1 },
    ]) {
      const backup = createBackup();
      backup.state.handoverRecords = [{ ...baseRecord, productSales: [productSale] }];
      expect(() => parsePosBackup(JSON.stringify(backup))).toThrow("備份欄位或圖片資料不完整");
    }
  });

  it("round-trips merchant business profile in v6 backup", () => {
    const state = structuredClone(seedState);
    state.merchantProfile = { businessName: "橘點小館", contactName: "王小明", phone: "02-12345678", email: "shop@example.com", address: "台北市中正區", taxId: "12345678" };
    const parsed = parsePosBackup(serializePosBackup(state, {}));
    expect(parsed.state.merchantProfile).toEqual(state.merchantProfile);
    expect(normalizePosState(parsed.state as unknown as PosState).merchantProfile).toEqual(state.merchantProfile);
  });

  it("round-trips local product display preferences in v7 backup", () => {
    const state = structuredClone(seedState);
    state.productDisplay = { showImages: false, fontSize: "large" };
    const parsed = parsePosBackup(serializePosBackup(state, {}));
    expect(parsed.state.productDisplay).toEqual(state.productDisplay);
  });

  it("round-trips the two new product-card font sizes in backups", () => {
    for (const fontSize of ["extraLarge", "xxLarge"] as const) {
      const state = structuredClone(seedState);
      state.productDisplay = { showImages: true, fontSize };
      expect(parsePosBackup(serializePosBackup(state, {})).state.productDisplay).toEqual(state.productDisplay);
    }
  });

  it("round-trips pickup-number start and each mode's next number", () => {
    const state = structuredClone(seedState);
    state.pickupNumberStart = 120;
    state.pickupNumberNext = { "內用": 120, "外帶": 124, "電話": 121 };
    const parsed = parsePosBackup(serializePosBackup(state, {}));
    expect(parsed.version).toBe(POS_BACKUP_VERSION);
    expect(parsed.state.pickupNumberStart).toBe(120);
    expect(parsed.state.pickupNumberNext).toEqual({ "內用": 120, "外帶": 124, "電話": 121 });
  });

  it("round-trips held telephone orders in the current backup version", () => {
    const state = structuredClone(seedState);
    state.heldOrders = [{
      id: "held-call-1",
      heldAt: "2026-12-05T00:00:00.000Z",
      mode: "電話",
      phoneNumber: "0912345678",
      note: "飯後結帳",
      lines: [{ id: "line-held", productId: "item-1", name: "拿鐵", unitPrice: 70, quantity: 2, choices: [] }],
    }];
    const parsed = parsePosBackup(serializePosBackup(state, {}));
    expect(parsed.version).toBe(POS_BACKUP_VERSION);
    expect(parsed.state.heldOrders).toEqual(state.heldOrders);
  });

  it("round-trips merged shared-folder order IDs and carrier metadata on held and settled orders", () => {
    const state = structuredClone(seedState);
    const createdAt = "2026-12-05T00:00:00.000Z";
    state.heldOrders = [{
      id: "held-remote-1", heldAt: createdAt, mode: "外帶", phoneNumber: "0912345678",
      sourceType: "remote", carrierId: "/AB123CD", remoteOrderId: "remote-1", mergedOrderIds: ["remote-2", "remote-3"],
      note: "", lines: [{ id: "held-line", productId: "item-1", name: "拿鐵", unitPrice: 70, quantity: 2, choices: [] }],
    }];
    state.orders = [{
      id: "sale-remote-1", number: "T001", createdAt, mode: "外帶", sourceType: "remote",
      carrierId: "/AB123CD", remoteOrderId: "remote-1", mergedOrderIds: ["remote-2", "remote-3"],
      lines: [], subtotal: 0, payments: [], received: 0, change: 0, note: "",
    }];

    const parsed = parsePosBackup(serializePosBackup(state, {}));
    expect(parsed.state.heldOrders).toEqual(state.heldOrders);
    expect(parsed.state.orders).toEqual(state.orders);
  });

  it("round-trips order-note groups and the disabled checkout chooser preference", () => {
    const state = structuredClone(seedState);
    state.orderNoteGroups = [{ id: "utensils", name: "餐具份數", multi: true, maxSelect: 2, options: [{ id: "one", name: "餐具 1 份" }, { id: "two", name: "餐具 2 份" }] }];
    state.checkoutOrderNotesEnabled = false;
    const parsed = parsePosBackup(serializePosBackup(state, {}));
    expect(parsed.state.orderNoteGroups).toEqual(state.orderNoteGroups);
    expect(parsed.state.checkoutOrderNotesEnabled).toBe(false);
  });

  it("round-trips the cashier font-size preference", () => {
    const state = structuredClone(seedState);
    state.screenDisplay = { density: "standard", orientation: "portrait", cashierFontSize: "xxLarge" };
    expect(parsePosBackup(serializePosBackup(state, {})).state.screenDisplay).toEqual(state.screenDisplay);
  });

  it("round-trips local screen density and orientation preferences in v23 backup", () => {
    const state = structuredClone(seedState);
    state.screenDisplay = { density: "comfortable", orientation: "portrait", cashierFontSize: "medium" };
    const parsed = parsePosBackup(serializePosBackup(state, {}));
    expect(parsed.version).toBe(POS_BACKUP_VERSION);
    expect(parsed.state.screenDisplay).toEqual(state.screenDisplay);
  });

  it("reads v19 density preferences and defaults missing orientation to landscape", () => {
    const backup = createBackup();
    backup.version = 19;
    backup.state.screenDisplay = { density: "comfortable" };
    const parsed = parsePosBackup(JSON.stringify(backup));
    expect(normalizePosState(parsed.state as unknown as PosState).screenDisplay).toEqual({ density: "comfortable", orientation: "landscape", cashierFontSize: "medium" });
  });

  it("round-trips local employee and attendance records in v23 backup", () => {
    const state = structuredClone(seedState);
    state.employees = [{ id: "employee-1", employeeNumber: "A001", name: "王小明" }];
    state.attendanceRecords = [{ id: "shift-1", employeeId: "employee-1", clockIn: "2026-11-26T01:00:00.000Z", clockOut: "2026-11-26T09:00:00.000Z" }];
    const parsed = parsePosBackup(serializePosBackup(state, {}));
    expect(parsed.version).toBe(POS_BACKUP_VERSION);
    expect(parsed.state.employees).toEqual(state.employees);
    expect(parsed.state.attendanceRecords).toEqual(state.attendanceRecords);
    expect(normalizePosState(parsed.state as PosState).employees).toEqual(state.employees);
  });

  it("round-trips native printer profiles and defaults older backups to an empty local printer list", () => {
    const state = structuredClone(seedState);
    state.printerProfiles = [{
      id: "printer-network", name: "廚房網路機", enabled: true, printFullOrder: false,
      categoryIds: ["hot"], mode: "escpos", connection: "network", fontMode: "simplified-gbk", host: "192.168.1.80", port: 9100, paperWidth: 80, lineSpacingDots: 24,
    }, {
      id: "printer-label", name: "標籤機", enabled: true, printFullOrder: false,
      categoryIds: ["drink"], mode: "tspl", connection: "usb", labelWidthMm: 40, labelHeightMm: 30, labelGapMm: 2,
    }];
    const parsed = parsePosBackup(serializePosBackup(state, {}));
    const normalizedProfiles = normalizePosState(state).printerProfiles;
    expect(parsed.state.printerProfiles).toEqual(normalizedProfiles);
    expect(normalizePosState(parsed.state as PosState).printerProfiles).toEqual(normalizedProfiles);
    const legacy = createBackup();
    legacy.version = 22;
    legacy.state.printerProfiles = [];
    const restored = parsePosBackup(JSON.stringify(legacy));
    expect(normalizePosState(restored.state as PosState).printerProfiles).toEqual([]);
  });

  it("讀取 v30 舊出單機備份時套用 34 dots 預設行距，並拒絕超出範圍的新設定", () => {
    const legacy = createBackup();
    legacy.version = 30;
    legacy.state.printerProfiles = [{
      id: "legacy-receipt", name: "舊收據機", mode: "escpos", connection: "network", paperWidth: 80,
    }];
    const parsed = parsePosBackup(JSON.stringify(legacy));
    expect(parsed.version).toBe(30);
    expect(parsed.state.printerProfiles?.[0]).toHaveProperty("lineSpacingDots", 34);

    const invalid = createBackup();
    invalid.state.printerProfiles = [{
      id: "invalid-spacing", name: "行距錯誤機", mode: "escpos", connection: "network", lineSpacingDots: 23,
    }];
    expect(() => parsePosBackup(JSON.stringify(invalid))).toThrow("備份欄位或圖片資料不完整");
  });

  it("round-trips per-line print toggles and defaults v29 printer profiles to all enabled", () => {
    const state = structuredClone(seedState);
    const visibility = createDefaultPrinterLineVisibility();
    const fontWeights = createDefaultPrinterLineFontWeights();
    visibility.receipt.choices = false;
    visibility.kitchen.note = false;
    fontWeights.receipt.time = "bold";
    fontWeights.kitchen.choices = "bold";
    state.printerProfiles = [{
      id: "receipt-with-toggles", name: "收據機", enabled: true, printFullOrder: true,
      printOnHold: true, printOnReversal: false,
      categoryIds: [], mode: "escpos", connection: "network", host: "192.168.1.80", port: 9100,
      paperWidth: 80, lineVisibility: visibility, lineFontWeights: fontWeights,
    }];
    const parsed = parsePosBackup(serializePosBackup(state, {}));
    expect(parsed.version).toBe(POS_BACKUP_VERSION);
    expect((parsed.state.printerProfiles?.[0] as { lineVisibility?: unknown } | undefined)?.lineVisibility).toEqual(visibility);
    expect(normalizePosState(parsed.state as PosState).printerProfiles?.[0]).toMatchObject({ printOnHold: true, printOnReversal: false });
    expect(normalizePosState(parsed.state as PosState).printerProfiles?.[0]?.lineFontWeights).toEqual(fontWeights);

    const legacy = createBackup();
    legacy.version = 29;
    legacy.state.printerProfiles = [{
      id: "old-receipt", name: "舊收據機", enabled: true, printFullOrder: true,
      categoryIds: [], mode: "escpos", connection: "network", host: "192.168.1.81", port: 9100,
    }];
    const old = parsePosBackup(JSON.stringify(legacy));
    expect(normalizePosState(old.state as PosState).printerProfiles?.[0]?.lineVisibility)
      .toEqual(createDefaultPrinterLineVisibility());
    expect(normalizePosState(old.state as PosState).printerProfiles?.[0]?.lineFontWeights)
      .toEqual(createDefaultPrinterLineFontWeights());
  });

  it("可讀取 v32 備份並為缺少的逐列字重補上預設", () => {
    const legacy = createBackup();
    legacy.version = 32;
    legacy.state.printerProfiles = [{
      id: "v32-receipt", name: "舊版收據機", mode: "escpos", connection: "network",
    }];
    const parsed = parsePosBackup(JSON.stringify(legacy));
    expect(parsed.version).toBe(32);
    expect(normalizePosState(parsed.state as PosState).printerProfiles?.[0]?.lineFontWeights).toEqual(createDefaultPrinterLineFontWeights());
  });

  it("keeps label-template font sizes limited to the original three values", () => {
    const backup = JSON.parse(serializePosBackup(structuredClone(seedState), {}));
    backup.state.printerProfiles = [{ id: "printer-label", name: "標籤機", model: "Xprinter", purpose: "label", connection: "usb", encoding: "Big5", labelSize: "40x30", labelTemplate: { showProductName: true, showPrice: true, showBarcode: true, fontSize: "extraLarge", alignment: "left" } }];
    expect(() => parsePosBackup(JSON.stringify(backup))).toThrow("備份欄位或圖片資料不完整");
  });

  it("continues to read v1-v8 backups without employee or attendance data", () => {
    for (const version of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const backup = createBackup();
      backup.version = version;
      delete backup.state.emailGroups;
      delete backup.state.handoverRecords;
      delete backup.state.merchantProfile;
      delete backup.state.productDisplay;
      delete backup.state.screenDisplay;
      delete backup.state.printerSettings;
      delete backup.state.employees;
      delete backup.state.attendanceRecords;
      for (const product of backup.state.products) delete product.printLabel;
      backup.state.orders.push({ id: `legacy-${version}`, number: "L001", createdAt: new Date().toISOString(), mode: "外帶", lines: [], subtotal: 0, payments: [], received: 0, change: 0, note: "" });
      const parsed = parsePosBackup(JSON.stringify(backup));
      expect(parsed.version).toBe(version);
      expect(parsed.state.orders[0].status).toBeUndefined();
      expect(getOrderStatus(parsed.state.orders[0])).toBe("已結帳");
      const normalized = normalizePosState(parsed.state as PosState);
      expect(normalized.emailGroups).toEqual(["", ""]);
      expect(normalized.handoverRecords).toEqual([]);
      expect(normalized.merchantProfile?.businessName).toBe("");
      expect(normalized.productDisplay).toEqual({ showImages: true, fontSize: "medium" });
      expect(normalized.screenDisplay).toEqual({ density: "standard", orientation: "landscape", cashierFontSize: "medium" });
      expect(normalized.employees).toEqual([]);
      expect(normalized.attendanceRecords).toEqual([]);
    }
  });

  it("rejects malformed JSON", () => {
    expect(() => parsePosBackup("{" )).toThrow("檔案不是有效的 JSON");
  });

  it("rejects unsupported backup versions", () => {
    const backup = createBackup();
    backup.version = 99;
    expect(() => parsePosBackup(JSON.stringify(backup))).toThrow("備份版本不支援");
  });

  it("rejects invalid POS fields", () => {
    const backup = createBackup();
    backup.state.products[0].price = -10;
    expect(() => parsePosBackup(JSON.stringify(backup))).toThrow("備份欄位或圖片資料不完整");
  });

  it("rejects orders with invalid creation timestamps", () => {
    const backup = createBackup();
    backup.state.orders.push({ id: "invalid-date", number: "X001", createdAt: "not-a-date", mode: "外帶", lines: [], subtotal: 0, payments: [], received: 0, change: 0, note: "" });
    expect(() => parsePosBackup(JSON.stringify(backup))).toThrow("備份欄位或圖片資料不完整");
  });

  it("rejects products whose image payload is missing", () => {
    const backup = createBackup();
    backup.state.products[0].imageUri = "file:///missing.png";
    expect(() => parsePosBackup(JSON.stringify(backup))).toThrow("備份欄位或圖片資料不完整");
  });

  it("rejects image data that has a PNG label but no PNG signature", () => {
    const backup = createBackup();
    backup.state.products[0].imageUri = "file:///fake.png";
    backup.images["file:///fake.png"] = "data:image/png;base64,aGVsbG8=";
    expect(() => parsePosBackup(JSON.stringify(backup))).toThrow("備份欄位或圖片資料不完整");
  });

  it("rejects products with missing modifier group references", () => {
    const backup = createBackup();
    backup.state.products[0].groupIds.push("missing-group");
    expect(() => parsePosBackup(JSON.stringify(backup))).toThrow("備份欄位或圖片資料不完整");
  });

  it("rejects invalid embedded image data", () => {
    const backup = createBackup();
    backup.state.products[0].imageUri = "file:///photo.png";
    backup.images["file:///photo.png"] = "data:text/plain;base64,Zm9v";
    expect(() => parsePosBackup(JSON.stringify(backup))).toThrow("備份欄位或圖片資料不完整");
  });
});
