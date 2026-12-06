import { cloudflareApi } from "@/lib/pos/cloudflare-api";
import { isValidSharedMenu, projectMenuOnly, type FirebaseSharedMenu } from "@/lib/pos/firebase-realtime-model";

export type OnlineOrderStatus = "pending" | "accepted" | "preparing" | "ready" | "paid" | "rejected" | "cancelled";
export type FirebaseOnlineOrder = {
  id: string; clientRequestId: string; storeId: string; createdAt: number; status: OnlineOrderStatus;
  mode: "內用" | "外帶"; tableName?: string; note: string;
  lines: Array<{ productId: string; quantity: number; choices: Array<{ groupId: string; optionId: string; quantity: number }> }>;
  totalAmount: number; posOrderId?: string; orderNumber?: string; updatedAt?: number;
};
const storeKey = (id: string) => id.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 80);
const validId = (id: string) => /^[A-Za-z0-9_-]{8,120}$/.test(id);
type StoreSummary = { storeId: string; storeName: string; isActive: boolean; isOpen: boolean; enableScan: boolean; customerOrderingEnabled: boolean };

export async function readCustomerStore(storeId: string): Promise<{store: StoreSummary | null; menu: FirebaseSharedMenu | null}> {
  const id = storeKey(storeId);
  if (!id) throw new Error("點餐連結缺少有效的商家 ID。");
  const result = await cloudflareApi<{store: StoreSummary; menu: FirebaseSharedMenu | null}>(`/menu?storeId=${encodeURIComponent(id)}`, { auth: false });
  return { store: result.store ?? null, menu: isValidSharedMenu(result.menu) ? projectMenuOnly(result.menu) : null };
}

export async function submitFirebaseCustomerOrder(storeId: string, input: Omit<FirebaseOnlineOrder, "id" | "storeId" | "createdAt" | "status" | "totalAmount" | "updatedAt">): Promise<FirebaseOnlineOrder> {
  const id = storeKey(storeId);
  if (!id) throw new Error("商家 ID 無效。");
  if (!validId(input.clientRequestId)) throw new Error("訂單識別碼無效，請重新整理頁面後再試。");
  if (!Array.isArray(input.lines) || input.lines.length < 1 || input.lines.length > 50 || input.note.length > 300) throw new Error("訂單內容超出允許範圍。");
  const result = await cloudflareApi<{order: FirebaseOnlineOrder}>("/orders", { method: "POST", auth: false, body: JSON.stringify({ storeId: id, ...input }) });
  return result.order;
}

export function listenFirebaseOnlineOrders(storeId: string, callback: (orders: FirebaseOnlineOrder[]) => void, onError: (error: Error) => void): () => void {
  const id = storeKey(storeId);
  let disposed = false;
  let reported = false;
  const poll = async () => {
    try {
      const result = await cloudflareApi<{orders: FirebaseOnlineOrder[]}>("/orders?since=0");
      if (disposed) return;
      const orders = result.orders.filter((order) => order.storeId === id && validId(order.id)).sort((a,b) => b.createdAt-a.createdAt);
      callback(orders);
      reported = false;
    } catch (cause) {
      if (disposed) return;
      if (!reported) { reported = true; onError(cause instanceof Error ? cause : new Error("D1 線上訂單讀取失敗。")); }
    }
  };
  void poll();
  const timer = setInterval(() => { void poll(); }, 8000);
  return () => { disposed = true; clearInterval(timer); };
}

export async function acknowledgeFirebaseOnlineOrder(storeId: string, orderId: string): Promise<void> {
  if (!storeKey(storeId) || !validId(orderId)) throw new Error("線上訂單識別碼無效。");
  await cloudflareApi(`/orders/${encodeURIComponent(orderId)}`, { method: "DELETE" });
}

export async function setFirebaseCustomerOrdering(storeId: string, enabled: boolean): Promise<void> {
  const id = storeKey(storeId);
  if (!id) throw new Error("商家 ID 無效。");
  const current = await cloudflareApi<{store: StoreSummary}>("/store");
  if (storeKey(current.store.storeId) !== id) throw new Error("無權修改其他商家的線上點餐設定。");
  await cloudflareApi("/store", { method: "PATCH", body: JSON.stringify({ customerOrderingEnabled: enabled }) });
}
