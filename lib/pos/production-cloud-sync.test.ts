import { describe, expect, it, vi } from "vitest";
import {
  getMenuSnapshotUpdatedAt,
  getMenuSyncFileUpdatedAt,
  getProductionMenu,
  parseProductionMenuResponse,
  postProductionMenu,
  postProductionReadyStatus,
  PRODUCTION_POS_API,
} from "./production-cloud-sync";
import type { FirebaseSharedMenu } from "./firebase-realtime";

const menu: FirebaseSharedMenu = {
  categories: [{ id: "cat-1", name: "主餐", color: "#F15A24", sort: 0 }],
  products: [{ id: "p-1", name: "便當", subtitle: "", price: 100, categoryId: "cat-1", groupIds: [], active: true }],
  groups: [],
  updatedAt: 1_800_000_000_000,
};

const response = (body: unknown, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
  text: async () => JSON.stringify(body),
}) as Response;

describe("production cloud menu sync", () => {
  it("reads the store-specific menu endpoint with the saved access token", async () => {
    const fetchImpl = vi.fn(async () => response({ store: { storeId: "shop-1" }, menu }));
    const result = await getProductionMenu("shop-1", { token: "access-token", fetchImpl });
    expect(result).toEqual({ storeId: "shop-1", menu, updatedAt: menu.updatedAt });
    expect(fetchImpl).toHaveBeenCalledWith(`${PRODUCTION_POS_API}/menu?storeId=shop-1`, expect.objectContaining({
      method: "GET",
      headers: { Accept: "application/json", Authorization: "Bearer access-token" },
    }));
  });

  it("rejects a response whose storeId does not match the host", () => {
    expect(() => parseProductionMenuResponse({ store: { storeId: "other" }, menu }, "shop-1"))
      .toThrow(/storeId/);
  });

  it("parses numeric/ISO timestamps from menu and shared-folder snapshots", () => {
    expect(getMenuSnapshotUpdatedAt({ menu: { updatedAt: 1_800_000_000_000 } })).toBe(1_800_000_000_000);
    expect(getMenuSyncFileUpdatedAt(JSON.stringify({ generatedAt: "2026-12-20T10:00:00.000Z" })))
      .toBe(Date.parse("2026-12-20T10:00:00.000Z"));
    expect(getMenuSyncFileUpdatedAt("broken-json")).toBeNull();
  });

  it("POSTs only the shared menu payload to the specified endpoint", async () => {
    const fetchImpl = vi.fn(async (..._args: [RequestInfo | URL, RequestInit?]) => response({ ok: true }));
    await postProductionMenu("shop-1", menu, { token: "access-token", fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe(`${PRODUCTION_POS_API}/menu`);
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toMatchObject({ storeId: "shop-1", menu: { categories: menu.categories, products: menu.products, groups: [] } });
  });

  it("retries a failed ready status exactly once with the same idempotent payload", async () => {
    const fetchImpl = vi.fn(async (..._args: [RequestInfo | URL, RequestInit?]) => response({ ok: true }))
      .mockResolvedValueOnce(response({ error: "temporary" }, 503))
      .mockResolvedValueOnce(response({ ok: true }));
    const results = await postProductionReadyStatus("shop-1", ["remote-1", "remote-1"], "2026-12-20T10:00:00.000Z", {
      token: "access-token",
      fetchImpl,
    });
    expect(results).toEqual([{ orderId: "remote-1", ok: true, attempts: 2 }]);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(fetchImpl.mock.calls[0]?.[1]?.body).toBe(fetchImpl.mock.calls[1]?.[1]?.body);
    expect(JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body))).toEqual({
      storeId: "shop-1", orderId: "remote-1", status: "ready", readyAt: "2026-12-20T10:00:00.000Z",
    });
  });
});
