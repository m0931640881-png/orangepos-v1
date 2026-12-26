import { DEFAULT_DELIVERY_RULES } from "./delivery-smart-routing";

export type Category = { id: string; name: string; color: string; sort: number; kitchenKeywords?: string[]; kitchenPrinterProfileId?: string };
export type Option = { id: string; name: string; price: number };
export type Addon = { id: string; name: string; price: number };
export type ModifierGroup = { id: string; name: string; required: boolean; multi: boolean; maxSelect?: number; options: Option[] };
export type OrderNoteOption = { id: string; name: string; price?: number };
export type OrderNoteGroup = { id: string; name: string; multi: boolean; maxSelect?: number; options: OrderNoteOption[] };
export type Product = { id: string; name: string; subtitle: string; price: number; categoryId: string; imageUri?: string; groupIds: string[]; active: boolean; kitchenPrinterIds?: string[]; kitchenKeywords?: string[]; kitchenPrinterProfileId?: string; isVariablePrice?: boolean; printLabel?: boolean };
export type ScanOrderAlertSoundMode = "voice1" | "voice2" | "doorbell" | "kitchen";
export type ScanOrderMode = "automatic" | "manual";
export type DeliverySmartRoutingRule = {
  id: string;
  name: string;
  suffixes: string[];
  excludeSuffixes: string[];
  enabled: boolean;
  kitchenPrinterIds: string[];
  labelPrinterIds: string[];
  printLabel: boolean;
};
export type DeliverySmartRoutingSettings = { autoSplitBundles: boolean; rules: DeliverySmartRoutingRule[] };
export type Choice = { groupId: string; groupName: string; optionId: string; optionName: string; unitPrice: number; quantity: number; displayText?: string };
export type CartLine = { id: string; productId: string; name: string; unitPrice: number; quantity: number; choices: Choice[]; gifted?: boolean; baseUnitPrice?: number };
export type HeldOrder = { id: string; heldAt: string; mode: DiningMode; tableName?: string; pickupNumber?: string; phoneNumber?: string; customerName?: string; pickupTime?: string; sourceType?: "dine_in" | "takeout" | "remote"; carrierId?: string; remoteOrderId?: string; mergedOrderIds?: string[]; readyNotifiedAt?: string; note: string; lines: CartLine[] };
export type DiningMode = "內用" | "外帶" | "電話";
export type OrderStatus = "待接單" | "已接單" | "已結帳" | "已反結帳" | "已退貨";
export type OrderStatusEvent = { status: OrderStatus; changedAt: string };
export type OrderItemReturnEvent = { lineId: string; quantity: number; returnedAt: string };
export type OrderSource = "pos" | "qr";
export type ElectronicInvoiceOrderSnapshot = {
  provider: "ecpay" | "amego";
  environment: "test" | "production";
  issueStatus: "issuing" | "issued" | "rejected" | "unknown";
  mode?: "general" | "carrier" | "donation" | "business";
  carrierCode?: string;
  donationCode?: string;
  buyerTaxId?: string;
  invoiceNumber?: string;
  issuedAt?: string;
  voidedAt?: string;
  invoicePeriod?: string;
  sellerName?: string;
  sellerTaxId?: string;
  randomCode?: string;
  barcodeString?: string;
  leftQrString?: string;
  rightQrString?: string;
  voidStatus?: "not-requested" | "voiding" | "voided" | "rejected" | "unknown";
  lastMessage?: string;
};
export type PeerPaymentMethod = "cash" | "bank-transfer" | "line-pay";
export type PeerPaymentStatus = "awaiting-collection" | "awaiting-verification" | "paid";
export type PeerFulfillmentStatus = "待接單" | "製作中" | "已完成" | "已結案";
export type PeerOrderPayment = {
  method: PeerPaymentMethod;
  status: PeerPaymentStatus;
  transferLastFive?: string;
  linePayNote?: string;
};
export type PeerOrderingSettings = {
  enabled: boolean;
  businessOpen?: boolean;
  autoPrintOnAccept?: boolean;
  remoteOrderPaperWidth?: 58 | 80;
  remoteOrderEncoding?: "Big5" | "UTF-8";
  cashEnabled: boolean;
  cashHiddenAtAmount?: number;
  bankTransferEnabled: boolean;
  bankCode: string;
  bankAccount: string;
  bankHolder: string;
  linePayEnabled: boolean;
  linePayQrImage?: string;
};
export type Order = {
  id: string;
  number: string;
  createdAt: string;
  mode: DiningMode;
  tableName?: string;
  pickupNumber?: string;
  phoneNumber?: string;
  customerName?: string;
  pickupTime?: string;
  p2pPayment?: PeerOrderPayment;
  status?: OrderStatus;
  statusHistory?: OrderStatusEvent[];
  /** Service result snapshot only; API credentials are stored separately on this device. */
  einvoice?: ElectronicInvoiceOrderSnapshot;
  itemReturns?: OrderItemReturnEvent[];
  source?: OrderSource;
  clientRequestId?: string;
  firebaseOnlineOrderId?: string;
  remoteOrderId?: string;
  mergedOrderIds?: string[];
  sourceType?: "dine_in" | "takeout" | "remote";
  carrierId?: string;
  readyNotifiedAt?: string;
  acceptedAt?: string;
  fulfillmentStatus?: PeerFulfillmentStatus;
  lines: CartLine[];
  subtotal: number;
  /** Optional discount snapshot; legacy subtotal remains the pre-discount gross. */
  discountAmount?: number;
  discountLabel?: string;
  payments: { method: string; amount: number }[];
  received: number;
  change: number;
  note: string;
};
export type EmailRecipientGroups = [string, string];
export type HandoverPeriod = "day" | "month" | "year";
export type HandoverProductSale = {
  productId: string;
  productName: string;
  quantity: number;
  totalAmount: number;
  categoryId?: string;
  categoryName?: string;
  categorySort?: number;
  gifted?: boolean;
};
export type HandoverSettlementSnapshot = {
  storeName: string;
  shiftNumber: string;
  handoverStaff: string;
  shiftStart: string;
  shiftEnd: string;
  transactionCount: number;
  salesTotal: number;
  discountTotal: number;
  reversalCount: number;
  reversalAmount: number;
  netRevenue: number;
  paymentMethods: { name: string; count: number; amount: number }[];
  orderSources: { name: string; count: number; amount: number }[];
  productSales: HandoverProductSale[];
  totalProductQuantity: number;
  openingCash: number | null;
  cashSales: number | null;
  cashRefunds: number | null;
  expectedCash: number | null;
  cashCounted: number | null;
  cashDifference: number | null;
};
export type HandoverBackupMode = "usb-email" | "usb-only";
export type HandoverAttendanceDetail = { employeeId?: string; employeeName: string; clockIn: string; clockOut: string; workDate?: string };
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
  /** Immutable account and categorized-item snapshot used for historical receipt reprints. */
  settlementSnapshot?: HandoverSettlementSnapshot;
  /** Immutable staff/time snapshot captured when this shift was handed over. */
  attendanceDetails?: HandoverAttendanceDetail[];
  openingCash?: number;
  cashRefunds?: number;
  cashCounted?: number;
  cashDifference?: number;
};
export type EmployeeRole = "owner" | "manager" | "cashier" | "viewer";
export type Employee = {
  id: string;
  employeeNumber: string;
  name: string;
  email?: string;
  active?: boolean;
  role?: EmployeeRole;
  payScheme?: "hourly" | "monthly";
  hourlyRate?: number;
  monthlySalary?: number;
  breakMinutesPerShift?: number;
  hourlyOvertimeEnabled?: boolean;
  overtimeFirstTwoMultiplier?: number;
  overtimeAfterTwoMultiplier?: number;
  customOvertimeHourlyRate?: number;
};
export type EmployeePaySettings = {
  payScheme: "hourly" | "monthly";
  hourlyRate: number;
  monthlySalary: number;
  breakMinutesPerShift: number;
  hourlyOvertimeEnabled: boolean;
  overtimeFirstTwoMultiplier: number;
  overtimeAfterTwoMultiplier: number;
  customOvertimeHourlyRate?: number;
};
export type AuditAction = "employee.create" | "employee.disable" | "employee.restore" | "employee.role.change" | "price.change" | "order.checkout" | "order.void" | "order.return" | "refund.record" | "qr.reject" | "handover.record" | "settings.change" | "backup.restore" | "cash-drawer.command" | "order.fulfillment" | "attendance.adjust";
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
export type AttendanceRecord = { id: string; employeeId: string; clockIn: string; clockOut?: string; managerEntered?: boolean; managerNote?: string };
export type MerchantProfile = { businessName: string; contactName: string; phone: string; email: string; address: string; taxId: string };
export type ProductDisplayFontSize = "small" | "medium" | "large";
export type ProductCardFontSize = ProductDisplayFontSize | "extraLarge" | "xxLarge";
export type CashierFontSize = ProductCardFontSize;
export type ProductDisplayPreferences = { showImages: boolean; fontSize: ProductCardFontSize };
export type ScreenDensity = "compact" | "standard" | "comfortable";
export type ScreenOrientationPreference = "landscape" | "portrait";
export type ScreenDisplayPreferences = { density: ScreenDensity; orientation: ScreenOrientationPreference; cashierFontSize: CashierFontSize };
export type PrinterMode = "escpos" | "tspl";
export type PrinterFontMode = "traditional-big5" | "simplified-gbk" | "raster" | "utf8";
export type PrinterConnection = "usb" | "bluetooth-spp" | "network";
export type PrinterPurpose = "receipt" | "kitchen" | "label" | "einvoice";
export type PrinterOrderSource = "桌邊掃碼" | "線上點餐" | "現場點餐";
export type EscPosFontSize = "standard" | "doubleHeight" | "doubleWidthHeight";
export type EscPosFontWeight = "bold" | "regular";
export type TsplFontScale = "1x" | "1x2" | "2x2";
export type PrinterLineVisibility = {
  receipt: {
    storeName: boolean;
    orderContext: boolean;
    source: boolean;
    time: boolean;
    phone: boolean;
    divider: boolean;
    header: boolean;
    items: boolean;
    choices: boolean;
    amountSummary: boolean;
    paymentSummary: boolean;
    note: boolean;
  };
  kitchen: {
    printerName: boolean;
    source: boolean;
    orderContext: boolean;
    time: boolean;
    phone: boolean;
    divider: boolean;
    items: boolean;
    choices: boolean;
    note: boolean;
  };
};
export const createDefaultPrinterLineVisibility = (): PrinterLineVisibility => ({
  receipt: {
    storeName: true, orderContext: true, source: true, time: true, phone: true,
    divider: true, header: true, items: true, choices: true, amountSummary: true,
    paymentSummary: true, note: true,
  },
  kitchen: {
    printerName: true, source: true, orderContext: true, time: true, phone: true,
    divider: true, items: true, choices: true, note: true,
  },
});
export type ReceiptPrinterLineKey = keyof PrinterLineVisibility["receipt"];
export type KitchenPrinterLineKey = keyof PrinterLineVisibility["kitchen"];
export type PrinterLineFontSizes = {
  receipt: Record<ReceiptPrinterLineKey, EscPosFontSize>;
  kitchen: Record<KitchenPrinterLineKey, EscPosFontSize>;
};
export type PrinterLineFontWeights = {
  receipt: Record<ReceiptPrinterLineKey, EscPosFontWeight>;
  kitchen: Record<KitchenPrinterLineKey, EscPosFontWeight>;
};
export type ReceiptColumnOffsetSet = {
  itemName: number;
  customization: number;
  quantity: number;
  subtotal: number;
};
export type ReceiptColumnOffsets = Record<EscPosFontSize, ReceiptColumnOffsetSet>;
export const RECEIPT_COLUMN_POSITION_VERSION = 2 as const;
export function getReceiptColumnPositionBounds(
  size: EscPosFontSize,
  key: keyof ReceiptColumnOffsetSet,
  paperWidth: 58 | 80 = 80,
): { min: number; max: number } {
  const columns = paperWidth === 58 ? 32 : 42;
  if (size !== "doubleWidthHeight") return { min: 0, max: columns };
  const maxCell = Math.floor(columns / 2);
  if (key === "itemName" || key === "customization") return { min: 0, max: Math.min(8, maxCell - 1) };
  if (key === "quantity") return { min: 6, max: Math.min(17, maxCell - 4) };
  return { min: Math.min(12, maxCell - 3), max: maxCell };
}
export const createDefaultReceiptColumnOffsets = (paperWidth: 58 | 80 = 80): ReceiptColumnOffsets => {
  const columns = paperWidth === 58 ? 32 : 42;
  const bigMax = Math.floor(columns / 2);
  return {
    standard: { itemName: 0, customization: 2, quantity: paperWidth === 58 ? 18 : 24, subtotal: paperWidth === 58 ? 29 : 37 },
    doubleHeight: { itemName: 0, customization: 2, quantity: paperWidth === 58 ? 18 : 24, subtotal: paperWidth === 58 ? 27 : 36 },
    doubleWidthHeight: { itemName: 0, customization: 1, quantity: Math.min(13, bigMax - 4), subtotal: Math.min(20, bigMax - 1) },
  };
};
export const createDefaultPrinterLineFontSizes = (paperWidth: 58 | 80 = 80): PrinterLineFontSizes => ({
  receipt: {
    storeName: "doubleWidthHeight", orderContext: "doubleHeight", source: "standard", time: "standard", phone: "standard",
    divider: "standard", header: "standard", items: "doubleHeight", choices: "doubleHeight", amountSummary: "doubleHeight",
    paymentSummary: "doubleHeight", note: "doubleHeight",
  },
  kitchen: {
    printerName: "doubleWidthHeight", source: "doubleHeight", orderContext: "doubleHeight", time: "standard", phone: "standard",
    divider: "standard", items: "doubleHeight", choices: "standard", note: "doubleHeight",
  },
});
export const createDefaultPrinterLineFontWeights = (
  titleWeight: EscPosFontWeight = "bold",
  itemWeight: EscPosFontWeight = "bold",
): PrinterLineFontWeights => ({
  receipt: {
    storeName: titleWeight, orderContext: "bold", source: "regular", time: "regular", phone: "regular",
    divider: "regular", header: "regular", items: itemWeight, choices: "regular", amountSummary: "bold",
    paymentSummary: "bold", note: "regular",
  },
  kitchen: {
    printerName: titleWeight, source: "bold", orderContext: "bold", time: "regular", phone: "regular",
    divider: "regular", items: itemWeight, choices: "regular", note: "bold",
  },
});
export type PrinterProfile = {
  id: string;
  name: string;
  /** Explicit role survives editing and is authoritative over legacy mode/printFullOrder inference. */
  purpose?: PrinterPurpose;
  enabled?: boolean;
  printFullOrder?: boolean;
  printHandoverReport?: boolean;
  printOnHold?: boolean;
  printOnReversal?: boolean;
  /** Prefix receipt item names with their category when enabled. */
  showCategoryPrefix?: boolean;
  categoryIds?: string[];
  mode: PrinterMode;
  connection: PrinterConnection;
  /** ESC/POS character mode; TSPL output always remains Big5. */
  fontMode?: PrinterFontMode;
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
  pickupTicketFontSize?: EscPosFontSize;
  handoverReportFontSize?: EscPosFontSize;
  receiptTitleWeight?: EscPosFontWeight;
  receiptItemWeight?: EscPosFontWeight;
  receiptLeftMarginSpaces?: number;
  receiptTopFeedLines?: number;
  /** ESC/POS line spacing in dots, emitted directly as ESC 3 n (default 34). */
  lineSpacingDots?: number;
  lineVisibility?: PrinterLineVisibility;
  lineFontSizes?: PrinterLineFontSizes;
  lineFontWeights?: PrinterLineFontWeights;
  receiptColumnOffsets?: ReceiptColumnOffsets;
  receiptColumnOffsetsVersion?: typeof RECEIPT_COLUMN_POSITION_VERSION;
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

export type PrinterBatchLine = Pick<CartLine, "id" | "productId" | "name" | "unitPrice" | "quantity" | "choices" | "gifted" | "baseUnitPrice"> & { categoryName?: string; note?: string };
export type PrinterBatchJob = {
  id: string;
  profile: PrinterProfile;
  order: Pick<Order, "id" | "number" | "createdAt" | "mode" | "tableName" | "pickupNumber" | "sourceType" | "phoneNumber" | "customerName" | "pickupTime" | "note" | "received" | "change" | "subtotal" | "discountAmount" | "discountLabel"> & { totalAmount: number; storeName?: string; storePhone?: string; storeAddress?: string; sourceLabel?: string; precheckout?: boolean; p2pOrder?: boolean; paymentInfo?: string; invoiceReceipt?: Pick<ElectronicInvoiceOrderSnapshot, "issueStatus" | "mode" | "carrierCode" | "donationCode" | "buyerTaxId" | "invoiceNumber"> };
  lines: PrinterBatchLine[];
  printFullOrder: boolean;
  isReversal?: boolean;
  delegatedFromName?: string;
  ticketType?: "pickup-ticket";
  payloadOverride?: string;
  /** Transient application-layer bytes; electronic-invoice proofs always use their dedicated encoder. */
  payloadBytesOverride?: Uint8Array;
  /** Proof data for a dedicated electronic-invoice printer. */
  einvoice?: {
    preview?: boolean;
    testSample?: boolean;
    sellerName: string;
    invoicePeriod?: string;
    invoiceNumber: string;
    issuedAt: string;
    randomCode: string;
    totalAmount: number;
    sellerTaxId: string;
    buyerTaxId?: string;
    barcodeString: string;
    leftQrString: string;
    rightQrString: string;
    lines?: { name: string; quantity: number; amount: number }[];
  };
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
  integrationMode: "none" | "ecpay" | "amego" | "turnkey" | "service-center";
  providerName: string;
  environment: "test" | "production";
  donationCodes?: { label: string; code: string }[];
  invoiceRangeEndNumber?: string;
  invoiceLowWatermark?: number;
  invoiceRemainingCount?: number;
  invoiceRemainingSource?: "api" | "estimate";
  lastIssuedInvoiceNumber?: string;
};

export type PosState = {
  categories: Category[];
  products: Product[];
  groups: ModifierGroup[];
  /** Latest accepted or locally published menu revision, in Unix milliseconds. */
  menuUpdatedAt?: number;
  /** Optional HQ/helper add-on dictionary retained for cross-device menu interchange. */
  addons?: Addon[];
  /** Plain-text order-level note choices; array order is the display and print order. */
  orderNoteGroups?: OrderNoteGroup[];
  /** Opens the order-note chooser before checkout; missing legacy value defaults to enabled. */
  checkoutOrderNotesEnabled?: boolean;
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
  /** Legacy backup field only; normalizePosState clears it because reprints live in Sales Documents. */
  pendingPrinterJobs?: PendingPrinterJob[];
  /** Historical successful drawer commands retained from older local data; new events live in auditEvents. */
  cashDrawerCommandCount?: number;
  /** Persistent local preference; defaults to enabled for existing installations. */
  autoPrintReceipt?: boolean;
  pickupTicketAutoPrint?: boolean;
  /** Persistent preference; held-order checkout prints only receipt/proof by default. */
  heldOrderReceiptOnly?: boolean;
  /** Local kitchen cutting fallback; an explicit HQ print-template cutMode takes precedence. */
  kitchenCutMode?: "whole-order" | "one-item-one-cut";
  /** External delivery suffix classification, printer assignment and bundle splitting preferences. */
  deliverySmartRouting?: DeliverySmartRoutingSettings;
  /** Persistent local preference; new QR/incoming order alert sound defaults to enabled. */
  scanOrderAlertSoundEnabled?: boolean;
  /** Persistent local preference; red/green scan-order visual alerts default to enabled. */
  scanOrderVisualReminderEnabled?: boolean;
  /** Persistent local preference; the LAN helper/sub-POS endpoints on port 8899 default to disabled. */
  lanDataTransferEnabled?: boolean;
  /** Persistent local preference; manual acceptance is the safe default for legacy state. */
  scanOrderMode?: ScanOrderMode;
  /** Persisted voice/tone selection for incoming scan orders. */
  scanOrderAlertSoundMode?: ScanOrderAlertSoundMode;
  /** Local checkout-only preference; false preserves pickup tickets for dine-in by default. */
  skipDineInPickupTicket?: boolean;
  /** Local checkout-only preference; false preserves TSPL product labels for dine-in by default. */
  skipDineInProductLabels?: boolean;
  /** Persistent preference; defaults to enabled for existing installations. */
  autoOpenCashDrawer?: boolean;
  /** Opening float for the current shift; missing legacy values normalize to zero. */
  shiftOpeningCash?: number;
  /** Remembers whether handover uses USB+email or USB only; skip is always an explicit one-off action. */
  handoverBackupMode?: HandoverBackupMode;
  pickupTicketPrinterId?: string;
  /** Electronic-invoice preferences, migrated from legacy printer settings when loading older local data. */
  einvoiceSettings?: ElectronicInvoiceSettings;
  /** Optional web-only PeerJS ordering/payment preferences persisted with the local POS state. */
  peerOrderingSettings?: PeerOrderingSettings;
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
  invoiceRangeEndNumber: "",
  invoiceLowWatermark: 50,
});
export const createDefaultPeerOrderingSettings = (): PeerOrderingSettings => ({
  enabled: false,
  cashEnabled: true,
  bankTransferEnabled: false,
  bankCode: "",
  bankAccount: "",
  bankHolder: "",
  linePayEnabled: false,
});

