import { normalizeBranchIdentity, type BranchIdentity } from "./branch-identity";

export const HQ_BRANCH_LIST_FORMAT = "orangepos-hq-branch-list";
export const HQ_BRANCH_LIST_VERSION = 1;
export const HQ_BRANCH_LIST_MAX_BYTES = 1_000_000;
export const HQ_BRANCH_LIST_MAX_ITEMS = 500;
const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_LENGTH = 128;
const PBKDF2_ITERATIONS = 210_000;

type WebCryptoLike = Pick<Crypto, "subtle" | "getRandomValues">;
export type HqPasswordRecord = { version: 1; algorithm: "PBKDF2-SHA-256"; iterations: number; salt: string; hash: string };

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(value: string): Uint8Array {
  if (!/^(?:[a-f0-9]{2})+$/i.test(value)) throw new Error("HQ 密碼驗證資料格式無效。");
  return new Uint8Array(value.match(/.{2}/g)!.map((pair) => Number.parseInt(pair, 16)));
}

function getCrypto(provider?: WebCryptoLike): WebCryptoLike {
  const available = provider ?? (typeof globalThis.crypto !== "undefined" ? globalThis.crypto : undefined);
  if (!available?.subtle || !available.getRandomValues) throw new Error("此瀏覽器未提供安全的 Web Crypto，無法設定 HQ 管理密碼。");
  return available;
}

function validatePassword(password: string): void {
  if (password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH) {
    throw new Error(`HQ 管理密碼需為 ${PASSWORD_MIN_LENGTH}–${PASSWORD_MAX_LENGTH} 個字元。`);
  }
}

async function derive(password: string, salt: Uint8Array, provider?: WebCryptoLike): Promise<Uint8Array> {
  const webCrypto = getCrypto(provider);
  const encoded = new TextEncoder().encode(password);
  const keyBytes = encoded.buffer.slice(encoded.byteOffset, encoded.byteOffset + encoded.byteLength) as ArrayBuffer;
  const saltBytes = salt.buffer.slice(salt.byteOffset, salt.byteOffset + salt.byteLength) as ArrayBuffer;
  const material = await webCrypto.subtle.importKey("raw", keyBytes, "PBKDF2", false, ["deriveBits"]);
  const derived = await webCrypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: saltBytes, iterations: PBKDF2_ITERATIONS }, material, 256);
  return new Uint8Array(derived);
}

export async function createHqPasswordRecord(password: string, provider?: WebCryptoLike): Promise<HqPasswordRecord> {
  validatePassword(password);
  const webCrypto = getCrypto(provider);
  const salt = webCrypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(password, salt, webCrypto);
  return { version: 1, algorithm: "PBKDF2-SHA-256", iterations: PBKDF2_ITERATIONS, salt: bytesToHex(salt), hash: bytesToHex(hash) };
}

export async function verifyHqPassword(password: string, record: HqPasswordRecord, provider?: WebCryptoLike): Promise<boolean> {
  try {
    validatePassword(password);
    if (record?.version !== 1 || record.algorithm !== "PBKDF2-SHA-256" || record.iterations !== PBKDF2_ITERATIONS) return false;
    const salt = hexToBytes(record.salt);
    const expected = hexToBytes(record.hash);
    if (salt.length !== 16 || expected.length !== 32) return false;
    const actual = await derive(password, salt, provider);
    let difference = 0;
    for (let index = 0; index < expected.length; index += 1) difference |= expected[index] ^ actual[index];
    return difference === 0;
  } catch {
    return false;
  }
}

export function serializeHqBranchList(branches: BranchIdentity[]): string {
  if (branches.length > HQ_BRANCH_LIST_MAX_ITEMS) throw new Error(`分店清單最多可匯出 ${HQ_BRANCH_LIST_MAX_ITEMS} 家。`);
  const seen = new Set<string>();
  const normalized = branches.map((branch) => {
    const identity = normalizeBranchIdentity(branch);
    if (!identity.hqKey) throw new Error(`分店 ${identity.branchId} 缺少 HQ 配對金鑰，無法匯出完整清單。`);
    if (seen.has(identity.branchId)) throw new Error(`分店 ID 重複：${identity.branchId}。`);
    seen.add(identity.branchId);
    return identity;
  });
  const output = JSON.stringify({ format: HQ_BRANCH_LIST_FORMAT, version: HQ_BRANCH_LIST_VERSION, exportedAt: new Date().toISOString(), branches: normalized }, null, 2);
  if (new TextEncoder().encode(output).byteLength > HQ_BRANCH_LIST_MAX_BYTES) throw new Error("HQ 分店清單檔案超過 1 MB。");
  return output;
}

export function parseHqBranchList(value: string): BranchIdentity[] {
  if (new TextEncoder().encode(value).byteLength > HQ_BRANCH_LIST_MAX_BYTES) throw new Error("HQ 分店清單檔案超過 1 MB。");
  let parsed: unknown;
  try { parsed = JSON.parse(value); } catch { throw new Error("HQ 分店清單不是有效 JSON。"); }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("HQ 分店清單格式無效。");
  const source = parsed as Record<string, unknown>;
  if (source.format !== HQ_BRANCH_LIST_FORMAT || source.version !== HQ_BRANCH_LIST_VERSION || !Array.isArray(source.branches)) {
    throw new Error("不支援此 HQ 分店清單版本。");
  }
  if (source.branches.length > HQ_BRANCH_LIST_MAX_ITEMS) throw new Error(`分店清單最多可匯入 ${HQ_BRANCH_LIST_MAX_ITEMS} 家。`);
  const seen = new Set<string>();
  return source.branches.map((value) => {
    const identity = normalizeBranchIdentity(value);
    if (!identity.hqKey) throw new Error(`分店 ${identity.branchId} 缺少 HQ 配對金鑰。`);
    if (seen.has(identity.branchId)) throw new Error(`分店清單內含重複 ID：${identity.branchId}。`);
    seen.add(identity.branchId);
    return identity;
  });
}
