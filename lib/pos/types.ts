export type Category = { id: string; name: string; color: string; sort: number };
export type Option = { id: string; name: string; price: number };
export type ModifierGroup = { id: string; name: string; required: boolean; multi: boolean; options: Option[] };
export type Product = { id: string; name: string; subtitle: string; price: number; categoryId: string; imageUri?: string; groupIds: string[]; active: boolean; printLabel?: boolean };
export type Choice = { groupId: string; groupName: string; optionId: string; optionName: string; unitPrice: number; quantity: number };
export type CartLine = { id: string; productId: string; name: string; unitPrice: number; quantity: number; choices: Choice[] };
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
export type Employee = { id: string; employeeNumber: string; name: string; active?: boolean };
export type AttendanceRecord = { id: string; employeeId: string; clockIn: string; clockOut?: string };
export type MerchantProfile = { businessName: string; contactName: string; phone: string; email: string; address: string; taxId: string };
export type ProductDisplayFontSize = "small" | "medium" | "large";
export type ProductDisplayPreferences = { showImages: boolean; fontSize: ProductDisplayFontSize };
export type ScreenDensity = "compact" | "standard" | "comfortable";
export type ScreenOrientationPreference = "landscape" | "portrait";
export type ScreenDisplayPreferences = { density: ScreenDensity; orientation: ScreenOrientationPreference };

export type PrinterConnectionType = "unset" | "network" | "bluetooth" | "bluetooth-ble" | "usb" | "serial";
export type PrinterProtocol = "unknown" | "escpos" | "epos" | "tspl" | "vendor";
export type PrinterPaperWidth = "58" | "80";
export type SerialPrinterSettings = { portName: string; baudRate: string; dataBits: string; parity: string; stopBits: string; flowControl: string };
export type PrintAlignment = "left" | "center" | "right";
export type PrinterFontSize = "small" | "medium" | "large";
export type LabelSize = "35x25" | "40x30";
export type PrinterDevice = {
  id: string;
  name: string;
  brand: string;
  model: string;
  paperWidth: PrinterPaperWidth;
  connection: PrinterConnectionType;
  protocol: PrinterProtocol;
  /** Optional ESC t n character-table index; printer-vendor/model specific. */
  escposCodePage?: number;
  bleServiceUuid?: string;
  bleCharacteristicUuid?: string;
  address: string;
  port: number | null;
  serialSettings?: SerialPrinterSettings;
  usbDeviceName?: string;
  usbVendorId?: number;
  usbProductId?: number;
  usbSerialNumber?: string;
};
export type PrinterLayout = {
  fontSize: PrinterFontSize;
  productFontSize: PrinterFontSize;
  customizationFontSize: PrinterFontSize;
  alignment: PrintAlignment;
  horizontalOffsetMm: number;
  verticalOffsetMm: number;
};
export type KitchenPrinterRoute = { id: string; deviceId: string; categoryIds: string[]; productIds: string[] };
export type PrinterSettings = {
  devices: PrinterDevice[];
  receipt: { deviceId: string | null; outputMode: "receipt" | "invoice" | "both"; autoPrintEnabled: boolean; layout: PrinterLayout };
  kitchen: { routes: KitchenPrinterRoute[]; layout: PrinterLayout };
  label: { deviceId: string | null; size: LabelSize; layout: PrinterLayout };
  invoice: { integrationMode: "none" | "turnkey" | "service-center"; providerName: string; environment: "test" | "production" };
};
export type PrinterJobResult = { label: string; success: boolean; message: string };
export type CashDrawerOperation = {
  id: string;
  recordedAt: string;
  trigger: "manual" | "after_receipt";
  orderId?: string;
  deviceId?: string;
  result: "sent" | "failed" | "unsupported";
  message: string;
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
  /** ID of the accepted unpaid QR order currently loaded in the cashier cart. */
  activeQrOrderId?: string;
  /** Optional in persisted legacy state and backups before v6; normalized to blank local fields. */
  merchantProfile?: MerchantProfile;
  /** Optional in persisted legacy state and backups before v7; normalized to visible images and medium text. */
  productDisplay?: ProductDisplayPreferences;
  /** Optional in persisted legacy state and backups before v19; missing density defaults to standard and orientation to landscape. */
  screenDisplay?: ScreenDisplayPreferences;
  /** Optional in persisted legacy state and backups before v8; normalized to unverified local printer settings. */
  printerSettings?: PrinterSettings;
  /** Number of drawer commands accepted by the printer transport; this is not a physical-open sensor count. */
  cashDrawerCommandCount?: number;
  /** Recent locally stored manual and post-receipt drawer command attempts. */
  cashDrawerOperations?: CashDrawerOperation[];
};

