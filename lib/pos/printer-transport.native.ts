import type { PrinterDevice } from "./types";
import { validateNetworkPrinterAddress } from "./printer-catalog";

const DEFAULT_EPOS_PORT = 80;
const EPOS_TIMEOUT_MS = 15000;

export async function sendEpsonEposXml(device: PrinterDevice, printDocument: string): Promise<string> {
  if (device.connection !== "network") throw new Error("Epson ePOS-Print 目前只支援網路／Wi-Fi 連線，請選擇網路介面。");
  if (device.protocol !== "epos") throw new Error("請先將指令集選為 Epson ePOS-Print。");
  const port = device.port ?? DEFAULT_EPOS_PORT;
  const addressError = validateNetworkPrinterAddress(device.address, port);
  if (addressError) throw new Error(addressError);

  const endpoint = `http://${device.address}:${port}/cgi-bin/epos/service.cgi?devid=local_printer&timeout=10000`;
  const soap = `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body>${printDocument}</s:Body></s:Envelope>`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), EPOS_TIMEOUT_MS);
  let response: Response;
  let responseText = "";
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "text/xml; charset=utf-8",
        "If-Modified-Since": "Thu, 01 Jan 1970 00:00:00 GMT",
        SOAPAction: '""',
      },
      body: soap,
      signal: controller.signal,
    });
    responseText = await response.text();
  } catch (error) {
    const message = error instanceof Error ? error.message : "網路連線失敗";
    if (controller.signal.aborted) throw new Error("連線逾時：請確認平板與印表機連上同一個 Wi-Fi，並核對 IP 位址及 ePOS 服務。");
    throw new Error(`無法連到印表機：${message}。請確認同一個區域網路、印表機 IP 與 ePOS 服務。`);
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) throw new Error(`印表機 HTTP 回覆 ${response.status}。請核對印表機 IP、埠與 ePOS-Print 設定。`);
  const responseTag = responseText.match(/<(?:[A-Za-z0-9_-]+:)?response\b([^>]*)\/?\s*>/i);
  if (!responseTag) throw new Error("印表機沒有回傳可辨識的 ePOS 列印結果；未確認是否出紙。");
  const attributes = responseTag[1];
  const success = /\bsuccess\s*=\s*["'](?:true|1)["']/i.test(attributes);
  if (!success) {
    const code = attributes.match(/\bcode\s*=\s*["']([^"']*)["']/i)?.[1];
    throw new Error(`印表機回報列印失敗${code ? `（${code}）` : ""}。`);
  }
  return "印表機回報列印成功（已收到 ePOS 回覆；仍請確認實際出紙）。";
}
