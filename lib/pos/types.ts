export type Category = { id: string; name: string; color: string; sort: number };
export type Option = { id: string; name: string; price: number };
export type ModifierGroup = { id: string; name: string; required: boolean; multi: boolean; options: Option[] };
export type Product = { id: string; name: string; subtitle: string; price: number; categoryId: string; imageUri?: string; groupIds: string[]; active: boolean; kitchenPrinterIds?: string[] };
export type Choice = { groupId: string; groupName: string; optionId: string; optionName: string; unitPrice: number; quantity: number };
export type CartLine = { id: string; productId: string; name: string; unitPrice: number; quantity: number; choices: Choice[] };
export type HeldOrder = { id: string; heldAt: string; mode: DiningMode; tableName?: string; phoneNumber?: string; note: string; lines: CartLine[] };
export type DiningMode = "內用" | "外帶" | "電話";
export type OrderStatus = "待接單" | "已接單" | "已結帳" | "已反結帳" | "已退貨";
export type OrderStatusEvent = { status: OrderStatus; changedAt: string };
export type OrderItemReturnEvent = { lineId: string; quantity: number; returnedAt: string };
export type OrderSource = "pos" | "qr";
export type Order = {
  id: string;
  number: string;
  createdAt: string;
  mode: DiningMode;
  tableName?: string;
  pickupNumber?: string;
  phoneNumber?: string;
  status?: OrderStatus;
  statusHistory?: OrderStatusEvent[];
  itemReturns?: OrderItemReturnEvent[];
  source?: OrderSource;
  clientRequestId?: string;
  acceptedAt?: string;
  lines: CartLine[];
  subtotal: number;
  payments: { method: string; amount: number }[];
  received: number;
  change: number;
  note: string;
};
export type EmailRecipientGroups = [string, string];
export type HandoverPeriod = "day" | "month" | "year";
export type HandoverProductSale = { productId: string; productName: string; quantity: number; totalAmount: number };
export type HandoverRecord = {
  id: string;
  recordedAt: string;
  reportPeriod: HandoverPeriod;
  reportLabel: string;
  qrSalesAmount?: number;
  posSalesAmount?: number;
  totalSalesAmount?: number;
  /** Legacy aggregate from v15; new handovers save per-product details in productSales. */
  productQuantity?: number;
  productSales?: HandoverProductSale[];
};
export type EmployeeRole = "owner" | "manager" | "cashier" | "viewer";
export type Employee = { id: string; employeeNumber: string; name: string; active?: boolean; role?: EmployeeRole };
export type AuditAction = "employee.create" | "employee.disable" | "employee.restore" | "employee.role.change" | "price.change" | "order.checkout" | "order.void" | "order.return" | "refund.record" | "qr.reject" | "handover.record" | "settings.change" | "backup.restore" | "cash-drawer.command";
export type AuditEvent = {
  id: string;
  occurredAt: string;
  employeeId: string;
  employeeName: string;
  role: EmployeeRole;
  action: AuditAction;
  summary: string;
  targetType?: string;
  targetId?: string;
  reason?: string;
  before?: string;
  after?: string;
  result?: "success" | "failed" | "unsupported";
};
export type AttendanceRecord = { id: string; employeeId: string; clockIn: string; clockOut?: string };
export type MerchantProfile = { businessName: string; contactName: string; phone: string; email: string; address: string; taxId: string };
export type ProductDisplayFontSize = "small" | "medium" | "large";
export type ProductCardFontSize = ProductDisplayFontSize | "extraLarge" | "xxLarge";
export type CashierFontSize = ProductCardFontSize;
export type ProductDisplayPreferences = { showImages: boolean; fontSize: ProductCardFontSize };
export type ScreenDensity = "compact" | "standard" | "comfortable";
export type ScreenOrientationPreference = "landscape" | "portrait";
export type ScreenDisplayPreferences = { density: ScreenDensity; orientation: ScreenOrientationPreference; cashierFontSize: CashierFontSize };
/** Kept for the existing product-label template preview/editor; new native label output is generated in Kotlin. */
export type ProductLabelTemplate = {
  showProductName: boolean;
  showPrice: boolean;
  showBarcode: boolean;
  fontSize: "small" | "medium" | "large";
  alignment: "left" | "center" | "right";
};
export const createDefaultProductLabelTemplate = (): ProductLabelTemplate => ({
  showProductName: true,
  showPrice: true,
  showBarcode: true,
  fontSize: "small",
  alignment: "left",
});
export type PrinterMode = "escpos" | "tspl";
export type PrinterConnection = "usb" | "bluetooth-spp" | "network";
export type PrinterOrderSource = "桌邊掃碼" | "線上點餐" | "現場點餐";
export type EscPosFontSize = "standard" | "doubleHeight" | "doubleWidthHeight";
export type EscPosFontWeight = "bold" | "regular";
export type TsplFontScale = "1x" | "1x2" | "2x2";
export type PrinterProfile = {
  id: string;
  name: string;
  enabled?: boolean;
  printFullOrder?: boolean;
  categoryIds?: string[];
  mode: PrinterMode;
  connection: PrinterConnection;
  host?: string;
  port?: number;
  bluetoothName?: string;
  bluetoothAddress?: string;
  usbDeviceId?: string;
  usbDeviceName?: string;
  usbVendorId?: number;
  usbProductId?: number;
  paperWidth?: 58 | 80;
  receiptTitleSize?: EscPosFontSize;
  receiptItemSize?: EscPosFontSize;
  receiptTitleWeight?: EscPosFontWeight;
  receiptItemWeight?: EscPosFontWeight;
  receiptLeftMarginSpaces?: number;
  receiptTopFeedLines?: number;
  labelWidthMm?: number;
  labelHeightMm?: number;
  labelGapMm?: number;
  labelXOffsetMm?: number;
  labelYOffsetMm?: number;
  labelStoreNameScale?: TsplFontScale;
  labelPickupScale?: TsplFontScale;
  labelProductScale?: TsplFontScale;
  labelChoicesScale?: TsplFontScale;
  labelFooterScale?: TsplFontScale;
  /** Temporary reroute destination profile ID; undefined restores the original endpoint. */
  temporaryDelegateToId?: string;
};