export const createDefaultEmailGroups = (): EmailRecipientGroups => ["", ""];
export const createDefaultMerchantProfile = (): MerchantProfile => ({ businessName: "", contactName: "", phone: "", email: "", address: "", taxId: "" });
export const createDefaultProductDisplayPreferences = (): ProductDisplayPreferences => ({ showImages: true, fontSize: "medium" });
export const createDefaultScreenDisplayPreferences = (): ScreenDisplayPreferences => ({ density: "standard", orientation: "landscape" });
export const normalizeScreenDensity = (value: unknown): ScreenDensity =>
  value === "compact" || value === "comfortable" ? value : "standard";
export const normalizeScreenOrientation = (value: unknown): ScreenOrientationPreference =>
  value === "portrait" ? "portrait" : "landscape";
export const createEmptySerialPrinterSettings = (): SerialPrinterSettings => ({ portName: "", baudRate: "", dataBits: "", parity: "", stopBits: "", flowControl: "" });
export const createDefaultPrinterLayout = (): PrinterLayout => ({
  fontSize: "medium",
  productFontSize: "medium",
  customizationFontSize: "medium",
  alignment: "left",
  horizontalOffsetMm: 0,
  verticalOffsetMm: 0,
});

const defaultDevice = (id: string, name: string, brand: string, model: string): PrinterDevice => ({
  id,
  name,
  brand,
  model,
  paperWidth: "80",
  connection: "unset",
  address: "",
  port: null,
  protocol: "unknown",
});

export const createDefaultPrinterSettings = (): PrinterSettings => ({
  devices: [
    { ...defaultDevice("printer-tm-m30", "EPSON TM-m30", "EPSON", "TM-m30"), protocol: "epos" },
  ],
  receipt: { deviceId: "printer-tm-m30", outputMode: "receipt", autoPrintEnabled: true, layout: createDefaultPrinterLayout() },
  kitchen: {
    routes: [{ id: "kitchen-route-tm-m30", deviceId: "printer-tm-m30", categoryIds: [], productIds: [] }],
    layout: createDefaultPrinterLayout(),
  },
  label: { deviceId: null, size: "35x25", layout: createDefaultPrinterLayout() },
  invoice: { integrationMode: "none", providerName: "", environment: "test" },
});

const asRecord = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const safeText = (value: unknown, fallback = "", maxLength = 200) =>
  typeof value === "string" ? value.slice(0, maxLength) : fallback;
const fontSizeOrDefault = (value: unknown): PrinterFontSize =>
  value === "small" || value === "large" ? value : "medium";
const alignmentOrDefault = (value: unknown): PrintAlignment =>
  value === "center" || value === "right" ? value : "left";
const offsetOrDefault = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? Math.max(-50, Math.min(50, value)) : 0;

function normalizePrinterLayout(value: unknown): PrinterLayout {
  const source = asRecord(value);
  return {
    fontSize: fontSizeOrDefault(source.fontSize),
    productFontSize: fontSizeOrDefault(source.productFontSize),
    customizationFontSize: fontSizeOrDefault(source.customizationFontSize),
    alignment: alignmentOrDefault(source.alignment),
    horizontalOffsetMm: offsetOrDefault(source.horizontalOffsetMm),
    verticalOffsetMm: offsetOrDefault(source.verticalOffsetMm),
  };
}

