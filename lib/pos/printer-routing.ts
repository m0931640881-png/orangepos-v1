import type { Order, PrinterBatchJob, PrinterProfile, Product } from "./types";
import { lineTotal } from "./types";

export type NativePrintResult = { id: string; success: boolean; bytesWritten?: number; error?: string };
export type PrinterReprintKind = "receipt" | "kitchen" | "label";

export function selectPrintersForReprint(
  profiles: readonly PrinterProfile[],
  kind: PrinterReprintKind,
): PrinterProfile[] {
  return profiles.filter((profile) => {
    if (profile.enabled === false) return false;
    if (kind === "receipt") return profile.mode === "escpos" && profile.printFullOrder === true;
    if (kind === "kitchen") return profile.mode === "escpos" && profile.printFullOrder !== true;
    return profile.mode === "tspl";
  });
}

export function selectPrinterForShiftReport(
  profiles: readonly PrinterProfile[],
): PrinterProfile | undefined {
  const enabledEscpos = profiles.filter(
    (profile) => profile.enabled !== false && profile.mode === "escpos" && profile.printFullOrder === true && profile.printHandoverReport === true,
  );
  return enabledEscpos.find((profile) => (profile.paperWidth ?? 80) === 80) ?? enabledEscpos[0];
}

export function createPrinterBatchJobs(order: Order, profiles: readonly PrinterProfile[], products: readonly Product[], storeName?: string, storePhone?: string, storeAddress?: string): PrinterBatchJob[] {
  const categoryByProductId = new Map(products.map((product) => [product.id, product.categoryId]));
  const profileById = new Map(profiles.map((item) => [item.id, item]));
  return profiles.flatMap((profile): PrinterBatchJob[] => {
    if (profile.enabled === false) return [];
    const printFullOrder = profile.printFullOrder === true;
    const allowedCategories = new Set(profile.categoryIds ?? []);
    const lines = order.lines.filter((line) => printFullOrder || allowedCategories.has(categoryByProductId.get(line.productId) ?? ""));
    if (lines.length === 0) return [];
    const copiedLines = lines.map((line) => ({ ...line, choices: line.choices.map((choice) => ({ ...choice })) }));
    const totalAmount = printFullOrder ? order.subtotal : copiedLines.reduce((sum, line) => sum + lineTotal(line), 0);
    const delegate = profile.temporaryDelegateToId ? profileById.get(profile.temporaryDelegateToId) : undefined;
    const isDelegated = Boolean(delegate && delegate.id !== profile.id && delegate.enabled !== false && delegate.mode === profile.mode);
    const routedProfile: PrinterProfile = isDelegated && delegate ? {
      ...profile, connection: delegate.connection, host: delegate.host, port: delegate.port,
      bluetoothName: delegate.bluetoothName, bluetoothAddress: delegate.bluetoothAddress,
      usbDeviceId: delegate.usbDeviceId, usbDeviceName: delegate.usbDeviceName,
      usbVendorId: delegate.usbVendorId, usbProductId: delegate.usbProductId,
    } : profile;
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
        totalAmount,
        sourceLabel: order.source === "qr" ? "桌邊掃碼" : "現場點餐",
        ...(storeName?.trim() ? { storeName: storeName.trim() } : {}),
        ...(storePhone?.trim() ? { storePhone: storePhone.trim() } : {}),
        ...(storeAddress?.trim() ? { storeAddress: storeAddress.trim() } : {}),
      },
      lines: copiedLines,
      printFullOrder,
      ...(isDelegated ? { delegatedFromName: profile.name } : {}),
    };
    return [request];
  });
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
  const selected = profiles.find((profile) => profile.id === printerId && profile.enabled !== false && profile.mode === "escpos");
  if (selected) return selected;
  return profiles.find((profile) => profile.enabled !== false && profile.mode === "escpos" && profile.printFullOrder === true);
}

export function createPickupTicketJob(order: Order, profile: PrinterProfile, storeName?: string, storePhone?: string, storeAddress?: string): PrinterBatchJob {
  return {
    id: `pickup-ticket:${order.id}:${profile.id}`,
    profile: { ...profile, paperWidth: 80, fontMode: "traditional-big5", printFullOrder: false },
    order: {
      id: order.id, number: order.number, createdAt: order.createdAt, mode: order.mode,
      ...(order.tableName ? { tableName: order.tableName } : {}),
      ...(order.pickupNumber ? { pickupNumber: order.pickupNumber } : {}),
      note: order.note, received: order.received, change: order.change, totalAmount: order.subtotal,
      ...(storeName?.trim() ? { storeName: storeName.trim() } : {}),
      ...(storePhone?.trim() ? { storePhone: storePhone.trim() } : {}),
      ...(storeAddress?.trim() ? { storeAddress: storeAddress.trim() } : {}),
    },
    lines: order.lines.map((line) => ({ ...line, choices: line.choices.map((choice) => ({ ...choice })) })),
    printFullOrder: false, ticketType: "pickup-ticket",
  };
}
