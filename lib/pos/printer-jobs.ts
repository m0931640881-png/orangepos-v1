import type { CartLine, Category, LabelSize, Order, PrinterDevice, PrinterJobResult, PrinterLayout, PrinterSettings, Product } from "./types";
import { buildEposCashDrawerPulseXml, buildEposKitchenXml, buildEposReceiptXml, buildEposTestPrintXml } from "./printer-epos";
import { buildEscposKitchenBytes, buildEscposReceiptBytes, buildEscposTestPrint } from "./printer-escpos";
import { buildTsplLabelJob, buildTsplTestLabel } from "./printer-label";
import { sendEpsonEposXml, sendRawPrinterBytes } from "./printer-transport";
import { buildEscposCashDrawerPulse, getCashDrawerProtocol, shouldOpenCashDrawerAfterReceipt } from "./cash-drawer";

function isEpsonEposNetwork(device: PrinterDevice): boolean {
  return device.connection === "network" && device.protocol === "epos" && /epson/i.test(`${device.brand} ${device.model}`);
}

export type PrinterTestKind = "receipt" | "kitchen" | "label";
export type PrinterTestRequest = {
  kind: PrinterTestKind;
  businessName: string;
  layout: PrinterLayout;
  labelSize?: LabelSize;
  merchantContact?: { phone: string; address: string };
};
export type PrinterTestPayload =
  | { transport: "epos"; label: string; xml: string }
  | { transport: "raw"; label: string; bytes: Uint8Array };

function createPrinterTestOrder(now: Date): Order {
  const lines: CartLine[] = [
    {
      id: "printer-test-noodle", productId: "printer-test-noodle", name: "招牌牛肉麵", unitPrice: 220, quantity: 1,
      choices: [{ groupId: "printer-test-extra", groupName: "加料", optionId: "printer-test-egg", optionName: "加蛋", unitPrice: 15, quantity: 1 }],
    },
    {
      id: "printer-test-tea", productId: "printer-test-tea", name: "珍珠奶茶", unitPrice: 75, quantity: 1,
      choices: [{ groupId: "printer-test-sugar", groupName: "甜度", optionId: "printer-test-half-sugar", optionName: "半糖", unitPrice: 0, quantity: 1 }],
    },
  ];
  return {
    id: `printer-test-${now.getTime()}`, number: "TEST-001", createdAt: now.toISOString(), mode: "外帶", pickupNumber: "T001",
    lines, subtotal: 310, payments: [{ method: "現金", amount: 500 }], received: 500, change: 190, note: "列印測試，非正式訂單",
  };
}

export function buildPrinterTestPayload(device: PrinterDevice, request: PrinterTestRequest, now = new Date()): PrinterTestPayload {
  const order = createPrinterTestOrder(now);
  if (request.kind === "label") {
    if (device.protocol !== "tspl") throw new Error("標籤實測列印需先將指令集設定為 TSPL；未送出資料。");
    return {
      transport: "raw",
      label: "商品標籤",
      bytes: buildTsplLabelJob(order, [order.lines[0]], request.labelSize ?? "35x25", request.layout, request.businessName, request.merchantContact),
    };
  }
  if (isEpsonEposNetwork(device)) {
    return {
      transport: "epos",
      label: request.kind === "receipt" ? "收據" : "廚房單",
      xml: request.kind === "receipt"
        ? buildEposReceiptXml(order, request.businessName, request.layout, device.paperWidth)
        : buildEposKitchenXml(order, order.lines, "廚房測試單", request.layout, device.paperWidth),
    };
  }
  if (device.protocol !== "escpos") {
    throw new Error(`${request.kind === "receipt" ? "收據" : "廚房單"}測試需設定 ESC/POS，或設定 Epson ePOS 網路列印；未送出資料。`);
  }
  return {
    transport: "raw",
    label: request.kind === "receipt" ? "收據" : "廚房單",
    bytes: request.kind === "receipt"
      ? buildEscposReceiptBytes(order, request.businessName, request.layout, device.paperWidth, device.escposCodePage)
      : buildEscposKitchenBytes(order, order.lines, "廚房測試單", request.layout, device.paperWidth, device.escposCodePage),
  };
}

