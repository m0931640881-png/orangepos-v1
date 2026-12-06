# 橘點 POS — Cloudflare Workers + D1 部署

本包包含 Expo Web 靜態匯出、Cloudflare Worker API、D1 schema 與 Wrangler 設定。`wrangler.toml` 已設定 `pos-db` D1 UUID；需使用具有 D1 Edit 與 Workers Scripts Edit 權限的 Cloudflare Token 初始化 schema 並部署 Worker。

## 需求

- Node.js 與 pnpm；本 ZIP 內 `web-dist/` 是本輪已建好的靜態網站。
- Cloudflare 帳戶已建立 D1 資料庫 `pos-db`。
- Wrangler 登入：`pnpm dlx wrangler@latest login`，或透過 `CLOUDFLARE_API_TOKEN` 環境變數進行非互動部署。
- `wrangler.toml` 已綁定資料庫名稱 `pos-db` 及其 UUID；勿將 API Token 或 Worker secrets 寫入版本庫。

## 初始化 D1

在解壓縮後的專案根目錄執行一次：

```bash
pnpm dlx wrangler@latest d1 execute pos-db --remote --file=./schema.sql
```

## 設定 Worker 機密並部署

```bash
openssl rand -base64 48 | pnpm dlx wrangler@latest secret put SESSION_SECRET
# 管理端 API 選用；若要呼叫 /api/admin/*，設定至少 32 字元的獨立密鑰：
openssl rand -base64 48 | pnpm dlx wrangler@latest secret put ADMIN_TOKEN
pnpm dlx wrangler@latest deploy
```

需將 Wrangler 印出的 `workers.dev` 網址與 `lib/pos/cloudflare-api.ts` 內公開 Worker 網址保持一致；若改用自有網域，請同步更新該常數並重建網站／APK。`SESSION_SECRET` 缺失或短於 32 字元時，登入與註冊 API 會拒絕服務。

## API 概要

- `POST /api/auth/register`：建立商家與第一台裝置；商家密碼以 PBKDF2 雜湊儲存。
- `POST /api/auth/login`：純驗證帳密並簽發有期限 Bearer token；不新增或覆寫商家。
- `GET /api/store`、`PATCH /api/store`、`POST /api/store/presence`：商家設定、營業狀態與在線裝置。
- `GET /api/menu?storeId=...`、`PUT /api/menu`：顧客只可讀取已開放商家的菜單，POS 以商家 token 讀寫自身菜單。
- `GET /api/orders`：登入商家只讀取自己的待接收訂單；POS 僅在總部開通掃碼權限、商家打開「開放掃碼點餐」且營業中時每 8 秒輪詢。`POST /api/orders` 是顧客公開送單，伺服器以 D1 最新菜單驗商品／客製並計算金額；POS 將新單保存至本機並觸發廚房單後以 `DELETE /api/orders/{id}` 刪除 D1 暫存。查詢時亦會清除舊的非待接收狀態，帳務與報表不在 D1 留存。
- `/api/admin/stores` 與 `/api/admin/stores/{storeId}` 由 `X-Admin-Token: <ADMIN_TOKEN>` 保護，可用於管理商家開通掃碼權限、啟用狀態及刪除。管理密鑰只能放在受信任的管理工具，不得嵌入公開網站／APK。

## 資料與安全注意事項

此版本不會自動複製既有 Firebase RTDB 帳號或菜單資料。新 Worker 的 D1 為獨立資料庫；在切換線上服務前需透過既有資料匯出／受控遷移方式轉移商家與菜單，且不得將 Firebase 明文密碼直接匯入 `password_hash`。顧客訂單是公開送單端點，請搭配 Cloudflare WAF／Rate Limiting 防範濫用；Worker 仍會限制 payload、菜單範圍、商品、客製選項與數量。管理 token 必須保密。此 ZIP 不代表資料庫 binding 或服務已在 Cloudflare 成功部署。

Android APK 是獨立原生交付物，依 Expo 專案流程需在 Dashboard 實際執行 Android APK build；Web ZIP 不能取代 APK。
