import type { Category, Order, PrinterBatchJob, PrinterProfile, Product } from "./types";
import { lineTotal } from "./types";
import { orderPayableTotal } from "./order-money";
import { getPrinterRole } from "./printer-role";
import type { InvoicePrintData } from "./einvoice-print";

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

export function createPrinterBatchJobs(order: Order, profiles: readonly PrinterProfile[], products: readonly Product[], storeName?: string, storePhone?: string, storeAddress?: string, categories: readonly Category[] = []): PrinterBatchJob[] {
  const categoryByProductId = new Map(products.map((product) => [product.id, product.categoryId]));
  return profiles.flatMap((profile): PrinterBatchJob[] => {
    if (profile.enabled === false || getPrinterRole(profile) === "einvoice") return [];
    const printFullOrder = profile.printFullOrder === true;
    const allowedCategories = new Set(profile.categoryIds ?? []);
    const selectedLines = order.lines.filter((line) => printFullOrder || allowedCategories.has(categoryByProductId.get(line.productId) ?? ""));
    const lines = getPrinterRole(profile) === "receipt" || getPrinterRole(profile) === "kitchen"
      ? sortOrderLinesByCategory(selectedLines, products, categories)
      : selectedLines;
    if (lines.length === 0) return [];
    const copiedLines = lines.map((line) => ({ ...line, choices: line.choices.map((choice) => ({ ...choice })) }));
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
      note: order.note, received: order.received, change: order.change, subtotal: order.subtotal, ...(order.discountAmount === undefined ? {} : { discountAmount: order.discountAmount }), ...(order.discountLabel ? { discountLabel: order.discountLabel } : {}), totalAmount: orderPayableTotal(order),
      ...(storeName?.trim() ? { storeName: storeName.trim() } : {}),
      ...(storePhone?.trim() ? { storePhone: storePhone.trim() } : {}),
      ...(storeAddress?.trim() ? { storeAddress: storeAddress.trim() } : {}),
    },
    lines: order.lines.map((line) => ({ ...line, choices: line.choices.map((choice) => ({ ...choice })) })),
    printFullOrder: false, ticketType: "pickup-ticket",
  };
}
