import { describe, expect, it } from "vitest";
import { isDeviceLocalBackupTreeUri, parsePosBackup, serializePosBackup } from "../lib/pos/backup";
import { getOrderStatus } from "../lib/pos/orders";
import { seedState } from "../lib/pos/seed";
import { normalizePosState, type PosState } from "../lib/pos/types";
import { buildPosBackupWorkbook, parsePosBackupWorkbook } from "../lib/pos/backup-workbook";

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
    const parsed = parsePosBackup(serializePosBackup(state, {}));
    expect(parsed.state).toEqual(state);
    expect(parsed.format).toBe("orangepos-local-backup");
    expect(parsed.version).toBe(20);
    expect(parsed.state.merchantProfile).toEqual({ businessName: "", contactName: "", phone: "", email: "", address: "", taxId: "" });
  });

  it("round-trips a complete POS backup through an Excel workbook", () => {
    const state = structuredClone(seedState);
    state.products[0].imageUri = "file:///local/photo.png";
    state.orders.push({ id: "xlsx-order", number: "T001", createdAt: new Date().toISOString(), mode: "外帶", lines: [], subtotal: 0, payments: [], received: 0, change: 0, note: "" });
    const image = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/SswAAAAASUVORK5CYII=";
    const jsonBackup = parsePosBackup(serializePosBackup(state, { "file:///local/photo.png": image }));
    const parsed = parsePosBackupWorkbook(buildPosBackupWorkbook(jsonBackup));
    expect(parsed.format).toBe("orangepos-local-backup");
    expect(parsed.version).toBe(20);
    expect(parsed.state).toEqual(jsonBackup.state);
    expect(parsed.images).toEqual(jsonBackup.images);
  });

  it("round-trips BLE printer connection and GATT UUID settings", () => {
    const state = structuredClone(seedState);
    const device = state.printerSettings!.devices[0];
    device.connection = "bluetooth-ble";
    device.address = "ble-printer-id";
    device.bleServiceUuid = "000018f0-0000-1000-8000-00805f9b34fb";
    device.bleCharacteristicUuid = "00002af1-0000-1000-8000-00805f9b34fb";
    const parsed = parsePosBackup(serializePosBackup(state, {}));
    expect(parsed.state.printerSettings?.devices[0]).toMatchObject({
      connection: "bluetooth-ble",
      address: "ble-printer-id",
      bleServiceUuid: device.bleServiceUuid,
      bleCharacteristicUuid: device.bleCharacteristicUuid,
    });
  });

  it("保存收據自動列印開關與錢箱操作紀錄，並為 v17 舊備份沿用開啟預設", () => {
    const state = structuredClone(seedState);
    state.printerSettings!.receipt.autoPrintEnabled = false;
    state.cashDrawerCommandCount = 1;
    state.cashDrawerOperations = [{ id: "drawer-op-1", recordedAt: new Date().toISOString(), trigger: "after_receipt", orderId: "order-1", deviceId: "printer-1", result: "sent", message: "傳輸層已接受開箱指令。" }];
    const parsed = parsePosBackup(serializePosBackup(state, {}));
    expect(parsed.state.printerSettings?.receipt.autoPrintEnabled).toBe(false);
    expect(parsed.state.cashDrawerCommandCount).toBe(1);
    expect(parsed.state.cashDrawerOperations).toEqual(state.cashDrawerOperations);

    const legacy = createBackup();
    legacy.version = 17;
    delete legacy.state.printerSettings.receipt.autoPrintEnabled;
    delete legacy.state.cashDrawerCommandCount;
    delete legacy.state.cashDrawerOperations;
    const restored = parsePosBackup(JSON.stringify(legacy));
    expect(restored.state.printerSettings?.receipt.autoPrintEnabled).toBe(true);
    expect(restored.state.cashDrawerCommandCount).toBe(0);
    expect(restored.state.cashDrawerOperations).toEqual([]);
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

  it("round-trips local screen density and orientation preferences in v20 backup", () => {
    const state = structuredClone(seedState);
    state.screenDisplay = { density: "comfortable", orientation: "portrait" };
    const parsed = parsePosBackup(serializePosBackup(state, {}));
    expect(parsed.version).toBe(20);
    expect(parsed.state.screenDisplay).toEqual(state.screenDisplay);
  });

  it("reads v19 density preferences and defaults missing orientation to landscape", () => {
    const backup = createBackup();
    backup.version = 19;
    backup.state.screenDisplay = { density: "comfortable" };
    const parsed = parsePosBackup(JSON.stringify(backup));
    expect(normalizePosState(parsed.state as unknown as PosState).screenDisplay).toEqual({ density: "comfortable", orientation: "landscape" });
  });

  it("round-trips local printer settings, paper widths and product label flags", () => {
    const state = structuredClone(seedState);
    state.products[0].printLabel = true;
    state.printerSettings!.devices[0].paperWidth = "58";
    state.printerSettings!.devices[0].connection = "serial";
    state.printerSettings!.devices[0].serialSettings = { portName: "/dev/ttyUSB0", baudRate: "19200", dataBits: "8", parity: "even", stopBits: "1", flowControl: "none" };
    state.printerSettings!.invoice.environment = "production";
    const parsed = parsePosBackup(serializePosBackup(state, {}));
    expect(parsed.state.printerSettings).toEqual(state.printerSettings);
    expect(parsed.state.printerSettings?.devices[0].paperWidth).toBe("58");
    expect(parsed.state.printerSettings?.devices[0].serialSettings?.baudRate).toBe("19200");
    expect(parsed.state.printerSettings?.invoice.environment).toBe("production");
    expect(parsed.state.products[0].printLabel).toBe(true);
  });

  it("continues reading v13 printer settings without environment or serial fields", () => {
    const backup = createBackup();
    backup.version = 13;
    delete backup.state.printerSettings.invoice.environment;
    for (const device of backup.state.printerSettings.devices) delete device.serialSettings;
    const parsed = parsePosBackup(JSON.stringify(backup));
    const normalized = normalizePosState(parsed.state as unknown as PosState);
    expect(parsed.version).toBe(13);
    expect(normalized.printerSettings?.invoice.environment).toBe("test");
    expect(normalized.printerSettings?.devices[0].connection).toBe("unset");
  });

  it("round-trips an intentionally empty printer inventory without restoring defaults", () => {
    const state = structuredClone(seedState);
    state.printerSettings!.devices = [];
    state.printerSettings!.receipt.deviceId = null;
    state.printerSettings!.kitchen.routes = [];
    state.printerSettings!.label.deviceId = null;
    const parsed = parsePosBackup(serializePosBackup(state, {}));
    expect(parsed.state.printerSettings?.devices).toEqual([]);
    expect(parsed.state.printerSettings?.receipt.deviceId).toBeNull();
    expect(parsed.state.printerSettings?.kitchen.routes).toEqual([]);
    expect(parsed.state.printerSettings?.label.deviceId).toBeNull();
  });

  it("round-trips local employee and attendance records in v9 backup", () => {
    const state = structuredClone(seedState);
    state.employees = [{ id: "employee-1", employeeNumber: "A001", name: "王小明" }];
    state.attendanceRecords = [{ id: "shift-1", employeeId: "employee-1", clockIn: "2026-11-26T01:00:00.000Z", clockOut: "2026-11-26T09:00:00.000Z" }];
    const parsed = parsePosBackup(serializePosBackup(state, {}));
    expect(parsed.version).toBe(20);
    expect(parsed.state.employees).toEqual(state.employees);
    expect(parsed.state.attendanceRecords).toEqual(state.attendanceRecords);
    expect(normalizePosState(parsed.state as PosState).employees).toEqual(state.employees);
  });

  it("reads v9 and v10 printer devices without paper width and defaults it to 80 millimetres", () => {
    for (const version of [9, 10]) {
      const backup = createBackup();
      backup.version = version;
      for (const device of backup.state.printerSettings.devices) {
        delete device.paperWidth;
        if (version === 9) delete device.protocol;
      }
      const parsed = parsePosBackup(JSON.stringify(backup));
      const normalized = normalizePosState(parsed.state as unknown as PosState);
      expect(normalized.printerSettings?.devices[0].protocol).toBe(version === 9 ? "unknown" : "epos");
      expect(normalized.printerSettings?.devices[0].paperWidth).toBe("80");
    }
  });

  it("round-trips the Epson ePOS network protocol in a local backup", () => {
    const state = structuredClone(seedState);
    state.printerSettings!.devices[0].protocol = "epos";
    const parsed = parsePosBackup(serializePosBackup(state, {}));
    expect(parsed.state.printerSettings?.devices[0].protocol).toBe("epos");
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
      expect(normalized.screenDisplay).toEqual({ density: "standard", orientation: "landscape" });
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
