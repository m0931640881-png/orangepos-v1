import { z } from "zod";
import { normalizePosState, type PosState } from "./types";

export const POS_BACKUP_FORMAT = "orangepos-local-backup";
export const POS_BACKUP_VERSION = 39;
export const MAX_BACKUP_CHARACTERS = 64 * 1024 * 1024;

export function isDeviceLocalBackupTreeUri(uri: string): boolean {
  return /^content:\/\/com\.android\.externalstorage\.documents\/tree\//i.test(uri);
}

const id = z.string().min(1).max(200);
const amount = z.number().finite().min(0);
const modifierPrice = z.number().int().min(-100_000_000).max(100_000_000);
const choiceSchema = z.object({
  groupId: id,
  groupName: z.string(),
  optionId: id,
  optionName: z.string(),
  unitPrice: modifierPrice,
  quantity: z.number().int().positive(),
  displayText: z.string().max(200).optional(),
}).strict();
const lineSchema = z.object({
  id,
  productId: id,
  name: z.string(),
  categoryName: z.string().max(200).optional(),
  unitPrice: amount,
  quantity: z.number().int().positive(),
  gifted: z.boolean().optional(),
  baseUnitPrice: amount.optional(),
  choices: z.array(choiceSchema).max(100),
}).strict();
const orderStatusSchema = z.enum(["待接單", "已接單", "已結帳", "已反結帳", "已退貨"]);
const employeeRoleSchema = z.enum(["owner", "manager", "cashier", "viewer"]);
const auditEventSchema = z.object({
  id,
  occurredAt: z.string().datetime(),
  employeeId: id,
  employeeName: z.string().min(1).max(200),
  role: employeeRoleSchema,
  action: z.enum(["employee.create", "employee.disable", "employee.restore", "employee.role.change", "price.change", "order.checkout", "order.void", "order.return", "refund.record", "qr.reject", "handover.record", "settings.change", "backup.restore", "cash-drawer.command", "order.fulfillment", "attendance.adjust"]),
  summary: z.string().max(2000),
  targetType: z.string().max(100).optional(),
  targetId: z.string().max(200).optional(),
  reason: z.string().max(2000).optional(),
  before: z.string().max(10000).optional(),
  after: z.string().max(10000).optional(),
  result: z.enum(["success", "failed", "unsupported"]).optional(),
}).strict();
const cashDrawerOperationSchema = z.object({
  id,
  recordedAt: z.string().datetime(),
  trigger: z.enum(["manual", "after_receipt"]),
  orderId: id.optional(),
  deviceId: id.optional(),
  result: z.enum(["sent", "failed", "unsupported"]),
  message: z.string().max(1000),
}).strict();
const fontSizeSchema = z.enum(["small", "medium", "large"]);
const printerFontWeightSchema = z.enum(["bold", "regular"]);
const productDisplayFontSizeSchema = z.enum(["small", "medium", "large", "extraLarge", "xxLarge"]);
const printerLayoutSchema = z.object({
  fontSize: fontSizeSchema,
  productFontSize: fontSizeSchema,
  customizationFontSize: fontSizeSchema,
  alignment: z.enum(["left", "center", "right"]),
  horizontalOffsetMm: z.number().finite().min(-50).max(50),
  verticalOffsetMm: z.number().finite().min(-50).max(50),
}).strict();
const printerDeviceSchema = z.object({
  id,
  name: z.string().max(200),
  brand: z.string().max(200),
  model: z.string().max(200),
  paperWidth: z.enum(["58", "80"]).optional(),
  connection: z.enum(["unset", "network", "bluetooth", "bluetooth-ble", "usb", "serial"]),
  protocol: z.enum(["unknown", "escpos", "epos", "tspl", "vendor"]).optional(),
  bleServiceUuid: z.string().max(100).optional(),
  bleCharacteristicUuid: z.string().max(100).optional(),
  address: z.string().max(300),
  port: z.number().int().min(1).max(65535).nullable(),
  usbDeviceName: z.string().max(300).optional(),
  usbVendorId: z.number().int().min(0).max(65535).optional(),
  usbProductId: z.number().int().min(0).max(65535).optional(),
  usbSerialNumber: z.string().max(300).optional(),
  serialSettings: z.object({
    portName: z.string().max(200),
    baudRate: z.string().max(32),
    dataBits: z.string().max(16),
    parity: z.string().max(32),
    stopBits: z.string().max(16),
    flowControl: z.string().max(32),
  }).strict().optional(),
}).strict();
const printerSettingsSchema = z.object({
  devices: z.array(printerDeviceSchema).max(50),
  receipt: z.object({ deviceId: id.nullable(), outputMode: z.enum(["receipt", "invoice", "both"]), autoPrintEnabled: z.boolean().optional(), layout: printerLayoutSchema }).strict(),
  kitchen: z.object({
    routes: z.array(z.object({ id, deviceId: id, categoryIds: z.array(id).max(1000), productIds: z.array(id).max(10000) }).strict()).max(50),
    layout: printerLayoutSchema,
  }).strict(),
  label: z.object({ deviceId: id.nullable(), size: z.enum(["35x25", "40x30"]), layout: printerLayoutSchema }).strict(),
  invoice: z.object({ integrationMode: z.enum(["none", "turnkey", "service-center"]), providerName: z.string().max(200), environment: z.enum(["test", "production"]).optional() }).strict(),
}).strict();
const printerProfileSchema = z.object({
  id,
  name: z.string().max(200),
  purpose: z.enum(["receipt", "kitchen", "label", "einvoice"]).optional(),
  enabled: z.boolean().optional(),
  temporaryDelegateToId: id.optional(),
  printFullOrder: z.boolean().optional(),
  printHandoverReport: z.boolean().optional(),
  printOnHold: z.boolean().optional(),
  printOnReversal: z.boolean().optional(),
  showCategoryPrefix: z.boolean().optional(),
  categoryIds: z.array(id).max(500).optional(),
  mode: z.enum(["escpos", "tspl"]),
  connection: z.enum(["usb", "bluetooth-spp", "network"]),
  fontMode: z.enum(["traditional-big5", "simplified-gbk", "raster"]).optional(),
  host: z.string().max(100).optional(),
  port: z.number().int().min(1).max(65535).optional(),
  bluetoothName: z.string().max(200).optional(),
  bluetoothAddress: z.string().max(100).optional(),
  usbDeviceId: z.string().max(300).optional(),
  usbDeviceName: z.string().max(300).optional(),
  usbVendorId: z.number().int().min(0).max(65535).optional(),
  usbProductId: z.number().int().min(0).max(65535).optional(),
  paperWidth: z.union([z.literal(58), z.literal(80)]).optional(),
  receiptTitleSize: z.enum(["standard", "doubleHeight", "doubleWidthHeight"]).optional(),
  receiptItemSize: z.enum(["standard", "doubleHeight", "doubleWidthHeight"]).optional(),
  pickupTicketFontSize: z.enum(["standard", "doubleHeight", "doubleWidthHeight"]).optional(),
  handoverReportFontSize: z.enum(["standard", "doubleHeight", "doubleWidthHeight"]).optional(),
  receiptTitleWeight: z.enum(["bold", "regular"]).optional(),
  receiptItemWeight: z.enum(["bold", "regular"]).optional(),
  receiptLeftMarginSpaces: z.number().int().min(0).max(6).optional(),
  receiptTopFeedLines: z.number().int().min(0).max(5).optional(),
  lineSpacingDots: z.number().int().min(24).max(60).optional(),
  lineVisibility: z.object({
    receipt: z.object({
      storeName: z.boolean(), orderContext: z.boolean(), source: z.boolean(), time: z.boolean(), phone: z.boolean(),
      divider: z.boolean(), header: z.boolean(), items: z.boolean(), choices: z.boolean(), amountSummary: z.boolean(),
      paymentSummary: z.boolean(), note: z.boolean(),
    }).strict(),
    kitchen: z.object({
      printerName: z.boolean(), source: z.boolean(), orderContext: z.boolean(), time: z.boolean(), phone: z.boolean(),
      divider: z.boolean(), items: z.boolean(), choices: z.boolean(), note: z.boolean(),
    }).strict(),
  }).strict().optional(),
  lineFontSizes: z.object({
    receipt: z.object({
      storeName: z.enum(["standard", "doubleHeight", "doubleWidthHeight"]), orderContext: z.enum(["standard", "doubleHeight", "doubleWidthHeight"]),
      source: z.enum(["standard", "doubleHeight", "doubleWidthHeight"]), time: z.enum(["standard", "doubleHeight", "doubleWidthHeight"]),
      phone: z.enum(["standard", "doubleHeight", "doubleWidthHeight"]), divider: z.enum(["standard", "doubleHeight", "doubleWidthHeight"]),
      header: z.enum(["standard", "doubleHeight", "doubleWidthHeight"]), items: z.enum(["standard", "doubleHeight", "doubleWidthHeight"]),
      choices: z.enum(["standard", "doubleHeight", "doubleWidthHeight"]), amountSummary: z.enum(["standard", "doubleHeight", "doubleWidthHeight"]),
      paymentSummary: z.enum(["standard", "doubleHeight", "doubleWidthHeight"]), note: z.enum(["standard", "doubleHeight", "doubleWidthHeight"]),
    }).strict(),
    kitchen: z.object({
      printerName: z.enum(["standard", "doubleHeight", "doubleWidthHeight"]), source: z.enum(["standard", "doubleHeight", "doubleWidthHeight"]),
      orderContext: z.enum(["standard", "doubleHeight", "doubleWidthHeight"]), time: z.enum(["standard", "doubleHeight", "doubleWidthHeight"]),
      phone: z.enum(["standard", "doubleHeight", "doubleWidthHeight"]), divider: z.enum(["standard", "doubleHeight", "doubleWidthHeight"]),
      items: z.enum(["standard", "doubleHeight", "doubleWidthHeight"]), choices: z.enum(["standard", "doubleHeight", "doubleWidthHeight"]),
      note: z.enum(["standard", "doubleHeight", "doubleWidthHeight"]),
    }).strict(),
  }).strict().optional(),
  lineFontWeights: z.object({
    receipt: z.object({
      storeName: printerFontWeightSchema, orderContext: printerFontWeightSchema, source: printerFontWeightSchema,
      time: printerFontWeightSchema, phone: printerFontWeightSchema, divider: printerFontWeightSchema,
      header: printerFontWeightSchema, items: printerFontWeightSchema, choices: printerFontWeightSchema,
      amountSummary: printerFontWeightSchema, paymentSummary: printerFontWeightSchema, note: printerFontWeightSchema,
    }).strict(),
    kitchen: z.object({
      printerName: printerFontWeightSchema, source: printerFontWeightSchema, orderContext: printerFontWeightSchema,
      time: printerFontWeightSchema, phone: printerFontWeightSchema, divider: printerFontWeightSchema,
      items: printerFontWeightSchema, choices: printerFontWeightSchema, note: printerFontWeightSchema,
    }).strict(),
  }).strict().optional(),
  receiptColumnOffsets: z.object({
    standard: z.object({ itemName: z.number().int().min(-12).max(42), customization: z.number().int().min(-12).max(42), quantity: z.number().int().min(-12).max(42), subtotal: z.number().int().min(-12).max(42) }).strict(),
    doubleHeight: z.object({ itemName: z.number().int().min(-12).max(42), customization: z.number().int().min(-12).max(42), quantity: z.number().int().min(-12).max(42), subtotal: z.number().int().min(-12).max(42) }).strict(),
    doubleWidthHeight: z.object({ itemName: z.number().int().min(-12).max(42), customization: z.number().int().min(-12).max(42), quantity: z.number().int().min(-12).max(42), subtotal: z.number().int().min(-12).max(42) }).strict(),
  }).strict().optional(),
  receiptColumnOffsetsVersion: z.literal(2).optional(),
  labelWidthMm: z.number().int().min(1).max(250).optional(),
  labelHeightMm: z.number().int().min(1).max(500).optional(),
  labelGapMm: z.number().int().min(0).max(50).optional(),
  labelXOffsetMm: z.number().int().min(-2).max(5).optional(),
  labelYOffsetMm: z.number().int().min(-2).max(5).optional(),
  labelStoreNameScale: z.enum(["1x", "1x2", "2x2"]).optional(),
  labelPickupScale: z.enum(["1x", "1x2", "2x2"]).optional(),
  labelProductScale: z.enum(["1x", "1x2", "2x2"]).optional(),
  labelChoicesScale: z.enum(["1x", "1x2", "2x2"]).optional(),
  labelFooterScale: z.enum(["1x", "1x2", "2x2"]).optional(),
}).strict();
const printerBatchJobSchema = z.object({
  id,
  profile: printerProfileSchema,
  order: z.object({
    id,
    number: z.string().max(200),
    createdAt: z.string().datetime(),
    mode: z.enum(["內用", "外帶", "電話"]),
    tableName: z.string().max(200).optional(),
    pickupNumber: z.string().max(100).optional(),
    phoneNumber: z.string().max(100).optional(),
    note: z.string().max(2000),
    received: amount,
    change: amount,
    totalAmount: amount,
    subtotal: amount.optional(),
    discountAmount: amount.optional(),
    discountLabel: z.string().max(100).optional(),
    storeName: z.string().max(200).optional(),
    storePhone: z.string().max(100).optional(),
    storeAddress: z.string().max(500).optional(),
  }).strict(),
  lines: z.array(lineSchema).min(1).max(1000),
  printFullOrder: z.boolean(),
  delegatedFromName: z.string().max(200).optional(),
}).strict();
const pendingPrinterJobSchema = z.object({
  id,
  request: printerBatchJobSchema,
  status: z.enum(["sending", "pending"]),
  queuedAt: z.string().datetime(),
  attempts: z.number().int().nonnegative(),
  lastAttemptAt: z.string().datetime(),
  lastError: z.string().max(2000).optional(),
}).strict();
const legacyPrinterProfileSchema = z.object({
  id,
  name: z.string().max(200),
  model: z.string().max(200),
  purpose: z.enum(["receipt", "kitchen", "label", "einvoice"]),
  connection: z.enum(["usb", "bluetooth-spp", "network"]),
  host: z.string().max(100).optional(),
  port: z.number().int().min(1).max(65535).optional(),
  bluetoothName: z.string().max(200).optional(),
  bluetoothAddress: z.string().max(100).optional(),
  usbDeviceName: z.string().max(300).optional(),
  paperWidth: z.union([z.literal(58), z.literal(80)]).optional(),
  encoding: z.enum(["UTF-8", "Big5", "GB18030"]),
  codePage: z.number().int().min(0).max(255).optional(),
  labelSize: z.enum(["35x25", "40x30"]).optional(),
  labelTemplate: z.object({
    showProductName: z.boolean(),
    showPrice: z.boolean(),
    showBarcode: z.boolean(),
    fontSize: z.enum(["small", "medium", "large"]),
    alignment: z.enum(["left", "center", "right"]),
  }).strict().optional(),
}).strict();
const stateSchema = z.object({
  categories: z.array(z.object({ id, name: z.string(), color: z.string(), sort: z.number().finite() }).strict()).max(500),
  products: z.array(z.object({
    id,
    name: z.string(),
    subtitle: z.string(),
    price: amount,
    categoryId: z.string(),
    imageUri: z.string().optional(),
    groupIds: z.array(id).max(500),
    active: z.boolean(),
    printLabel: z.boolean().optional(),
    kitchenPrinterIds: z.array(id).max(100).optional(),
    isVariablePrice: z.boolean().optional(),
  }).strict()).max(10000),
  groups: z.array(z.object({
    id,
    name: z.string(),
    required: z.boolean(),
    multi: z.boolean(),
    maxSelect: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(),
    options: z.array(z.object({ id, name: z.string(), price: modifierPrice }).strict()).max(500),
  }).strict()).max(1000),
  addons: z.array(z.object({ id, name: z.string(), price: amount }).strict()).max(1000).optional(),
  orderNoteGroups: z.array(z.object({
    id,
    name: z.string().min(1).max(80),
    multi: z.boolean(),
    maxSelect: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(),
    options: z.array(z.object({ id, name: z.string().min(1).max(120), price: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER).optional() }).strict()).max(500),
  }).strict()).max(200).optional(),
  checkoutOrderNotesEnabled: z.boolean().optional(),
  tables: z.array(z.string()).max(1000),
  emailGroups: z.tuple([z.string().max(1000), z.string().max(1000)]).optional(),
  handoverRecords: z.array(z.object({
    id,
    recordedAt: z.string().datetime(),
    reportPeriod: z.enum(["day", "month", "year"]),
    reportLabel: z.string().max(100),
    qrSalesAmount: amount.optional(),
    posSalesAmount: amount.optional(),
    totalSalesAmount: amount.optional(),
    productQuantity: z.number().int().nonnegative().optional(),
    productSales: z.array(z.object({
      productId: id,
      productName: z.string().max(500),
      quantity: z.number().int().positive(),
      totalAmount: amount,
      categoryId: id.optional(),
      categoryName: z.string().max(200).optional(),
      categorySort: z.number().finite().optional(),
      gifted: z.boolean().optional(),
    }).strict()).max(10000).optional(),
    settlementSnapshot: z.object({
      storeName: z.string().max(200),
      shiftNumber: z.string().max(100),
      handoverStaff: z.string().max(200),
      shiftStart: z.string().max(100),
      shiftEnd: z.string().max(100),
      transactionCount: z.number().int().nonnegative(),
      salesTotal: amount,
      discountTotal: amount,
      reversalCount: z.number().int().nonnegative(),
      reversalAmount: amount,
      netRevenue: z.number().finite(),
      paymentMethods: z.array(z.object({ name: z.string().max(200), count: z.number().int().nonnegative(), amount }).strict()).max(500),
      orderSources: z.array(z.object({ name: z.string().max(200), count: z.number().int().nonnegative(), amount }).strict()).max(500),
      productSales: z.array(z.object({
        productId: id,
        productName: z.string().max(500),
        quantity: z.number().int().positive(),
        totalAmount: amount,
        categoryId: id.optional(),
        categoryName: z.string().max(200).optional(),
        categorySort: z.number().finite().optional(),
        gifted: z.boolean().optional(),
      }).strict()).max(10000),
      totalProductQuantity: z.number().int().nonnegative(),
      openingCash: amount.nullable(),
      cashSales: amount.nullable(),
      cashRefunds: amount.nullable(),
      expectedCash: z.number().finite().nullable(),
      cashCounted: amount.nullable(),
      cashDifference: z.number().finite().nullable(),
    }).strict().optional(),
    attendanceDetails: z.array(z.object({
      employeeId: id.optional(),
      employeeName: z.string().min(1).max(200),
      clockIn: z.string().min(1).max(16),
      clockOut: z.string().min(1).max(16),
      workDate: z.string().max(10).optional(),
    }).strict()).max(1000).optional(),
    openingCash: amount.optional(),
    cashRefunds: amount.optional(),
    cashCounted: amount.optional(),
    cashDifference: z.number().finite().optional(),
  }).strict()).max(100000).optional(),
  employees: z.array(z.object({
    id,
    employeeNumber: z.string().min(1).max(100),
    name: z.string().min(1).max(200),
    email: z.string().max(320).optional(),
    active: z.boolean().optional(),
    role: employeeRoleSchema.optional(),
    payScheme: z.enum(["hourly", "monthly"]).optional(),
    hourlyRate: amount.optional(),
    monthlySalary: amount.optional(),
    breakMinutesPerShift: z.number().int().min(0).max(240).optional(),
    hourlyOvertimeEnabled: z.boolean().optional(),
    overtimeFirstTwoMultiplier: z.number().finite().min(0).max(10).optional(),
    overtimeAfterTwoMultiplier: z.number().finite().min(0).max(10).optional(),
    customOvertimeHourlyRate: amount.optional(),
  }).strict()).max(1000).optional(),
  attendanceRecords: z.array(z.object({ id, employeeId: id, clockIn: z.string().datetime(), clockOut: z.string().datetime().optional(), managerEntered: z.boolean().optional(), managerNote: z.string().max(500).optional() }).strict()).max(1000000).optional(),
  auditEvents: z.array(auditEventSchema).max(1000000).optional(),
  activeQrOrderId: id.optional(),
  lanDataTransferEnabled: z.boolean().optional(),
  scanOrderMode: z.enum(["automatic", "manual"]).optional(),
  heldOrders: z.array(z.object({
    id,
    heldAt: z.string().datetime(),
    mode: z.enum(["內用", "外帶", "電話"]),
    tableName: z.string().optional(),
    phoneNumber: z.string().max(100).optional(),
    customerName: z.string().max(100).optional(),
    pickupTime: z.string().max(100).optional(),
    sourceType: z.enum(["dine_in", "takeout", "remote"]).optional(),
    carrierId: z.string().max(100).optional(),
    remoteOrderId: z.string().max(120).optional(),
    mergedOrderIds: z.array(z.string().max(120)).max(100).optional(),
    readyNotifiedAt: z.string().datetime().optional(),
    note: z.string(),
    lines: z.array(lineSchema).max(1000),
  }).strict()).max(1000).optional(),
  merchantProfile: z.object({
    businessName: z.string().max(200),
    contactName: z.string().max(200),
    phone: z.string().max(100),
    email: z.string().max(320),
    address: z.string().max(500),
    taxId: z.string().max(50),
  }).strict().optional(),
  productDisplay: z.object({ showImages: z.boolean(), fontSize: productDisplayFontSizeSchema }).strict().optional(),
  screenDisplay: z.object({ density: z.enum(["compact", "standard", "comfortable"]), orientation: z.enum(["landscape", "portrait"]).optional(), cashierFontSize: productDisplayFontSizeSchema.optional() }).strict().optional(),
  pickupNumberStart: z.number().int().min(1).max(999999).optional(),
  pickupNumberNext: z.object({ "內用": z.number().int().min(1).max(Number.MAX_SAFE_INTEGER), "外帶": z.number().int().min(1).max(Number.MAX_SAFE_INTEGER), "電話": z.number().int().min(1).max(Number.MAX_SAFE_INTEGER) }).strict().optional(),
  printerProfiles: z.array(z.union([printerProfileSchema, legacyPrinterProfileSchema])).max(100).optional(),
  pendingPrinterJobs: z.array(pendingPrinterJobSchema).max(1000).optional(),
  autoPrintReceipt: z.boolean().optional(),
  pickupTicketAutoPrint: z.boolean().optional(),
  heldOrderReceiptOnly: z.boolean().optional(),
  kitchenCutMode: z.enum(["whole-order", "one-item-one-cut", "whole_order", "per_item"]).optional(),
  deliverySmartRouting: z.object({
    autoSplitBundles: z.boolean(),
    rules: z.array(z.object({
      id,
      name: z.string().min(1).max(100),
      suffixes: z.array(z.string().max(80)).max(200),
      excludeSuffixes: z.array(z.string().max(80)).max(200),
      enabled: z.boolean(),
      kitchenPrinterIds: z.array(id).max(100),
      labelPrinterIds: z.array(id).max(100),
      printLabel: z.boolean(),
    }).strict()).max(100),
  }).strict().optional(),
  scanOrderAlertSoundEnabled: z.boolean().optional(),
  scanOrderVisualReminderEnabled: z.boolean().optional(),
  scanOrderAlertSoundMode: z.enum(["voice1", "voice2", "doorbell", "kitchen"]).optional(),
  skipDineInPickupTicket: z.boolean().optional(),
  skipDineInProductLabels: z.boolean().optional(),
  autoOpenCashDrawer: z.boolean().optional(),
  shiftOpeningCash: amount.optional(),
  handoverBackupMode: z.enum(["usb-email", "usb-only"]).optional(),
  pickupTicketPrinterId: z.string().max(200).optional(),
  einvoiceSettings: z.object({
    integrationMode: z.enum(["none", "ecpay", "amego", "turnkey", "service-center"]),
    providerName: z.string().max(200),
    environment: z.enum(["test", "production"]),
    donationCodes: z.array(z.object({ label: z.string().min(1).max(80), code: z.string().regex(/^\d{1,16}$/) }).strict()).max(100).optional(),
    invoiceRangeEndNumber: z.string().regex(/^\d{0,8}$/).optional(),
    invoiceLowWatermark: z.number().int().min(0).max(1_000_000).optional(),
    invoiceRemainingCount: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
    invoiceRemainingSource: z.enum(["api", "estimate"]).optional(),
    lastIssuedInvoiceNumber: z.string().regex(/^[A-Z]{2}\d{8}$/i).optional(),
  }).strict().optional(),
  peerOrderingSettings: z.object({
    enabled: z.boolean(),
    businessOpen: z.boolean().optional(),
    autoPrintOnAccept: z.boolean().optional(),
    remoteOrderPaperWidth: z.union([z.literal(58), z.literal(80)]).optional(),
    remoteOrderEncoding: z.enum(["Big5", "UTF-8"]).optional(),
    cashEnabled: z.boolean(),
    cashHiddenAtAmount: amount.optional(),
    bankTransferEnabled: z.boolean(),
    bankCode: z.string().max(30),
    bankAccount: z.string().max(100),
    bankHolder: z.string().max(100),
    linePayEnabled: z.boolean(),
    linePayQrImage: z.string().max(500000).optional(),
  }).strict().optional(),
  printerSettings: printerSettingsSchema.optional(),
  cashDrawerCommandCount: z.number().int().nonnegative().optional(),
  cashDrawerOperations: z.array(cashDrawerOperationSchema).max(1000).optional(),
  orders: z.array(z.object({
    id,
    number: z.string(),
    createdAt: z.string().refine((value) => Number.isFinite(Date.parse(value))),
    mode: z.enum(["內用", "外帶", "電話"]),
    tableName: z.string().optional(),
    pickupNumber: z.string().optional(),
    phoneNumber: z.string().max(100).optional(),
    customerName: z.string().max(100).optional(),
    pickupTime: z.string().max(100).optional(),
    sourceType: z.enum(["dine_in", "takeout", "remote"]).optional(),
    carrierId: z.string().max(100).optional(),
    p2pPayment: z.object({
      method: z.enum(["cash", "bank-transfer", "line-pay"]),
      status: z.enum(["awaiting-collection", "awaiting-verification", "paid"]),
      transferLastFive: z.string().regex(/^\d{5}$/).optional(),
      linePayNote: z.string().max(300).optional(),
    }).strict().optional(),
    status: orderStatusSchema.optional(),
    statusHistory: z.array(z.object({ status: orderStatusSchema, changedAt: z.string().datetime() }).strict()).max(100).optional(),
    einvoice: z.object({
      provider: z.enum(["ecpay", "amego"]),
      environment: z.enum(["test", "production"]),
      issueStatus: z.enum(["issuing", "issued", "rejected", "unknown"]),
      mode: z.enum(["general", "carrier", "donation", "business"]).optional(),
      carrierCode: z.string().max(100).optional(),
      donationCode: z.string().max(100).optional(),
      buyerTaxId: z.string().max(50).optional(),
      invoiceNumber: z.string().max(32).optional(),
      issuedAt: z.string().max(100).optional(),
      voidedAt: z.string().max(100).optional(),
      invoicePeriod: z.string().max(32).optional(),
      sellerName: z.string().max(200).optional(),
      sellerTaxId: z.string().max(50).optional(),
      randomCode: z.string().max(32).optional(),
      barcodeString: z.string().max(256).optional(),
      leftQrString: z.string().max(2048).optional(),
      rightQrString: z.string().max(2048).optional(),
      voidStatus: z.enum(["not-requested", "voiding", "voided", "rejected", "unknown"]).optional(),
      lastMessage: z.string().max(2000).optional(),
    }).strict().optional(),
    itemReturns: z.array(z.object({ lineId: id, quantity: z.number().int().positive(), returnedAt: z.string().datetime() }).strict()).max(1000).optional(),
    source: z.enum(["pos", "qr"]).optional(),
    clientRequestId: z.string().min(8).max(120).optional(),
    firebaseOnlineOrderId: z.string().min(8).max(120).optional(),
    remoteOrderId: z.string().max(120).optional(),
    mergedOrderIds: z.array(z.string().max(120)).max(100).optional(),
    readyNotifiedAt: z.string().datetime().optional(),
    acceptedAt: z.string().datetime().optional(),
    fulfillmentStatus: z.enum(["待接單", "製作中", "已完成", "已結案"]).optional(),
    lines: z.array(lineSchema).max(1000),
    subtotal: amount,
    discountAmount: amount.optional(),
    discountLabel: z.string().max(100).optional(),
    payments: z.array(z.object({ method: z.string(), amount }).strict()).max(100),
    received: amount,
    change: amount,
    note: z.string(),
  }).strict()).max(100000),
}).strict();
const dataImage = z.string().regex(/^data:image\/(?:jpeg|png|webp|gif);base64,[A-Za-z0-9+/]*={0,2}$/);
function hasImageSignature(dataUri: string): boolean {
  const match = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/]*={0,2})$/.exec(dataUri);
  if (!match) return false;
  try {
    const bytes = atob(match[2]);
    const code = (index: number) => bytes.charCodeAt(index);
    if (match[1] === "image/png") return bytes.length >= 24 && [137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => code(index) === byte);
    if (match[1] === "image/jpeg") return bytes.length >= 4 && code(0) === 255 && code(1) === 216 && code(2) === 255;
    if (match[1] === "image/gif") return bytes.length >= 13 && bytes.slice(0, 6).match(/^GIF8[79]a$/) !== null;
    return bytes.length >= 12 && bytes.slice(0, 4) === "RIFF" && bytes.slice(8, 12) === "WEBP";
  } catch {
    return false;
  }
}
const backupSchema = z.object({
  format: z.literal(POS_BACKUP_FORMAT),
  version: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5), z.literal(6), z.literal(7), z.literal(8), z.literal(9), z.literal(10), z.literal(11), z.literal(12), z.literal(13), z.literal(14), z.literal(15), z.literal(16), z.literal(17), z.literal(18), z.literal(19), z.literal(20), z.literal(21), z.literal(22), z.literal(23), z.literal(24), z.literal(25), z.literal(26), z.literal(27), z.literal(28), z.literal(29), z.literal(30), z.literal(31), z.literal(32), z.literal(33), z.literal(34), z.literal(35), z.literal(36), z.literal(37), z.literal(38), z.literal(POS_BACKUP_VERSION)]),
  exportedAt: z.string().datetime(),
  state: stateSchema,
  images: z.record(z.string(), dataImage),
}).strict().superRefine((backup, context) => {
  const categoryIds = new Set(backup.state.categories.map((category) => category.id));
  const groupIds = new Set(backup.state.groups.map((group) => group.id));
  const employeeIds = new Set<string>();
  const employeeNumbers = new Set<string>();
  const qrRequestIds = new Set<string>();
  for (const employee of backup.state.employees ?? []) {
    if (employee.active !== false) {
      const normalizedNumber = employee.employeeNumber.trim().toLocaleLowerCase();
      if (employeeNumbers.has(normalizedNumber)) context.addIssue({ code: "custom", message: "有效員工卡號必須唯一", path: ["state", "employees"] });
      employeeNumbers.add(normalizedNumber);
    }
    employeeIds.add(employee.id);
  }
  for (const product of backup.state.products) {
    if (product.categoryId && !categoryIds.has(product.categoryId)) {
      context.addIssue({ code: "custom", message: "商品分類參照不存在", path: ["state", "products", product.id, "categoryId"] });
    }
    for (const groupId of product.groupIds) {
      if (!groupIds.has(groupId)) context.addIssue({ code: "custom", message: "商品客製群組參照不存在", path: ["state", "products", product.id, "groupIds"] });
    }
    if (product.imageUri && !backup.images[product.imageUri]) {
      context.addIssue({ code: "custom", message: "商品圖片資料未包含於備份", path: ["images", product.imageUri] });
    }
  }
  for (const attendance of backup.state.attendanceRecords ?? []) {
    if (!employeeIds.has(attendance.employeeId)) context.addIssue({ code: "custom", message: "打卡紀錄參照的員工不存在", path: ["state", "attendanceRecords", attendance.id, "employeeId"] });
    if (attendance.clockOut && Date.parse(attendance.clockOut) < Date.parse(attendance.clockIn)) context.addIssue({ code: "custom", message: "下班時間不可早於上班時間", path: ["state", "attendanceRecords", attendance.id, "clockOut"] });
  }
  for (const [index, record] of (backup.state.handoverRecords ?? []).entries()) {
    const snapshotFieldCount = [record.qrSalesAmount, record.posSalesAmount, record.totalSalesAmount]
      .filter((value) => value !== undefined).length;
    if (snapshotFieldCount !== 0 && snapshotFieldCount !== 3) {
      context.addIssue({ code: "custom", message: "交班來源金額快照欄位必須完整", path: ["state", "handoverRecords", index] });
    }
  }
  for (const order of backup.state.orders) {
    if (order.source === "qr" && order.clientRequestId) {
      if (qrRequestIds.has(order.clientRequestId)) context.addIssue({ code: "custom", message: "掃碼送單識別碼必須唯一", path: ["state", "orders"] });
      qrRequestIds.add(order.clientRequestId);
    }
  }
  if (backup.state.activeQrOrderId) {
    const activeOrder = backup.state.orders.find((order) => order.id === backup.state.activeQrOrderId);
    if (!activeOrder || activeOrder.source !== "qr" || activeOrder.status !== "已接單") {
      context.addIssue({ code: "custom", message: "目前收銀車參照的掃碼訂單無效", path: ["state", "activeQrOrderId"] });
    }
  }
  for (const [imageUri, image] of Object.entries(backup.images)) {
    if (!hasImageSignature(image)) context.addIssue({ code: "custom", message: "商品圖片內容無效", path: ["images", imageUri] });
  }
});

