import { describe, expect, it } from "vitest";
import { applyCashKeypadInput } from "../lib/pos/payment-input";

describe("cash payment keypad input", () => {
  it("replaces the automatically filled amount with the first digit", () => {
    expect(applyCashKeypadInput("125", false, "3")).toEqual({ value: "3", manual: true });
  });

  it("appends subsequent digits, including rapid calls before React rerenders", () => {
    const first = applyCashKeypadInput("", false, "4");
    const second = applyCashKeypadInput(first.value, first.manual, "2");
    expect(second).toEqual({ value: "42", manual: true });
  });

  it("replaces a cash shortcut amount on the first digit, then appends normally", () => {
    const first = applyCashKeypadInput("1000", true, "5", true);
    const second = applyCashKeypadInput(first.value, first.manual, "6");
    expect(first).toEqual({ value: "5", manual: true });
    expect(second).toEqual({ value: "56", manual: true });
  });

  it("clears and backspaces manual input without restoring the auto-fill", () => {
    expect(applyCashKeypadInput("42", true, "⌫")).toEqual({ value: "4", manual: true });
    expect(applyCashKeypadInput("4", true, "清除")).toEqual({ value: "", manual: true });
  });
});