function normalizePrinterDevice(value: unknown): PrinterDevice | null {
  const source = asRecord(value);
  if (typeof source.id !== "string" || !source.id.trim()) return null;
  const connection: PrinterConnectionType = source.connection === "network" || source.connection === "bluetooth" || source.connection === "bluetooth-ble" || source.connection === "usb" || source.connection === "serial"
    ? source.connection
    : "unset";
  const port = typeof source.port === "number" && Number.isInteger(source.port) && source.port >= 1 && source.port <= 65535
    ? source.port
    : null;
  const protocol = source.protocol === "escpos" || source.protocol === "epos" || source.protocol === "tspl" || source.protocol === "vendor" ? source.protocol : "unknown";
  const serialSource = asRecord(source.serialSettings);
  const hasSerialSettings = source.serialSettings !== null && typeof source.serialSettings === "object" && !Array.isArray(source.serialSettings);
  const serialSettings = connection === "serial" || hasSerialSettings ? {
    portName: safeText(serialSource.portName, "", 200),
    baudRate: safeText(serialSource.baudRate, "", 32),
    dataBits: safeText(serialSource.dataBits, "", 16),
    parity: safeText(serialSource.parity, "", 32),
    stopBits: safeText(serialSource.stopBits, "", 16),
    flowControl: safeText(serialSource.flowControl, "", 32),
  } : undefined;
  return {
    id: source.id.slice(0, 200),
    name: safeText(source.name, "印表機"),
    brand: safeText(source.brand),
    model: safeText(source.model),
    paperWidth: source.paperWidth === "58" ? "58" : "80",
    connection,
    protocol,
    ...(typeof source.escposCodePage === "number" && Number.isInteger(source.escposCodePage) && source.escposCodePage >= 0 && source.escposCodePage <= 255
      ? { escposCodePage: source.escposCodePage }
      : {}),
    ...(typeof source.bleServiceUuid === "string" ? { bleServiceUuid: source.bleServiceUuid.slice(0, 100) } : {}),
    ...(typeof source.bleCharacteristicUuid === "string" ? { bleCharacteristicUuid: source.bleCharacteristicUuid.slice(0, 100) } : {}),
    address: safeText(source.address, "", 300),
    port,
    ...(serialSettings ? { serialSettings } : {}),
    ...(typeof source.usbDeviceName === "string" ? { usbDeviceName: source.usbDeviceName.slice(0, 300) } : {}),
    ...(typeof source.usbVendorId === "number" && Number.isInteger(source.usbVendorId) && source.usbVendorId >= 0 && source.usbVendorId <= 65535 ? { usbVendorId: source.usbVendorId } : {}),
    ...(typeof source.usbProductId === "number" && Number.isInteger(source.usbProductId) && source.usbProductId >= 0 && source.usbProductId <= 65535 ? { usbProductId: source.usbProductId } : {}),
    ...(typeof source.usbSerialNumber === "string" ? { usbSerialNumber: source.usbSerialNumber.slice(0, 300) } : {}),
  };
}

export function normalizePrinterSettings(value: unknown): PrinterSettings {
  const defaults = createDefaultPrinterSettings();
  const source = asRecord(value);
  const rawDevices = Array.isArray(source.devices) ? source.devices : defaults.devices;
  const devices = rawDevices.map(normalizePrinterDevice)
    .filter((device): device is PrinterDevice => device !== null)
    .filter((device) => !(device.id === "printer-ck710" && device.name === "CK-710" && device.model === "CK-710"))
    .slice(0, 50);
  const effectiveDevices = devices;
  const deviceIds = new Set(effectiveDevices.map((device) => device.id));
  const receiptSource = asRecord(source.receipt);
  const kitchenSource = asRecord(source.kitchen);
  const labelSource = asRecord(source.label);
  const invoiceSource = asRecord(source.invoice);
  const receiptId = typeof receiptSource.deviceId === "string" && deviceIds.has(receiptSource.deviceId) ? receiptSource.deviceId : null;
  const rawRoutes = Array.isArray(kitchenSource.routes) ? kitchenSource.routes : defaults.kitchen.routes;
  const routes = rawRoutes.flatMap((rawRoute, index) => {
    const route = asRecord(rawRoute);
    if (typeof route.deviceId !== "string" || !deviceIds.has(route.deviceId)) return [];
    return [{
      id: safeText(route.id, `kitchen-route-${index + 1}`),
      deviceId: route.deviceId,
      categoryIds: Array.isArray(route.categoryIds) ? route.categoryIds.filter((id): id is string => typeof id === "string").slice(0, 1000) : [],
      productIds: Array.isArray(route.productIds) ? route.productIds.filter((id): id is string => typeof id === "string").slice(0, 10000) : [],
    }];
  }).slice(0, 50);
  const labelId = typeof labelSource.deviceId === "string" && deviceIds.has(labelSource.deviceId) ? labelSource.deviceId : null;
  return {
    devices: effectiveDevices,
    receipt: {
      deviceId: receiptSource.deviceId === null ? null : receiptId ?? (deviceIds.has(defaults.receipt.deviceId ?? "") ? defaults.receipt.deviceId : null),
      outputMode: receiptSource.outputMode === "invoice" || receiptSource.outputMode === "both" ? receiptSource.outputMode : "receipt",
      autoPrintEnabled: typeof receiptSource.autoPrintEnabled === "boolean" ? receiptSource.autoPrintEnabled : true,
      layout: normalizePrinterLayout(receiptSource.layout),
    },
    kitchen: {
      routes: Array.isArray(kitchenSource.routes) ? routes : defaults.kitchen.routes,
      layout: normalizePrinterLayout(kitchenSource.layout),
    },
    label: {
      deviceId: labelId,
      size: labelSource.size === "40x30" ? "40x30" : "35x25",
      layout: normalizePrinterLayout(labelSource.layout),
    },
    invoice: {
      integrationMode: invoiceSource.integrationMode === "turnkey" || invoiceSource.integrationMode === "service-center" ? invoiceSource.integrationMode : "none",
      providerName: safeText(invoiceSource.providerName, "", 200),
      environment: invoiceSource.environment === "production" ? "production" : "test",
    },
  };
}

