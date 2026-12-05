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

  it("USB 權限與輸出端點正常時顯示綠燈", () => {
    expect(
      getPrinterHealthPresentation("usb", { success: true, elapsedMs: 10 }),
    ).toMatchObject({
      tone: "healthy",
      label: "正常",
      detail: "USB 已授權／輸出端點可用",
      accessibilityLabel: "USB 設備已連接且已授權，輸出端點可用",
    });
  });

  it("藍牙 SPP 握手成功時顯示綠燈與耗時", () => {
    expect(
      getPrinterHealthPresentation("bluetooth-spp", { success: true, elapsedMs: 52 }),
    ).toMatchObject({
      tone: "healthy",
      label: "正常",
      detail: "SPP 52ms",
      accessibilityLabel: "Bluetooth SPP 連線正常，耗時 52 毫秒",
    });
  });

  it("USB／藍牙尚未檢查時顯示等待檢測", () => {
    expect(getPrinterHealthPresentation("usb").label).toBe("尚未檢查");
    expect(getPrinterHealthPresentation("bluetooth-spp").label).toBe("尚未檢查");
  });

  it("USB 檢查失敗時提供錯誤原因與紅燈狀態", () => {
    expect(
      getPrinterHealthPresentation("usb", {
        success: false,
        elapsedMs: 0,
        error: "USB 設備已拔除",
      }),
    ).toMatchObject({
      tone: "disconnected",
      label: "斷線",
      detail: "USB 設備已拔除",
      accessibilityLabel: "USB 連線檢查失敗：USB 設備已拔除",
    });
  });
});
