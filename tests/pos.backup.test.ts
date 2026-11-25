import { describe, expect, it } from "vitest";
import { parsePosBackup, serializePosBackup } from "../lib/pos/backup";
import { seedState } from "../lib/pos/seed";

function createBackup() {
  return JSON.parse(serializePosBackup(structuredClone(seedState), {})) as Record<string, any>;
}

describe("POS local JSON backup", () => {
  it("round-trips complete local POS state", () => {
    const state = structuredClone(seedState);
    const parsed = parsePosBackup(serializePosBackup(state, {}));
    expect(parsed.state).toEqual(state);
    expect(parsed.format).toBe("orangepos-local-backup");
    expect(parsed.version).toBe(1);
  });

  it("round-trips embedded product images", () => {
    const state = structuredClone(seedState);
    state.products[0].imageUri = "file:///local/photo.png";
    const image = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/SswAAAAASUVORK5CYII=";
    const parsed = parsePosBackup(serializePosBackup(state, { "file:///local/photo.png": image }));
    expect(parsed.state.products[0].imageUri).toBe("file:///local/photo.png");
    expect(parsed.images["file:///local/photo.png"]).toBe(image);
  });

  it("rejects malformed JSON", () => {
    expect(() => parsePosBackup("{" )).toThrow("檔案不是有效的 JSON");
  });

  it("rejects unsupported backup versions", () => {
    const backup = createBackup();
    backup.version = 99;
    expect(() => parsePosBackup(JSON.stringify(backup))).toThrow("備份版本不支援");
  });

  it("rejects invalid POS fields", () => {
    const backup = createBackup();
    backup.state.products[0].price = -10;
    expect(() => parsePosBackup(JSON.stringify(backup))).toThrow("備份欄位或圖片資料不完整");
  });

  it("rejects products whose image payload is missing", () => {
    const backup = createBackup();
    backup.state.products[0].imageUri = "file:///missing.png";
    expect(() => parsePosBackup(JSON.stringify(backup))).toThrow("備份欄位或圖片資料不完整");
  });

  it("rejects image data that has a PNG label but no PNG signature", () => {
    const backup = createBackup();
    backup.state.products[0].imageUri = "file:///fake.png";
    backup.images["file:///fake.png"] = "data:image/png;base64,aGVsbG8=";
    expect(() => parsePosBackup(JSON.stringify(backup))).toThrow("備份欄位或圖片資料不完整");
  });

  it("rejects products with missing modifier group references", () => {
    const backup = createBackup();
    backup.state.products[0].groupIds.push("missing-group");
    expect(() => parsePosBackup(JSON.stringify(backup))).toThrow("備份欄位或圖片資料不完整");
  });

  it("rejects invalid embedded image data", () => {
    const backup = createBackup();
    backup.state.products[0].imageUri = "file:///photo.png";
    backup.images["file:///photo.png"] = "data:text/plain;base64,Zm9v";
    expect(() => parsePosBackup(JSON.stringify(backup))).toThrow("備份欄位或圖片資料不完整");
  });
});