export async function sendCashDrawerPulse(device?: PrinterDevice): Promise<{ result: "sent" | "failed" | "unsupported"; message: string }> {
  const protocol = getCashDrawerProtocol(device);
  if (!device || protocol === "unsupported") return { result: "unsupported", message: "未設定支援的錢箱印表機／傳輸方式，未送出開箱指令。" };
  try {
    if (protocol === "epos") {
      const response = await sendEpsonEposXml(device, buildEposCashDrawerPulseXml());
      return { result: "sent", message: `已傳送 Epson ePOS 錢箱 pulse；${response}。不代表已確認錢箱實際開啟。` };
    }
    const bytes = await sendRawPrinterBytes(device, buildEscposCashDrawerPulse());
    return { result: "sent", message: `傳輸層已接受 ${bytes} bytes 的 ESC/POS 開箱指令；未確認錢箱實際開啟。` };
  } catch (error) {
    return { result: "failed", message: error instanceof Error ? error.message : "錢箱指令傳輸失敗。" };
  }
}

async function sendTest(device: PrinterDevice): Promise<string> {
  if (isEpsonEposNetwork(device)) return sendEpsonEposXml(device, buildEposTestPrintXml());
  if (device.protocol === "tspl") {
    const written = await sendRawPrinterBytes(device, buildTsplTestLabel());
    return `已將 ${written} bytes 的 TSPL 測試資料交給傳輸介面；需確認印表機指令模式與實際出紙。`;
  }
  if (device.protocol === "escpos") {
    const written = await sendRawPrinterBytes(device, buildEscposTestPrint(new Date(), device.escposCodePage));
    return `已將 ${written} bytes 的 ESC/POS 測試資料交給傳輸介面；未收到印表機出紙回覆，請確認實際出紙。`;
  }
  throw new Error("機型／指令集尚未確認；未送出測試資料。");
}

export async function testPrinterDevice(device: PrinterDevice, request?: PrinterTestRequest): Promise<string> {
  if (!request) return sendTest(device);
  const payload = buildPrinterTestPayload(device, request);
  if (payload.transport === "epos") return sendEpsonEposXml(device, payload.xml);
  const written = await sendRawPrinterBytes(device, payload.bytes);
  return `${payload.label}測試資料已傳送 ${written} bytes；請確認實際出紙（此測試不建立正式訂單）。`;
}

export async function printConfiguredOrder(
  order: Order,
  settings: PrinterSettings,
  products: Product[],
  categories: Category[],
  businessName: string,
  onCashDrawerResult?: (device: PrinterDevice | undefined, result: { result: "sent" | "failed" | "unsupported"; message: string }) => void | Promise<void>,
  merchantContact: { phone: string; address: string } = { phone: "", address: "" },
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

  if ((settings.receipt.outputMode === "receipt" || settings.receipt.outputMode === "both") && settings.receipt.autoPrintEnabled !== false) {
    const device = byId.get(settings.receipt.deviceId ?? "");
    const receiptResultIndex = results.length;
    await sendReceiptOrKitchen(
      "收據",
      device,
      buildEposReceiptXml(order, businessName, settings.receipt.layout, device?.paperWidth),
      device ? buildEscposReceiptBytes(order, businessName, settings.receipt.layout, device.paperWidth, device.escposCodePage) : new Uint8Array(),
    );
    const receiptResult = results[receiptResultIndex];
    if (shouldOpenCashDrawerAfterReceipt(settings.receipt.autoPrintEnabled, receiptResult?.success === true)) {
      const drawer = await sendCashDrawerPulse(device);
      results.push({ label: `錢箱開箱指令（${device?.name ?? "收據印表機"}）`, success: drawer.result === "sent", message: drawer.message });
      await onCashDrawerResult?.(device, drawer);
    }
  } else if (settings.receipt.autoPrintEnabled === false && (settings.receipt.outputMode === "receipt" || settings.receipt.outputMode === "both")) {
    results.push({ label: "收據", success: true, message: "收據自動列印已關閉；未送出收據或自動開箱指令。" });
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
      device ? buildEscposKitchenBytes(order, routeProducts, routeName, settings.kitchen.layout, device.paperWidth, device.escposCodePage) : new Uint8Array(),
    );
  }

  const labelLines = order.lines.filter((line) => products.some((product) => product.id === line.productId && product.printLabel));
  if (labelLines.length) {
    const device = byId.get(settings.label.deviceId ?? "");
    if (!device) results.push({ label: "商品標籤", success: false, message: "未指派標籤機；未送出資料。" });
    else if (device.protocol !== "tspl") results.push({ label: `商品標籤（${device.name}）`, success: false, message: "標籤機需明確選擇 TSPL 指令集；XP-200B 預設為未確認，不會猜測協定。" });
    else {
      try {
        const bytes = buildTsplLabelJob(order, labelLines, settings.label.size, settings.label.layout, businessName, merchantContact);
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