export type PrinterBatchLine = Pick<CartLine, "id" | "productId" | "name" | "unitPrice" | "quantity" | "choices">;
export type PrinterBatchJob = {
  id: string;
  profile: PrinterProfile;
  order: Pick<Order, "id" | "number" | "createdAt" | "mode" | "tableName" | "pickupNumber" | "phoneNumber" | "note" | "received" | "change"> & { totalAmount: number; storeName?: string; storePhone?: string; storeAddress?: string; sourceLabel?: PrinterOrderSource; precheckout?: boolean };
  lines: PrinterBatchLine[];
  printFullOrder: boolean;
  delegatedFromName?: string;
};
export type PendingPrinterJob = {
  id: string;
  request: PrinterBatchJob;
  status: "sending" | "pending";
  queuedAt: string;
  attempts: number;
  lastAttemptAt: string;
  lastError?: string;
};

export type ElectronicInvoiceSettings = {
  integrationMode: "none" | "turnkey" | "service-center";
  providerName: string;
  environment: "test" | "production";
  donationCodes?: { label: string; code: string }[];
};

export type PosState = {
  categories: Category[];
  products: Product[];
  groups: ModifierGroup[];
  tables: string[];
  orders: Order[];
  /** Optional in persisted legacy state and backups before v4; normalized to two blank groups. */
  emailGroups?: EmailRecipientGroups;
  /** Optional in persisted legacy state and backups before v5; normalized to an empty list. */
  handoverRecords?: HandoverRecord[];
  /** Optional in legacy state and backups before v9; normalized to empty employee and time-clock lists. */
  employees?: Employee[];
  attendanceRecords?: AttendanceRecord[];
  /** Append-only POS operation history; credentials are never part of PosState or backups. */
  auditEvents?: AuditEvent[];
  /** Unpaid dine-in, takeaway, and phone orders temporarily held for later checkout. */
  heldOrders?: HeldOrder[];
  /** ID of the accepted unpaid QR order currently loaded in the cashier cart. */
  activeQrOrderId?: string;
  /** Optional in persisted legacy state and backups before v6; normalized to blank local fields. */
  merchantProfile?: MerchantProfile;
  /** Optional in persisted legacy state and backups before v7; normalized to visible images and medium text. */
  productDisplay?: ProductDisplayPreferences;
  /** Optional in persisted legacy state and backups before v19; missing density defaults to standard and orientation to landscape. */
  screenDisplay?: ScreenDisplayPreferences;
  /** Pickup-number start value and per-mode next values; missing legacy counters are inferred from order history. */
  pickupNumberStart?: number;
  pickupNumberNext?: Partial<Record<DiningMode, number>>;
  /** Optional in persisted legacy state and backups before v22; normalized to an empty local printer list. */
  printerProfiles?: PrinterProfile[];
  /** Per-printer checkout routes and durable tasks awaiting a manual reprint. */
  pendingPrinterJobs?: PendingPrinterJob[];
  /** Historical successful drawer commands retained from older local data; new events live in auditEvents. */
  cashDrawerCommandCount?: number;
  /** Persistent local preference; defaults to enabled for existing installations. */
  autoPrintReceipt?: boolean;
  /** Electronic-invoice preferences, migrated from legacy printer settings when loading older local data. */
  einvoiceSettings?: ElectronicInvoiceSettings;
};