export function normalizePosState(state: PosState): PosState {
  const groups = state.emailGroups;
  const profile = state.merchantProfile;
  const display = state.productDisplay;
  const activeQrOrder = state.orders.find((order) => order.id === state.activeQrOrderId && order.source === "qr" && order.status === "已接單")
    ?? state.orders.find((order) => order.source === "qr" && order.status === "已接單");
  const cashDrawerOperations = Array.isArray(state.cashDrawerOperations)
    ? state.cashDrawerOperations.filter((operation) => operation && typeof operation.id === "string" && typeof operation.recordedAt === "string"
      && (operation.trigger === "manual" || operation.trigger === "after_receipt")
      && (operation.result === "sent" || operation.result === "failed" || operation.result === "unsupported")
      && typeof operation.message === "string").slice(0, 1000)
    : [];
  return {
    ...state,
    products: state.products.map((product) => ({ ...product, printLabel: typeof product.printLabel === "boolean" ? product.printLabel : false })),
    emailGroups: Array.isArray(groups) && groups.length === 2
      ? [String(groups[0] ?? ""), String(groups[1] ?? "")]
      : createDefaultEmailGroups(),
    handoverRecords: Array.isArray(state.handoverRecords) ? state.handoverRecords : [],
    employees: Array.isArray(state.employees) ? state.employees.filter((employee) => employee && typeof employee.id === "string" && typeof employee.employeeNumber === "string" && typeof employee.name === "string") : [],
    attendanceRecords: Array.isArray(state.attendanceRecords) ? state.attendanceRecords.filter((record) => record && typeof record.id === "string" && typeof record.employeeId === "string" && typeof record.clockIn === "string" && (record.clockOut === undefined || typeof record.clockOut === "string")) : [],
    activeQrOrderId: activeQrOrder?.id,
    cashDrawerCommandCount: Number.isSafeInteger(state.cashDrawerCommandCount) && (state.cashDrawerCommandCount ?? -1) >= 0
      ? state.cashDrawerCommandCount
      : cashDrawerOperations.filter((operation) => operation.result === "sent").length,
    cashDrawerOperations,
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
      fontSize: display?.fontSize === "small" || display?.fontSize === "large" ? display.fontSize : "medium",
    },
    screenDisplay: {
      density: normalizeScreenDensity(state.screenDisplay?.density),
      orientation: normalizeScreenOrientation(state.screenDisplay?.orientation),
    },
    printerSettings: normalizePrinterSettings(state.printerSettings),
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
  merchantProfile: createDefaultMerchantProfile(),
  productDisplay: createDefaultProductDisplayPreferences(),
  screenDisplay: createDefaultScreenDisplayPreferences(),
  printerSettings: createDefaultPrinterSettings(),
  cashDrawerCommandCount: 0,
  cashDrawerOperations: [],
};
export const lineUnitTotal = (line: CartLine) => line.unitPrice + line.choices.reduce((sum, choice) => sum + choice.unitPrice * choice.quantity, 0);
export const lineTotal = (line: CartLine) => lineUnitTotal(line) * line.quantity;
export const cartTotal = (lines: CartLine[]) => lines.reduce((sum, line) => sum + lineTotal(line), 0);
export const money = (value: number) => `NT$ ${Math.round(value).toLocaleString("zh-TW")}`;
