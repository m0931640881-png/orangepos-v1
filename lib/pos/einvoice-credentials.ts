import AsyncStorage from "@react-native-async-storage/async-storage";

export type EInvoiceEnvironment = "test" | "production";
export type EcpayCredentials = { merchantId: string; hashKey: string; hashIV: string };
export type AmegoCredentials = { sellerTaxId: string; appKey: string };
export type EInvoiceCredentialStore = {
  ecpay: Record<EInvoiceEnvironment, EcpayCredentials>;
  amego: Record<EInvoiceEnvironment, AmegoCredentials>;
};

export const E_INVOICE_CREDENTIALS_STORAGE_KEY = "orangepos.einvoice-api-credentials.v1";

export function createEmptyEInvoiceCredentials(): EInvoiceCredentialStore {
  const emptyEcpay = (): EcpayCredentials => ({ merchantId: "", hashKey: "", hashIV: "" });
  const emptyAmego = (): AmegoCredentials => ({ sellerTaxId: "", appKey: "" });
  return {
    ecpay: { test: emptyEcpay(), production: emptyEcpay() },
    amego: { test: emptyAmego(), production: emptyAmego() },
  };
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function text(value: unknown, maxLength = 500): string {
  return typeof value === "string" ? value.slice(0, maxLength) : "";
}

export function normalizeEInvoiceCredentials(value: unknown): EInvoiceCredentialStore {
  const source = record(value);
  const ecpay = record(source.ecpay);
  const amego = record(source.amego);
  const normalizeEcpay = (environment: EInvoiceEnvironment): EcpayCredentials => {
    const item = record(ecpay[environment]);
    return {
      merchantId: text(item.merchantId, 100),
      hashKey: text(item.hashKey),
      hashIV: text(item.hashIV),
    };
  };
  const normalizeAmego = (environment: EInvoiceEnvironment): AmegoCredentials => {
    const item = record(amego[environment]);
    return {
      sellerTaxId: text(item.sellerTaxId, 20),
      appKey: text(item.appKey),
    };
  };
  return {
    ecpay: { test: normalizeEcpay("test"), production: normalizeEcpay("production") },
    amego: { test: normalizeAmego("test"), production: normalizeAmego("production") },
  };
}

export async function loadEInvoiceCredentials(): Promise<EInvoiceCredentialStore> {
  const stored = await AsyncStorage.getItem(E_INVOICE_CREDENTIALS_STORAGE_KEY);
  if (!stored) return createEmptyEInvoiceCredentials();
  try {
    return normalizeEInvoiceCredentials(JSON.parse(stored));
  } catch {
    return createEmptyEInvoiceCredentials();
  }
}

export async function saveEInvoiceCredentials(credentials: EInvoiceCredentialStore): Promise<void> {
  await AsyncStorage.setItem(E_INVOICE_CREDENTIALS_STORAGE_KEY, JSON.stringify(credentials));
}
