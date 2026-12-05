import { webcrypto } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createBranchBindingCode } from "../lib/pos/branch-identity";
import { createHqPasswordRecord, HQ_BRANCH_LIST_MAX_BYTES, HQ_BRANCH_LIST_MAX_ITEMS, parseHqBranchList, serializeHqBranchList, verifyHqPassword } from "../lib/pos/hq-local-security";

const cryptoProvider = webcrypto as unknown as Crypto;
const HQ_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef";
const branch = (id = "op-a-001") => createBranchBindingCode({ branchId: id, displayName: `橘點 ${id}`, hqKey: HQ_KEY });

describe("HQ 本機密碼與分店清單", () => {
  it("使用 PBKDF2 salt/hash 建立密碼紀錄並驗證正確與錯誤密碼", async () => {
    const record = await createHqPasswordRecord("secure-pass-123", cryptoProvider);
    expect(record).toMatchObject({ version: 1, algorithm: "PBKDF2-SHA-256", iterations: 210_000 });
    expect(record.salt).not.toContain("secure-pass-123");
    expect(await verifyHqPassword("secure-pass-123", record, cryptoProvider)).toBe(true);
    expect(await verifyHqPassword("not-the-password", record, cryptoProvider)).toBe(false);
  });

  it("拒絕短密碼、格式錯誤紀錄及錯誤演算法", async () => {
    await expect(createHqPasswordRecord("short", cryptoProvider)).rejects.toThrow("8–128");
    expect(await verifyHqPassword("secure-pass-123", { version: 1, algorithm: "bad", iterations: 1, salt: "xx", hash: "yy" } as never, cryptoProvider)).toBe(false);
    expect(await verifyHqPassword("secure-pass-123", { version: 1, algorithm: "PBKDF2-SHA-256", iterations: 210_000, salt: "zz", hash: "00" } as never, cryptoProvider)).toBe(false);
  });

  it("分店清單匯出匯入 round-trip 並保留 HQ key", () => {
    const input = [branch("op-a-001"), branch("op-b-003")];
    const json = serializeHqBranchList(input);
    expect(parseHqBranchList(json)).toEqual(input.map(({ branchId, displayName, hqKey }) => ({ branchId, displayName, hqKey })));
    expect(parseHqBranchList(json)[0].hqKey).toBe(HQ_KEY);
  });

  it("拒絕缺配對金鑰、重複 ID、超項目數與超大小清單", () => {
    const { hqKey: _missingKey, ...withoutKey } = branch();
    expect(() => serializeHqBranchList([withoutKey])).toThrow("缺少 HQ 配對金鑰");
    expect(() => parseHqBranchList(JSON.stringify({ format: "orangepos-hq-branch-list", version: 1, branches: [branch(), branch()] }))).toThrow("重複 ID");
    const tooMany = Array.from({ length: HQ_BRANCH_LIST_MAX_ITEMS + 1 }, (_, index) => branch(`op-a-${String(index).padStart(4, "0")}`));
    expect(() => serializeHqBranchList(tooMany)).toThrow("最多可匯出");
    expect(() => parseHqBranchList(" ".repeat(HQ_BRANCH_LIST_MAX_BYTES + 1))).toThrow("超過 1 MB");
  });
});
