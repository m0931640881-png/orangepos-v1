import type { Category, DeliverySmartRoutingSettings, Order, PrinterBatchJob, PrinterProfile, Product } from "./types";
import { lineTotal } from "./types";
import { orderPayableTotal } from "./order-money";
import { getOrderStatus } from "./orders";
import { getPrinterRole } from "./printer-role";
import type { InvoicePrintData } from "./einvoice-print";
import { buildInvoiceBarcodeString } from "./einvoice-proof";
import { classifyDeliveryItem, splitDeliveryCombo } from "./delivery-smart-routing";

const isExternalDeliveryLine = (line: Order["lines"][number]) => line.productId.startsWith("__delivery__");

function deliveryRuleForName(name: string, settings?: DeliverySmartRoutingSettings) {
  if (!settings) return undefined;
  const match = classifyDeliveryItem(name, settings.rules);
  return match ? settings.rules.find((rule) => rule.id === match.id) : undefined;
}

function splitExternalDeliveryLine(
  line: Order["lines"][number],
  settings: DeliverySmartRoutingSettings,
): Array<{ line: Order["lines"][number]; ruleId: string }> {
  const components = line.choices.flatMap((choice) => {
    const text = choice.displayText ?? choice.optionName;
    if (deliveryRuleForName(text, settings)) return [text];
    return settings.autoSplitBundles ? splitDeliveryCombo(text, settings.rules) ?? [] : [];
  });
  const directCombo = components.length === 0 && settings.autoSplitBundles
    ? splitDeliveryCombo(line.name, settings.rules) ?? []
    : [];
  const parts = components.length ? components : directCombo;
  if (parts.length === 0 || (parts.length === 1 && components.length === 0)) {
    const rule = deliveryRuleForName(line.name, settings);
    return rule ? [{ line, ruleId: rule.id }] : [];
  }
  const noteChoices = line.choices.filter((choice) => !deliveryRuleForName(choice.displayText ?? choice.optionName, settings));
  return parts.flatMap((part, index) => {
    const rule = deliveryRuleForName(part, settings);
    if (!rule) return [];
    return [{
      ruleId: rule.id,
      line: {
        ...line,
        id: `${line.id}-delivery-${index + 1}`,
        productId: `__delivery__${line.productId}-${index + 1}`,
        name: `${part} (${components.length ? line.name : "套餐拆單"})`,
        unitPrice: index === 0 ? line.unitPrice : 0,
        ...(line.baseUnitPrice === undefined ? {} : { baseUnitPrice: index === 0 ? line.baseUnitPrice : 0 }),
        choices: noteChoices.map((choice) => ({ ...choice })),
      },
    }];
  });
}

export type NativePrintResult = { id: string; success: boolean; bytesWritten?: number; error?: string };
export type PrinterReprintKind = "receipt" | "kitchen" | "label" | "einvoice";

export function resolveTemporaryDelegateTarget(
  profile: PrinterProfile,
  profiles: readonly PrinterProfile[],
): PrinterProfile | undefined {
  if (!profile.temporaryDelegateToId) return undefined;
  const target = profiles.find((item) => item.id === profile.temporaryDelegateToId);
  const sourceIsEInvoice = getPrinterRole(profile) === "einvoice";
  const targetIsEInvoice = target ? getPrinterRole(target) === "einvoice" : false;
  return target && target.id !== profile.id && target.enabled !== false && target.mode === profile.mode && sourceIsEInvoice === targetIsEInvoice
    ? target
    : undefined;
}

/** Apply only the physical endpoint; all print purpose and formatting stay with the source profile. */
export function resolvePrinterProfileEndpoint(
  profile: PrinterProfile,
  profiles: readonly PrinterProfile[],
): PrinterProfile {
  const target = resolveTemporaryDelegateTarget(profile, profiles);
  return target
    ? {
        ...profile,
        connection: target.connection,
        host: target.host,
        port: target.port,
        bluetoothName: target.bluetoothName,
        bluetoothAddress: target.bluetoothAddress,
        usbDeviceId: target.usbDeviceId,
        usbDeviceName: target.usbDeviceName,
        usbVendorId: target.usbVendorId,
        usbProductId: target.usbProductId,
      }
    : profile;
}

export function selectPrintersForReprint(
  profiles: readonly PrinterProfile[],
  kind: PrinterReprintKind,
): PrinterProfile[] {
  return profiles.filter((profile) => {
    if (profile.enabled === false) return false;
    return getPrinterRole(profile) === kind;
  });
}

