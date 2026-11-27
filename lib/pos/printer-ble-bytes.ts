const DEFAULT_BLE_PAYLOAD_BYTES = 20;

/** Split a raw printer stream into default-MTU-safe chunks without changing byte order or content. */
export function splitBlePrinterBytes(bytes: Uint8Array, maxBytes = DEFAULT_BLE_PAYLOAD_BYTES): Uint8Array[] {
  if (!Number.isInteger(maxBytes) || maxBytes < 1 || maxBytes > 512) {
    throw new RangeError("BLE chunk size must be an integer from 1 to 512 bytes.");
  }
  const chunks: Uint8Array[] = [];
  for (let offset = 0; offset < bytes.byteLength; offset += maxBytes) {
    chunks.push(bytes.slice(offset, Math.min(offset + maxBytes, bytes.byteLength)));
  }
  return chunks;
}