export type PosBackup = z.infer<typeof backupSchema>;

export function serializePosBackup(state: PosState, images: Record<string, string>): string {
  const normalizedState = normalizePosState(state);
  const backup = {
    format: POS_BACKUP_FORMAT,
    version: POS_BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    state: normalizedState,
    images,
  };
  const checked = backupSchema.safeParse(backup);
  if (!checked.success) {
    const details = checked.error.issues.slice(0, 5).map((issue) => {
      const field = issue.path.map(String).join(".") || "備份資料";
      return `${field}：${issue.message}`;
    }).join("；");
    throw new Error(`目前本機資料不符合備份格式，請先修復資料後再匯出。${details ? `（${details}）` : ""}`);
  }
  const json = JSON.stringify(checked.data, null, 2);
  if (json.length > MAX_BACKUP_CHARACTERS) throw new Error("備份檔超過 64 MB，請減少商品圖片或訂單資料後再匯出。");
  return json;
}

export function parsePosBackup(json: string): PosBackup {
  if (json.length > MAX_BACKUP_CHARACTERS) throw new Error("備份檔超過 64 MB，無法匯入。");
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new Error("檔案不是有效的 JSON，尚未變更本機資料。");
  }
  const parsed = backupSchema.safeParse(raw);
  if (!parsed.success) {
    const reason = parsed.error.issues.some((issue) => issue.path[0] === "version")
      ? "備份版本不支援。"
      : "備份欄位或圖片資料不完整。";
    throw new Error(`${reason}尚未變更本機資料。`);
  }
  const normalized = JSON.parse(JSON.stringify({ ...parsed.data, state: normalizePosState(parsed.data.state as unknown as PosState) })) as unknown;
  return backupSchema.parse(normalized);
}
