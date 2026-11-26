import type { Category, Order, PrinterDevice, PrinterJobResult, PrinterSettings, Product } from "./types";
import { buildEposKitchenXml, buildEposReceiptXml, buildEposTestPrintXml } from "./printer-epos";
import { sendEpsonEposXml } from "./printer-transport";

export async function testEpsonPrinter(device: PrinterDevice): Promise<string> {
  return sendEpsonEposXml(device, buildEposTestPrintXml());
}

function isEpsonEposNetwork(device: PrinterDevice | undefined): device is PrinterDevice {
  return Boolean(device && device.connection === "network" && device.protocol === "epos" && /epson/i.test(`${device.brand} ${device.model}`));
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
  const addJob = async (label: string, device: PrinterDevice | undefined, xml: string) => {
    if (!device) {
      results.push({ label, success: false, message: "未指派打印機。" });
      return;
    }
    if (!isEpsonEposNetwork(device)) {
      results.push({ label, success: false, message: "目前僅支援 EPSON ePOS 網路列印；此設備尚未送出資料。" });
      return;
    }
    try {
      const message = await sendEpsonEposXml(device, xml);
      results.push({ label: `${label}（${device.name}）`, success: true, message });
    } catch (error) {
      results.push({ label: `${label}（${device.name}）`, success: false, message: error instanceof Error ? error.message : "列印傳送失敗。" });
    }
  };

  if (settings.receipt.outputMode === "receipt" || settings.receipt.outputMode === "both") {
    const receiptDevice = byId.get(settings.receipt.deviceId ?? "");
    await addJob("收據", receiptDevice, buildEposReceiptXml(order, businessName, settings.receipt.layout, receiptDevice?.paperWidth));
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
    await addJob(`廚房單 ${routeName}`, device, buildEposKitchenXml(order, routeProducts, routeName, settings.kitchen.layout, device?.paperWidth));
  }

  if (settings.label.deviceId && order.lines.some((line) => products.find((product) => product.id === line.productId)?.printLabel)) {
    results.push({ label: "商品標籤", success: false, message: "標籤列印傳輸尚未接入，未送出標籤資料。" });
  }
  return results;
}

export function summarizePrinterJobs(results: PrinterJobResult[]): string {
  if (!results.length) return "訂單已保存；沒有符合列印分流的品項或已啟用的列印工作。";
  return results.map((result) => `${result.success ? "✓" : "✕"} ${result.label}：${result.message}`).join("\n");
}
