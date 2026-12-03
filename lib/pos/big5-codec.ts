import { Buffer } from "buffer";
import { BIG5_CODEPOINT_PAIRS_BASE64 } from "./big5-codec-data";

const pairBytes = Buffer.from(BIG5_CODEPOINT_PAIRS_BASE64, "base64");
const big5ByCodepoint = new Uint16Array(0x10000);
const codepointByBig5 = new Map<number, number>();

for (let index = 0; index + 3 < pairBytes.length; index += 4) {
  const codepoint = (pairBytes[index]! << 8) | pairBytes[index + 1]!;
  const encoded = (pairBytes[index + 2]! << 8) | pairBytes[index + 3]!;
  big5ByCodepoint[codepoint] = encoded;
  if (!codepointByBig5.has(encoded)) codepointByBig5.set(encoded, codepoint);
}

/** Encode text using the standard Big5 mapping; ESC/POS control bytes remain ASCII. */
export function encodeBig5(text: string): Uint8Array {
  const bytes: number[] = [];
  for (const character of text) {
    const codepoint = character.codePointAt(0) ?? 0;
    if (codepoint < 0x80) {
      bytes.push(codepoint);
      continue;
    }
    const encoded = codepoint <= 0xffff ? big5ByCodepoint[codepoint] : undefined;
    if (!encoded) {
      throw new Error(
        `Big5 無法表示字元「${character}」（U+${codepoint.toString(16).toUpperCase()}）。請移除 Emoji 或改用印表機支援的字元。`,
      );
    }
    bytes.push((encoded >> 8) & 0xff, encoded & 0xff);
  }
  return Uint8Array.from(bytes);
}

/** Decode Big5 text segments for visualizing the exact bytes that will be sent. */
export function decodeBig5(bytes: Uint8Array): string {
  let result = "";
  for (let index = 0; index < bytes.length; index += 1) {
    const first = bytes[index]!;
    if (first < 0x80) {
      result += String.fromCharCode(first);
      continue;
    }
    const second = bytes[index + 1];
    if (second === undefined) {
      result += "�";
      continue;
    }
    const codepoint = codepointByBig5.get((first << 8) | second);
    result += codepoint === undefined ? "�" : String.fromCodePoint(codepoint);
    index += 1;
  }
  return result;
}

export function bytesToBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}
