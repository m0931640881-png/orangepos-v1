import AsyncStorage from "@react-native-async-storage/async-storage";

export type EInvoiceEnvironment = "test" | "production";
export type EcpayCredentials = { merchantId: string; hashKey: string; hashIV: string; qrAesKey?: string };
export type AmegoCredentials = { sellerTaxId: string; appKey: string; qrAesKey?: string };
export type EInvoiceCredentialStore = {
  ecpay: Record<EInvoiceEnvironment, EcpayCredentials>;
  amego: Record<EInvoiceEnvironment, AmegoCredentials>;
};

export type EInvoiceCredentialProvider = "ecpay" | "amego";

export function hasRequiredEInvoiceCredentials(
  provider: EInvoiceCredentialProvider,
  credentials: EcpayCredentials | AmegoCredentials,
): boolean {
  const requiredFields = provider === "ecpay"
    ? ["merchantId", "hashKey", "hashIV"]
    : ["sellerTaxId", "appKey"];
  const values = credentials as unknown as Record<string, unknown>;
  return requiredFields.every((field) => typeof values[field] === "string" && (values[field] as string).trim().length > 0);
}

export const E_INVOICE_CREDENTIALS_STORAGE_KEY = "orangepos.einvoice-api-credentials.v1";
let credentialWriteQueue: Promise<void> = Promise.resolve();

export function createEmptyEInvoiceCredentials(): EInvoiceCredentialStore {
  const emptyEcpay = (): EcpayCredentials => ({ merchantId: "", hashKey: "", hashIV: "", qrAesKey: "" });
  const emptyAmego = (): AmegoCredentials => ({ sellerTaxId: "", appKey: "", qrAesKey: "" });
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
      qrAesKey: text(item.qrAesKey, 64),
    };
  };
  const normalizeAmego = (environment: EInvoiceEnvironment): AmegoCredentials => {
    const item = record(amego[environment]);
    return {
      sellerTaxId: text(item.sellerTaxId, 20),
      appKey: text(item.appKey),
      qrAesKey: text(item.qrAesKey, 64),
    };
  };
  return {
    ecpay: { test: normalizeEcpay("test"), production: normalizeEcpay("production") },
    amego: { test: normalizeAmego("test"), production: normalizeAmego("production") },
  };
}

export async function loadEInvoiceCredentials(): Promise<EInvoiceCredentialStore> {
  await credentialWriteQueue.catch(() => undefined);
  const stored = await AsyncStorage.getItem(E_INVOICE_CREDENTIALS_STORAGE_KEY);
  if (!stored) return createEmptyEInvoiceCredentials();
  try {
    return normalizeEInvoiceCredentials(JSON.parse(stored));
  } catch {
    return createEmptyEInvoiceCredentials();
  }
}

export async function saveEInvoiceCredentials(credentials: EInvoiceCredentialStore): Promise<void> {
  const write = credentialWriteQueue.catch(() => undefined).then(() =>
    AsyncStorage.setItem(E_INVOICE_CREDENTIALS_STORAGE_KEY, JSON.stringify(credentials)),
  );
  credentialWriteQueue = write;
  await write;
}
