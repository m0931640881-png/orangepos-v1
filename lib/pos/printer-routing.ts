import type { Order, PendingPrinterJob, PrinterBatchJob, PrinterProfile, Product, PosState } from "./types";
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

export function enqueuePrinterRequests(requests: readonly PrinterBatchJob[], queuedAt: string): PendingPrinterJob[] {
  return requests.map((request) => ({
    id: request.id,
    request,
    status: "sending",
    queuedAt,
    attempts: 1,
    lastAttemptAt: queuedAt,
  }));
}

export function preparePrinterRetry(queue: readonly PendingPrinterJob[], id: string, at: string): PendingPrinterJob[] {
  return queue.map((job) => job.id === id
    ? { ...job, status: "sending", attempts: job.attempts + 1, lastAttemptAt: at, lastError: undefined }
    : job);
}

export function settlePrinterRequests(
  queue: readonly PendingPrinterJob[],
  results: readonly NativePrintResult[],
  at: string,
): PendingPrinterJob[] {
  const byId = new Map(results.map((result) => [result.id, result]));
  return queue.flatMap((job): PendingPrinterJob[] => {
    const result = byId.get(job.id);
    if (!result) return job.status === "sending"
      ? [{ ...job, status: "pending", lastAttemptAt: at, lastError: "原生列印模組未回傳此設備結果，請手動重試。" }]
      : [job];
    if (result.success) return [];
    return [{ ...job, status: "pending", lastAttemptAt: at, lastError: result.error || "列印傳輸失敗，請手動重試。" }];
  });
}

export function upsertPrinterQueue(state: PosState, jobs: readonly PendingPrinterJob[]): PosState {
  const existing = state.pendingPrinterJobs ?? [];
  const next = new Map(existing.map((job) => [job.id, job]));
  for (const job of jobs) next.set(job.id, job);
  return { ...state, pendingPrinterJobs: [...next.values()].slice(-1000) };
}

export function removePendingPrinterJobsForDeletedProfiles(
  previousProfiles: readonly PrinterProfile[],
  nextProfiles: readonly PrinterProfile[],
  pendingJobs: readonly PendingPrinterJob[],
): PendingPrinterJob[] {
  const nextIds = new Set(nextProfiles.map((profile) => profile.id));
  const deletedIds = new Set(
    previousProfiles
      .filter((profile) => !nextIds.has(profile.id))
      .map((profile) => profile.id),
  );
  if (!deletedIds.size) return [...pendingJobs];
  return pendingJobs.filter((job) => !deletedIds.has(job.request.profile.id));
}