export const createDefaultEmailGroups = (): EmailRecipientGroups => ["", ""];
export const createDefaultMerchantProfile = (): MerchantProfile => ({ businessName: "", contactName: "", phone: "", email: "", address: "", taxId: "" });
export const createDefaultProductDisplayPreferences = (): ProductDisplayPreferences => ({ showImages: true, fontSize: "medium" });
export const createDefaultScreenDisplayPreferences = (): ScreenDisplayPreferences => ({ density: "standard", orientation: "landscape", cashierFontSize: "medium" });
export const normalizeScreenDensity = (value: unknown): ScreenDensity =>
  value === "compact" || value === "comfortable" ? value : "standard";
export const normalizeScreenOrientation = (value: unknown): ScreenOrientationPreference =>
  value === "portrait" ? "portrait" : "landscape";
export const createDefaultElectronicInvoiceSettings = (): ElectronicInvoiceSettings => ({
  integrationMode: "none",
  providerName: "",
  environment: "test",
  donationCodes: [],
});

const asRecord = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const safeText = (value: unknown, fallback = "", maxLength = 200) =>
  typeof value === "string" ? value.slice(0, maxLength) : fallback;

function normalizeElectronicInvoiceSettings(value: unknown): ElectronicInvoiceSettings {
  const source = asRecord(value);
  const seenCodes = new Set<string>();
  const donationCodes = Array.isArray(source.donationCodes) ? source.donationCodes.flatMap((entry): { label: string; code: string }[] => {
    const item = asRecord(entry);
    const label = safeText(item.label, "", 80).trim();
    const code = safeText(item.code, "", 16).trim();
    if (!label || !/^\d{1,16}$/.test(code) || seenCodes.has(code)) return [];
    seenCodes.add(code);
    return [{ label, code }];
  }).slice(0, 100) : [];
  return {
    integrationMode: source.integrationMode === "turnkey" || source.integrationMode === "service-center" ? source.integrationMode : "none",
    providerName: safeText(source.providerName),
    environment: source.environment === "production" ? "production" : "test",
    donationCodes,
  };
}

