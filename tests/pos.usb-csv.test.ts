import { describe, expect, it } from "vitest";
import { encodeCsv } from "../lib/pos/usb-csv";

describe("encodeCsv", () => {
  it("always starts with a UTF-8 BOM", () => {
    expect(encodeCsv([["name", "price"]])).toBe("\uFEFFname,price");
    expect(encodeCsv([])).toBe("\uFEFF");
  });

  it("quotes comma, quote, and newline-containing fields per RFC 4180", () => {
    expect(
      encodeCsv([["plain", "with,comma", 'with "quote"', "line1\nline2", "line1\r\nline2"]]),
    ).toBe('\uFEFFplain,"with,comma","with ""quote""","line1\nline2","line1\r\nline2"');
  });

  it("preserves numeric text, including negative numbers, and writes nullish cells empty", () => {
    expect(encodeCsv([[12, -3.5, 0, true, false, null, undefined, "=1+1"]])).toBe(
      "\uFEFF12,-3.5,0,true,false,,,=1+1",
    );
  });

  it("represents empty rows as empty records separated by CRLF without a trailing separator", () => {
    expect(encodeCsv([[]])).toBe("\uFEFF");
    expect(encodeCsv([[], []])).toBe("\uFEFF\r\n");
    expect(encodeCsv([["first"], [], ["last"]])).toBe("\uFEFFfirst\r\n\r\nlast");
  });
});
