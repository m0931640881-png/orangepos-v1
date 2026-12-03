import { describe, expect, it } from "vitest";
import { getPrinterHealthPresentation } from "../lib/pos/printer-health-status";

describe("出單機健康狀態燈號", () => {
  it("網路連線成功時顯示綠燈正常及 TCP 耗時", () => {
    expect(
      getPrinterHealthPresentation("network", { success: true, elapsedMs: 37 }),
    ).toEqual({
      tone: "healthy",
      label: "正常",
      detail: "TCP 37ms",
      accessibilityLabel: "TCP 連線正常，耗時 37 毫秒",
    });
  });

  it("網路連線失敗時顯示紅燈斷線及錯誤原因", () => {
    expect(
      getPrinterHealthPresentation("network", {
        success: false,
        elapsedMs: 0,
        error: "逾時",
      }),
    ).toEqual({
      tone: "disconnected",
      label: "斷線",
      detail: "逾時",
      accessibilityLabel: "TCP 連線斷線：逾時",
    });
  });

  it("檢查進行中顯示等待狀態，不誤標為斷線", () => {
    expect(
      getPrinterHealthPresentation("network", {
        success: false,
        elapsedMs: 0,
        error: "檢查中",
      }).tone,
    ).toBe("checking");
  });

  it("尚未檢查時不誤標為正常或斷線", () => {
    expect(getPrinterHealthPresentation("network").tone).toBe("unknown");
    expect(getPrinterHealthPresentation("network").label).toBe("尚未檢查");
  });

  it("USB／藍牙不適用 TCP 檢查，保持中性狀態", () => {
    expect(
      getPrinterHealthPresentation("usb", { success: true, elapsedMs: 10 }),
    ).toMatchObject({
      tone: "unknown",
      label: "TCP 不適用（USB／藍牙）",
    });
  });
});