function normalizePrinterProfiles(value: unknown): PrinterProfile[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): PrinterProfile[] => {
    const source = asRecord(item);
    if (typeof source.id !== "string" || typeof source.name !== "string") return [];
    const connection: PrinterConnection = source.connection === "network" ? "network" : source.connection === "bluetooth-spp" || source.connection === "bluetooth" ? "bluetooth-spp" : "usb";
    const mode: PrinterMode = source.mode === "escpos" || source.mode === "tspl"
      ? source.mode
      : source.purpose === "label" ? "tspl" : "escpos";
    const port = typeof source.port === "number" && Number.isInteger(source.port) && source.port >= 1 && source.port <= 65535 ? source.port : undefined;
    const paperWidth = source.paperWidth === 58 || source.paperWidth === "58" ? 58 : source.paperWidth === 80 || source.paperWidth === "80" ? 80 : 80;
    const legacyLabelSize = typeof source.labelSize === "string" ? source.labelSize.match(/^(\d{1,3})x(\d{1,3})$/) : null;
    const boundedMm = (candidate: unknown, fallback: number, max: number) =>
      typeof candidate === "number" && Number.isInteger(candidate) && candidate >= 1 && candidate <= max ? candidate : fallback;
    const boundedOffset = (candidate: unknown) =>
      typeof candidate === "number" && Number.isInteger(candidate) && candidate >= -2 && candidate <= 5 ? candidate : 0;
    const scale = (candidate: unknown, fallback: TsplFontScale): TsplFontScale =>
      candidate === "1x" || candidate === "1x2" || candidate === "2x2" ? candidate : fallback;
    return [{
      id: source.id.slice(0, 200),
      name: source.name.slice(0, 200),
      enabled: typeof source.enabled === "boolean" ? source.enabled : true,
      ...(typeof source.temporaryDelegateToId === "string" && source.temporaryDelegateToId.length <= 200 ? { temporaryDelegateToId: source.temporaryDelegateToId } : {}),
      printFullOrder: source.printFullOrder === true,
      categoryIds: Array.isArray(source.categoryIds) ? [...new Set(source.categoryIds.filter((categoryId): categoryId is string => typeof categoryId === "string" && categoryId.length > 0))].slice(0, 500) : [],
      mode,
      connection,
      ...(typeof source.host === "string" ? { host: source.host.slice(0, 100) } : {}),
      ...(port === undefined ? {} : { port }),
      ...(typeof source.bluetoothName === "string" ? { bluetoothName: source.bluetoothName.slice(0, 200) } : {}),
      ...(typeof source.bluetoothAddress === "string" ? { bluetoothAddress: source.bluetoothAddress.slice(0, 100) } : {}),
      ...(typeof source.usbDeviceName === "string" ? { usbDeviceName: source.usbDeviceName.slice(0, 300) } : {}),
      ...(typeof source.usbDeviceId === "string" ? { usbDeviceId: source.usbDeviceId.slice(0, 300) } : {}),
      ...(typeof source.usbVendorId === "number" && Number.isInteger(source.usbVendorId) ? { usbVendorId: source.usbVendorId } : {}),
      ...(typeof source.usbProductId === "number" && Number.isInteger(source.usbProductId) ? { usbProductId: source.usbProductId } : {}),
      ...(mode === "escpos" ? {
        paperWidth,
        receiptTitleSize: source.receiptTitleSize === "standard" || source.receiptTitleSize === "doubleHeight" || source.receiptTitleSize === "doubleWidthHeight" ? source.receiptTitleSize : "doubleWidthHeight",
        receiptItemSize: source.receiptItemSize === "standard" || source.receiptItemSize === "doubleHeight" || source.receiptItemSize === "doubleWidthHeight" ? source.receiptItemSize : "standard",
        receiptTitleWeight: source.receiptTitleWeight === "regular" ? "regular" : "bold",
        receiptItemWeight: source.receiptItemWeight === "regular" ? "regular" : "bold",
        receiptLeftMarginSpaces: typeof source.receiptLeftMarginSpaces === "number" && Number.isInteger(source.receiptLeftMarginSpaces) ? Math.max(0, Math.min(6, source.receiptLeftMarginSpaces)) : 0,
        receiptTopFeedLines: typeof source.receiptTopFeedLines === "number" && Number.isInteger(source.receiptTopFeedLines) ? Math.max(0, Math.min(5, source.receiptTopFeedLines)) : 0,
      } : {
        labelWidthMm: boundedMm(source.labelWidthMm ?? (legacyLabelSize ? Number(legacyLabelSize[1]) : undefined), 35, 250),
        labelHeightMm: boundedMm(source.labelHeightMm ?? (legacyLabelSize ? Number(legacyLabelSize[2]) : undefined), 25, 500),
        labelGapMm: typeof source.labelGapMm === "number" && Number.isInteger(source.labelGapMm) && source.labelGapMm >= 0 && source.labelGapMm <= 50 ? source.labelGapMm : 2,
        labelXOffsetMm: boundedOffset(source.labelXOffsetMm),
        labelYOffsetMm: boundedOffset(source.labelYOffsetMm),
        labelStoreNameScale: scale(source.labelStoreNameScale, "1x"),
        labelPickupScale: scale(source.labelPickupScale, "1x2"),
        labelProductScale: scale(source.labelProductScale, "1x2"),
        labelChoicesScale: scale(source.labelChoicesScale, "1x"),
        labelFooterScale: scale(source.labelFooterScale, "1x"),
      }),
    }];
  }).slice(0, 100);
}

