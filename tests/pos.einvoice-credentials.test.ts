import { beforeEach, describe, expect, it, vi } from "vitest";

const storage = vi.hoisted(() => new Map<string, string>());
vi.mock("@react-native-async-storage/async-storage", () => ({ default: {
  getItem: vi.fn(async (key: string) => storage.get(key) ?? null),
  setItem: vi.fn(async (key: string, value: string) => { storage.set(key, value); }),
} }));

import {
  E_INVOICE_CREDENTIALS_STORAGE_KEY,
  createEmptyEInvoiceCredentials,
  loadEInvoiceCredentials,
  saveEInvoiceCredentials,
} from "../lib/pos/einvoice-credentials";

describe("電子發票 API 憑證本機保存", () => {
  beforeEach(() => storage.clear());

  it("分別保存綠界和光貿的測試／正式環境憑證並可重新載入", async () => {
    const credentials = createEmptyEInvoiceCredentials();
    credentials.ecpay.test = { merchantId: "TEST-ID", hashKey: "test-key", hashIV: "test-iv", qrAesKey: "1".repeat(32) };
    credentials.ecpay.production = { merchantId: "PROD-ID", hashKey: "prod-key", hashIV: "prod-iv", qrAesKey: "2".repeat(32) };
    credentials.amego.test = { sellerTaxId: "12345678", appKey: "test-app", qrAesKey: "3".repeat(32) };
    credentials.amego.production = { sellerTaxId: "87654321", appKey: "prod-app", qrAesKey: "4".repeat(32) };

    await saveEInvoiceCredentials(credentials);

    expect(storage.has(E_INVOICE_CREDENTIALS_STORAGE_KEY)).toBe(true);
    expect(await loadEInvoiceCredentials()).toEqual(credentials);
  });

  it("空儲存與損壞 JSON 安全回傳空白欄位", async () => {
    expect(await loadEInvoiceCredentials()).toEqual(createEmptyEInvoiceCredentials());
    storage.set(E_INVOICE_CREDENTIALS_STORAGE_KEY, "not-json");
    expect(await loadEInvoiceCredentials()).toEqual(createEmptyEInvoiceCredentials());
  });

  it("舊版憑證資料可載入且缺少 QR AES Key 時回傳空值", async () => {
    storage.set(E_INVOICE_CREDENTIALS_STORAGE_KEY, JSON.stringify({
      ecpay: { test: { merchantId: "2000132", hashKey: "key", hashIV: "iv" } },
      amego: {},
    }));
    const loaded = await loadEInvoiceCredentials();
    expect(loaded.ecpay.test).toMatchObject({ merchantId: "2000132", qrAesKey: "" });
    expect(loaded.amego.production.qrAesKey).toBe("");
  });
});
