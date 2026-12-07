import { afterEach, describe, expect, it, vi } from "vitest";
import { isExternalRoute as isNativeExternalRoute, isPublicLicenseRoute as isNativePublicRoute } from "../lib/pos/browser-route";
import { isExternalRoute as isWebExternalRoute, isPublicLicenseRoute as isWebPublicRoute } from "../lib/pos/browser-route.web";

afterEach(() => vi.unstubAllGlobals());

describe("平台隔離的瀏覽器路由判斷", () => {
  it("native fallback 不依賴 window/location", () => {
    vi.stubGlobal("window", undefined);
    expect(isNativeExternalRoute()).toBe(false);
    expect(isNativePublicRoute()).toBe(false);
  });

  it("Web helper 在 window.location 不存在時安全回傳 false", () => {
    vi.stubGlobal("window", {});
    expect(isWebExternalRoute()).toBe(false);
    expect(isWebPublicRoute()).toBe(false);
  });

  it("Web helper 保留顧客點餐連結和公開授權路由判斷", () => {
    vi.stubGlobal("window", { location: { search: "?host=op-a-001", pathname: "/" } });
    expect(isWebExternalRoute()).toBe(true);
    expect(isWebPublicRoute()).toBe(true);

    vi.stubGlobal("window", { location: { search: "", pathname: "/customer-order/42" } });
    expect(isWebExternalRoute()).toBe(true);
    expect(isWebPublicRoute()).toBe(true);
  });
});
