export type Category = { id: string; name: string; color: string; sort: number };
export type Option = { id: string; name: string; price: number };
export type ModifierGroup = { id: string; name: string; required: boolean; multi: boolean; options: Option[] };
export type Product = { id: string; name: string; subtitle: string; price: number; categoryId: string; imageUri?: string; groupIds: string[]; active: boolean };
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
export type PrinterPurpose = "receipt" | "kitchen" | "label";
export type PrinterConnection = "usb" | "bluetooth-spp" | "network";
export type PrinterTextEncoding = "UTF-8" | "Big5" | "GB18030";
export type ProductLabelTemplate = {
  showProductName: boolean;
  showPrice: boolean;
  showBarcode: boolean;
  fontSize: ProductDisplayFontSize;
  alignment: "left" | "center" | "right";
};
export type PrinterProfile = {
  id: string;
  name: string;
  model: string;
  purpose: PrinterPurpose;
  connection: PrinterConnection;
  host?: string;
  port?: number;
  bluetoothName?: string;
  bluetoothAddress?: string;
  usbDeviceName?: string;
  paperWidth?: 58 | 80;
  encoding: PrinterTextEncoding;
  codePage?: number;
  labelSize?: "35x25" | "40x30";
  labelTemplate?: ProductLabelTemplate;
};

export type ElectronicInvoiceSettings = {
  integrationMode: "none" | "turnkey" | "service-center";
  providerName: string;
  environment: "test" | "production";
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
  /** Optional in persisted legacy state and backups before v22; normalized to an empty local printer list. */
  printerProfiles?: PrinterProfile[];
  /** Electronic-invoice preferences, migrated from legacy printer settings when loading older local data. */
  einvoiceSettings?: ElectronicInvoiceSettings;
};

export const createDefaultEmailGroups = (): EmailRecipientGroups => ["", ""];
export const createDefaultMerchantProfile = (): MerchantProfile => ({ businessName: "", contactName: "", phone: "", email: "", address: "", taxId: "" });
export const createDefaultProductDisplayPreferences = (): ProductDisplayPreferences => ({ showImages: true, fontSize: "medium" });
export const createDefaultScreenDisplayPreferences = (): ScreenDisplayPreferences => ({ density: "standard", orientation: "landscape" });
export const normalizeScreenDensity = (value: unknown): ScreenDensity =>
  value === "compact" || value === "comfortable" ? value : "standard";
export const normalizeScreenOrientation = (value: unknown): ScreenOrientationPreference =>
  value === "portrait" ? "portrait" : "landscape";
export const createDefaultProductLabelTemplate = (): ProductLabelTemplate => ({
  showProductName: true,
  showPrice: true,
  showBarcode: true,
  fontSize: "small",
  alignment: "left",
});
export const createDefaultElectronicInvoiceSettings = (): ElectronicInvoiceSettings => ({
  integrationMode: "none",
  providerName: "",
  environment: "test",
});

const asRecord = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const safeText = (value: unknown, fallback = "", maxLength = 200) =>
  typeof value === "string" ? value.slice(0, maxLength) : fallback;

function normalizeElectronicInvoiceSettings(value: unknown): ElectronicInvoiceSettings {
  const source = asRecord(value);
  return {
    integrationMode: source.integrationMode === "turnkey" || source.integrationMode === "service-center" ? source.integrationMode : "none",
    providerName: safeText(source.providerName),
    environment: source.environment === "production" ? "production" : "test",
  };
}

function normalizeProductLabelTemplate(value: unknown): ProductLabelTemplate {
  const source = asRecord(value);
  const defaults = createDefaultProductLabelTemplate();
  return {
    showProductName: typeof source.showProductName === "boolean" ? source.showProductName : defaults.showProductName,
    showPrice: typeof source.showPrice === "boolean" ? source.showPrice : defaults.showPrice,
    showBarcode: typeof source.showBarcode === "boolean" ? source.showBarcode : defaults.showBarcode,
    fontSize: source.fontSize === "medium" || source.fontSize === "large" ? source.fontSize : "small",
    alignment: source.alignment === "center" || source.alignment === "right" ? source.alignment : "left",
  };
}