export function selectPrinterForShiftReport(
  profiles: readonly PrinterProfile[],
): PrinterProfile | undefined {
  const enabledEscpos = profiles.filter(
    (profile) => profile.enabled !== false && profile.mode === "escpos" && getPrinterRole(profile) !== "einvoice" && profile.printFullOrder === true && profile.printHandoverReport === true,
  );
  return enabledEscpos.find((profile) => (profile.paperWidth ?? 80) === 80) ?? enabledEscpos[0];
}

/** Sort order lines by the current category order; preserve order within a category and place uncategorized items last. */
export function sortOrderLinesByCategory<T extends { productId: string }>(
  lines: readonly T[],
  products: readonly Product[],
  categories: readonly Category[],
): T[] {
  const categoryByProductId = new Map(products.map((product) => [product.id, product.categoryId]));
  const categoryRank = new Map([...categories].sort((a, b) => a.sort - b.sort).map((category, index) => [category.id, index]));
  return lines.map((line, index) => ({ line, index })).sort((a, b) =>
    (categoryRank.get(categoryByProductId.get(a.line.productId) ?? "") ?? Number.MAX_SAFE_INTEGER)
      - (categoryRank.get(categoryByProductId.get(b.line.productId) ?? "") ?? Number.MAX_SAFE_INTEGER)
    || a.index - b.index,
  ).map(({ line }) => line);
}

export function createPrinterBatchJobs(order: Order, profiles: readonly PrinterProfile[], products: readonly Product[], storeName?: string, storePhone?: string, storeAddress?: string, categories: readonly Category[] = [], isReversal = false, deliverySmartRouting?: DeliverySmartRoutingSettings): PrinterBatchJob[] {
  const categoryByProductId = new Map(products.map((product) => [product.id, product.categoryId]));
  const categoryNameById = new Map(categories.map((category) => [category.id, category.name]));
  const reversalPrint = isReversal || getOrderStatus(order) === "已反結帳" || getOrderStatus(order) === "已退貨";
  return profiles.flatMap((profile): PrinterBatchJob[] => {
    if (profile.enabled === false || getPrinterRole(profile) === "einvoice") return [];
    const printFullOrder = profile.printFullOrder === true;
    const allowedCategories = new Set(profile.categoryIds ?? []);
    const role = getPrinterRole(profile);
    const routedLines = order.lines.flatMap((line) => {
      if (order.sourceType !== "remote" || !isExternalDeliveryLine(line) || (role !== "kitchen" && role !== "label")) return [{ line, ruleId: undefined as string | undefined, external: order.sourceType === "remote" && isExternalDeliveryLine(line) }];
      return splitExternalDeliveryLine(line, deliverySmartRouting ?? { autoSplitBundles: true, rules: [] })
        .map((entry) => ({ ...entry, external: true }));
    });
    const selectedEntries = routedLines.filter(({ line, ruleId, external }) => {
      if (external && (role === "kitchen" || role === "label")) {
        const rule = deliverySmartRouting?.rules.find((item) => item.id === ruleId);
        if (!rule?.enabled) return false;
        if (role === "kitchen") return rule.kitchenPrinterIds.includes(profile.id) || allowedCategories.has(rule.id);
        return rule.printLabel && (rule.labelPrinterIds.includes(profile.id) || allowedCategories.has(rule.id));
      }
      return printFullOrder || allowedCategories.has(categoryByProductId.get(line.productId) ?? "");
    });
    const selectedLines = selectedEntries.map(({ line }) => line);
    const lines = getPrinterRole(profile) === "receipt" || getPrinterRole(profile) === "kitchen"
      ? sortOrderLinesByCategory(selectedLines, products, categories)
      : selectedLines;
    if (lines.length === 0) return [];
    const copiedLines = lines.map((line) => {
      const categoryName = categoryNameById.get(categoryByProductId.get(line.productId) ?? "")
        ?? (order.sourceType === "remote" && isExternalDeliveryLine(line)
          ? deliveryRuleForName(line.name, deliverySmartRouting)?.name
          : undefined);
      return {
        ...line,
        ...(categoryName ? { categoryName } : {}),
        choices: line.choices.map((choice) => ({ ...choice })),
      };
    });
    const totalAmount = printFullOrder ? orderPayableTotal(order) : copiedLines.reduce((sum, line) => sum + lineTotal(line), 0);
    const delegate = resolveTemporaryDelegateTarget(profile, profiles);
    const isDelegated = Boolean(delegate);
    const routedProfile = resolvePrinterProfileEndpoint(profile, profiles);
    const request: PrinterBatchJob = {
      id: `print:${order.id}:${profile.id}`,
      profile: { ...routedProfile, categoryIds: [...(profile.categoryIds ?? [])] },
      order: {
        id: order.id,
        number: order.number,
        createdAt: order.createdAt,
        mode: order.mode,
        ...(order.tableName ? { tableName: order.tableName } : {}),
        ...(order.pickupNumber ? { pickupNumber: order.pickupNumber } : {}),
        ...(order.sourceType ? { sourceType: order.sourceType } : {}),
        ...(order.phoneNumber ? { phoneNumber: order.phoneNumber } : {}),
        note: order.note,
        received: order.received,
        change: order.change,
        subtotal: order.subtotal,
        ...(order.discountAmount === undefined ? {} : { discountAmount: order.discountAmount }),
        ...(order.discountLabel ? { discountLabel: order.discountLabel } : {}),
        totalAmount,
        sourceLabel: order.source === "qr" ? "桌邊掃碼" : "現場點餐",
        ...(storeName?.trim() ? { storeName: storeName.trim() } : {}),
        ...(storePhone?.trim() ? { storePhone: storePhone.trim() } : {}),
        ...(storeAddress?.trim() ? { storeAddress: storeAddress.trim() } : {}),
        ...(order.einvoice?.issueStatus === "issued" && order.einvoice.invoiceNumber?.trim()
          ? { invoiceReceipt: {
              issueStatus: order.einvoice.issueStatus,
              invoiceNumber: order.einvoice.invoiceNumber,
              mode: order.einvoice.mode,
              carrierCode: order.einvoice.carrierCode,
              donationCode: order.einvoice.donationCode,
              buyerTaxId: order.einvoice.buyerTaxId,
            } }
          : {}),
      },
      lines: copiedLines,
      printFullOrder,
      ...(reversalPrint ? { isReversal: true } : {}),
      ...(isDelegated ? { delegatedFromName: profile.name } : {}),
    };
    return [request];
  });
}

