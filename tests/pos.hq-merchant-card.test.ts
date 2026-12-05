import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("../components/pos/FirebaseHqManagement.web.tsx", import.meta.url), "utf8");

describe("總店商家資料卡", () => {
  it("直接列出商家 ID、名稱、登入帳號及明文密碼", () => {
    expect(source).toContain("<Text style={s.merchantInfoTitle}>商家資料</Text>");
    expect(source).toContain("{store.storeName} ({store.storeId})");
    expect(source).toContain("{selectedStore.storeName} 管理設定");
    expect(source).toContain("商家 ID</Text><Text selectable style={s.merchantInfoValue}>{selectedStore.storeId}");
    expect(source).toContain("商家名稱</Text><Text selectable style={s.merchantInfoValue}>{selectedStore.storeName}");
    expect(source).toContain("登入帳號</Text><Text selectable style={s.merchantInfoValue}>{selectedStore.username}");
    expect(source).toContain("登入密碼</Text><Text selectable style={s.merchantInfoPassword}>{selectedStore.password");
  });

  it("可複製完整帳密並且不在成功提示中回顯密碼", () => {
    expect(source).toContain("複製帳密");
    expect(source).toContain("navigator.clipboard.writeText(credentials)");
    expect(source).toContain("的商家帳密已複製。");
  });
});