export const createDefaultDeliverySmartRoutingSettings = (): DeliverySmartRoutingSettings => ({
  autoSplitBundles: true,
  rules: DEFAULT_DELIVERY_RULES.map((rule) => ({
    id: rule.id,
    name: rule.name,
    suffixes: [...rule.suffixes],
    excludeSuffixes: [...(rule.excludeSuffixes ?? [])],
    enabled: true,
    kitchenPrinterIds: [],
    labelPrinterIds: [],
    printLabel: false,
  })),
});

export function normalizeDeliverySmartRoutingSettings(value: unknown): DeliverySmartRoutingSettings {
  const source = asRecord(value);
  const defaults = createDefaultDeliverySmartRoutingSettings();
  const inputRules = Array.isArray(source.rules) ? source.rules.slice(0, 100) : defaults.rules;
  const rules = inputRules.flatMap((entry): DeliverySmartRoutingRule[] => {
    const rule = asRecord(entry);
    const id = safeText(rule.id, "", 120).trim();
    const fallback = defaults.rules.find((item) => item.id === id);
    const name = safeText(rule.name, fallback?.name ?? "", 100).trim();
    if (!id || !name) return [];
    const cleanTerms = (items: unknown): string[] => Array.isArray(items)
      ? [...new Set(items.slice(0, 200).filter((term): term is string => typeof term === "string")
        .map((term) => term.trim().slice(0, 80)).filter(Boolean))]
      : [];
    return [{
      id,
      name,
      suffixes: cleanTerms(rule.suffixes).length ? cleanTerms(rule.suffixes) : [...(fallback?.suffixes ?? [])],
      excludeSuffixes: cleanTerms(rule.excludeSuffixes),
      enabled: rule.enabled !== false,
      kitchenPrinterIds: Array.isArray(rule.kitchenPrinterIds)
        ? [...new Set(rule.kitchenPrinterIds.filter((printerId): printerId is string => typeof printerId === "string" && printerId.trim().length > 0).map((printerId) => printerId.trim().slice(0, 200)))].slice(0, 100)
        : [],
      labelPrinterIds: Array.isArray(rule.labelPrinterIds)
        ? [...new Set(rule.labelPrinterIds.filter((printerId): printerId is string => typeof printerId === "string" && printerId.trim().length > 0).map((printerId) => printerId.trim().slice(0, 200)))].slice(0, 100)
        : [],
      printLabel: rule.printLabel === true,
    }];
  });
  return { autoSplitBundles: source.autoSplitBundles !== false, rules: rules.length ? rules : defaults.rules };
}

