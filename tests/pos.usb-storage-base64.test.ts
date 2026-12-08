import { describe, expect, it } from "vitest";
import { encodeBase64Bytes } from "../lib/pos/base64";

describe("encodeBase64Bytes", () => {
  it("encodes empty, padded, and full three-byte groups", () => {
    expect(encodeBase64Bytes(new Uint8Array([]))).toBe("");
    expect(encodeBase64Bytes(new Uint8Array([0x4d]))).toBe("TQ==");
    expect(encodeBase64Bytes(new Uint8Array([0x4d, 0x61]))).toBe("TWE=");
    expect(encodeBase64Bytes(new Uint8Array([0x4d, 0x61, 0x6e]))).toBe("TWFu");
  });

  it("encodes arbitrary binary bytes without UTF-8 reinterpretation", () => {
    expect(encodeBase64Bytes(new Uint8Array([0x00, 0xff, 0x80, 0x01]))).toBe("AP+AAQ==");
  });
});
