import type { Category, Order, PrinterDevice, PrinterJobResult, PrinterSettings, Product } from "./types";
import { buildEposKitchenXml, buildEposReceiptXml, buildEposTestPrintXml } from "./printer-epos";
import { buildEscposKitchenBytes, buildEscposReceiptBytes, buildEscposTestPrint } from "./printer-escpos";
import { buildTsplLabelJob, buildTsplTestLabel } from "./printer-label";
import { sendEpsonEposXml, sendRawPrinterBytes } from "./printer-transport";

function isEpsonEposNetwork(device: PrinterDevice): boolean {
  return device.connection === "network" && device.protocol === "epos" && /epson/i.test(`${device.brand} ${device.model}`);
}

async function sendTest(device: PrinterDevice): Promise<string> {
  if (isEpsonEposNetwork(device)) return sendEpsonEposXml(device, buildEposTestPrintXml());
  if (device.protocol === "tspl") {
    const written = await sendRawPrinterBytes(device, buildTsplTestLabel());
    return `已將 ${written} bytes 的 TSPL 測試資料交給傳輸介面；需確認印表機指令模式與實際出紙。`;
  }
  if (device.protocol === "escpos") {
    const written = await sendRawPrinterBytes(device, buildEscposTestPrint());
    return `已將 ${written} bytes 的 ESC/POS 測試資料交給傳輸介面；未收到印表機出紙回覆，請確認實際出紙。`;
  }
  throw new Error("機型／指令集尚未確認；未送出測試資料。");
}

export async function testPrinterDevice(device: PrinterDevice): Promise<string> {
  return sendTest(device);
}

export async function printConfiguredOrder(
  order: Order,
  settings: PrinterSettings,
  products: Product[],
  categories: Category[],
  businessName: string,
): Promise<PrinterJobResult[]> {
  const results: PrinterJobResult[] = [];
  const byId = new Map(settings.devices.map((device) => [device.id, device]));
  const sendReceiptOrKitchen = async (label: string, device: PrinterDevice | undefined, xml: string, rawBytes: Uint8Array) => {
    if (!device) {
      results.push({ label, success: false, message: "未指派打印機。" });
      return;
    }
    try {
      if (isEpsonEposNetwork(device)) {
        const message = await sendEpsonEposXml(device, xml);
        results.push({ label: `${label}（${device.name}）`, success: true, message });
        return;
      }
      if (device.protocol === "escpos") {
        const written = await sendRawPrinterBytes(device, rawBytes);
        results.push({ label: `${label}（${device.name}）`, success: true, message: `傳輸層已送出 ${written} bytes；印表機是否正確解讀及實際出紙仍須確認。` });
        return;
      }
      results.push({ label: `${label}（${device.name}）`, success: false, message: "此設備／指令集尚未支援或確認；未送出資料。" });
    } catch (error) {
      results.push({ label: `${label}（${device.name}）`, success: false, message: error instanceof Error ? error.message : "列印傳送失敗。" });
    }
  };

  if (settings.receipt.outputMode === "receipt" || settings.receipt.outputMode === "both") {
    const device = byId.get(settings.receipt.deviceId ?? "");
    await sendReceiptOrKitchen(
      "收據",
      device,
      buildEposReceiptXml(order, businessName, settings.receipt.layout, device?.paperWidth),
      device ? buildEscposReceiptBytes(order, businessName, settings.receipt.layout, device.paperWidth) : new Uint8Array(),
    );
  }
  if (settings.receipt.outputMode === "invoice" || settings.receipt.outputMode === "both") {
    results.push({ label: "電子發票", success: false, message: "尚未串接發票服務商，未開立電子發票。" });
  }

  for (const route of settings.kitchen.routes) {
    const routeProducts = order.lines.filter((line) => {
      const product = products.find((candidate) => candidate.id === line.productId);
      return route.productIds.includes(line.productId) || Boolean(product && route.categoryIds.includes(product.categoryId));
    });
    if (!routeProducts.length) continue;
    const device = byId.get(route.deviceId);
    const routeName = device?.name || "廚房單";
    await sendReceiptOrKitchen(
      `廚房單 ${routeName}`,
      device,
      buildEposKitchenXml(order, routeProducts, routeName, settings.kitchen.layout, device?.paperWidth),
      device ? buildEscposKitchenBytes(order, routeProducts, routeName, settings.kitchen.layout, device.paperWidth) : new Uint8Array(),
    );
  }

  const labelLines = order.lines.filter((line) => products.some((product) => product.id === line.productId && product.printLabel));
  if (labelLines.length) {
    const device = byId.get(settings.label.deviceId ?? "");
    if (!device) results.push({ label: "商品標籤", success: false, message: "未指派標籤機；未送出資料。" });
    else if (device.protocol !== "tspl") results.push({ label: `商品標籤（${device.name}）`, success: false, message: "標籤機需明確選擇 TSPL 指令集；XP-200B 預設為未確認，不會猜測協定。" });
    else {
      try {
        const bytes = buildTsplLabelJob(order, labelLines, settings.label.size, settings.label.layout, businessName);
        const written = await sendRawPrinterBytes(device, bytes);
        results.push({ label: `商品標籤（${device.name}）`, success: true, message: `已送出 ${written} bytes 的 TSPL 標籤資料；出紙與紙張校正需由實機確認。` });
      } catch (error) {
        results.push({ label: `商品標籤（${device.name}）`, success: false, message: error instanceof Error ? error.message : "標籤傳送失敗。" });
      }
    }
  }
  return results;
}

export function summarizePrinterJobs(results: PrinterJobResult[]): string {
  if (!results.length) return "訂單已保存；沒有符合列印分流的品項或已啟用的列印工作。";
  return results.map((result) => `${result.success ? "✓" : "✕"} ${result.label}：${result.message}`).join("\n");
}