const asRecord = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const safeText = (value: unknown, fallback = "", maxLength = 200) =>
  typeof value === "string" ? value.slice(0, maxLength) : fallback;

function normalizePrinterLineVisibility(value: unknown): PrinterLineVisibility {
  const defaults = createDefaultPrinterLineVisibility();
  const source = asRecord(value);
  const normalizeSection = <T extends Record<string, boolean>>(candidate: unknown, fallback: T): T => {
    const record = asRecord(candidate);
    return Object.fromEntries(Object.entries(fallback).map(([key, defaultValue]) => [
      key,
      typeof record[key] === "boolean" ? record[key] : defaultValue,
    ])) as T;
  };
  return {
    receipt: normalizeSection(source.receipt, defaults.receipt),
    kitchen: normalizeSection(source.kitchen, defaults.kitchen),
  };
}

function normalizePrinterLineFontSizes(
  value: unknown,
  legacyTitleSize: EscPosFontSize,
  legacyItemSize: EscPosFontSize,
  paperWidth: 58 | 80,
): PrinterLineFontSizes {
  const defaults = createDefaultPrinterLineFontSizes(paperWidth);
  defaults.receipt.storeName = legacyTitleSize;
  defaults.kitchen.printerName = legacyTitleSize;
  defaults.receipt.items = legacyItemSize;
  defaults.kitchen.items = legacyItemSize;
  const source = asRecord(value);
  const normalizeSection = <T extends Record<string, EscPosFontSize>>(candidate: unknown, fallback: T): T => {
    const record = asRecord(candidate);
    return Object.fromEntries(Object.entries(fallback).map(([key, defaultValue]) => [
      key,
      record[key] === "standard" || record[key] === "doubleHeight" || record[key] === "doubleWidthHeight"
        ? record[key]
        : defaultValue,
    ])) as T;
  };
  return {
    receipt: normalizeSection(source.receipt, defaults.receipt),
    kitchen: normalizeSection(source.kitchen, defaults.kitchen),
  };
}