function normalizePrinterProfiles(value: unknown): PrinterProfile[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): PrinterProfile[] => {
    const source = asRecord(item);
    if (typeof source.id !== "string" || typeof source.name !== "string" || typeof source.model !== "string") return [];
    const connection: PrinterConnection = source.connection === "network" || source.connection === "bluetooth-spp" ? source.connection : "usb";
    const purpose: PrinterPurpose = source.purpose === "kitchen" || source.purpose === "label" ? source.purpose : "receipt";
    const encoding: PrinterTextEncoding = source.encoding === "UTF-8" || source.encoding === "GB18030" ? source.encoding : "Big5";
    const port = typeof source.port === "number" && Number.isInteger(source.port) && source.port >= 1 && source.port <= 65535 ? source.port : undefined;
    const codePage = typeof source.codePage === "number" && Number.isInteger(source.codePage) && source.codePage >= 0 && source.codePage <= 255 ? source.codePage : undefined;
    return [{
      id: source.id.slice(0, 200),
      name: source.name.slice(0, 200),
      model: source.model.slice(0, 200),
      purpose,
      connection,
      ...(typeof source.host === "string" ? { host: source.host.slice(0, 100) } : {}),
      ...(port === undefined ? {} : { port }),
      ...(typeof source.bluetoothName === "string" ? { bluetoothName: source.bluetoothName.slice(0, 200) } : {}),
      ...(typeof source.bluetoothAddress === "string" ? { bluetoothAddress: source.bluetoothAddress.slice(0, 100) } : {}),
      ...(typeof source.usbDeviceName === "string" ? { usbDeviceName: source.usbDeviceName.slice(0, 300) } : {}),
      ...(source.paperWidth === 58 || source.paperWidth === 80 ? { paperWidth: source.paperWidth } : {}),
      encoding,
      ...(codePage === undefined ? {} : { codePage }),
      ...(source.labelSize === "35x25" || source.labelSize === "40x30" ? { labelSize: source.labelSize } : {}),
      ...(purpose === "label" ? { labelTemplate: normalizeProductLabelTemplate(source.labelTemplate) } : {}),
    }];
  }).slice(0, 100);
}

export function normalizePosState(state: PosState): PosState {
  const legacy = state as PosState & Record<string, unknown>;
  const legacyPrinterSettings = asRecord(legacy.printerSettings);
  const cleanState = { ...state } as PosState & Record<string, unknown>;
  delete cleanState.printerSettings;
  delete cleanState.cashDrawerCommandCount;
  delete cleanState.cashDrawerOperations;
  const products = state.products.map((product) => {
    const cleanProduct = { ...product } as Product & Record<string, unknown>;
    delete cleanProduct.printLabel;
    return cleanProduct;
  });
  const groups = state.emailGroups;
  const profile = state.merchantProfile;
  const display = state.productDisplay;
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
    activeQrOrderId: activeQrOrder?.id,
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
    printerProfiles: normalizePrinterProfiles(legacy.printerProfiles),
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
  merchantProfile: createDefaultMerchantProfile(),
  productDisplay: createDefaultProductDisplayPreferences(),
  screenDisplay: createDefaultScreenDisplayPreferences(),
  printerProfiles: [],
  einvoiceSettings: createDefaultElectronicInvoiceSettings(),
};
export const lineUnitTotal = (line: CartLine) => line.unitPrice + line.choices.reduce((sum, choice) => sum + choice.unitPrice * choice.quantity, 0);
export const lineTotal = (line: CartLine) => lineUnitTotal(line) * line.quantity;
export const cartTotal = (lines: CartLine[]) => lines.reduce((sum, line) => sum + lineTotal(line), 0);
export const money = (value: number) => `NT$ ${Math.round(value).toLocaleString("zh-TW")}`;