function normalizePendingPrinterJobs(value: unknown): PendingPrinterJob[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): PendingPrinterJob[] => {
    const source = asRecord(item);
    const rawRequest = asRecord(source.request);
    const profile = normalizePrinterProfiles([rawRequest.profile])[0];
    const rawOrder = asRecord(rawRequest.order);
    if (typeof source.id !== "string" || !profile || typeof rawOrder.id !== "string" || typeof rawOrder.number !== "string" || !Array.isArray(rawRequest.lines)) return [];
    const finite = (candidate: unknown, fallback = 0) => typeof candidate === "number" && Number.isFinite(candidate) && candidate >= 0 ? candidate : fallback;
    const lines = rawRequest.lines.flatMap((rawLine): PrinterBatchLine[] => {
      const line = asRecord(rawLine);
      if (typeof line.id !== "string" || typeof line.productId !== "string" || typeof line.name !== "string" || !Number.isInteger(line.quantity) || Number(line.quantity) < 1) return [];
      const choices = Array.isArray(line.choices) ? line.choices.flatMap((rawChoice) => {
        const choice = asRecord(rawChoice);
        if (typeof choice.groupId !== "string" || typeof choice.groupName !== "string" || typeof choice.optionId !== "string" || typeof choice.optionName !== "string" || typeof choice.unitPrice !== "number" || !Number.isFinite(choice.unitPrice) || !Number.isInteger(choice.quantity) || Number(choice.quantity) < 1) return [];
        return [{ groupId: choice.groupId, groupName: choice.groupName, optionId: choice.optionId, optionName: choice.optionName, unitPrice: choice.unitPrice, quantity: Number(choice.quantity) }];
      }) : [];
      return [{ id: line.id, productId: line.productId, name: line.name.slice(0, 500), unitPrice: finite(line.unitPrice), quantity: Number(line.quantity), choices }];
    });
    if (!lines.length) return [];
    const mode = rawOrder.mode === "內用" || rawOrder.mode === "電話" ? rawOrder.mode : "外帶";
    const queuedAt = typeof source.queuedAt === "string" ? source.queuedAt : new Date(0).toISOString();
    const lastAttemptAt = typeof source.lastAttemptAt === "string" ? source.lastAttemptAt : queuedAt;
    const request: PrinterBatchJob = {
      id: source.id.slice(0, 200),
      profile,
      order: {
        id: rawOrder.id.slice(0, 200), number: rawOrder.number.slice(0, 200),
        createdAt: typeof rawOrder.createdAt === "string" ? rawOrder.createdAt : queuedAt,
        mode,
        ...(typeof rawOrder.tableName === "string" ? { tableName: rawOrder.tableName.slice(0, 200) } : {}),
        ...(typeof rawOrder.pickupNumber === "string" ? { pickupNumber: rawOrder.pickupNumber.slice(0, 100) } : {}),
        ...(typeof rawOrder.phoneNumber === "string" ? { phoneNumber: rawOrder.phoneNumber.slice(0, 100) } : {}),
        note: typeof rawOrder.note === "string" ? rawOrder.note.slice(0, 2000) : "",
        received: finite(rawOrder.received), change: finite(rawOrder.change), totalAmount: finite(rawOrder.totalAmount),
        ...(typeof rawOrder.storeName === "string" ? { storeName: rawOrder.storeName.slice(0, 200) } : {}),
        ...(typeof rawOrder.storePhone === "string" ? { storePhone: rawOrder.storePhone.slice(0, 100) } : {}),
        ...(typeof rawOrder.storeAddress === "string" ? { storeAddress: rawOrder.storeAddress.slice(0, 500) } : {}),
        ...(rawOrder.sourceLabel === "桌邊掃碼" || rawOrder.sourceLabel === "線上點餐" || rawOrder.sourceLabel === "現場點餐" ? { sourceLabel: rawOrder.sourceLabel } : {}),
      },
      lines,
      printFullOrder: rawRequest.printFullOrder === true,
      ...(typeof rawRequest.delegatedFromName === "string" ? { delegatedFromName: rawRequest.delegatedFromName.slice(0, 200) } : {}),
    };
    return [{ id: source.id.slice(0, 200), request, status: "pending", queuedAt, attempts: Number.isInteger(source.attempts) && Number(source.attempts) >= 0 ? Number(source.attempts) : 0, lastAttemptAt, ...(typeof source.lastError === "string" ? { lastError: source.lastError.slice(0, 2000) } : {}) }];
  }).slice(0, 1000);
}