function normalizePrinterLineFontWeights(
  value: unknown,
  legacyTitleWeight: EscPosFontWeight,
  legacyItemWeight: EscPosFontWeight,
): PrinterLineFontWeights {
  const defaults = createDefaultPrinterLineFontWeights(legacyTitleWeight, legacyItemWeight);
  const source = asRecord(value);
  const normalizeSection = <T extends Record<string, EscPosFontWeight>>(candidate: unknown, fallback: T): T => {
    const record = asRecord(candidate);
    return Object.fromEntries(Object.entries(fallback).map(([key, defaultValue]) => [
      key,
      record[key] === "bold" || record[key] === "regular" ? record[key] : defaultValue,
    ])) as T;
  };
  return {
    receipt: normalizeSection(source.receipt, defaults.receipt),
    kitchen: normalizeSection(source.kitchen, defaults.kitchen),
  };
}

function normalizeReceiptColumnOffsets(
  value: unknown,
  version: unknown,
  paperWidth: 58 | 80,
): ReceiptColumnOffsets {
  const defaults = createDefaultReceiptColumnOffsets(paperWidth);
  const saved = asRecord(value);
  if (!value || typeof value !== "object") return defaults;

  const legacyDefaults: ReceiptColumnOffsets = {
    standard: { itemName: 0, customization: 2, quantity: 0, subtotal: 0 },
    doubleHeight: { itemName: 0, customization: 2, quantity: 0, subtotal: 0 },
    doubleWidthHeight: { itemName: 0, customization: 2, quantity: 0, subtotal: -2 },
  };
  const keys: EscPosFontSize[] = ["standard", "doubleHeight", "doubleWidthHeight"];
  const fieldKeys: (keyof ReceiptColumnOffsetSet)[] = ["itemName", "customization", "quantity", "subtotal"];
  const savedSet = (size: EscPosFontSize) => asRecord(saved[size]);
  const boundedRaw = (record: Record<string, unknown>, key: keyof ReceiptColumnOffsetSet, fallback: number) => {
    const candidate = record[key];
    return typeof candidate === "number" && Number.isInteger(candidate)
      ? Math.max(-12, Math.min(42, candidate))
      : fallback;
  };
  const isLegacyDefault = keys.every((size) => fieldKeys.every((key) =>
    boundedRaw(savedSet(size), key, legacyDefaults[size][key]) === legacyDefaults[size][key],
  ));

  if (version === RECEIPT_COLUMN_POSITION_VERSION || isLegacyDefault) {
    return Object.fromEntries(keys.map((size) => {
      const values = savedSet(size);
      const normalized = Object.fromEntries(fieldKeys.map((key) => {
        const bounds = getReceiptColumnPositionBounds(size, key, paperWidth);
        const raw = version === RECEIPT_COLUMN_POSITION_VERSION
          ? boundedRaw(values, key, defaults[size][key])
          : defaults[size][key];
        return [key, Math.max(bounds.min, Math.min(bounds.max, raw))];
      })) as ReceiptColumnOffsetSet;
      return [size, normalized];
    })) as ReceiptColumnOffsets;
  }

  const columns = paperWidth === 58 ? 32 : 42;
  return Object.fromEntries(keys.map((size) => {
    const oldScale = size === "doubleWidthHeight" ? 2 : size === "doubleHeight" ? 1.5 : 1;
    const available = Math.max(1, Math.floor(columns / oldScale));
    const baseWidths = paperWidth === 58 ? [18, 5, 7] : [24, 6, 8];
    const [nameWidth, quantityWidth, subtotalWidth] = baseWidths.map((width) => Math.max(1, Math.floor(width / oldScale)));
    const values = savedSet(size);
    const old = {
      itemName: boundedRaw(values, "itemName", legacyDefaults[size].itemName),
      customization: boundedRaw(values, "customization", legacyDefaults[size].customization),
      quantity: boundedRaw(values, "quantity", legacyDefaults[size].quantity),
      subtotal: boundedRaw(values, "subtotal", legacyDefaults[size].subtotal),
    };
    const nameStart = Math.max(0, Math.min(available - 1, old.itemName));
    const quantityBase = size === "doubleWidthHeight" ? Math.max(0, nameWidth - 2) : nameWidth;
    const quantityStart = Math.max(nameStart + 1, Math.min(available - quantityWidth - subtotalWidth, quantityBase + old.quantity));
    const subtotalBase = nameWidth + quantityWidth;
    const subtotalStart = Math.max(quantityStart + quantityWidth, Math.min(available - subtotalWidth, subtotalBase + old.subtotal));
    const newUnitScale = size === "doubleHeight" ? 1.5 : 1;
    const migrated: ReceiptColumnOffsetSet = {
      itemName: Math.round(nameStart * newUnitScale),
      customization: Math.round(Math.max(0, old.customization) * newUnitScale),
      quantity: Math.round(quantityStart * newUnitScale),
      subtotal: Math.round((subtotalStart + subtotalWidth - 1) * newUnitScale),
    };
    for (const key of fieldKeys) {
      if (old[key] === legacyDefaults[size][key]) migrated[key] = defaults[size][key];
    }
    return [size, Object.fromEntries(fieldKeys.map((key) => {
      const bounds = getReceiptColumnPositionBounds(size, key, paperWidth);
      return [key, Math.max(bounds.min, Math.min(bounds.max, migrated[key]))];
    })) as ReceiptColumnOffsetSet];
  })) as ReceiptColumnOffsets;
}

