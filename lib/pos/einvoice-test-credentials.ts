import type { EInvoiceCredentialProvider, EInvoiceCredentialStore } from "./einvoice-credentials";

export const OFFICIAL_TEST_QR_AES_KEY = "11111111111111111111111111111111";

/** Fill only missing Sandbox fields; never reads or writes Production credentials. */
export function seedOfficialEInvoiceTestCredentials(
  store: EInvoiceCredentialStore,
  provider: EInvoiceCredentialProvider,
): EInvoiceCredentialStore {
  if (provider === "ecpay") {
    const current = store.ecpay.test;
    return {
      ...store,
      ecpay: {
        ...store.ecpay,
        test: {
          merchantId: current.merchantId || "2000132",
          hashKey: current.hashKey || "ejCk326UnaZWKisg",
          hashIV: current.hashIV || "q9jcZX8Ib9LM8wYk",
          qrAesKey: current.qrAesKey || OFFICIAL_TEST_QR_AES_KEY,
        },
      },
    };
  }
  const current = store.amego.test;
  return {
    ...store,
    amego: {
      ...store.amego,
      test: {
        sellerTaxId: current.sellerTaxId || "12345678",
        appKey: current.appKey || "sHeq7t8G1wiQvhAuIM27",
        qrAesKey: current.qrAesKey || OFFICIAL_TEST_QR_AES_KEY,
      },
    },
  };
}