function normalizeHeldOrders(value: unknown): HeldOrder[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((raw): HeldOrder[] => {
    const source = asRecord(raw);
    if (typeof source.id !== "string" || typeof source.heldAt !== "string" ||
        (source.mode !== "內用" && source.mode !== "外帶" && source.mode !== "電話") ||
        !Array.isArray(source.lines)) return [];
    const lines = source.lines.flatMap((rawLine): CartLine[] => {
      const line = asRecord(rawLine);
      if (typeof line.id !== "string" || typeof line.productId !== "string" ||
          typeof line.name !== "string" || !Number.isInteger(line.quantity) || Number(line.quantity) < 1 ||
          typeof line.unitPrice !== "number" || !Number.isFinite(line.unitPrice) || line.unitPrice < 0) return [];
      const choices = Array.isArray(line.choices) ? line.choices.flatMap((rawChoice) => {
        const choice = asRecord(rawChoice);
        if (typeof choice.groupId !== "string" || typeof choice.groupName !== "string" ||
            typeof choice.optionId !== "string" || typeof choice.optionName !== "string" ||
            typeof choice.unitPrice !== "number" || !Number.isFinite(choice.unitPrice) ||
            !Number.isInteger(choice.quantity) || Number(choice.quantity) < 1) return [];
        return [{ groupId: choice.groupId, groupName: choice.groupName, optionId: choice.optionId,
          optionName: choice.optionName, unitPrice: choice.unitPrice, quantity: Number(choice.quantity) }];
      }).slice(0, 100) : [];
      return [{ id: line.id.slice(0, 200), productId: line.productId.slice(0, 200),
        name: line.name.slice(0, 500), unitPrice: line.unitPrice, quantity: Number(line.quantity), choices }];
    }).slice(0, 500);
    if (!lines.length) return [];
    return [{ id: source.id.slice(0, 200), heldAt: source.heldAt.slice(0, 100), mode: source.mode,
      ...(typeof source.tableName === "string" ? { tableName: source.tableName.slice(0, 200) } : {}),
      ...(typeof source.phoneNumber === "string" ? { phoneNumber: source.phoneNumber.slice(0, 100) } : {}),
      note: safeText(source.note, "", 2000), lines }];
  }).slice(0, 1000);
}