function normalizeElectronicInvoiceSettings(value: unknown): ElectronicInvoiceSettings {
  const source = asRecord(value);
  const legacyProviderName = safeText(source.providerName, "", 200).trim();
  const legacyDescriptor = `${safeText(source.integrationMode, "", 40)} ${legacyProviderName}`.toLowerCase();
  const integrationMode: ElectronicInvoiceSettings["integrationMode"] =
    source.integrationMode === "ecpay" || /ec\s*pay|綠界/.test(legacyDescriptor) ? "ecpay"
      : source.integrationMode === "amego" || /amego|光貿/.test(legacyDescriptor) ? "amego"
        : "none";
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
    integrationMode,
    providerName: integrationMode === "ecpay" ? "綠界（ECPay）" : integrationMode === "amego" ? "光貿（AMEGO）" : "",
    environment: source.environment === "production" ? "production" : "test",
    donationCodes,
    invoiceRangeEndNumber: safeText(source.invoiceRangeEndNumber, "", 8).replace(/[^0-9]/g, "").slice(0, 8),
    invoiceLowWatermark: typeof source.invoiceLowWatermark === "number" && Number.isFinite(source.invoiceLowWatermark)
      ? Math.max(0, Math.min(1_000_000, Math.floor(source.invoiceLowWatermark)))
      : 50,
    ...(typeof source.invoiceRemainingCount === "number" && Number.isSafeInteger(source.invoiceRemainingCount) && source.invoiceRemainingCount >= 0
      ? { invoiceRemainingCount: source.invoiceRemainingCount }
      : {}),
    ...(source.invoiceRemainingSource === "api" || source.invoiceRemainingSource === "estimate"
      ? { invoiceRemainingSource: source.invoiceRemainingSource }
      : {}),
    ...(typeof source.lastIssuedInvoiceNumber === "string" && /^[A-Z]{2}\d{8}$/i.test(source.lastIssuedInvoiceNumber.trim())
      ? { lastIssuedInvoiceNumber: source.lastIssuedInvoiceNumber.trim().toUpperCase() }
      : {}),
  };
}

