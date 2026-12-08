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
    credentials.ecpay.test = { merchantId: "TEST-ID", hashKey: "test-key", hashIV: "test-iv" };
    credentials.ecpay.production = { merchantId: "PROD-ID", hashKey: "prod-key", hashIV: "prod-iv" };
    credentials.amego.test = { sellerTaxId: "12345678", appKey: "test-app" };
    credentials.amego.production = { sellerTaxId: "87654321", appKey: "prod-app" };

    await saveEInvoiceCredentials(credentials);

    expect(storage.has(E_INVOICE_CREDENTIALS_STORAGE_KEY)).toBe(true);
    expect(await loadEInvoiceCredentials()).toEqual(credentials);
  });

  it("空儲存與損壞 JSON 安全回傳空白欄位", async () => {
    expect(await loadEInvoiceCredentials()).toEqual(createEmptyEInvoiceCredentials());
    storage.set(E_INVOICE_CREDENTIALS_STORAGE_KEY, "not-json");
    expect(await loadEInvoiceCredentials()).toEqual(createEmptyEInvoiceCredentials());
  });
});
