import { afterEach, describe, expect, it, vi } from "vitest";
import { createDefaultPrinterSettings } from "../lib/pos/types";
import { sendEpsonEposXml } from "../lib/pos/printer-transport.native";

const printer = () => ({
  ...createDefaultPrinterSettings().devices[0],
  connection: "network" as const,
  protocol: "epos" as const,
  address: "192.168.1.50",
  port: 80,
});

afterEach(() => vi.unstubAllGlobals());

describe("Epson ePOS 網路傳輸", () => {
  it("以 HTTP SOAP POST 傳送實際 ePOS XML，並檢查 success 回覆", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('<response success="true" code="0"/>', { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await sendEpsonEposXml(printer(), '<epos-print xmlns="urn:test"><text>測試</text></epos-print>');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, request] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("http://192.168.1.50:80/cgi-bin/epos/service.cgi?devid=local_printer&timeout=10000");
    expect(request.method).toBe("POST");
    expect(request.headers).toMatchObject({ "Content-Type": "text/xml; charset=utf-8" });
    expect(request.body).toContain("<s:Envelope");
    expect(request.body).toContain("<epos-print");
    expect(result).toContain("已收到 ePOS 回覆");
  });

  it("HTTP 成功但回覆 ePOS success=false 時拒絕回報列印成功", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response('<response success="false" code="DeviceBusy"/>', { status: 200 })));
    await expect(sendEpsonEposXml(printer(), "<epos-print/>")).rejects.toThrow("DeviceBusy");
  });

  it("IP 格式錯誤時不呼叫網路傳輸", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(sendEpsonEposXml({ ...printer(), address: "192.168.1.999" }, "<epos-print/>")).rejects.toThrow("IPv4");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("公網 IPv4 即使格式有效也不呼叫網路傳輸", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(sendEpsonEposXml({ ...printer(), address: "8.8.8.8" }, "<epos-print/>"))
      .rejects.toThrow("私有區域網路");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
