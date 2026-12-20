import type { FirebaseSharedMenu } from "./firebase-realtime";
import { isValidSharedMenu, projectMenuOnly } from "./firebase-realtime-model";

export const PRODUCTION_POS_API = "https://orangepos.orangepos-tw.workers.dev/api";
type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

type RecordLike = Record<string, unknown>;
const isRecord = (value: unknown): value is RecordLike => typeof value === "object" && value !== null && !Array.isArray(value);

function timestamp(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Date.parse(value);
    if (!Number.isNaN(parsed) && parsed >= 0) return parsed;
  }
  return null;
}

export function getMenuSnapshotUpdatedAt(value: unknown): number | null {
  if (!isRecord(value)) return null;
  const menu = isRecord(value.menuData) ? value.menuData : isRecord(value.menu) ? value.menu : value;
  return timestamp(menu.updatedAt) ?? timestamp(menu.generatedAt) ?? timestamp(value.updatedAt) ?? timestamp(value.generatedAt);
}

export function getMenuSyncFileUpdatedAt(contents: string | null): number | null {
  if (!contents) return null;
  try { return getMenuSnapshotUpdatedAt(JSON.parse(contents)); }
  catch { return null; }
}

export type ProductionMenuRead = {
  storeId: string;
  menu: FirebaseSharedMenu | null;
  updatedAt: number | null;
};

export function parseProductionMenuResponse(value: unknown, requestedStoreId: string): ProductionMenuRead {
  if (!isRecord(value)) throw new Error("正式菜單 API 回應格式無效。");
  const store = isRecord(value.store) ? value.store : null;
  const returnedStoreId = typeof store?.storeId === "string"
    ? store.storeId
    : typeof value.storeId === "string" ? value.storeId : requestedStoreId;
  if (returnedStoreId.trim().toLowerCase() !== requestedStoreId.trim().toLowerCase()) {
    throw new Error("正式菜單 API 回傳的 storeId 與目前主機不一致；已停止套用。");
  }
  const candidate = value.menu === null ? null : value.menu ?? (isValidSharedMenu(value) ? value : null);
  if (candidate !== null && !isValidSharedMenu(candidate)) throw new Error("正式菜單資料欄位不完整，未套用。");
  const menu = candidate as FirebaseSharedMenu | null;
  const updatedAt = (menu ? timestamp(menu.updatedAt) : null) ?? timestamp(value.updatedAt);
  return { storeId: returnedStoreId, menu, updatedAt };
}

async function requireAccessToken(explicitToken?: string | null): Promise<string> {
  const token = explicitToken;
  if (!token) throw new Error("尚未取得商家雲端登入 token，正式菜單同步未執行。");
  return token;
}

async function responseError(response: Response, action: string): Promise<Error> {
  const detail = (await response.text().catch(() => "")).trim().slice(0, 300);
  return new Error(`${action}失敗（HTTP ${response.status}）${detail ? `：${detail}` : ""}`);
}

export async function getProductionMenu(
  storeId: string,
  options: { token?: string | null; fetchImpl?: FetchLike } = {},
): Promise<ProductionMenuRead> {
  if (!storeId.trim()) throw new Error("storeId 空白，無法讀取正式菜單。");
  const token = await requireAccessToken(options.token);
  const fetchImpl = options.fetchImpl ?? fetch;
  const url = `${PRODUCTION_POS_API}/menu?storeId=${encodeURIComponent(storeId)}`;
  const response = await fetchImpl(url, { method: "GET", headers: { Accept: "application/json", Authorization: `Bearer ${token}` }, cache: "no-store" });
  if (!response.ok) throw await responseError(response, "讀取正式菜單");
  let payload: unknown;
  try { payload = await response.json(); }
  catch { throw new Error("正式菜單 API 未回傳有效 JSON。"); }
  return parseProductionMenuResponse(payload, storeId);
}

export async function postProductionMenu(
  storeId: string,
  menu: FirebaseSharedMenu,
  options: { token?: string | null; fetchImpl?: FetchLike } = {},
): Promise<void> {
  if (!storeId.trim()) throw new Error("storeId 空白，無法上傳正式菜單。");
  const token = await requireAccessToken(options.token);
  const fetchImpl = options.fetchImpl ?? fetch;
  const safeMenu = projectMenuOnly({ ...menu, updatedAt: Date.now() });
  const response = await fetchImpl(`${PRODUCTION_POS_API}/menu`, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ storeId, menu: safeMenu }),
  });
  if (!response.ok) throw await responseError(response, "上傳正式菜單");
}

export type ReadyStatusResult = { orderId: string; ok: boolean; attempts: number; error?: string };

/** Best-effort cloud notification: each external order ID is posted at most twice with an identical payload. */
export async function postProductionReadyStatus(
  storeId: string,
  orderIds: readonly string[],
  readyAt: string,
  options: { token?: string | null; fetchImpl?: FetchLike } = {},
): Promise<ReadyStatusResult[]> {
  const ids = [...new Set(orderIds.map((id) => id.trim()).filter(Boolean))];
  if (!storeId.trim() || !ids.length) return [];
  const token = await requireAccessToken(options.token);
  const fetchImpl = options.fetchImpl ?? fetch;
  const results: ReadyStatusResult[] = [];
  for (const orderId of ids) {
    const payload = JSON.stringify({ storeId, orderId, status: "ready", readyAt });
    const idempotencyKey = `${storeId}:${orderId}:ready:${readyAt}`;
    let lastError = "雲端通知失敗。";
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        const response = await fetchImpl(`${PRODUCTION_POS_API}/order-status`, {
          method: "POST",
          headers: {
            Accept: "application/json",
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
            "Idempotency-Key": idempotencyKey,
          },
          body: payload,
        });
        if (response.ok) {
          lastError = "";
          results.push({ orderId, ok: true, attempts: attempt });
          break;
        }
        lastError = (await responseError(response, "通知雲端可取餐")).message;
      } catch (error) {
        lastError = error instanceof Error ? error.message : "網路連線失敗。";
      }
      if (attempt === 2) results.push({ orderId, ok: false, attempts: attempt, error: lastError });
    }
  }
  return results;
}
