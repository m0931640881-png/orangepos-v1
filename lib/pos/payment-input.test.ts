import { describe, expect, it } from "vitest";
import { applyCashShortcutAmount } from "./payment-input";
import { createEmptyEInvoiceCredentials } from "./einvoice-credentials";
import { seedOfficialEInvoiceTestCredentials } from "./einvoice-test-credentials";

describe("cash shortcut accumulation", () => {
  it("adds repeated shortcuts instead of replacing received cash", () => {
    expect(applyCashShortcutAmount("0", 500)).toBe("500");
    expect(applyCashShortcutAmount("500", 500)).toBe("1000");
    expect(applyCashShortcutAmount("1000", 100)).toBe("1100");
  });

  it("treats invalid current input as zero and accepts only positive whole-dollar shortcuts", () => {
    expect(applyCashShortcutAmount("not-a-number", 1000)).toBe("1000");
    expect(applyCashShortcutAmount("20", 0)).toBe("20");
    expect(applyCashShortcutAmount("20", 100.5)).toBe("120");
  });
});

describe("official invoice test credential seeding", () => {
  it("fills ECPay Sandbox only and leaves Production credentials untouched", () => {
    const empty = createEmptyEInvoiceCredentials();
    const seeded = seedOfficialEInvoiceTestCredentials(empty, "ecpay");
    expect(seeded.ecpay.test).toEqual({
      merchantId: "2000132",
      hashKey: "ejCk326UnaZWKisg",
      hashIV: "q9jcZX8Ib9LM8wYk",
      qrAesKey: "11111111111111111111111111111111",
    });
    expect(seeded.ecpay.production).toEqual(empty.ecpay.production);
    expect(seeded.amego).toEqual(empty.amego);
  });

  it("preserves existing Sandbox values and fills only missing values", () => {
    const empty = createEmptyEInvoiceCredentials();
    const existing = {
      ...empty,
      amego: {
        ...empty.amego,
        test: { sellerTaxId: "my-test-id", appKey: "", qrAesKey: "custom-key" },
      },
    };
    const seeded = seedOfficialEInvoiceTestCredentials(existing, "amego");
    expect(seeded.amego.test).toEqual({
      sellerTaxId: "my-test-id",
      appKey: "sHeq7t8G1wiQvhAuIM27",
      qrAesKey: "custom-key",
    });
    expect(seeded.amego.production).toEqual(empty.amego.production);
  });
});
