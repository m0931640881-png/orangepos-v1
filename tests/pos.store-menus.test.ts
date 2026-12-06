import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const hqSource = readFileSync(new URL("../components/pos/FirebaseHqManagement.web.tsx", import.meta.url), "utf8");
const nativeGateSource = readFileSync(new URL("../components/pos/FirebaseStoreGate.shared.tsx", import.meta.url), "utf8");
const webGateSource = nativeGateSource;
const webIdentityGateSource = readFileSync(new URL("../components/pos/BranchIdentityGate.web.tsx", import.meta.url), "utf8");
const firebaseSource = readFileSync(new URL("../lib/pos/firebase-realtime.web.ts", import.meta.url), "utf8");
const workbookSource = readFileSync(new URL("../lib/pos/shared-menu-spreadsheet.ts", import.meta.url), "utf8");
const seedSource = readFileSync(new URL("../lib/pos/seed.ts", import.meta.url), "utf8");
const posSource = readFileSync(new URL("../app/(tabs)/index.tsx", import.meta.url), "utf8");

describe("分店獨立 Excel 菜單同步", () => {
  it("HQ 在每張分店卡片提供匯入、匯出與範本下載，不再顯示全域共用菜單區塊", () => {
    expect(hqSource).toContain("匯入菜單 (.xlsx)");
    expect(hqSource).toContain("匯出菜單 (.xlsx)");
    expect(hqSource).toContain("下載範本");
    expect(hqSource).not.toContain("共用菜單同步");
    expect(hqSource).toContain("writeStoreMenu(store.storeId, parsed)");
    expect(hqSource).toContain("fileWithUri.arrayBuffer()");
    expect(hqSource).toContain("fetch(fileWithUri.uri)");
    expect(hqSource).toContain("正在匯入菜單，請稍候...");
    expect(hqSource).toContain("匯入成功！共匯入 ${saved.categories.length} 個分類、${saved.products.length} 項商品");
    expect(hqSource).toContain("document.body.appendChild(picker)");
    expect(hqSource).toContain("URL.createObjectURL(new Blob(");
    expect(hqSource).toContain("buildSharedMenuTemplate()");
  });

  it("讀寫與監聽都限定在 store_menus/{storeId}，匯入直接覆蓋該分店節點", () => {
    expect(firebaseSource).toContain("store_menus/${key(storeId)}");
    expect(firebaseSource).toContain("listenStoreMenu(storeId");
    expect(firebaseSource).toContain("await set(target, next)");
    expect(nativeGateSource).toContain("listenStoreMenu(id");
    expect(webGateSource).toContain("listenStoreMenu(id");
    expect(nativeGateSource).not.toContain("listenSharedMenu");
    expect(webGateSource).not.toContain("listenSharedMenu");
  });

  it("Excel builder/parser 欄位名稱與相容解析規則維持原樣", () => {
    expect(workbookSource).toContain('["分類", "品項名稱", "售價", "客製群組"]');
    expect(workbookSource).toContain('["客製群組", "選項名稱", "加價", "必選", "多選", "適用商品"]');
    expect(workbookSource).toContain('value === "品項名稱" || value === "商品"');
    expect(workbookSource).toContain('value === "售價" || value === "金額" || value === "價格"');
  });

  it("登入畫面使用商家用語", () => {
    for (const source of [nativeGateSource, webGateSource]) {
      expect(source).toContain("商家系統登入");
      expect(source).toContain("商家帳號");
      expect(source).toContain("商家密碼");
      expect(source).toContain("登入商家 POS");
      expect(source).toContain("版本：v4.8");
      expect(source).toContain("商家註冊");
      expect(source).toContain('<Modal visible={registrationOpen} transparent animationType="fade"');
      expect(source).toContain(">建立商家帳號</Text>");
      expect(source).not.toContain("萬用密碼");
    }
  });

  it("商家 session 直接接通 POS，空雲端菜單顯示明確提示", () => {
    expect(webIdentityGateSource).toContain("useFirebaseStoreSession");
    expect(webIdentityGateSource).toContain("if(isExternalMode()||firebaseSession)return <>{children}</>");
    expect(webIdentityGateSource).toContain("setActiveLocalBranchId(firebaseSession.store.storeId)");
    expect(webIdentityGateSource).toContain("正在載入商家 POS 系統...");
    expect(nativeGateSource).toContain("cloudOnline");
    expect(nativeGateSource).toContain("if (!next) { setMenu(null); return; }");
    expect(nativeGateSource).toContain("版本：v4.8");
  });

  it("does not show the no-menu message when local products are present", () => {
    expect(posSource).toContain("(data?.products.length ?? 0) === 0");
    expect(posSource).toContain('cloudMenuMissing?"目前尚無菜單資料，請至總管後台匯入 Excel 菜單"');
  });

  it("首次本機 POS 以 10 個預設品項、分類與客製群組啟動", () => {
    expect((seedSource.match(/id: "p\d+", name:/g) ?? [])).toHaveLength(10);
    expect(seedSource).toContain('name: "鍋物"');
    expect(seedSource).toContain('name: "甜度"');
    expect(seedSource).toContain('name: "加料（可複選）"');
  });
});
