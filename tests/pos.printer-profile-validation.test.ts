import { describe, expect, it } from "vitest";
import { getPrinterProfileValidationError } from "../lib/pos/printer-profile-validation";
import type { PrinterProfile } from "../lib/pos/types";

const profile = (overrides: Partial<PrinterProfile> = {}): PrinterProfile => ({
  id: "printer-1",
  name: "櫃檯機",
  mode: "escpos",
  connection: "network",
  host: "192.168.1.10",
  printFullOrder: true,
  ...overrides,
});

describe("printer profile required fields", () => {
  it("reports each missing connection field with the requested prompt", () => {
    expect(getPrinterProfileValidationError(profile({ name: " " }))).toBe("請輸入「打印機名稱」");
    expect(getPrinterProfileValidationError(profile({ connection: "bluetooth-spp", host: undefined, printFullOrder: true }))).toBe("請先掃描並選擇「藍牙印表機裝置」");
    expect(getPrinterProfileValidationError(profile({ connection: "usb", host: undefined, printFullOrder: true }))).toBe("請先掃描並授權「USB 印表機裝置」");
    expect(getPrinterProfileValidationError(profile({ host: "  " }))).toBe("請輸入「印表機 IP 位址」");
  });

  it("requires at least one configured print purpose, but accepts receipt, kitchen, label, or selected ticket roles", () => {
    expect(getPrinterProfileValidationError(profile({ printFullOrder: false }))).toBe("請至少勾選一項「列印單據用途」");
    expect(getPrinterProfileValidationError(profile({ printFullOrder: false, categoryIds: ["food"] }))).toBeUndefined();
    expect(getPrinterProfileValidationError(profile({ printFullOrder: false, mode: "tspl" }))).toBeUndefined();
    expect(getPrinterProfileValidationError(profile({ printFullOrder: false, id: "pickup" }), "pickup")).toBeUndefined();
  });

  it("valid delegated profiles may omit their own transport fields but still require name and print purpose", () => {
    const delegatedNetwork = profile({
      host: "",
      port: undefined,
      printFullOrder: true,
    });
    expect(getPrinterProfileValidationError(delegatedNetwork, undefined, true)).toBeUndefined();
    expect(
      getPrinterProfileValidationError(
        profile({ name: " ", host: "", printFullOrder: true }),
        undefined,
        true,
      ),
    ).toBe("請輸入「打印機名稱」");
    expect(
      getPrinterProfileValidationError(
        profile({ host: "", printFullOrder: false, categoryIds: [] }),
        undefined,
        true,
      ),
    ).toBe("請至少勾選一項「列印單據用途」");
  });
});