export function normalizePeerOrderingSettings(value: unknown): PeerOrderingSettings {
  const source = asRecord(value);
  const threshold = source.cashHiddenAtAmount;
  const qrImage = safeText(source.linePayQrImage, "", 500_000);
  return {
    enabled: source.enabled === true,
    cashEnabled: source.cashEnabled !== false,
    ...(typeof threshold === "number" && Number.isFinite(threshold) && threshold > 0 && threshold <= 1_000_000_000
      ? { cashHiddenAtAmount: Math.round(threshold) }
      : {}),
    bankTransferEnabled: source.bankTransferEnabled === true,
    bankCode: safeText(source.bankCode, "", 30).trim(),
    bankAccount: safeText(source.bankAccount, "", 100).trim(),
    bankHolder: safeText(source.bankHolder, "", 100).trim(),
    linePayEnabled: source.linePayEnabled === true,
    ...(qrImage.startsWith("data:image/") ? { linePayQrImage: qrImage } : {}),
  };
}

export function normalizePrinterProfiles(value: unknown): PrinterProfile[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): PrinterProfile[] => {
    const source = asRecord(item);
    if (typeof source.id !== "string" || typeof source.name !== "string") return [];
    const connection: PrinterConnection = source.connection === "network" ? "network" : source.connection === "bluetooth-spp" || source.connection === "bluetooth" ? "bluetooth-spp" : "usb";
    const legacyMode: PrinterMode = source.mode === "tspl" ? "tspl" : "escpos";
    const purpose: PrinterPurpose = source.purpose === "einvoice" ? "einvoice"
      : source.purpose === "receipt" ? "receipt"
        : source.purpose === "kitchen" ? "kitchen"
          : source.purpose === "label" || legacyMode === "tspl" ? "label"
            : source.printFullOrder === true ? "receipt" : "kitchen";
    const mode: PrinterMode = purpose === "label" ? "tspl" : "escpos";
    const port = typeof source.port === "number" && Number.isInteger(source.port) && source.port >= 1 && source.port <= 65535 ? source.port : undefined;
    const paperWidth = source.paperWidth === 58 || source.paperWidth === "58" ? 58 : source.paperWidth === 80 || source.paperWidth === "80" ? 80 : purpose === "einvoice" ? 58 : 80;
    const legacyTitleSize: EscPosFontSize = source.receiptTitleSize === "standard" || source.receiptTitleSize === "doubleHeight" || source.receiptTitleSize === "doubleWidthHeight" ? source.receiptTitleSize : "doubleWidthHeight";
    const legacyItemSize: EscPosFontSize = source.receiptItemSize === "standard" || source.receiptItemSize === "doubleHeight" || source.receiptItemSize === "doubleWidthHeight" ? source.receiptItemSize : "doubleHeight";
    const legacyTitleWeight: EscPosFontWeight = source.receiptTitleWeight === "regular" ? "regular" : "bold";
    const legacyItemWeight: EscPosFontWeight = source.receiptItemWeight === "regular" ? "regular" : "bold";
    const fontMode: PrinterFontMode = source.fontMode === "simplified-gbk" || source.fontMode === "utf8" ? source.fontMode : "traditional-big5";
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
      purpose,
      enabled: typeof source.enabled === "boolean" ? source.enabled : true,
      ...(typeof source.temporaryDelegateToId === "string" && source.temporaryDelegateToId.length <= 200 ? { temporaryDelegateToId: source.temporaryDelegateToId } : {}),
      printFullOrder: source.printFullOrder === true,
      printHandoverReport: source.printHandoverReport === true,
      printOnHold: source.printOnHold === true,
      printOnReversal: source.printOnReversal === true,
      showCategoryPrefix: source.showCategoryPrefix === true,
      categoryIds: Array.isArray(source.categoryIds) ? [...new Set(source.categoryIds.filter((categoryId): categoryId is string => typeof categoryId === "string" && categoryId.length > 0))].slice(0, 500) : [],
      mode,
      connection,
      fontMode,
      lineVisibility: normalizePrinterLineVisibility(source.lineVisibility),
      lineFontSizes: normalizePrinterLineFontSizes(source.lineFontSizes, legacyTitleSize, legacyItemSize, paperWidth),
      lineFontWeights: normalizePrinterLineFontWeights(source.lineFontWeights, legacyTitleWeight, legacyItemWeight),
      receiptColumnOffsets: normalizeReceiptColumnOffsets(source.receiptColumnOffsets, source.receiptColumnOffsetsVersion, paperWidth),
      receiptColumnOffsetsVersion: RECEIPT_COLUMN_POSITION_VERSION,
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
        pickupTicketFontSize: source.pickupTicketFontSize === "standard" || source.pickupTicketFontSize === "doubleHeight" || source.pickupTicketFontSize === "doubleWidthHeight" ? source.pickupTicketFontSize : "standard",
        handoverReportFontSize: source.handoverReportFontSize === "standard" || source.handoverReportFontSize === "doubleHeight" || source.handoverReportFontSize === "doubleWidthHeight" ? source.handoverReportFontSize : "standard",
        receiptTitleSize: source.receiptTitleSize === "standard" || source.receiptTitleSize === "doubleHeight" || source.receiptTitleSize === "doubleWidthHeight" ? source.receiptTitleSize : "doubleWidthHeight",
        receiptItemSize: source.receiptItemSize === "standard" || source.receiptItemSize === "doubleHeight" || source.receiptItemSize === "doubleWidthHeight" ? source.receiptItemSize : "doubleHeight",
        receiptTitleWeight: legacyTitleWeight,
        receiptItemWeight: legacyItemWeight,
        receiptLeftMarginSpaces: typeof source.receiptLeftMarginSpaces === "number" && Number.isInteger(source.receiptLeftMarginSpaces) ? Math.max(0, Math.min(6, source.receiptLeftMarginSpaces)) : 1,
        receiptTopFeedLines: typeof source.receiptTopFeedLines === "number" && Number.isInteger(source.receiptTopFeedLines) ? Math.max(0, Math.min(5, source.receiptTopFeedLines)) : 0,
        lineSpacingDots: typeof source.lineSpacingDots === "number" && Number.isInteger(source.lineSpacingDots) && source.lineSpacingDots >= 24 && source.lineSpacingDots <= 60 ? source.lineSpacingDots : 34,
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

export function normalizePosState(state: PosState): PosState {
  const legacy = state as PosState & Record<string, unknown>;
  const legacyPrinterSettings = asRecord(legacy.printerSettings);
  const cleanState = { ...state } as PosState & Record<string, unknown>;
  delete cleanState.printerSettings;
  delete cleanState.cashDrawerOperations;
  const products = state.products.map((product) => {
    const cleanProduct = { ...product } as Product & Record<string, unknown>;
    return cleanProduct;
  });
  const addons = Array.isArray(legacy.addons) ? legacy.addons.slice(0, 1000).flatMap((entry): Addon[] => {
    if (!entry || typeof entry !== "object") return [];
    const addon = entry as Record<string, unknown>;
    return typeof addon.id === "string" && addon.id.trim() && typeof addon.name === "string" && addon.name.trim()
      && Number.isSafeInteger(addon.price) && Number(addon.price) >= 0
      ? [{ id: addon.id.trim().slice(0, 200), name: addon.name.trim().slice(0, 200), price: Number(addon.price) }] : [];
  }) : [];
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
  const heldQrOrderIds = new Set((Array.isArray(legacy.heldOrders) ? legacy.heldOrders : []).flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const heldOrder = entry as Record<string, unknown>;
    return typeof heldOrder.id === "string" ? [heldOrder.id] : [];
  }));
  const activeQrOrder = state.orders.find((order) => order.id === state.activeQrOrderId && order.source === "qr" && order.status === "已接單")
    ?? state.orders.find((order) => order.source === "qr" && order.status === "已接單" && !heldQrOrderIds.has(order.id));
  const orderNoteGroups = Array.isArray(legacy.orderNoteGroups) ? legacy.orderNoteGroups.slice(0, 200).flatMap((entry): OrderNoteGroup[] => {
    if (!entry || typeof entry !== "object") return [];
    const source = entry as Record<string, unknown>;
    if (typeof source.id !== "string" || !source.id.trim() || typeof source.name !== "string" || !source.name.trim()) return [];
    const options = Array.isArray(source.options) ? source.options.slice(0, 500).flatMap((option): OrderNoteOption[] => {
      if (!option || typeof option !== "object") return [];
      const item = option as Record<string, unknown>;
      return typeof item.id === "string" && item.id.trim() && typeof item.name === "string" && item.name.trim() ? [{
        id: item.id.trim(),
        name: item.name.trim().slice(0, 120),
        ...(Number.isSafeInteger(item.price) && Number(item.price) > 0 ? { price: Number(item.price) } : {}),
      }] : [];
    }) : [];
    const maxSelect = Number.isSafeInteger(source.maxSelect) && Number(source.maxSelect) > 0 ? Number(source.maxSelect) : undefined;
    return [{ id: source.id.trim(), name: source.name.trim().slice(0, 80), multi: source.multi === true, ...(maxSelect ? { maxSelect } : {}), options }];
  }) : [];
  return {
    ...cleanState,
    menuUpdatedAt: Number.isFinite(legacy.menuUpdatedAt) && Number(legacy.menuUpdatedAt) >= 0 ? Number(legacy.menuUpdatedAt) : undefined,
    products,
    addons,
    emailGroups: Array.isArray(groups) && groups.length === 2
      ? [String(groups[0] ?? ""), String(groups[1] ?? "")]
      : createDefaultEmailGroups(),
    handoverRecords: Array.isArray(state.handoverRecords) ? state.handoverRecords : [],
    employees: Array.isArray(state.employees) ? state.employees.filter((employee) => employee && typeof employee.id === "string" && typeof employee.employeeNumber === "string" && typeof employee.name === "string") : [],
    attendanceRecords: Array.isArray(state.attendanceRecords) ? state.attendanceRecords.filter((record) => record && typeof record.id === "string" && typeof record.employeeId === "string" && typeof record.clockIn === "string" && (record.clockOut === undefined || typeof record.clockOut === "string")) : [],
    auditEvents: Array.isArray(state.auditEvents) ? state.auditEvents.filter((event) => event && typeof event.id === "string" && typeof event.occurredAt === "string" && typeof event.employeeId === "string" && typeof event.employeeName === "string" && typeof event.action === "string" && typeof event.summary === "string") : [],
    heldOrders: Array.isArray(legacy.heldOrders) ? legacy.heldOrders as HeldOrder[] : [],
    orderNoteGroups,
    checkoutOrderNotesEnabled: typeof legacy.checkoutOrderNotesEnabled === "boolean" ? legacy.checkoutOrderNotesEnabled : true,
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
    pendingPrinterJobs: [],
    autoPrintReceipt: typeof legacy.autoPrintReceipt === "boolean" ? legacy.autoPrintReceipt : true,
    pickupTicketAutoPrint: typeof legacy.pickupTicketAutoPrint === "boolean" ? legacy.pickupTicketAutoPrint : true,
    heldOrderReceiptOnly: legacy.heldOrderReceiptOnly !== false,
    kitchenCutMode: ((legacy as Record<string, unknown>).kitchenCutMode === "one-item-one-cut" || (legacy as Record<string, unknown>).kitchenCutMode === "per-item" || (legacy as Record<string, unknown>).kitchenCutMode === "per_item" || (legacy as Record<string, unknown>).kitchenCutMode === "one_per_item") ? "one-item-one-cut" : "whole-order",
    deliverySmartRouting: normalizeDeliverySmartRoutingSettings(legacy.deliverySmartRouting),
    scanOrderAlertSoundEnabled: legacy.scanOrderAlertSoundEnabled !== false,
    scanOrderVisualReminderEnabled: legacy.scanOrderVisualReminderEnabled !== false,
    lanDataTransferEnabled: legacy.lanDataTransferEnabled === true,
    scanOrderMode: legacy.scanOrderMode === "automatic" ? "automatic" : "manual",
    scanOrderAlertSoundMode: typeof legacy.scanOrderAlertSoundMode === "string" && ["voice1", "voice2", "doorbell", "kitchen"].includes(legacy.scanOrderAlertSoundMode) ? legacy.scanOrderAlertSoundMode as ScanOrderAlertSoundMode : "voice1",
    skipDineInPickupTicket: legacy.skipDineInPickupTicket === true,
    skipDineInProductLabels: legacy.skipDineInProductLabels === true,
    autoOpenCashDrawer: legacy.autoOpenCashDrawer !== false,
    shiftOpeningCash: Number.isFinite(legacy.shiftOpeningCash) && Number(legacy.shiftOpeningCash) >= 0 ? Math.round(Number(legacy.shiftOpeningCash)) : 0,
    handoverBackupMode: legacy.handoverBackupMode === "usb-email" ? "usb-email" : "usb-only",
    pickupTicketPrinterId: typeof legacy.pickupTicketPrinterId === "string" ? legacy.pickupTicketPrinterId.slice(0, 200) : "",
    einvoiceSettings: normalizeElectronicInvoiceSettings(state.einvoiceSettings ?? legacyPrinterSettings.invoice),
    peerOrderingSettings: normalizePeerOrderingSettings(state.peerOrderingSettings),
  };
}