/** Select an enabled dedicated ESC/POS invoice printer; never fall back to a receipt printer. */
export function selectPrinterForEInvoice(profiles: readonly PrinterProfile[], printerId?: string): PrinterProfile | undefined {
  const selected = profiles.find((profile) => profile.id === printerId && profile.enabled !== false && getPrinterRole(profile) === "einvoice")
    ?? (!printerId ? profiles.find((profile) => profile.enabled !== false && getPrinterRole(profile) === "einvoice") : undefined);
  return selected ? resolvePrinterProfileEndpoint(selected, profiles) : undefined;
}

/** Build a stand-alone invoice-proof job for an explicit electronic-invoice printer. */
export function createEInvoicePrinterJob(invoice: InvoicePrintData, profile: PrinterProfile): PrinterBatchJob {
  if (getPrinterRole(profile) !== "einvoice") throw new Error("電子發票證明聯只能送至電子發票機。");
  if (!invoice.issuedAt.trim()) throw new Error("電子發票缺少服務商確認的開立時間，拒絕列印證明聯。");
  const issuedAt = invoice.issuedAt;
  const invoiceLines = invoice.lines ?? [];
  return {
    id: `einvoice:${profile.id}:${invoice.invoiceNumber}`,
    profile: { ...profile, mode: "escpos", purpose: "einvoice", paperWidth: profile.paperWidth ?? 58, fontMode: profile.fontMode ?? "traditional-big5" },
    order: {
      id: `einvoice:${invoice.invoiceNumber}`,
      number: invoice.invoiceNumber,
      createdAt: issuedAt,
      mode: "外帶",
      note: "",
      received: invoice.totalAmount,
      change: 0,
      subtotal: invoice.totalAmount,
      totalAmount: invoice.totalAmount,
    },
    lines: invoiceLines.map((line, index) => ({
      id: `einvoice-line-${index}`,
      productId: `einvoice-product-${index}`,
      name: line.name,
      quantity: line.quantity,
      unitPrice: line.quantity > 0 ? line.amount / line.quantity : line.amount,
      choices: [],
    })),
    printFullOrder: true,
    einvoice: { ...invoice, lines: invoiceLines.map((line) => ({ ...line })) },
  };
}

