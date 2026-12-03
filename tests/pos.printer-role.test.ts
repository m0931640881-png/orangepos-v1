import { describe, expect, it } from "vitest";
import { getPrinterRole, getPrinterRoleSettings } from "../lib/pos/printer-role";
import type { PrinterProfile } from "../lib/pos/types";

const profile = (overrides: Partial<PrinterProfile> = {}): PrinterProfile => ({
  id: "printer-1",
  name: "測試印表機",
  mode: "escpos",
  connection: "network",
  ...overrides,
});

describe("印表機用途與協定映射", () => {
  it("使用既有設定識別收據機、廚房機與標籤機", () => {
    expect(getPrinterRole(profile({ printFullOrder: true }))).toBe("receipt");
    expect(getPrinterRole(profile({ printFullOrder: false }))).toBe("kitchen");
    expect(getPrinterRole(profile({ mode: "tspl", printFullOrder: true }))).toBe(
      "label",
    );
  });

  it("選擇收據機時自動使用 ESC/POS 與完整總單設定", () => {
    expect(getPrinterRoleSettings("receipt")).toEqual({
      mode: "escpos",
      printFullOrder: true,
    });
  });

  it("選擇廚房機時自動使用 ESC/POS 並保留分類列印模式", () => {
    expect(getPrinterRoleSettings("kitchen")).toEqual({
      mode: "escpos",
      printFullOrder: false,
    });
  });

  it("選擇標籤機時只自動切換 TSPL 模式", () => {
    expect(getPrinterRoleSettings("label")).toEqual({
      mode: "tspl",
    });
  });
});
