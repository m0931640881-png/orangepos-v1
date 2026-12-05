import { Buffer } from "buffer";
import { GBK_CODEPOINT_PAIRS_BASE64 } from "./gbk-codec-data";

const pairBytes = Buffer.from(GBK_CODEPOINT_PAIRS_BASE64, "base64");
const gbkByCodepoint = new Uint16Array(0x10000);
const codepointByGbk = new Map<number, number>();

for (let index = 0; index + 3 < pairBytes.length; index += 4) {
  const codepoint = (pairBytes[index]! << 8) | pairBytes[index + 1]!;
  const encoded = (pairBytes[index + 2]! << 8) | pairBytes[index + 3]!;
  gbkByCodepoint[codepoint] = encoded;
  if (!codepointByGbk.has(encoded)) codepointByGbk.set(encoded, codepoint);
}

/** Encode Unicode text with GBK bytes; ASCII ESC/POS controls remain unchanged. */
export function encodeGBK(text: string): Uint8Array {
  const bytes: number[] = [];
  for (const character of text) {
    const codepoint = character.codePointAt(0) ?? 0;
    if (codepoint < 0x80) {
      bytes.push(codepoint);
      continue;
    }
    // Python and Android's GBK charset both encode the Euro sign as 0x80.
    if (codepoint === 0x20ac) {
      bytes.push(0x80);
      continue;
    }
    const encoded = codepoint <= 0xffff ? gbkByCodepoint[codepoint] : undefined;
    if (!encoded) {
      throw new Error(
        `GBK 無法表示字元「${character}」（U+${codepoint.toString(16).toUpperCase()}）。請移除 Emoji 或不支援字元。`,
      );
    }
    bytes.push((encoded >> 8) & 0xff, encoded & 0xff);
  }
  return Uint8Array.from(bytes);
}

/** Decode GBK text segments so the sandbox can display the same bytes. */
export function decodeGBK(bytes: Uint8Array): string {
  let result = "";
  for (let index = 0; index < bytes.length; index += 1) {
    const first = bytes[index]!;
    if (first < 0x80) {
      result += String.fromCharCode(first);
      continue;
    }
    if (first === 0x80) {
      result += "€";
      continue;
    }
    const second = bytes[index + 1];
    if (second === undefined) {
      result += "�";
      continue;
    }
    const codepoint = codepointByGbk.get((first << 8) | second);
    result += codepoint === undefined ? "�" : String.fromCodePoint(codepoint);
    index += 1;
  }
  return result;
}