/** Create an isolated, clearly labeled layout sample using the published MOF example payload. */
export function createEInvoiceTestSampleJob(profile: PrinterProfile): PrinterBatchJob {
  if (getPrinterRole(profile) !== "einvoice") throw new Error("電子發票版面測試只能送至電子發票機。");
  const invoiceNumber = "AB11223344";
  const issuedAt = "2013-05-23T12:34:56+08:00";
  const randomCode = "9999";
  const invoice: InvoicePrintData = {
    testSample: true,
    sellerName: "測試商家",
    invoicePeriod: "102年 05-06月",
    invoiceNumber,
    issuedAt,
    randomCode,
    totalAmount: 340,
    sellerTaxId: "12345678",
    barcodeString: buildInvoiceBarcodeString(invoiceNumber, issuedAt, randomCode),
    leftQrString: `${invoiceNumber}1020523${randomCode}000001440000015400000000123456787ydXZt4LAN1UHN/j1juVcRA==:**********:3:3:1:乾電池:1:105:`,
    rightQrString: "**口罩:1:210:牛奶:1:25",
    lines: [
      { name: "乾電池", quantity: 1, amount: 105 },
      { name: "口罩", quantity: 1, amount: 210 },
      { name: "牛奶", quantity: 1, amount: 25 },
    ],
  };
  return {
    id: `einvoice-test-sample:${profile.id}`,
    profile: { ...profile, mode: "escpos", purpose: "einvoice", paperWidth: profile.paperWidth ?? 58, fontMode: profile.fontMode ?? "traditional-big5" },
    order: {
      id: `einvoice-test-sample:${profile.id}`,
      number: "測試樣張",
      createdAt: issuedAt,
      mode: "外帶",
      note: "測試專用，不是正式發票",
      received: invoice.totalAmount,
      change: 0,
      subtotal: invoice.totalAmount,
      totalAmount: invoice.totalAmount,
    },
    lines: invoice.lines!.map((line, index) => ({
      id: `einvoice-test-line-${index}`,
      productId: `einvoice-test-product-${index}`,
      name: line.name,
      quantity: line.quantity,
      unitPrice: line.amount / line.quantity,
      choices: [],
    })),
    printFullOrder: true,
    einvoice: invoice,
  };
}

export function filterCheckoutJobsForDineIn(
  jobs: readonly PrinterBatchJob[],
  preferences: { skipDineInPickupTicket?: boolean; skipDineInProductLabels?: boolean },
): PrinterBatchJob[] {
  return jobs.filter((job) => {
    if (job.order.mode !== "內用") return true;
    if (preferences.skipDineInPickupTicket === true && job.ticketType === "pickup-ticket") return false;
    if (preferences.skipDineInProductLabels === true && job.profile.mode === "tspl") return false;
    return true;
  });
}

export function selectPrinterForPickupTicket(profiles: readonly PrinterProfile[], printerId?: string): PrinterProfile | undefined {
  const selected = profiles.find((profile) => profile.id === printerId && profile.enabled !== false && profile.mode === "escpos" && getPrinterRole(profile) !== "einvoice");
  const fallback = selected ?? profiles.find((profile) => profile.enabled !== false && profile.mode === "escpos" && getPrinterRole(profile) === "receipt");
  return fallback ? resolvePrinterProfileEndpoint(fallback, profiles) : undefined;
}

export function createPickupTicketJob(order: Order, profile: PrinterProfile, storeName?: string, storePhone?: string, storeAddress?: string): PrinterBatchJob {
  return {
    id: `pickup-ticket:${order.id}:${profile.id}`,
    profile: { ...profile, paperWidth: 80, fontMode: "traditional-big5", printFullOrder: false },
    order: {
      id: order.id, number: order.number, createdAt: order.createdAt, mode: order.mode,
      ...(order.tableName ? { tableName: order.tableName } : {}),
      ...(order.pickupNumber ? { pickupNumber: order.pickupNumber } : {}),
      ...(order.sourceType ? { sourceType: order.sourceType } : {}),
      note: order.note, received: order.received, change: order.change, subtotal: order.subtotal, ...(order.discountAmount === undefined ? {} : { discountAmount: order.discountAmount }), ...(order.discountLabel ? { discountLabel: order.discountLabel } : {}), totalAmount: orderPayableTotal(order),
      ...(storeName?.trim() ? { storeName: storeName.trim() } : {}),
      ...(storePhone?.trim() ? { storePhone: storePhone.trim() } : {}),
      ...(storeAddress?.trim() ? { storeAddress: storeAddress.trim() } : {}),
    },
    lines: order.lines.map((line) => ({ ...line, choices: line.choices.map((choice) => ({ ...choice })) })),
    printFullOrder: false, ticketType: "pickup-ticket",
  };
}