export function normalizePosState(state: PosState): PosState {
  const legacy = state as PosState & Record<string, unknown>;
  const legacyPrinterSettings = asRecord(legacy.printerSettings);
  const cleanState = { ...state } as PosState & Record<string, unknown>;
  delete cleanState.printerSettings;
  delete cleanState.cashDrawerOperations;
  const products = state.products.map((product) => {
    const cleanProduct = { ...product } as Product & Record<string, unknown>;
    delete cleanProduct.printLabel;
    return cleanProduct;
  });
  const groups = state.emailGroups;
  const profile = state.merchantProfile;
  const display = state.productDisplay;
  const pickupStart = Number.isInteger(legacy.pickupNumberStart) && Number(legacy.pickupNumberStart) >= 1 && Number(legacy.pickupNumberStart) <= 999999
    ? Number(legacy.pickupNumberStart) : 1;
  const cashDrawerCommandCount = Number.isSafeInteger(legacy.cashDrawerCommandCount) && Number(legacy.cashDrawerCommandCount) >= 0
    ? Number(legacy.cashDrawerCommandCount) : 0;
  const savedPickupNext = asRecord(legacy.pickupNumberNext);
  const pickupNext = (mode: DiningMode) => {
    const saved = savedPickupNext[mode];
    return Number.isSafeInteger(saved) && Number(saved) >= 1
      ? Number(saved) : state.orders.filter((order) => order.mode === mode).length + 1;
  };
  const activeQrOrder = state.orders.find((order) => order.id === state.activeQrOrderId && order.source === "qr" && order.status === "已接單")
    ?? state.orders.find((order) => order.source === "qr" && order.status === "已接單");
  return {
    ...cleanState,
    products,
    emailGroups: Array.isArray(groups) && groups.length === 2
      ? [String(groups[0] ?? ""), String(groups[1] ?? "")]
      : createDefaultEmailGroups(),
    handoverRecords: Array.isArray(state.handoverRecords) ? state.handoverRecords : [],
    employees: Array.isArray(state.employees) ? state.employees.filter((employee) => employee && typeof employee.id === "string" && typeof employee.employeeNumber === "string" && typeof employee.name === "string") : [],
    attendanceRecords: Array.isArray(state.attendanceRecords) ? state.attendanceRecords.filter((record) => record && typeof record.id === "string" && typeof record.employeeId === "string" && typeof record.clockIn === "string" && (record.clockOut === undefined || typeof record.clockOut === "string")) : [],
    auditEvents: Array.isArray(state.auditEvents) ? state.auditEvents.filter((event) => event && typeof event.id === "string" && typeof event.occurredAt === "string" && typeof event.employeeId === "string" && typeof event.employeeName === "string" && typeof event.action === "string" && typeof event.summary === "string") : [],
    heldOrders: normalizeHeldOrders(legacy.heldOrders),
    activeQrOrderId: activeQrOrder?.id,
    pickupNumberStart: pickupStart,
    cashDrawerCommandCount,
    pickupNumberNext: { "內用": pickupNext("內用"), "外帶": pickupNext("外帶"), "電話": pickupNext("電話") },
    merchantProfile: {
      businessName: String(profile?.businessName ?? ""),
      contactName: String(profile?.contactName ?? ""),
      phone: String(profile?.phone ?? ""),
      email: String(profile?.email ?? ""),
      address: String(profile?.address ?? ""),
      taxId: String(profile?.taxId ?? ""),
    },
    productDisplay: {
      showImages: typeof display?.showImages === "boolean" ? display.showImages : true,
      fontSize: display?.fontSize === "small" || display?.fontSize === "large" || display?.fontSize === "extraLarge" || display?.fontSize === "xxLarge" ? display.fontSize : "medium",
    },
    screenDisplay: {
      density: normalizeScreenDensity(state.screenDisplay?.density),
      orientation: normalizeScreenOrientation(state.screenDisplay?.orientation),
      cashierFontSize: state.screenDisplay?.cashierFontSize === "small" || state.screenDisplay?.cashierFontSize === "large" || state.screenDisplay?.cashierFontSize === "extraLarge" || state.screenDisplay?.cashierFontSize === "xxLarge" ? state.screenDisplay.cashierFontSize : "medium",
    },
    printerProfiles: normalizePrinterProfiles(legacy.printerProfiles),
    pendingPrinterJobs: normalizePendingPrinterJobs(legacy.pendingPrinterJobs),
    autoPrintReceipt: typeof legacy.autoPrintReceipt === "boolean" ? legacy.autoPrintReceipt : true,
    einvoiceSettings: normalizeElectronicInvoiceSettings(state.einvoiceSettings ?? legacyPrinterSettings.invoice),
  };
}

export const emptyPosState: PosState = {
  categories: [],
  products: [],
  groups: [],
  tables: [],
  orders: [],
  emailGroups: createDefaultEmailGroups(),
  handoverRecords: [],
  employees: [],
  attendanceRecords: [],
  auditEvents: [],
  heldOrders: [],
  pickupNumberStart: 1,
  pickupNumberNext: { "內用": 1, "外帶": 1, "電話": 1 },
  cashDrawerCommandCount: 0,
  merchantProfile: createDefaultMerchantProfile(),
  productDisplay: createDefaultProductDisplayPreferences(),
  screenDisplay: createDefaultScreenDisplayPreferences(),
  printerProfiles: [],
  pendingPrinterJobs: [],
  autoPrintReceipt: true,
  einvoiceSettings: createDefaultElectronicInvoiceSettings(),
};
export const lineUnitTotal = (line: CartLine) => line.unitPrice + line.choices.reduce((sum, choice) => sum + choice.unitPrice * choice.quantity, 0);
export const lineTotal = (line: CartLine) => lineUnitTotal(line) * line.quantity;
export const cartTotal = (lines: CartLine[]) => lines.reduce((sum, line) => sum + lineTotal(line), 0);
export const money = (value: number) => `NT$ ${Math.round(value).toLocaleString("zh-TW")}`;