export const emptyPosState: PosState = {
  categories: [],
  products: [],
  groups: [],
  addons: [],
  orderNoteGroups: [],
  checkoutOrderNotesEnabled: true,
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
  pickupTicketAutoPrint: true,
  heldOrderReceiptOnly: true,
  kitchenCutMode: "whole-order",
  deliverySmartRouting: createDefaultDeliverySmartRoutingSettings(),
  scanOrderAlertSoundEnabled: true,
  scanOrderVisualReminderEnabled: true,
  lanDataTransferEnabled: false,
  scanOrderMode: "manual",
  scanOrderAlertSoundMode: "voice1",
  skipDineInPickupTicket: false,
  skipDineInProductLabels: false,
  autoOpenCashDrawer: true,
  shiftOpeningCash: 0,
  handoverBackupMode: "usb-only",
  pickupTicketPrinterId: "",
  einvoiceSettings: createDefaultElectronicInvoiceSettings(),
  peerOrderingSettings: createDefaultPeerOrderingSettings(),
};
export const calculateModifierUnitPrice = (baseUnitPrice: number, choices: readonly Pick<Choice, "unitPrice" | "quantity">[], gifted = false) =>
  (gifted ? 0 : baseUnitPrice) + choices.reduce((sum, choice) => sum + choice.unitPrice * choice.quantity, 0);
export const lineUnitTotal = (line: CartLine) => calculateModifierUnitPrice(line.unitPrice, line.choices);
export const lineTotal = (line: CartLine) => lineUnitTotal(line) * line.quantity;
export const cartTotal = (lines: CartLine[]) => lines.reduce((sum, line) => sum + lineTotal(line), 0);
export const money = (value: number) => `NT$ ${Math.round(value).toLocaleString("zh-TW")}`;
