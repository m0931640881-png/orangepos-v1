import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AdaptiveText as Text, AdaptiveTextInput as TextInput } from "@/components/pos/AdaptiveTypography";
import { Alert, AppState, FlatList, Image, KeyboardAvoidingView, Linking, Modal, Platform, ScrollView, StatusBar, StyleSheet, Switch, View, useWindowDimensions } from "react-native";
import * as ImagePicker from "expo-image-picker";
import * as Notifications from "expo-notifications";
import * as ScreenOrientation from "expo-screen-orientation";
import Constants from "expo-constants";
import { File, Paths } from "expo-file-system";
import { mergeProductSpreadsheet } from "@/lib/pos/product-catalog-spreadsheet";
import { filterModifierProductsByCategory, syncModifierGroupProducts, toggleModifierCategorySelection, UNASSIGNED_PRODUCT_CATEGORY_ID } from "@/lib/pos/modifier-products";
import { getMissingRequiredModifierGroup, getProductModifierGroups, hasRequiredModifierGroup } from "@/lib/pos/modifier-groups";
import { getModifierOptionColumns } from "@/lib/pos/modifier-option-layout";
import { isModifierOptionLocked, isModifierQuantityIncreaseLocked, normalizeModifierMaxSelect } from "@/lib/pos/modifier-selection";
import { exportProductWorkbook, selectProductWorkbook } from "@/lib/pos/product-catalog-files";
import {
  calculateModifierUnitPrice,
  cartTotal,
  lineTotal,
  money,
  createDefaultElectronicInvoiceSettings,
  createDefaultMerchantProfile,
  createDefaultProductDisplayPreferences,
  createDefaultScreenDisplayPreferences,
  type AttendanceRecord,
  type CartLine,
  type Category,
  type Choice,
  type DiningMode,
  type ElectronicInvoiceOrderSnapshot,
  type Employee,
  type EmployeeRole,
  type EmployeePaySettings,
  type HeldOrder,
  type MerchantProfile,
  type ModifierGroup,
  type OrderNoteGroup,
  type Order,
  type PosState,
  type PrinterBatchJob,
  type PrinterProfile,
  type Product,
  type ScreenOrientationPreference,
  type ScanOrderAlertSoundMode,
  type ScanOrderMode,
} from "@/lib/pos/types";
import { createEInvoicePrinterJob, createPrinterBatchJobs, createPickupTicketJob, filterCheckoutJobsForDineIn, selectPrinterForEInvoice, selectPrinterForPickupTicket, selectPrintersForReprint, type PrinterReprintKind } from "@/lib/pos/printer-routing";
import { getPrinterRole } from "@/lib/pos/printer-role";
import { heldOrderToPrintOrder, mergeHeldOrders as mergeHeldOrderRecords, splitHeldOrder as splitHeldOrderRecord } from "@/lib/pos/held-order-operations";
import { applyCashKeypadInput, applyCashShortcutAmount } from "@/lib/pos/payment-input";
import { findOpenAttendanceRecord, generateEmployeeCardNumber, validateAttendanceRecordOverlap } from "@/lib/pos/attendance";
import { CASH_DRAWER_OPEN_PULSE, countSuccessfulCashDrawerCommands, filterPrinterJobsByReceiptPreference, findSuccessfullyDispatchedReceipt, selectCashDrawerPrinter } from "@/lib/pos/cash-drawer";
import { getPosLayoutMetrics, getPosLayoutTier } from "@/lib/pos/screen-layout";
import { getLocalOrderById, initLocalDatabase, queryAllLocalOrders, loadLocalAccessState, recordLocalAttendanceClockIn, saveLocalAccessState, saveLocalState, setActiveLocalBranchId, type LocalAccessState } from "@/lib/pos/database";
import { getMachineCode } from "@/lib/pos/machine-code";
import { getEmployeeCredential, importEmployeeCredentialRecordsWithCommit } from "@/lib/pos/credentials";
import { getEmployeeOffboardingError } from "@/lib/pos/employee-offboarding";
import type { PayrollSummary } from "@/lib/pos/payroll";
import { hasLocalActivation, markInitialSetupDone, markLocalStoreSetupComplete } from "@/lib/pos/license";
import { createUsbPosBackupFileSet, restorePosBackup, saveUsbPosBackup, scanLatestUsbPosBackup, selectUsbPosBackupManually, writeUsbPosBackupFileSet } from "@/lib/pos/usb-backup";
import { calculateDiscountAmount, hasCashPayment, orderPayableTotal } from "@/lib/pos/order-money";
import { EInvoiceApiError, issueEInvoice as issueEInvoiceApi, voidEInvoice as voidEInvoiceApi } from "@/lib/pos/einvoice-api";
import { buildInvoiceBarcodeString, buildTaiwanInvoiceProofData, formatTaiwanInvoicePeriod, resolveInvoiceQrAesKey } from "@/lib/pos/einvoice-proof";
import { buildAmegoIssuePayload, buildEcpayIssuePayload } from "@/lib/pos/einvoice-payload";
import { formatEInvoicePrinterJobBytes } from "@/lib/pos/printer-formatter";
import { sendRawBytesToBridge } from "@/lib/pos/send-raw-printer-bytes";
import { hasRequiredEInvoiceCredentials, loadEInvoiceCredentials } from "@/lib/pos/einvoice-credentials";
import { invoiceRequiresPaper } from "@/lib/pos/einvoice-ui";
import { canVoidConfirmedInvoice, createPendingInvoiceSnapshot, hasCompleteInvoiceProof } from "@/lib/pos/einvoice-lifecycle";
import { sendHandoverBackupEmail } from "@/lib/pos/handover-backup-email";
import { pruneRecentHandoverRecords } from "@/lib/pos/handover-history";
import { SalesDocuments } from "@/components/pos/SalesDocuments";
import { HandoverReport } from "@/components/pos/HandoverReport";
import { AccountManagement } from "@/components/pos/AccountManagement";
import { OrangeHelperSettings } from "@/components/pos/OrangeHelperSettings";
import { notifyNewIncomingHeldOrder, notifyNewQrOrder, playOrderAlertTestTone, prepareQrOrderAlertChannel } from "@/lib/pos/qr-order-alert";
import { FeatureAuthorizationModal } from "@/components/pos/FeatureAuthorizationModal";
import { EInvoiceSettings } from "@/components/pos/EInvoiceSettings";
import { EInvoiceReminderModal } from "@/components/pos/EInvoiceReminderModal";
import { EInvoiceCheckoutControls } from "@/components/pos/EInvoiceCheckoutControls";
import { createInvoiceCheckoutDraft, isInvoiceEnvironmentAllowed, validateInvoiceCheckoutDraft, type InvoiceCheckoutDraft } from "@/lib/pos/einvoice-ui";
import { buildInvoiceHandoverReminderLines, calculateInvoiceRemainingCount, eligibleAutomaticInvoiceReminders, EMPTY_EINVOICE_REMINDER_PREFERENCES, getEffectiveInvoiceRemainingCount, invoicePeriodKey, isInvoiceStockoutError, isRolloverUrgentDate, localDateKey, reminderBucket, reminderPreferenceKey, type EInvoiceReminderCause, type EInvoiceReminderPreferences, type EInvoiceReminderProvider } from "@/lib/pos/einvoice-reminders";
import { PrinterManagement } from "@/components/pos/PrinterManagement";
import { ProductSettings } from "@/components/pos/ProductSettings";
import { assignKitchenPrinters, clearKitchenPrinters, reorderCatalog, upsertCategory, upsertProduct } from "@/lib/pos/product-settings";
import { EmployeeAccessGate } from "@/components/pos/EmployeeAccessGate";
import { EngineerQaTestCenter } from "@/components/pos/EngineerQaTestCenter";
import { POS_QA_MODE_ENABLED } from "@/lib/pos/qa-mode";
import { EmployeeAttendancePanel } from "@/components/pos/EmployeeAttendancePanel";
import { useFirebaseStoreSession } from "@/components/pos/FirebaseStoreGate";
import { readCloudflareAccessToken } from "@/lib/pos/cloudflare-session";
import { mergeRemoteMenuPreservingLocalImages, projectMenuOnly } from "@/lib/pos/firebase-realtime-model";
import { isProductVisibleInCategory } from "@/lib/pos/menu-category-visibility";
import { getMenuSyncFileUpdatedAt, getProductionMenu, postProductionMenu, postProductionReadyStatus } from "@/lib/pos/production-cloud-sync";
import { acknowledgeFirebaseOnlineOrder, listenFirebaseOnlineOrders, type FirebaseOnlineOrder } from "@/lib/pos/firebase-online-orders";
import { getFeatureAuthorizationForPanel, type FeatureAuthorizationId } from "@/lib/pos/feature-authorization";
import { hasLocalFeatureActivation } from "@/lib/pos/feature-license";
import { QrOrders } from "@/components/pos/QrOrders";
import { getOpenQrOrders, getOrderStatus, returnOrderLine, transitionSettledOrder } from "@/lib/pos/orders";
import { acceptQrOrderInState, prepareQrOrder, QrOrderValidationError, settleQrOrderInState, type PreparedQrOrder } from "@/lib/pos/qr-order";
import { getLanIPv4, isLanOrderServerSupported } from "@/lib/pos/lan-order-server";
import { isLanOrderBackgroundTaskActive, startLanOrderBackgroundService, startRemoteOrderBackgroundPolling } from "@/lib/pos/lan-order-background";
import { LAN_ORDER_PORT, type LanOrderServerHandle } from "@/lib/pos/lan-order-server.types";
import { QrOrderingPanel, type QrOrderingStatus } from "@/components/pos/QrOrderingPanel";
import { AuditLogPanel } from "@/components/pos/AuditLogPanel";
import { PickupNumberSettingsModal } from "@/components/pos/PickupNumberSettingsModal";
import { HeldOrdersPanel } from "@/components/pos/HeldOrdersPanel";
import { buildHostMenuSyncSnapshot, buildRemoteMenuSnapshot, EXTERNAL_TEXT_MODIFIER_GROUP_ID, getHostMenuSyncSignature, getRemoteOrderIds, isHelperMenuSnapshotCandidate, isIncomingMenuUpdateEnvelope, isRemoteScanHeldOrder, mergeIncomingHeldOrder, parseHelperMenuSnapshot, parseIncomingMenuUpdate, parseIncomingRemoteOrder, reconcileHelperMenuSnapshot, remoteOrderToHeldOrder, type RemoteMenuSnapshot } from "@/lib/pos/remote-order-sync";
import { bindRemoteOrderDirectory, deleteIncomingRemoteOrderFile, exportRemoteMenuSnapshot, getRemoteOrderDirectoryUri, isRemoteHelperOnline, isRemoteOrderSyncEnabled, listIncomingMenuFiles, listIncomingRemoteOrderFiles, readRemoteMenuSyncFile, setRemoteOrderSyncEnabled as persistRemoteOrderSyncEnabled, writeRemoteReadyOrder } from "@/lib/pos/remote-order-storage";
import { getPrintTemplateSnapshot, importPrintTemplateDocument, refreshPrintTemplateCache } from "@/lib/pos/print-template-cache";
import { materializePrinterBatchJobs } from "@/lib/pos/print-raster";
import { buildLanMenuSyncSnapshot, parseLanIncomingOrder, parseLanMenuSyncSnapshot, reconcileIncomingHqMenu, reconcileLanMenu, type ParsedLanMenu } from "@/lib/pos/lan-sync-schema";
import { OrderNoteManagement } from "@/components/pos/OrderNoteManagement";
import { composeOrderNote, toggleOrderNoteOption, type OrderNoteSelections } from "@/lib/pos/order-notes";
import { appendAuditEvent, createAuditEvent } from "@/lib/pos/audit";
import { removeEmployeeCredential, setEmployeePin, verifyOwnerPin } from "@/lib/pos/credentials";
import { upsertOwnerEmployee } from "@/lib/pos/employee-access";
import { assertPermission, hasPermission } from "@/lib/pos/permissions";
import { encodePrinterPayload, printPrinterBatch, sendPrinterBytes, type PrinterBatchResult, type PrinterTarget } from "@/modules/orangepos-printer/src";
import { AppNumericInput } from "@/components/pos/AppNumericInput";

const C = { orange: "#F15A24", orangeDark: "#CE4B1D", cream: "#F6F2EB", paper: "#FFFFFF", ink: "#292724", muted: "#8A8580", line: "#E2DED7", pale: "#FFF0E8", green: "#3B8D65", gray: "#F0EFED", dark: "#292929" };
const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const stableContentKey = (value: string) => { let hash = 2166136261; for (let index = 0; index < value.length; index += 1) hash = Math.imul(hash ^ value.charCodeAt(index), 16777619); return (hash >>> 0).toString(36); };
const E_INVOICE_PRODUCTION_PERMISSION_KEY = "orangepos_einvoice_production_issue_enabled";
const E_INVOICE_REMINDER_PREFERENCES_KEY = "orangepos_einvoice_reminder_preferences_v1";
const REMOTE_ORDER_RETRY_BASE_MS = 2_000;
const REMOTE_ORDER_RETRY_MAX_MS = 30_000;
const fmt = (n: number) => money(n);
const sameChoices = (a: Choice[], b: Choice[]) => JSON.stringify([...a].sort((x,y)=>`${x.groupId}${x.optionId}`.localeCompare(`${y.groupId}${y.optionId}`))) === JSON.stringify([...b].sort((x,y)=>`${x.groupId}${x.optionId}`.localeCompare(`${y.groupId}${y.optionId}`)));
const posMenuOnly = (state: PosState) => projectMenuOnly({ categories: state.categories, products: state.products, groups: state.groups });
const menuContentSignature = (menu: { categories: unknown[]; products: unknown[]; groups: unknown[] }) => JSON.stringify([menu.categories, menu.products, menu.groups]);
const sharedMenuContentSignature = (state: PosState) => getHostMenuSyncSignature(buildHostMenuSyncSnapshot(state));

type ManagementKind = "products" | "categories" | "modifiers" | "tables";
type PendingOwnerApproval = { label: string; action: () => Promise<void>; resolve: () => void; reject: (error: Error) => void };
type PendingMenuUpdate = { uri: string; name: string; content: string; source: "saf" | "lan"; updateId?: string; snapshot: RemoteMenuSnapshot; parsedLan?: ParsedLanMenu };
type Panel = "modifier" | "held-orders" | "checkout" | "order-note-checkout" | "order-notes" | "display" | "catalog" | ManagementKind | "orders" | "qr-orders" | "audit" | "account" | "staff" | "handover" | "einvoice" | "printers" | "product-settings" | "qr" | "product-form" | "category-form" | "group-form" | "table-form" | null;
export default function HomeScreen() {
  const { width, height } = useWindowDimensions();
  const firebaseSession = useFirebaseStoreSession();
  const firebaseSessionRef = useRef(firebaseSession);
  firebaseSessionRef.current = firebaseSession;
  useEffect(() => { void refreshPrintTemplateCache(); }, []);
  const [firebaseOnlineOrders, setFirebaseOnlineOrders] = useState<FirebaseOnlineOrder[]>([]);
  const remoteOrderImportInFlightRef = useRef(new Set<string>());
  const firebaseScanAllowed = !firebaseSession || firebaseSession.store.enableScan;
  const remoteOrderPollingEnabled = Boolean(firebaseSession?.store.enableScan && firebaseSession.store.customerOrderingEnabled && firebaseSession.store.isOpen);
  const layoutTier = getPosLayoutTier(width);
  const compact = layoutTier === "compact";
  const tabletLayout = layoutTier === "tablet";
  const largePosMode = layoutTier === "large";
  const narrowPhone = width < 520;
  const [data, setData] = useState<PosState | null>(null);
  const [productGridWidth, setProductGridWidth] = useState(0);
  const [clockNow, setClockNow] = useState(() => new Date());
  const [loginAccessState, setLoginAccessState] = useState<LocalAccessState | null>(null);
  const [orientationNotice, setOrientationNotice] = useState("");
  const [loadError, setLoadError] = useState("");
  const [categoryId, setCategoryId] = useState("all");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [mode, setMode] = useState<DiningMode>("外帶" as DiningMode);
  const [table, setTable] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [note, setNote] = useState("");
  const [orderNoteSelections, setOrderNoteSelections] = useState<OrderNoteSelections>({});
  const [orderNoteManualDraft, setOrderNoteManualDraft] = useState("");
  const orderNoteCheckoutProcessedRef = useRef(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [qaCenterOpen, setQaCenterOpen] = useState(false);
  const [pickupSettingsOpen, setPickupSettingsOpen] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  const [selectedManagement, setSelectedManagement] = useState<{ kind: ManagementKind; ids: string[] }>({ kind: "products", ids: [] });
  const [bulkDeleteConfirmation, setBulkDeleteConfirmation] = useState<{ kind: ManagementKind; ids: string[] } | null>(null);
  const [featureAuthorization, setFeatureAuthorization] = useState<FeatureAuthorizationId | null>(null);
  const [featureActivationStatus, setFeatureActivationStatus] = useState<Partial<Record<FeatureAuthorizationId, boolean>>>({});
  const pendingFeaturePanelRef = useRef<Panel>(null);
  const panelRequestIdRef = useRef(0);
  const [productTarget, setProductTarget] = useState<Product | null>(null);
  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  const [draftChoices, setDraftChoices] = useState<Choice[]>([]);
  const [draftUnitPrice, setDraftUnitPrice] = useState("");
  const [draftGifted, setDraftGifted] = useState(false);
  const [draftPriceError, setDraftPriceError] = useState("");
  const [formId, setFormId] = useState<string | null>(null);
  const [formImageUri, setFormImageUri] = useState<string | undefined>(undefined);
  const [formName, setFormName] = useState("");
  const [formPrice, setFormPrice] = useState("");
  const [formIsVariablePrice, setFormIsVariablePrice] = useState(false);
  const [formCategory, setFormCategory] = useState("");
  const [formGroupIds, setFormGroupIds] = useState<string[]>([]);
  const [formProductIds, setFormProductIds] = useState<string[]>([]);
  const [formProductCategoryId, setFormProductCategoryId] = useState("");
  const [formRequired, setFormRequired] = useState(true);
  const [formMulti, setFormMulti] = useState(false);
  const [formMaxSelect, setFormMaxSelect] = useState("");
  const [formMaxSelectError, setFormMaxSelectError] = useState("");
  const [formOptionText, setFormOptionText] = useState("");
  const [received, setReceived] = useState("");
  const [receivedManual, setReceivedManual] = useState(false);
  const receivedRef = useRef("");
  const receivedManualRef = useRef(false);
  const replaceReceivedOnNextDigitRef = useRef(false);
  const [payments, setPayments] = useState<{method:string;amount:number}[]>([]);
  const [checkoutDiscountAmount, setCheckoutDiscountAmount] = useState(0);
  const [checkoutDiscountExpanded, setCheckoutDiscountExpanded] = useState(false);
  const [checkoutDiscountLabel, setCheckoutDiscountLabel] = useState("");
  const [manualDiscountText, setManualDiscountText] = useState("");
  const [payMethod, setPayMethod] = useState("現金");
  const [invoiceDraft, setInvoiceDraft] = useState<InvoiceCheckoutDraft>(createInvoiceCheckoutDraft);
  const [productionIssueEnabled, setProductionIssueEnabled] = useState(false);
  const [productionIssuePermissionLoaded, setProductionIssuePermissionLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const checkoutProcessingRef = useRef(false);
  const [heldOrderBusy, setHeldOrderBusy] = useState(false);
  const [loadedHeldOrderId, setLoadedHeldOrderId] = useState<string | null>(null);
  const [completedOrder, setCompletedOrder] = useState<Order | null>(null);
  const [printerSnackbar, setPrinterSnackbar] = useState("");
  const [invoiceReminderPreferences, setInvoiceReminderPreferences] = useState<EInvoiceReminderPreferences>(EMPTY_EINVOICE_REMINDER_PREFERENCES);
  const [invoiceReminderPreferencesLoaded, setInvoiceReminderPreferencesLoaded] = useState(false);
  const [invoiceReminderCause, setInvoiceReminderCause] = useState<EInvoiceReminderCause | null>(null);
  const [invoiceBalanceToast, setInvoiceBalanceToast] = useState("");
  const invoiceBalanceToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const invoiceIssueInProgressRef = useRef(false);
  const [invoiceIssueSettledTick, setInvoiceIssueSettledTick] = useState(0);
  const [cashDrawerBusy, setCashDrawerBusy] = useState(false);
  const [receiptPreferenceBusy, setReceiptPreferenceBusy] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupNotice, setBackupNotice] = useState("");
  const [remoteOrderDirectoryUri, setRemoteOrderDirectoryUri] = useState<string | null>(null);
  const [remoteHelperOnline, setRemoteHelperOnline] = useState(false);
  const [remoteOrderSyncEnabled, setRemoteOrderSyncEnabled] = useState(false);
  const [remoteOrderSyncBusy, setRemoteOrderSyncBusy] = useState(false);
  const [remoteOrderSyncNotice, setRemoteOrderSyncNotice] = useState("");
  const [cloudMenuSyncBusy, setCloudMenuSyncBusy] = useState(false);
  const [cloudMenuSyncNotice, setCloudMenuSyncNotice] = useState("");
  const [pendingMenuUpdates, setPendingMenuUpdates] = useState<PendingMenuUpdate[]>([]);
  const [incomingHeldAlertKind, setIncomingHeldAlertKind] = useState<"addon" | null>(null);
  const [menuUpdateApplyBusy, setMenuUpdateApplyBusy] = useState(false);
  const [catalogBusy, setCatalogBusy] = useState(false);
  const [catalogNotice, setCatalogNotice] = useState("");
  const [managementNotice, setManagementNotice] = useState("");
  const [quickPriceAdjustment, setQuickPriceAdjustment] = useState(false);
  const [quickPriceDraft, setQuickPriceDraft] = useState<Record<string, number>>({});
  const [quickPriceTarget, setQuickPriceTarget] = useState<Product | null>(null);
  const [quickPriceValue, setQuickPriceValue] = useState("");
  const [quickPriceSaving, setQuickPriceSaving] = useState(false);
  const [quickPriceNotice, setQuickPriceNotice] = useState("");
  const [productArrangement, setProductArrangement] = useState(false);
  const [arrangementDraftIds, setArrangementDraftIds] = useState<string[]>([]);
  const [arrangementSelectedId, setArrangementSelectedId] = useState<string | null>(null);
  const [arrangementSaving, setArrangementSaving] = useState(false);
  const [arrangementNotice, setArrangementNotice] = useState("");
  const [categoryArrangementSelectedId, setCategoryArrangementSelectedId] = useState<string | null>(null);
  const [categoryArrangementSaving, setCategoryArrangementSaving] = useState(false);
  useEffect(() => { if (panel !== "categories") setCategoryArrangementSelectedId(null); }, [panel]);
  const [temporaryAccessCleared, setTemporaryAccessCleared] = useState(false);
  const [loggedInEmployeeId, setLoggedInEmployeeId] = useState<string | null>(null);
  const hasLocalSessionRef = useRef(false);
  const [ownerConfigured, setOwnerConfigured] = useState(false);
  const [ownerApproval, setOwnerApproval] = useState<PendingOwnerApproval | null>(null);
  const [ownerPinInput, setOwnerPinInput] = useState("");
  const [ownerPinError, setOwnerPinError] = useState("");
  const [ownerPinBusy, setOwnerPinBusy] = useState(false);
  const requestedOrientation = data?.screenDisplay?.orientation;
  const loggedInEmployeeIdRef = useRef(loggedInEmployeeId);
  const [accessNotice, setAccessNotice] = useState("");
  const [loadedQrOrderId, setLoadedQrOrderId] = useState<string | null>(null);
  const [lanStatus, setLanStatus] = useState<QrOrderingStatus>("stopped");
  const [lanIpAddress, setLanIpAddress] = useState("");
  const [lanError, setLanError] = useState("");
  const lanServerRef = useRef<LanOrderServerHandle | null>(null);
  const lanStartingRef = useRef(false);
  const qrSubmitQueueRef = useRef<Promise<void>>(Promise.resolve());
  const lanIncomingOrderQueueRef = useRef<Promise<void>>(Promise.resolve());
  const lanIncomingOrderHandlerRef = useRef<(payload: unknown) => Promise<{ orderId: string; heldOrderId: string }>>(async () => { throw new Error("POS 接單流程尚未就緒。"); });
  const lanIncomingMenuHandlerRef = useRef<(payload: unknown) => Promise<{ updateId?: string; pendingCount: number }>>(async () => { throw new Error("POS 菜單流程尚未就緒。"); });
  const heldOrderOperationLockRef = useRef(false);
  const remoteOrderPollLockRef = useRef(false);
  const remoteOrderFilesInFlightRef = useRef(new Set<string>());
  const pendingMenuUpdatesByUriRef = useRef(new Map<string, PendingMenuUpdate>());
  const processedMenuUpdateFilesRef = useRef(new Map<string, string>());
  const remoteReadyLocksRef = useRef(new Set<string>());
  const failedRemoteOrderFileContentsRef = useRef(new Map<string, { content: string; retryAt: number; delayMs: number }>());
  const remoteOrderScanFailureRef = useRef({ retryAt: 0, delayMs: REMOTE_ORDER_RETRY_BASE_MS });
  const remoteOrderScannerRef = useRef<() => Promise<void>>(async () => undefined);
  const remoteOrderServiceStopRef = useRef<(() => Promise<void>) | null>(null);
  const remoteMenuWriteQueueRef = useRef<Promise<void>>(Promise.resolve());
  const remoteMenuLastSignatureRef = useRef("");
  const helperMenuLastFingerprintRef = useRef("");
  const cloudMenuStartupStoreRef = useRef("");
  const helperMenuSyncLockRef = useRef(false);
  const dataRef = useRef(data);
  const fullDataLoadRef = useRef<Promise<PosState> | null>(null);
  const cartRef = useRef(cart);
  const loadedQrOrderIdRef = useRef(loadedQrOrderId);
  dataRef.current = data;
  cartRef.current = cart;
  loadedQrOrderIdRef.current = loadedQrOrderId;
  loggedInEmployeeIdRef.current = loggedInEmployeeId;
  const commitData = useCallback((next: PosState) => {
    const previous = dataRef.current;
    const session = firebaseSessionRef.current;
    const nextMenu = posMenuOnly(next);
    const menuChanged = !!previous && menuContentSignature(posMenuOnly(previous)) !== menuContentSignature(nextMenu);
    const sharedMenuChanged = !!previous && sharedMenuContentSignature(previous) !== sharedMenuContentSignature(next);
    const committed = sharedMenuChanged
      ? { ...next, menuUpdatedAt: next.menuUpdatedAt && next.menuUpdatedAt > (previous?.menuUpdatedAt ?? 0) ? next.menuUpdatedAt : Date.now() }
      : next;
    dataRef.current = committed;
    setData(committed);
    if (sharedMenuChanged) void saveLocalState(committed).catch((error) => setLoadError(`菜單同步時間戳保存失敗：${error instanceof Error ? error.message : String(error)}`));
    // All manual category/product/modifier edits pass through commitData. Remote snapshots and first-load seeds are not re-uploaded.
    if (menuChanged && session && loggedInEmployeeIdRef.current) {
      const remoteSignature = session.menu ? menuContentSignature(projectMenuOnly(session.menu)) : null;
      if (remoteSignature !== menuContentSignature(nextMenu)) {
        void session.syncLocalMenu(nextMenu, next).catch((error) => setLoadError(`本機菜單保存失敗：${error instanceof Error ? error.message : String(error)}`));
      }
    }
  }, []);
  const syncHelperMenuSnapshot = useCallback(async (directoryUri: string): Promise<"handled" | "none" | "busy" | "invalid"> => {
    if (helperMenuSyncLockRef.current) return "busy";
    helperMenuSyncLockRef.current = true;
    try {
      const content = await readRemoteMenuSyncFile();
      if (content === null) return "none";
      let input: unknown;
      try { input = JSON.parse(content); }
      catch { return "invalid"; }
      if (!isHelperMenuSnapshotCandidate(input)) return "none";
      const snapshot = parseHelperMenuSnapshot(input);
      if (!snapshot) return "invalid";
      const fingerprint = `${directoryUri}:${content}`;
      if (helperMenuLastFingerprintRef.current === fingerprint) return "none";
      const current = dataRef.current;
      if (!current) return "none";
      if (snapshot.updatedAt === undefined || snapshot.updatedAt <= (current.menuUpdatedAt ?? 0)) {
        helperMenuLastFingerprintRef.current = fingerprint;
        return "none";
      }
      if (snapshot.printTemplates !== undefined) {
        try { await importPrintTemplateDocument(snapshot.printTemplates); }
        catch { /* A template cache failure must not block an otherwise valid menu snapshot. */ }
      }
      const localSnapshot = buildRemoteMenuSnapshot(current);
      const menuSignature = (value: typeof snapshot | typeof localSnapshot) => JSON.stringify([value.categories, value.products, value.modifierGroups]);
      const matches = menuSignature(localSnapshot) === menuSignature(snapshot);
      const currentTemplates = await getPrintTemplateSnapshot();
      if (matches) {
        if (snapshot.updatedAt !== undefined && snapshot.updatedAt > (current.menuUpdatedAt ?? 0)) {
          const versioned = { ...current, menuUpdatedAt: snapshot.updatedAt };
          await saveLocalState(versioned);
          dataRef.current = versioned;
          setData(versioned);
        }
        helperMenuLastFingerprintRef.current = fingerprint;
        remoteMenuLastSignatureRef.current = `${directoryUri}:${getHostMenuSyncSignature(buildHostMenuSyncSnapshot(current, currentTemplates))}`;
        return "handled";
      }
      const updated = reconcileHelperMenuSnapshot(current, snapshot);
      const updatedSnapshot = buildHostMenuSyncSnapshot(updated, currentTemplates);
      const exportSignature = `${directoryUri}:${getHostMenuSyncSignature(updatedSnapshot)}`;
      await saveLocalState(updated);
      helperMenuLastFingerprintRef.current = fingerprint;
      // Suppress the automatic local export caused by adopting this exact helper snapshot.
      remoteMenuLastSignatureRef.current = exportSignature;
      commitData(updated);
      setRemoteOrderSyncNotice("");
      return "handled";
    } catch (error) {
      setRemoteOrderSyncNotice(`helper 菜單同步失敗：${error instanceof Error ? error.message : String(error)}`);
      return "invalid";
    } finally {
      helperMenuSyncLockRef.current = false;
    }
  }, [commitData]);
  const synchronizeProductionMenu = useCallback(async (): Promise<string> => {
    const session = firebaseSession;
    const storeId = session?.store.storeId;
    if (!session || !storeId) throw new Error("目前沒有已登入的商家 storeId，無法同步菜單。");
    const revision = session.getSessionRevision();
    if (!(await session.ensureStoreActive(revision)) || !session.isSessionRevisionCurrent(revision)) {
      throw new Error("商家登入狀態已變更，菜單同步已取消。");
    }
    if (Platform.OS === "android" && remoteOrderDirectoryUri) await syncHelperMenuSnapshot(remoteOrderDirectoryUri);
    const token = await readCloudflareAccessToken();
    const [cloudMenu, sharedFile] = await Promise.all([
      getProductionMenu(storeId, { token }),
      Platform.OS === "android" && remoteOrderDirectoryUri ? readRemoteMenuSyncFile() : Promise.resolve(null),
    ]);
    if (!session.isSessionRevisionCurrent(revision) || firebaseSessionRef.current?.store.storeId !== storeId) {
      throw new Error("同步期間商家 storeId 已切換，已停止套用結果。");
    }
    const localState = dataRef.current;
    if (!localState) throw new Error("本機菜單尚未載入。");
    const sharedUpdatedAt = getMenuSyncFileUpdatedAt(sharedFile);
    const cloudUpdatedAt = cloudMenu.updatedAt ?? cloudMenu.menu?.updatedAt ?? 0;

    if (cloudMenu.menu && (sharedUpdatedAt === null || cloudUpdatedAt > sharedUpdatedAt)) {
      const remoteMenu = cloudMenu.menu;
      const currentSignature = menuContentSignature(projectMenuOnly({
        categories: localState.categories, products: localState.products, groups: localState.groups,
      }));
      const remoteSignature = menuContentSignature(projectMenuOnly(remoteMenu));
      if (currentSignature !== remoteSignature) {
        const updated: PosState = {
          ...localState,
          categories: remoteMenu.categories,
          products: mergeRemoteMenuPreservingLocalImages(localState.products, remoteMenu.products, localState.categories, remoteMenu.categories),
          groups: remoteMenu.groups,
        };
        await saveLocalState(updated, { shouldCommit: () => session.isSessionRevisionCurrent(revision) });
        if (!session.isSessionRevisionCurrent(revision)) throw new Error("商家登入狀態已變更，雲端菜單未套用至畫面。");
        dataRef.current = updated;
        setData(updated);
        return "正式網域菜單較新，已更新本機資料並保留分店商品圖片路徑。";
      }
      return "正式網域菜單與本機內容一致，無需更新。";
    }

    if (sharedUpdatedAt !== null && sharedUpdatedAt > cloudUpdatedAt) {
      const localMenu = projectMenuOnly({
        categories: localState.categories, products: localState.products, groups: localState.groups, updatedAt: sharedUpdatedAt,
      });
      await postProductionMenu(storeId, localMenu, { token });
      return "共享資料夾菜單較新，已背景送交正式網域同步。";
    }
    return cloudMenu.menu ? "正式網域與共享資料夾菜單已比對，無較新版本。" : "目前尚無較新的雲端菜單；本機菜單與店鋪識別維持不變。";
  }, [firebaseSession?.store.storeId, firebaseSession?.getSessionRevision, firebaseSession?.ensureStoreActive, firebaseSession?.isSessionRevisionCurrent, remoteOrderDirectoryUri, syncHelperMenuSnapshot]);
  const handleManualMenuSync = useCallback(async () => {
    if (cloudMenuSyncBusy) return;
    setCloudMenuSyncBusy(true);
    setCloudMenuSyncNotice("");
    try { setCloudMenuSyncNotice(await synchronizeProductionMenu()); }
    catch (error) { setCloudMenuSyncNotice(`菜單同步失敗：${error instanceof Error ? error.message : "請檢查網路與商家登入狀態"}`); }
    finally { setCloudMenuSyncBusy(false); }
  }, [cloudMenuSyncBusy, synchronizeProductionMenu]);
  useEffect(() => {
    const storeId = firebaseSession?.store.storeId;
    if (!storeId) { cloudMenuStartupStoreRef.current = ""; return; }
    if (!data || cloudMenuStartupStoreRef.current === storeId) return;
    cloudMenuStartupStoreRef.current = storeId;
    void synchronizeProductionMenu().then(setCloudMenuSyncNotice).catch((error) => {
      setCloudMenuSyncNotice(`啟動菜單同步待處理：${error instanceof Error ? error.message : "請確認網路與商家登入"}`);
    });
  }, [firebaseSession?.store.storeId, data !== null, synchronizeProductionMenu]);
  const ensureFullDataLoaded = async (): Promise<PosState> => {
    if (dataRef.current) return dataRef.current;
    if (fullDataLoadRef.current) return fullDataLoadRef.current;
    setLoadError("");
    const loadTask = (async () => {
      let initial = await initLocalDatabase();
      const owner = initial.employees?.find((employee) => employee.role === "owner") ?? initial.employees?.[0];
      if (owner && (owner.role !== "owner" || owner.employeeNumber !== "0000")) {
        initial = { ...initial, employees: (initial.employees ?? []).map((employee) => employee.id === owner.id ? { ...employee, role: "owner", employeeNumber: "0000" } : employee) };
        await saveLocalState(initial);
      }
      commitData(initial);
      const activeOrder = initial.activeQrOrderId ? initial.orders.find((order) => order.id === initial.activeQrOrderId) : undefined;
      if (activeOrder && getOrderStatus(activeOrder) === "已接單") {
        setCart(activeOrder.lines.map((line) => ({ ...line, choices: [...line.choices] })));
        setMode(activeOrder.mode);
        setTable(activeOrder.tableName ?? "");
        setNote(activeOrder.note);
        setLoadedQrOrderId(activeOrder.id);
      }
      return initial;
    })();
    fullDataLoadRef.current = loadTask;
    try {
      return await loadTask;
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : String(error));
      throw error;
    } finally {
      fullDataLoadRef.current = null;
    }
  };
  const temporaryOwner: Employee = { id: "temporary-local-owner", employeeNumber: "0000", name: "店主", role: "owner" };
  const currentActor = (state: PosState | null = dataRef.current) => state?.employees?.find((employee) => employee.id === loggedInEmployeeIdRef.current)
    ?? (state && !(state.employees ?? []).length ? temporaryOwner : undefined);
  const maybeMarkLocalSetupComplete = async (state: PosState) => {
    if (!state.merchantProfile?.businessName.trim()) return;
    const owner = state.employees?.find((employee) => employee.role === "owner") ?? state.employees?.find((employee) => employee.employeeNumber === "0000");
    if (!owner) return;
    try {
      if (await getEmployeeCredential(owner.id)) await markLocalStoreSetupComplete();
    } catch { /* PIN setup remains available; the temporary activation is not marked complete. */ }
  };
  const requireOwnerApproval = (label: string, action: () => Promise<void>): Promise<void> => {
    if (currentActor()?.role === "owner") return action();
    return new Promise<void>((resolve, reject) => {
      setOwnerPinInput("");
      setOwnerPinError("");
      setOwnerApproval({ label, action, resolve, reject });
    });
  };
  const requireFreshOwnerApproval = (label: string, action: () => Promise<void>): Promise<void> => {
    if (ownerApproval) return Promise.reject(new Error("目前已有待處理的 PIN 驗證。"));
    return new Promise<void>((resolve, reject) => {
      setOwnerPinInput("");
      setOwnerPinError("");
      setOwnerApproval({ label, action, resolve, reject });
    });
  };
  const cancelOwnerApproval = () => {
    const pending = ownerApproval;
    setOwnerApproval(null);
    setOwnerPinInput("");
    pending?.reject(new Error("已取消店主授權，原操作未執行。"));
  };
  const confirmOwnerApproval = async () => {
    if (!/^(?:\d{4}|\d{8})$/.test(ownerPinInput) || ownerPinBusy || !ownerApproval) return;
    setOwnerPinBusy(true);
    try {
      const owner = dataRef.current?.employees?.find((employee) => employee.role === "owner");
      if (!owner || !(await verifyOwnerPin(owner.id, ownerPinInput))) {
        setOwnerPinError("店主 PIN 不正確，操作尚未執行。");
        return;
      }
      const pending = ownerApproval;
      setOwnerApproval(null);
      setOwnerPinInput("");
      try { await pending.action(); pending.resolve(); }
      catch (error) { pending.reject(error instanceof Error ? error : new Error("敏感操作執行失敗。")); }
    } catch (error) {
      setOwnerPinError(error instanceof Error ? error.message : "店主 PIN 驗證失敗。");
    } finally { setOwnerPinBusy(false); }
  };

  useEffect(() => { const timer = setInterval(() => setClockNow(new Date()), 1000); return () => clearInterval(timer); }, []);

  useEffect(() => {
    let active = true;
    if (Platform.OS !== "android" || !remoteOrderDirectoryUri) {
      setRemoteHelperOnline(false);
      return () => { active = false; };
    }
    const refresh = () => {
      void isRemoteHelperOnline().then((online) => { if (active) setRemoteHelperOnline(online); });
    };
    refresh();
    const timer = setInterval(refresh, 5_000);
    return () => { active = false; clearInterval(timer); };
  }, [remoteOrderDirectoryUri]);

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(E_INVOICE_REMINDER_PREFERENCES_KEY).then((raw) => {
      if (!active || !raw) return;
      try {
        const parsed = JSON.parse(raw) as Partial<EInvoiceReminderPreferences>;
        const record = (value: unknown): Record<string, string> => value && typeof value === "object" && !Array.isArray(value)
          ? Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string"))
          : {};
        setInvoiceReminderPreferences({
          autoShownOn: record(parsed.autoShownOn),
          dismissedOn: record(parsed.dismissedOn),
          completedPeriod: record(parsed.completedPeriod),
        });
      } catch {
        setInvoiceReminderPreferences(EMPTY_EINVOICE_REMINDER_PREFERENCES);
      }
    }).catch(() => {
      if (active) setPrinterSnackbar("無法讀取電子發票提醒偏好；本次仍會依預設規則提醒。");
    }).finally(() => {
      if (active) setInvoiceReminderPreferencesLoaded(true);
    });
    return () => { active = false; };
  }, []);

  const persistInvoiceReminderPreferences = async (next: EInvoiceReminderPreferences) => {
    setInvoiceReminderPreferences(next);
    try {
      await AsyncStorage.setItem(E_INVOICE_REMINDER_PREFERENCES_KEY, JSON.stringify(next));
    } catch {
      setPrinterSnackbar("電子發票提醒狀態無法保存至本機；請檢查裝置儲存空間。");
    }
  };

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(E_INVOICE_PRODUCTION_PERMISSION_KEY)
      .then((value) => { if (active) setProductionIssueEnabled(value === "true"); })
      .catch(() => { if (active) setProductionIssueEnabled(false); })
      .finally(() => { if (active) setProductionIssuePermissionLoaded(true); });
    return () => { active = false; };
  }, []);

  const saveProductionIssuePermission = async (enabled: boolean) => {
    if (!productionIssuePermissionLoaded) return;
    if (!enabled) setProductionIssueEnabled(false);
    try {
      await AsyncStorage.setItem(E_INVOICE_PRODUCTION_PERMISSION_KEY, enabled ? "true" : "false");
      setProductionIssueEnabled(enabled);
    } catch {
      setProductionIssueEnabled(false);
      setPrinterSnackbar("正式開票設定無法保存；為安全起見，已維持關閉。請檢查裝置儲存空間後重試。");
    }
  };

  useEffect(() => {
    let active = true;
    const owner = data?.employees?.find((employee) => employee.role === "owner") ?? data?.employees?.find((employee) => employee.employeeNumber === "0000");
    setOwnerConfigured(false);
    if (!owner) return () => { active = false; };
    void getEmployeeCredential(owner.id).then((credential) => { if (active) setOwnerConfigured(Boolean(credential)); }).catch(() => { if (active) setOwnerConfigured(false); });
    return () => { active = false; };
  }, [data?.employees]);

  useEffect(() => {
    if (!printerSnackbar) return;
    const timeout = setTimeout(() => setPrinterSnackbar(""), 6000);
    return () => clearTimeout(timeout);
  }, [printerSnackbar]);

  useEffect(() => {
    let active = true;
    const storeId = firebaseSession?.store.storeId;
    setLoginAccessState(null);
    if (storeId) setActiveLocalBranchId(storeId, false);
    loadLocalAccessState()
      .then((accessState) => { if (active) { setLoginAccessState(accessState); if (!accessState.employees.length) void ensureFullDataLoaded().catch(() => undefined); } })
      .catch((error) => { if (active) setLoadError(error instanceof Error ? error.message : String(error)); });
    return () => { active = false; };
  }, [firebaseSession?.store.storeId]);
  useEffect(() => {
    const remoteMenu = firebaseSession?.menu;
    if (!remoteMenu || !dataRef.current || firebaseSession?.isLocalMenuSyncPending()) return;
    const current = dataRef.current;
    const sameMenu = menuContentSignature(posMenuOnly(current)) === menuContentSignature(projectMenuOnly(remoteMenu));
    if (sameMenu) return;
    let active = true;
    const sessionRevision = firebaseSession?.getSessionRevision();
    void (async () => {
      try {
        if (firebaseSession && !(await firebaseSession.ensureStoreActive(sessionRevision))) return;
        if (!active || (firebaseSession && !firebaseSession.isSessionRevisionCurrent(sessionRevision!))) return;
        if (firebaseSession?.isLocalMenuSyncPending()) return;
        const latest = dataRef.current;
        if (!latest) return;
        const unchanged = menuContentSignature(posMenuOnly(latest)) === menuContentSignature(projectMenuOnly(remoteMenu));
        if (unchanged) return;
        const productsWithLocalImages = mergeRemoteMenuPreservingLocalImages(latest.products, remoteMenu.products, latest.categories, remoteMenu.categories);
        const updated: PosState = { ...latest, categories: remoteMenu.categories, products: productsWithLocalImages, groups: remoteMenu.groups };
        if (firebaseSession && !firebaseSession.isSessionRevisionCurrent(sessionRevision!)) return;
        await saveLocalState(updated, firebaseSession ? { shouldCommit: () => firebaseSession.isSessionRevisionCurrent(sessionRevision!) } : undefined);
        if (active && (!firebaseSession || firebaseSession.isSessionRevisionCurrent(sessionRevision!))) commitData(updated);
      } catch (error) {
        if (active) setLoadError(`商家狀態檢查或菜單同步失敗：${error instanceof Error ? error.message : "未知錯誤"}`);
      }
    })();
    return () => { active = false; };
  }, [firebaseSession?.menu, firebaseSession?.ensureStoreActive, firebaseSession?.isLocalMenuSyncPending, data, commitData]);
  useEffect(() => {
    const storeId = firebaseSession?.store.storeId;
    if (!storeId || !remoteOrderPollingEnabled) { setFirebaseOnlineOrders([]); return; }
    return listenFirebaseOnlineOrders(storeId, setFirebaseOnlineOrders, (error) => {
      console.warn("Firebase 線上掃碼訂單監聽失敗：", error);
    });
  }, [firebaseSession?.store.storeId, remoteOrderPollingEnabled]);
  useEffect(() => {
    if (!data || !firebaseOnlineOrders.length) return;
    let active = true;
    void (async () => {
      const current = dataRef.current;
      if (!current) return;
      const newOrders: Order[] = [];
      const claimedIds: string[] = [];
      const alreadyLocalIds: string[] = [];
      try {
        let workingState = current;
        for (const remote of firebaseOnlineOrders) {
          if (remote.status !== "pending" && remote.status !== "accepted") continue;
          if (current.orders.some((order) => order.firebaseOnlineOrderId === remote.id || order.clientRequestId === remote.clientRequestId)) {
            alreadyLocalIds.push(remote.id);
            continue;
          }
          if (remoteOrderImportInFlightRef.current.has(remote.id)) continue;
          remoteOrderImportInFlightRef.current.add(remote.id);
          claimedIds.push(remote.id);
          try {
            const prepared = prepareQrOrder(workingState, {
              clientRequestId: remote.clientRequestId,
              mode: remote.mode,
              ...(remote.tableName ? { tableName: remote.tableName } : {}),
              note: remote.note,
              lines: remote.lines,
            }, uid, new Date(remote.createdAt).toISOString(), { allowDineInWithoutTable: true });
            const linkedOrder = { ...prepared.order, firebaseOnlineOrderId: remote.id };
            newOrders.push(linkedOrder);
            workingState = { ...workingState, orders: [...workingState.orders, linkedOrder] };
          } catch (error) {
            remoteOrderImportInFlightRef.current.delete(remote.id);
            claimedIds.splice(claimedIds.indexOf(remote.id), 1);
            console.warn(`略過無法依目前菜單驗證的線上訂單 ${remote.id}:`, error);
          }
        }
        if (!active) return;
        const latest = dataRef.current;
        if (!latest) return;
        const additions = newOrders.filter((order) => !latest.orders.some((existing) => existing.firebaseOnlineOrderId === order.firebaseOnlineOrderId || existing.clientRequestId === order.clientRequestId));
        if (additions.length) {
          const updated = { ...latest, orders: [...additions, ...latest.orders] };
          await saveLocalState(updated);
          if (!active) return;
          dataRef.current = updated;
          commitData(updated);
          show("qr-orders");
          for (const order of additions) {
            void notifyNewQrOrder(order, latest.scanOrderAlertSoundEnabled !== false, latest.scanOrderAlertSoundMode ?? "voice1").catch(() => undefined);
            void reprintSalesOrder(order, "kitchen", true).catch((error) => setPrinterSnackbar(`掃碼單已存入本機；廚房單列印未啟動：${error instanceof Error ? error.message : "請檢查出單機設定"}`));
          }
        }
        const locallyStoredIds = new Set([...alreadyLocalIds, ...additions.map((order) => order.firebaseOnlineOrderId).filter((id): id is string => Boolean(id))]);
        const storeId = firebaseSession?.store.storeId;
        if (storeId) await Promise.all([...locallyStoredIds].map((orderId) => acknowledgeFirebaseOnlineOrder(storeId, orderId).catch((error) => {
          console.warn(`線上訂單 ${orderId} 已保存在本機，但暫存清理失敗，後續輪詢會重試：`, error);
        })));
      } finally {
        for (const id of claimedIds) remoteOrderImportInFlightRef.current.delete(id);
      }
    })().catch((error) => console.warn("無法匯入 Firebase 線上掃碼訂單：", error));
    return () => { active = false; };
  }, [firebaseOnlineOrders, data, commitData, firebaseSession?.store.storeId]);
  useEffect(() => {
    let active = true;
    void Promise.all([getRemoteOrderDirectoryUri(), isRemoteOrderSyncEnabled()]).then(([uri, enabled]) => {
      if (!active) return;
      setRemoteOrderDirectoryUri(uri);
      setRemoteOrderSyncEnabled(enabled);
    }).catch((error) => { if (active) setRemoteOrderSyncNotice(`讀取共享資料夾設定失敗：${error instanceof Error ? error.message : String(error)}`); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    let active = true;
    if (Platform.OS !== "android" || !loggedInEmployeeId || !remoteOrderSyncEnabled || !remoteOrderDirectoryUri) {
      const stop = remoteOrderServiceStopRef.current;
      remoteOrderServiceStopRef.current = null;
      if (stop) void stop().catch((error) => console.warn("停止共享資料夾背景輪詢失敗：", error));
      return () => { active = false; };
    }
    void startRemoteOrderBackgroundPolling(() => remoteOrderScannerRef.current()).then((stop) => {
      if (!active) void stop();
      else {
        remoteOrderServiceStopRef.current = stop;
        setRemoteOrderSyncNotice("");
      }
    }).catch((error) => {
      if (active) setRemoteOrderSyncNotice(`背景接單服務無法啟動：${error instanceof Error ? error.message : String(error)}`);
    });
    return () => {
      active = false;
      const stop = remoteOrderServiceStopRef.current;
      remoteOrderServiceStopRef.current = null;
      if (stop) void stop().catch((error) => console.warn("停止共享資料夾背景輪詢失敗：", error));
    };
  }, [loggedInEmployeeId, remoteOrderDirectoryUri, remoteOrderSyncEnabled]);
  useEffect(() => {
    if (!data || !remoteOrderDirectoryUri || Platform.OS !== "android") return;
    remoteMenuWriteQueueRef.current = remoteMenuWriteQueueRef.current.catch(() => undefined).then(async () => {
      const latest = dataRef.current;
      if (!latest) return;
      const helperStatus = await syncHelperMenuSnapshot(remoteOrderDirectoryUri);
      if (helperStatus !== "none") return;
      const printTemplates = await getPrintTemplateSnapshot();
      const snapshot = buildHostMenuSyncSnapshot(latest, printTemplates);
      const serialized = `${remoteOrderDirectoryUri}:${getHostMenuSyncSignature(snapshot)}`;
      if (remoteMenuLastSignatureRef.current === serialized) return;
      await exportRemoteMenuSnapshot(snapshot);
      remoteMenuLastSignatureRef.current = serialized;
      setRemoteOrderSyncNotice("");
    }).catch((error) => setRemoteOrderSyncNotice(`菜單背景匯出失敗：${error instanceof Error ? error.message : String(error)}`));
  }, [data?.categories, data?.products, data?.groups, data?.tables, data?.orderNoteGroups, data?.printerProfiles, data?.addons, remoteOrderDirectoryUri, syncHelperMenuSnapshot]);
  useEffect(() => {
    if (!remoteOrderDirectoryUri || Platform.OS !== "android") return;
    let active = true;
    const sync = () => {
      void syncHelperMenuSnapshot(remoteOrderDirectoryUri).then((status) => {
        if (active && status === "invalid") setRemoteOrderSyncNotice("helper 菜單快照格式不完整或無效；本機菜單未變更，來源檔保留。");
      });
    };
    sync();
    const timer = setInterval(sync, 2000);
    return () => { active = false; clearInterval(timer); };
  }, [remoteOrderDirectoryUri, syncHelperMenuSnapshot]);
  useEffect(() => { if (data) saveLocalState(data).catch((e) => setLoadError(String(e))); }, [data]);
  useEffect(() => {
    if (!requestedOrientation || Platform.OS === "web") return;
    let active = true;
    const lock = requestedOrientation === "portrait"
      ? ScreenOrientation.OrientationLock.PORTRAIT
      : ScreenOrientation.OrientationLock.LANDSCAPE;
    void ScreenOrientation.lockAsync(lock)
      .then(() => { if (active) setOrientationNotice(""); })
      .catch((error) => {
        if (active) setOrientationNotice(`方向切換未能套用：${error instanceof Error ? error.message : "請確認原生 App 權限或重新建置。"}`);
      });
    return () => { active = false; };
  }, [requestedOrientation]);

  useEffect(() => {
    let active = true;
    const features: FeatureAuthorizationId[] = ["qr-ordering", "employee-attendance", "e-invoice"];
    void Promise.all(features.map(async (feature) => [feature, await hasLocalFeatureActivation(feature)] as const)).then((results) => {
      if (!active) return;
      setFeatureActivationStatus((current) => {
        const next = { ...current };
        results.forEach(([feature, activated]) => {
          if (current[feature] !== true) next[feature] = activated;
        });
        return next;
      });
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (nextState) => {
      if (nextState !== "active" || !loggedInEmployeeIdRef.current) return;
      void initLocalDatabase().then(async (latest) => {
        dataRef.current = latest;
        commitData(latest);
        const activeServer = lanServerRef.current;
        if (activeServer && (!activeServer.isListening() || !isLanOrderBackgroundTaskActive())) {
          lanServerRef.current = null;
          await activeServer.close().catch(() => undefined);
          setLanStatus("stopped");
          setLanError("背景接單狀態無法確認；請檢查服務並手動重新啟動。");
        }
      }).catch((error) => setLoadError(`回到前景時讀取本機資料失敗：${error instanceof Error ? error.message : "未知錯誤"}`));
    });
    return () => subscription.remove();
  }, [commitData]);

  const total = useMemo(() => cartTotal(cart), [cart]);
  const cartQuantityByProduct = useMemo(() => {
    const quantities = new Map<string, number>();
    for (const line of cart) quantities.set(line.productId, (quantities.get(line.productId) ?? 0) + line.quantity);
    return quantities;
  }, [cart]);
  const heldQrOrderIds = useMemo(() => new Set((data?.heldOrders ?? []).map((order) => order.id)), [data?.heldOrders]);
  const openQrOrders = useMemo(() => getOpenQrOrders(data?.orders ?? []).filter((order) => !heldQrOrderIds.has(order.id)), [data?.orders, heldQrOrderIds]);
  const pendingQrOrderCount = useMemo(() => openQrOrders.filter((order) => getOrderStatus(order) === "待接單").length, [openQrOrders]);
  const firstPendingQrOrder = openQrOrders.find((order) => getOrderStatus(order) === "待接單");
  const incomingHeldOrders = useMemo(() => (data?.heldOrders ?? []).filter((order) => Boolean(order.sourceType) || isRemoteScanHeldOrder(order)), [data?.heldOrders]);
  const incomingHeldOrderCount = useMemo(() => new Set(incomingHeldOrders.flatMap((order) => getRemoteOrderIds(order).length ? getRemoteOrderIds(order) : [order.id])).size, [incomingHeldOrders]);
  const remoteHeldOrders = useMemo(() => incomingHeldOrders.filter(isRemoteScanHeldOrder), [incomingHeldOrders]);
  const remoteHeldOrderCount = useMemo(() => new Set(remoteHeldOrders.flatMap(getRemoteOrderIds)).size, [remoteHeldOrders]);
  const latestIncomingHeldOrder = useMemo(() => [...incomingHeldOrders].sort((a, b) => Date.parse(b.heldAt) - Date.parse(a.heldAt))[0], [incomingHeldOrders]);
  const latestRemoteHeldOrder = useMemo(() => [...remoteHeldOrders].sort((a, b) => Date.parse(b.heldAt) - Date.parse(a.heldAt))[0], [remoteHeldOrders]);
  const incomingAlertKind = pendingQrOrderCount > 0
    ? "order"
    : pendingMenuUpdates.length > 0 || (incomingHeldOrderCount > 0 && incomingHeldAlertKind === "addon")
      ? "green"
      : incomingHeldOrderCount > 0 ? "order" : "idle";
  const incomingOrderAlertTitle = pendingQrOrderCount > 0
    ? "掃碼新單"
    : pendingMenuUpdates.length > 0
      ? "收到總部新菜單"
      : incomingHeldOrderCount > 0 && incomingHeldAlertKind === "addon"
        ? "加點／訂單更新"
        : !latestIncomingHeldOrder
          ? "掃碼新單"
          : isRemoteScanHeldOrder(latestIncomingHeldOrder)
            ? "遠端掃碼單"
            : latestIncomingHeldOrder.sourceType === "dine_in" || latestIncomingHeldOrder.mode === "內用"
              ? `內用單 · 桌號${latestIncomingHeldOrder.tableName || "未指定"}`
              : "現場外帶單";
  const incomingOrderAlertDetail = pendingQrOrderCount > 0
    ? `${pendingQrOrderCount} 筆待接單 · 點擊直接接單並轉入掛單`
    : pendingMenuUpdates.length > 0
      ? `點擊確認套用 · ${pendingMenuUpdates.length} 份待處理${incomingHeldOrderCount ? ` · 另有 ${incomingHeldOrderCount} 筆新單` : ""}`
      : remoteHeldOrderCount > 0
        ? `電話：${latestRemoteHeldOrder?.phoneNumber || "未提供"}（遠端共 ${remoteHeldOrderCount} 筆）`
        : `${incomingHeldOrderCount} 筆待處理`;
  const serialText = String(data?.pickupNumberNext?.[mode] ?? ((data?.orders.filter(order => order.mode === mode).length ?? 0) + 1)).padStart(3, "0");
  const orderNumber = `${mode === "內用" ? "D" : mode === "外帶" ? "T" : "P"}${serialText}`;
  const cloudMenuMissing = Boolean(firebaseSession?.cloudOnline && !firebaseSession.menu && (data?.products.length ?? 0) === 0);
  const visibleProducts = useMemo(() => { const list = (data?.products ?? []).filter(p => p.active && isProductVisibleInCategory(p, categoryId)); if (!productArrangement) return list; const order = new Map(arrangementDraftIds.map((id, index) => [id, index])); return [...list].sort((a, b) => (order.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (order.get(b.id) ?? Number.MAX_SAFE_INTEGER)); }, [data, categoryId, productArrangement, arrangementDraftIds]);
  const modifierCategoryIds = useMemo(() => data?.categories.map(category => category.id) ?? [], [data?.categories]);
  const modifierAssignmentCategories = useMemo(() => {
    if (!data) return [];
    const knownCategoryIds = new Set(data.categories.map(category => category.id));
    const hasUncategorizedProducts = data.products.some(product => !knownCategoryIds.has(product.categoryId));
    return hasUncategorizedProducts
      ? [...data.categories, { id: UNASSIGNED_PRODUCT_CATEGORY_ID, name: "未分類", color: C.gray, sort: data.categories.length }]
      : data.categories;
  }, [data]);
  const modifierAssignmentProducts = useMemo(
    () => filterModifierProductsByCategory(data?.products ?? [], formProductCategoryId, modifierCategoryIds),
    [data?.products, formProductCategoryId, modifierCategoryIds],
  );
  const modifierAssignmentAllSelected = modifierAssignmentProducts.length > 0
    && modifierAssignmentProducts.every(product => formProductIds.includes(product.id));
  const patchData = useCallback((fn: (s: PosState) => PosState) => { const current = dataRef.current; if (current) commitData(fn(current)); }, [commitData]);
  const createFirstOwnerLocally = async (name: string, pin: string): Promise<{ id: string; employeeNumber: string }> => {
    if (!name.trim() || !/^\d{4}$/.test(pin)) throw new Error("請輸入店主姓名與四位數 PIN。");
    const existingAccess = await loadLocalAccessState();
    const upserted = upsertOwnerEmployee(existingAccess.employees, name, uid);
    await setEmployeePin(upserted.owner.id, pin);
    let updatedAccess: LocalAccessState;
    try {
      updatedAccess = await saveLocalAccessState({ employees: upserted.employees, attendanceRecords: existingAccess.attendanceRecords });
      setLoginAccessState(updatedAccess);
      const latest = dataRef.current;
      if (latest) {
        const updated = { ...latest, employees: updatedAccess.employees, attendanceRecords: updatedAccess.attendanceRecords };
        commitData(updated);
        await maybeMarkLocalSetupComplete(updated);
      }
    } catch (cause) {
      if (upserted.created) await removeEmployeeCredential(upserted.owner.id).catch(() => undefined);
      throw cause;
    }
    await markInitialSetupDone();
    return { id: upserted.owner.id, employeeNumber: upserted.owner.employeeNumber };
  };
  const addEmployee = async (name: string, password: string, role: EmployeeRole = "cashier", pay?: EmployeePaySettings): Promise<{ id: string; employeeNumber: string }> => {
    const currentData = dataRef.current;
    if (!currentData) throw new Error("本機資料庫尚未就緒。");
    if (!name.trim()) throw new Error("請填寫員工姓名。");
    if (!currentData.employees?.length) {
      const employeeNumber = "0000";
      const employee = { id: uid(), name: name.trim(), employeeNumber, active: true, role: "owner" as const };
      await setEmployeePin(employee.id, password);
      const updated = { ...currentData, employees: [employee], auditEvents: [createAuditEvent(employee, "employee.create", `建立首位店主：${employee.name}`, { targetType: "employee", targetId: employee.id, result: "success" })] };
      try { await saveLocalState(updated); } catch (error) { await removeEmployeeCredential(employee.id); throw error; }
      commitData(updated);
      return { id: employee.id, employeeNumber: employee.employeeNumber };
    }
    assertPermission(currentActor()?.role, "staff:manage");
    if (role === "manager" && currentActor()?.role !== "owner") throw new Error("只有店主可以建立店長帳戶。");
    const employeeNumber = generateEmployeeCardNumber(currentData.employees ?? []);
    const employee = { id: uid(), name: name.trim(), employeeNumber, active: true, role, ...pay };
    const withEmployee = { ...currentData, employees: [...(currentData.employees ?? []), employee], attendanceRecords: currentData.attendanceRecords ?? [] };
    const updated = appendAuditEvent(withEmployee, createAuditEvent(currentActor()!, "employee.create", `新增員工：${employee.name}`, { targetType: "employee", targetId: employee.id, after: role, result: "success" }));
    if (!/^\d{4}$/.test(password)) throw new Error("員工登入 PIN 必須是 4 位數字。");
    await setEmployeePin(employee.id, password);
    try { await saveLocalState(updated); } catch (error) { await removeEmployeeCredential(employee.id); throw error; }
    commitData(updated);
    return { id: employee.id, employeeNumber: employee.employeeNumber };
  };
  const setOwnerPin = async (employeeId: string, pin: string) => {
    const currentData = dataRef.current;
    if (!currentData || currentData.employees?.some((employee) => employee.role === "owner" && employee.id !== employeeId)) throw new Error("店主帳戶狀態不符，無法重新設定。");
    await setEmployeePin(employeeId, pin);
    const employees = (currentData.employees ?? []).map((employee) => ({ ...employee, role: employee.id === employeeId ? "owner" as const : employee.role ?? "cashier" as const }));
    const updated = { ...currentData, employees };
    await saveLocalState(updated);
    commitData(updated);
    await maybeMarkLocalSetupComplete(updated);
  };
  const setEmployeeActive = async (employeeId: string, active: boolean, auditDetail = "") => {
    const currentData = dataRef.current;
    if (!currentData) throw new Error("本機資料庫尚未就緒。");
    const employee = (currentData.employees ?? []).find((item) => item.id === employeeId);
    if (!employee) throw new Error("找不到該員工。");
    if (!active && findOpenAttendanceRecord(currentData.attendanceRecords ?? [], employeeId)) throw new Error("此員工尚未下班，請先完成下班打卡。");
    if (!active && employee.role === "manager" && (currentData.employees ?? []).filter((item) => item.role === "manager" && item.active !== false).length <= 1) throw new Error("至少需保留一位店長帳號");
    let updated: PosState = { ...currentData, employees: (currentData.employees ?? []).map((item) => item.id === employeeId ? { ...item, active } : item) };
    const actor = currentActor();
    if (actor) updated = appendAuditEvent(updated, createAuditEvent(actor, active ? "employee.restore" : "employee.disable", `${active ? "還原" : "停用"}員工：${employee.name}${auditDetail ? `；${auditDetail}` : ""}`, { targetType: "employee", targetId: employee.id, before: employee.active === false ? "inactive" : "active", after: active ? "active" : auditDetail ? `inactive；${auditDetail}` : "inactive", result: "success" }));
    await saveLocalState(updated);
    commitData(updated);
  };
  const finalizeEmployeeOffboarding = async (employeeId: string, summary: PayrollSummary | null, directDelete: boolean) => {
    const actor = currentEmployee;
    if (!actor) throw new Error("目前登入狀態已失效，請重新登入後再操作。");
    assertPermission(actor.role, "staff:manage");
    const currentData = dataRef.current;
    if (!currentData) throw new Error("本機資料庫尚未就緒。");
    const target = (currentData.employees ?? []).find((item) => item.id === employeeId);
    if (!target) throw new Error("找不到該員工。");
    const mode = directDelete ? "direct" : "settlement";
    const validationError = getEmployeeOffboardingError(target, currentData.employees ?? [], currentData.attendanceRecords ?? [], mode, actor.id);
    if (validationError) throw new Error(validationError);
    const auditDetail = directDelete
      ? "未有打卡紀錄，直接移除登入權限"
      : `離職實發 $${Math.round(summary?.netPay ?? 0)}；結算 ${summary?.startDate.toLocaleDateString("zh-TW")} 至 ${summary?.endDate.toLocaleDateString("zh-TW")}`;
    const latest = dataRef.current;
    const currentTarget = latest?.employees?.find((item) => item.id === employeeId);
    if (!latest || !currentTarget) throw new Error("員工資料已變更，請重新開啟離職結算。");
    const latestError = getEmployeeOffboardingError(currentTarget, latest.employees ?? [], latest.attendanceRecords ?? [], mode, actor.id);
    if (latestError) throw new Error(latestError);
    await setEmployeeActive(employeeId, false, auditDetail);
    await removeEmployeeCredential(employeeId);
  };
  const clockInEmployee = async (employeeId: string) => {
    const record: AttendanceRecord = { id: uid(), employeeId, clockIn: new Date().toISOString() };
    const currentData = dataRef.current;
    if (!currentData) {
      const updatedAccessState = await recordLocalAttendanceClockIn(employeeId, record);
      setLoginAccessState(updatedAccessState);
      return;
    }
    if (!(currentData.employees ?? []).some((employee) => employee.id === employeeId && employee.active !== false)) throw new Error("找不到有效員工，請重新選擇。");
    const records = currentData.attendanceRecords ?? [];
    if (findOpenAttendanceRecord(records, employeeId)) throw new Error("此員工已有未完成的上班打卡，請先下班打卡。");
    const updated: PosState = { ...currentData, attendanceRecords: [...records, record] };
    await saveLocalState(updated);
    commitData(updated);
  };
  const clockOutEmployee = async (employeeId: string): Promise<{ record: AttendanceRecord; records: AttendanceRecord[] }> => {
    if (!data) throw new Error("本機資料庫尚未就緒。");
    const records = data.attendanceRecords ?? [];
    const open = findOpenAttendanceRecord(records, employeeId);
    if (!open) throw new Error("找不到目前員工的上班打卡紀錄。");
    const closed: AttendanceRecord = { ...open, clockOut: new Date().toISOString() };
    const updatedRecords = records.map((record) => record.id === open.id ? closed : record);
    const updated: PosState = { ...data, attendanceRecords: updatedRecords };
    await saveLocalState(updated);
    commitData(updated);
    return { record: closed, records: updatedRecords };
  };
  const adjustAttendanceRecord = async (candidate: AttendanceRecord) => {
    const actor = currentEmployee;
    if (!actor) throw new Error("目前登入狀態已失效，請重新登入後再操作。");
    assertPermission(actor.role, "staff:manage");
    const current = dataRef.current;
    if (!current) throw new Error("本機資料庫尚未就緒。");
    const employee = (current.employees ?? []).find((item) => item.id === candidate.employeeId && item.active !== false);
    if (!employee) throw new Error("找不到有效員工，請重新選擇。");
    const start = Date.parse(candidate.clockIn);
    const end = Date.parse(candidate.clockOut ?? "");
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || end > Date.now()) {
      throw new Error("上下班時間無效或晚於目前時間，請修正後再保存。");
    }
    const records = current.attendanceRecords ?? [];
    const overlapError = validateAttendanceRecordOverlap(records, candidate);
    if (overlapError) throw new Error(overlapError);
    const before = records.find((record) => record.id === candidate.id);
    if (before && before.employeeId !== candidate.employeeId) throw new Error("打卡紀錄識別碼不符，請重新選擇該員工的紀錄。");
    const adjusted = { ...candidate, managerEntered: true, managerNote: "店長補登／修改" };
    const attendanceRecords = before
      ? records.map((record) => record.id === candidate.id ? adjusted : record)
      : [...records, adjusted];
    const updated = appendAuditEvent({ ...current, attendanceRecords }, createAuditEvent(actor, "attendance.adjust", `${before ? "修改" : "補登"}打卡：${employee.name} ${adjusted.clockIn} ～ ${adjusted.clockOut}`, {
      targetType: "attendance", targetId: adjusted.id,
      before: before ? JSON.stringify({ clockIn: before.clockIn, clockOut: before.clockOut }) : "無既有紀錄",
      after: JSON.stringify({ clockIn: adjusted.clockIn, clockOut: adjusted.clockOut, managerEntered: true }), result: "success",
    }));
    await saveLocalState(updated);
    commitData(updated);
  };
  const updateProductDisplay = (patch: Partial<NonNullable<PosState["productDisplay"]>>) => patchData(current => ({ ...current, productDisplay: { ...createDefaultProductDisplayPreferences(), ...current.productDisplay, ...patch } }));
  const beginProductArrangement = () => { const current = dataRef.current; if (!current) return; setArrangementDraftIds(current.products.map(product => product.id)); setArrangementSelectedId(null); setArrangementNotice(""); setPanel(null); setAdminOpen(false); setProductArrangement(true); };
  const cancelProductArrangement = () => { setProductArrangement(false); setArrangementDraftIds([]); setArrangementSelectedId(null); setArrangementNotice(""); };
  const selectArrangementProduct = (productId: string) => { if (!arrangementSelectedId) { setArrangementSelectedId(productId); return; } const current = dataRef.current; const source = current?.products.find(product => product.id === arrangementSelectedId); const target = current?.products.find(product => product.id === productId); if (!source || !target) { setArrangementSelectedId(productId); return; } if (source.categoryId !== target.categoryId) { setArrangementSelectedId(productId); setArrangementNotice("請在同一分類內選擇目標商品。已改選新商品。"); return; } setArrangementDraftIds(ids => { const next = [...ids]; const from = next.indexOf(arrangementSelectedId); const to = next.indexOf(productId); if (from >= 0 && to >= 0 && from !== to) { const [moved] = next.splice(from, 1); next.splice(to, 0, moved!); } return next; }); setArrangementSelectedId(null); setArrangementNotice(""); };
  const saveProductArrangement = async () => { const current = dataRef.current; if (!current || arrangementSaving) return; const ordered = reorderCatalog(current.categories, current.products, current.categories.map(category => category.id), arrangementDraftIds); const updated: PosState = { ...current, categories: ordered.categories, products: ordered.products }; setArrangementSaving(true); setArrangementNotice(""); try { await saveLocalState(updated); commitData(updated); cancelProductArrangement(); } catch (error) { setArrangementNotice(`排列保存失敗：${error instanceof Error ? error.message : "未知錯誤"}`); } finally { setArrangementSaving(false); } };
  const selectArrangementCategory = async (categoryId: string) => {
    if (categoryArrangementSaving) return;
    if (!categoryArrangementSelectedId) { setCategoryArrangementSelectedId(categoryId); setManagementNotice(""); return; }
    if (categoryArrangementSelectedId === categoryId) { setCategoryArrangementSelectedId(null); return; }
    const current = dataRef.current;
    if (!current) return;
    const categoryOrder = [...current.categories].sort((a, b) => a.sort - b.sort).map((category) => category.id);
    const from = categoryOrder.indexOf(categoryArrangementSelectedId);
    const to = categoryOrder.indexOf(categoryId);
    if (from < 0 || to < 0) { setCategoryArrangementSelectedId(categoryId); return; }
    const [moved] = categoryOrder.splice(from, 1);
    categoryOrder.splice(to, 0, moved!);
    const byId = new Map(current.categories.map((category) => [category.id, category]));
    const categories = categoryOrder.map((id, sort) => ({ ...byId.get(id)!, sort }));
    const updated: PosState = { ...current, categories };
    setCategoryArrangementSelectedId(null);
    setCategoryArrangementSaving(true);
    setManagementNotice("");
    try {
      await AsyncStorage.setItem("sortOrder", JSON.stringify(categoryOrder));
      await saveLocalState(updated);
      commitData(updated);
      setManagementNotice("分類順序已保存並同步到點餐畫面。");
    } catch (error) {
      setManagementNotice(`分類排序保存失敗：${error instanceof Error ? error.message : "未知錯誤"}`);
    } finally { setCategoryArrangementSaving(false); }
  };
  const updateScreenDisplay = (patch: Partial<NonNullable<PosState["screenDisplay"]>>) => patchData(current => ({ ...current, screenDisplay: { ...createDefaultScreenDisplayPreferences(), ...current.screenDisplay, ...patch } }));
  const openPickupNumberSettings = () => { if (!loadedQrOrderIdRef.current) setPickupSettingsOpen(true); };
  const savePickupNumberStart = async (startNumber: number) => {
    await requireOwnerApproval("變更牌號起始號", async () => {
      const current = dataRef.current;
      if (!current) throw new Error("本機資料庫尚未就緒。");
      const pickupNumberNext = { "內用": startNumber, "外帶": startNumber, "電話": startNumber };
      const updated: PosState = { ...current, pickupNumberStart: startNumber, pickupNumberNext };
      const actor = currentActor(current);
      const audited = actor ? appendAuditEvent(updated, createAuditEvent(actor, "settings.change", `設定牌號起始號：${String(startNumber).padStart(3, "0")}`, { targetType: "pickup-number", before: String(current.pickupNumberStart ?? 1), after: String(startNumber), result: "success" })) : updated;
      await saveLocalState(audited);
      commitData(audited);
    });
  };
  const show = (p: Panel) => {
    const requestId = ++panelRequestIdRef.current;
    if (p === "products" || p === "categories" || p === "modifiers" || p === "tables") {
      setSelectedManagement(current => current.kind === p ? current : { kind: p, ids: [] });
    }
    if (p === null) {
      pendingFeaturePanelRef.current = null;
      setFeatureAuthorization(null);
      setPanel(null);
      return;
    }
    const feature = getFeatureAuthorizationForPanel(p);
    if (!feature) {
      pendingFeaturePanelRef.current = null;
      setFeatureAuthorization(null);
      setPanel(p);
      return;
    }
    pendingFeaturePanelRef.current = p;
    void hasLocalFeatureActivation(feature).then((activated) => {
      if (requestId !== panelRequestIdRef.current) return;
      if (activated) {
        setFeatureActivationStatus((current) => ({ ...current, [feature]: true }));
        pendingFeaturePanelRef.current = null;
        setFeatureAuthorization(null);
        setPanel(p);
      } else {
        setFeatureAuthorization(feature);
      }
    }).catch(() => {
      if (requestId === panelRequestIdRef.current) setFeatureAuthorization(feature);
    });
  };
  const cancelFeatureAuthorization = () => {
    panelRequestIdRef.current += 1;
    pendingFeaturePanelRef.current = null;
    setFeatureAuthorization(null);
  };
  const handleFeatureAuthorized = (feature: FeatureAuthorizationId) => {
    if (feature !== featureAuthorization) return;
    setFeatureActivationStatus((current) => ({ ...current, [feature]: true }));
    const target = pendingFeaturePanelRef.current;
    pendingFeaturePanelRef.current = null;
    setFeatureAuthorization(null);
    if (target) setPanel(target);
  };
  const submitQrOrder = useCallback((payload: unknown): Promise<Order> => {
    if (!firebaseScanAllowed) return Promise.reject(new Error("總部已關閉本分店掃碼權限，目前無法接收掃碼訂單。"));
    const persistOrder = async () => {
      const current = dataRef.current;
      if (!current) throw new Error("POS 本機菜單尚未就緒，請稍後再送單。");
      let prepared: PreparedQrOrder;
      try {
        prepared = prepareQrOrder(current, payload, uid);
      } catch (error) {
        throw new QrOrderValidationError(error instanceof Error ? error.message : "送單內容未通過本機菜單驗證。");
      }
      if (prepared.duplicate) {
        show("qr-orders");
        return prepared.order;
      }
      const order = prepared.order;
      const currentNext = current.pickupNumberNext?.[order.mode]
        ?? current.orders.filter((item) => item.mode === order.mode).length + 1;
      const updated: PosState = {
        ...current,
        orders: [order, ...current.orders],
        pickupNumberNext: { ...current.pickupNumberNext, [order.mode]: currentNext + 1 },
      };
      await saveLocalState(updated);
      dataRef.current = updated;
      commitData(updated);
      show("qr-orders");
      void notifyNewQrOrder(order, current.scanOrderAlertSoundEnabled !== false, current.scanOrderAlertSoundMode ?? "voice1").catch((error) => console.warn("掃碼新訂單聲音提醒未能播放：", error));
      return order;
    };
      const queued = qrSubmitQueueRef.current.then(persistOrder, persistOrder);
      qrSubmitQueueRef.current = queued.then(() => undefined, () => undefined);
      return queued;
  }, [firebaseScanAllowed]);


  const stopLanService = useCallback(async (reason: QrOrderingStatus = "stopped") => {
    const activeServer = lanServerRef.current;
    lanServerRef.current = null;
    try {
      if (activeServer) await activeServer.close();
      setLanStatus(reason);
      setLanError(reason === "background-stopped" ? "App 已離開前景；本機服務已停止，回到工作台後請手動重新啟動。" : "");
    } catch (error) {
      setLanStatus("error");
      setLanError(`停止本機服務時發生問題：${error instanceof Error ? error.message : "未知錯誤"}`);
    }
  }, []);
  const refreshLanIp = useCallback(async () => {
    if (!isLanOrderServerSupported) {
      const message = "Web Preview 不支援 Android 區網 IP 查詢或本機伺服器。";
      setLanError(message);
      throw new Error(message);
    }
    try {
      const address = await getLanIPv4();
      setLanIpAddress(address);
      setLanError("");
      return address;
    } catch (error) {
      const message = error instanceof Error ? error.message : "無法讀取店內 Wi‑Fi IP。";
      setLanError(message);
      throw error;
    }
  }, []);
  const startLanService = useCallback(async () => {
    const lanTransferEnabled = dataRef.current?.lanDataTransferEnabled === true;
    if (!firebaseScanAllowed && !lanTransferEnabled) {
      setLanStatus("stopped");
      setLanError("客人 QR 點餐與同 Wi-Fi 資料傳輸皆已停用，無需啟動本機服務。");
      return;
    }
    if (!isLanOrderServerSupported) {
      setLanStatus("error");
      setLanError("Web Preview 不支援 Android TCP 區網服務；請使用 Android 自訂建置。");
      return;
    }
    const startingEmployeeId = loggedInEmployeeIdRef.current;
    if (!startingEmployeeId) {
      setLanStatus("error");
      setLanError("請先以員工工號登入，再啟動背景接單服務。");
      return;
    }
    if (lanStartingRef.current || lanServerRef.current) return;
    lanStartingRef.current = true;
    setLanStatus("starting");
    setLanError("");
    try {
      if (!dataRef.current) throw new Error("POS 本機菜單尚未就緒。");
      const address = await getLanIPv4();
      setLanIpAddress(address);
      if (AppState.currentState !== "active") throw new Error("請在 POS 前景中啟動背景接單服務。Android 不允許從背景啟動此前景服務。");
      await prepareQrOrderAlertChannel();
      const permission = await Notifications.getPermissionsAsync();
      const notificationPermission = permission.granted ? permission : await Notifications.requestPermissionsAsync();
      if (!notificationPermission.granted) throw new Error("背景接單需要持續顯示通知；請在 Android 系統設定允許橘點 POS 通知後再啟動。");
      if (AppState.currentState !== "active") throw new Error("請回到 POS 前景後重新啟動背景接單服務。");
      const server = await startLanOrderBackgroundService({
        getState: () => dataRef.current,
        customerQrEnabled: () => firebaseScanAllowed,
        lanDataTransferEnabled: () => dataRef.current?.lanDataTransferEnabled === true,
        submitOrder: submitQrOrder,
        getMenuSync: () => {
          const latest = dataRef.current;
          if (!latest) throw new Error("POS 本機菜單尚未就緒。");
          return buildLanMenuSyncSnapshot(latest);
        },
        submitLanOrder: (payload) => lanIncomingOrderHandlerRef.current(payload),
        submitIncomingMenu: (payload) => lanIncomingMenuHandlerRef.current(payload),
      }, LAN_ORDER_PORT);
      if (!firebaseScanAllowed && dataRef.current?.lanDataTransferEnabled !== true) {
        await server.close().catch(() => undefined);
        throw new Error("啟動期間兩種本機服務皆已停用，已取消啟動。");
      }
      if (loggedInEmployeeIdRef.current !== startingEmployeeId) {
        await server.close().catch(() => undefined);
        throw new Error("啟動期間員工已登出，已取消背景接單服務。");
      }
      lanServerRef.current = server;
      setLanStatus("running");
      setLanError("");
    } catch (error) {
      setLanStatus("error");
      setLanError(error instanceof Error ? error.message : "本機點餐服務啟動失敗。");
    } finally {
      lanStartingRef.current = false;
    }
  }, [firebaseScanAllowed, submitQrOrder]);

  useEffect(() => () => {
    const activeServer = lanServerRef.current;
    lanServerRef.current = null;
    if (activeServer) void activeServer.close().catch(() => undefined);
  }, []);
  useEffect(() => {
    if (!loggedInEmployeeId && lanServerRef.current) void stopLanService("stopped");
  }, [loggedInEmployeeId, stopLanService]);
  useEffect(() => {
    if (firebaseScanAllowed || data?.lanDataTransferEnabled === true) return;
    if (lanServerRef.current) void stopLanService("stopped");
    if (panel === "qr") setPanel(null);
  }, [firebaseScanAllowed, data?.lanDataTransferEnabled, panel, stopLanService]);
  useEffect(() => {
    if (!data || !loggedInEmployeeId || (!firebaseScanAllowed && data.lanDataTransferEnabled !== true) || !isLanOrderServerSupported || lanServerRef.current || lanStartingRef.current) return;
    void startLanService();
  }, [Boolean(data), loggedInEmployeeId, firebaseScanAllowed, data?.lanDataTransferEnabled, startLanService]);
  const groupById = (id: string) => data?.groups.find(g => g.id === id);
  const productModifierGroups = (product: Product) =>
    getProductModifierGroups(product, data?.categories ?? [], data?.groups ?? []);
  const missingRequiredGroup = productTarget
    ? getMissingRequiredModifierGroup(productModifierGroups(productTarget), draftChoices)
    : undefined;
  const missingRequired = Boolean(missingRequiredGroup);

  const quickAdd = (p: Product) => {
    if (p.isVariablePrice || hasRequiredModifierGroup(productModifierGroups(p))) {
      openProduct(p);
      return;
    }
    addLine(p, []);
  };
  const addLine = (p: Product, choices: Choice[], baseUnitPrice = p.price, gifted = false) => {
    const unitPrice = gifted ? 0 : baseUnitPrice;
    const existing = cart.find(l => l.productId === p.id && sameChoices(l.choices, choices) && (l.gifted === true) === gifted && (l.baseUnitPrice ?? l.unitPrice) === baseUnitPrice);
    if (existing) setCart(c => c.map(l => l.id === existing.id ? {...l, quantity:l.quantity+1} : l));
    else setCart(c => [...c, {id:uid(), productId:p.id, name:gifted?`[贈] ${p.name}`:p.name, unitPrice, baseUnitPrice, gifted, quantity:1, choices}]);
  };
  const openProduct = (p: Product, line?: CartLine) => {
    const allowedGroupIds = new Set(productModifierGroups(p).map((group) => group.id));
    const baseUnitPrice = line ? line.baseUnitPrice ?? line.unitPrice : p.price;
    setProductTarget(p); setEditingLineId(line?.id ?? null); setDraftChoices(line ? line.choices.filter((choice) => allowedGroupIds.has(choice.groupId) || choice.groupId === EXTERNAL_TEXT_MODIFIER_GROUP_ID) : []); setDraftUnitPrice(p.isVariablePrice ? (line ? String(baseUnitPrice) : "") : String(baseUnitPrice)); setDraftGifted(line?.gifted === true); setDraftPriceError(""); show("modifier");
  };
  const toggleChoice = (group: ModifierGroup, optionId: string) => {
    const option = group.options.find(o => o.id === optionId); if (!option) return;
    if (isModifierOptionLocked(group, draftChoices, optionId)) {
      const maxSelect = normalizeModifierMaxSelect(group.maxSelect);
      if (maxSelect !== undefined) setPrinterSnackbar(`「${group.name}」最多只能選擇 ${maxSelect} 份`);
      return;
    }
    setDraftChoices(prev => {
      const exists = prev.some(c => c.groupId===group.id && c.optionId===option.id);
      if (group.multi) return exists ? prev.filter(c=>!(c.groupId===group.id&&c.optionId===option.id)) : [...prev,{groupId:group.id,groupName:group.name,optionId:option.id,optionName:option.name,unitPrice:option.price,quantity:1}];
      return [...prev.filter(c=>c.groupId!==group.id),{groupId:group.id,groupName:group.name,optionId:option.id,optionName:option.name,unitPrice:option.price,quantity:1}];
    });
  };
  const bumpChoice = (groupId: string, optionId: string, delta: number) => {
    const group = data?.groups.find(item => item.id === groupId);
    if (delta > 0 && group && isModifierQuantityIncreaseLocked(group, draftChoices)) {
      const maxSelect = normalizeModifierMaxSelect(group.maxSelect);
      if (maxSelect !== undefined) setPrinterSnackbar(`「${group.name}」最多只能選擇 ${maxSelect} 份`);
      return;
    }
    setDraftChoices(prev=>prev.map(c=>c.groupId===groupId&&c.optionId===optionId?{...c,quantity:Math.max(1,c.quantity+delta)}:c));
  };
  const confirmModifiers = () => {
    if (!productTarget || !data) return;
    const parsedVariablePrice = Number(draftUnitPrice);
    const baseUnitPrice = productTarget.isVariablePrice
      ? parsedVariablePrice
      : (cart.find((line) => line.id === editingLineId)?.baseUnitPrice ?? cart.find((line) => line.id === editingLineId)?.unitPrice ?? productTarget.price);
    if (productTarget.isVariablePrice && (!Number.isFinite(parsedVariablePrice) || parsedVariablePrice <= 0)) {
      setDraftPriceError("時價必須輸入大於 0 的有效金額。請輸入今日價格後再加入購物車。");
      return;
    }
    setDraftPriceError("");
    const missing = getMissingRequiredModifierGroup(productModifierGroups(productTarget), draftChoices);
    if (missing) {
      Alert.alert("尚有必選客製項目", `請先選擇「${missing.name}」必選項`);
      return;
    }
    if (editingLineId) {
      const original = cart.find(l=>l.id===editingLineId);
      if (!original) return;
      const changed = {...original, name:draftGifted?`[贈] ${productTarget.name}`:productTarget.name, unitPrice:draftGifted?0:baseUnitPrice, baseUnitPrice, gifted:draftGifted, choices:draftChoices};
      const duplicate = cart.find(l=>l.id!==editingLineId&&l.productId===changed.productId&&sameChoices(l.choices,changed.choices)&&(l.gifted===true)===draftGifted&&(l.baseUnitPrice??l.unitPrice)===baseUnitPrice);
      setCart(prev=>duplicate?prev.filter(l=>l.id!==editingLineId).map(l=>l.id===duplicate.id?{...l,quantity:l.quantity+original.quantity}:l):prev.map(l=>l.id===editingLineId?changed:l));
    } else addLine(productTarget,draftChoices,baseUnitPrice,draftGifted);
    setPanel(null); setProductTarget(null);
  };
  const changeQty = (lineId: string, delta: number) => setCart(c=>c.map(l=>l.id===lineId?{...l,quantity:l.quantity+delta}:l).filter(l=>l.quantity>0));
  const persistHeldOrderRecord = async (heldOrder: HeldOrder, clearCartAfterSave: boolean, externalImport = false) => {
    if (heldOrderOperationLockRef.current) throw new Error("掛單正在更新，請稍後再試。");
    heldOrderOperationLockRef.current = true;
    setHeldOrderBusy(true);
    try {
      const current = dataRef.current;
      if (!current) throw new Error("本機資料庫尚未就緒。");
      const heldRemoteIds = new Set(getRemoteOrderIds(heldOrder));
      if ([...(current.heldOrders ?? []).filter((item) => item.id !== heldOrder.id), ...current.orders.filter((item) => item.id !== heldOrder.id)]
        .some((item) => getRemoteOrderIds(item).some((orderId) => heldRemoteIds.has(orderId)))) {
        throw new Error("此遠端訂單已匯入，避免重複建立掛單。");
      }
      const updated = { ...current, activeQrOrderId: current.activeQrOrderId === heldOrder.id ? undefined : current.activeQrOrderId, heldOrders: [heldOrder, ...(current.heldOrders ?? []).filter((order) => order.id !== heldOrder.id)] };
      await saveLocalState(updated);
      commitData(updated);
      if (clearCartAfterSave && !externalImport) {
        try {
          const order = heldOrderToPrintOrder(heldOrder);
          const profiles = updated.printerProfiles ?? [];
          const holdProfiles = profiles.filter((profile) => profile.enabled !== false
            && (getPrinterRole(profile) === "kitchen" || (getPrinterRole(profile) === "receipt" && profile.printOnHold === true)));
          const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
          const requests: PrinterBatchJob[] = createPrinterBatchJobs(order, holdProfiles, updated.products, updated.merchantProfile?.businessName, updated.merchantProfile?.phone, updated.merchantProfile?.address, updated.categories, false, updated.deliverySmartRouting)
            .map((request) => ({
              ...request,
              id: `hold:${order.id}:${request.profile.id}:${stamp}`,
              order: { ...request.order, sourceLabel: "掛單／未付款", ...(getPrinterRole(request.profile) === "receipt" ? { precheckout: true } : {}) },
            }));
          const ticketPrinter = selectPrinterForPickupTicket(profiles, updated.pickupTicketPrinterId ?? "");
          if (ticketPrinter) requests.push(createPickupTicketJob(order, ticketPrinter, updated.merchantProfile?.businessName, updated.merchantProfile?.phone, updated.merchantProfile?.address));
          dispatchNativePrinterBatch(requests);
        } catch (printError) {
          const message = printError instanceof Error ? printError.message : "請檢查本機印表機設定。";
          Alert.alert("掛單已保存，列印未完成", message);
        }
      } else if ((updated.printerProfiles ?? []).some((profile) => profile.enabled !== false && profile.printOnHold === true)) {
        try {
          await reprintSalesOrder(heldOrderToPrintOrder(heldOrder), "receipt", true, (profile) => profile.enabled !== false && profile.printOnHold === true);
        } catch (printError) {
          const message = printError instanceof Error ? printError.message : "請檢查本機印表機設定。";
          setPrinterSnackbar(`遠端訂單已掛單保存；依既有掛單列印設定送印失敗：${message}`);
        }
      }
      if (clearCartAfterSave) {
        setCart([]);
        setTable("");
        setPhoneNumber("");
        setNote("");
        setMode("外帶");
        setLoadedHeldOrderId(null);
        setLoadedQrOrderId(null);
        loadedQrOrderIdRef.current = null;
      }
    } finally {
      heldOrderOperationLockRef.current = false;
      setHeldOrderBusy(false);
    }
  };

  const holdCurrentCart = async () => {
    if (heldOrderBusy || heldOrderOperationLockRef.current || !cart.length) return;
    if (mode === "電話" && !phoneNumber.trim()) {
      Alert.alert("尚未輸入訂購電話", "請先填寫電話號碼，再將電話訂單掛起。");
      return;
    }
    const current = dataRef.current;
    if (!current) return;
    const previousHeldOrder = current.heldOrders?.find((order) => order.id === loadedHeldOrderId);
    const loadedQrOrder = loadedQrOrderIdRef.current ? current.orders.find((order) => order.id === loadedQrOrderIdRef.current) : undefined;
    const heldOrder: HeldOrder = {
      id: previousHeldOrder?.id ?? loadedQrOrder?.id ?? uid(),
      heldAt: new Date().toISOString(),
      mode,
      ...(mode === "內用" && table ? { tableName: table } : {}),
      ...(mode === "電話" && phoneNumber.trim() ? { phoneNumber: phoneNumber.trim() } : previousHeldOrder?.phoneNumber ? { phoneNumber: previousHeldOrder.phoneNumber } : {}),
      ...(previousHeldOrder?.customerName ? { customerName: previousHeldOrder.customerName } : {}),
      ...(previousHeldOrder?.pickupTime ? { pickupTime: previousHeldOrder.pickupTime } : {}),
      ...((previousHeldOrder?.pickupNumber ?? loadedQrOrder?.pickupNumber) ? { pickupNumber: previousHeldOrder?.pickupNumber ?? loadedQrOrder?.pickupNumber } : {}),
      ...((previousHeldOrder?.sourceType ?? loadedQrOrder?.sourceType) ? { sourceType: previousHeldOrder?.sourceType ?? loadedQrOrder?.sourceType } : {}),
      ...((previousHeldOrder?.carrierId ?? loadedQrOrder?.carrierId) ? { carrierId: previousHeldOrder?.carrierId ?? loadedQrOrder?.carrierId } : {}),
      ...((previousHeldOrder?.remoteOrderId ?? loadedQrOrder?.remoteOrderId) ? { remoteOrderId: previousHeldOrder?.remoteOrderId ?? loadedQrOrder?.remoteOrderId } : {}),
      ...(previousHeldOrder?.mergedOrderIds?.length ? { mergedOrderIds: [...previousHeldOrder.mergedOrderIds] } : {}),
      ...(previousHeldOrder?.readyNotifiedAt ? { readyNotifiedAt: previousHeldOrder.readyNotifiedAt } : {}),
      note,
      lines: cart.map((line) => ({ ...line, choices: line.choices.map((choice) => ({ ...choice })) })),
    };
    try { await persistHeldOrderRecord(heldOrder, true); }
    catch (error) {
      Alert.alert("掛單失敗", error instanceof Error ? error.message : "資料尚未保存，購物車內容已保留。");
    }
  };
  const configureRemoteOrderDirectory = async () => {
    setRemoteOrderSyncBusy(true);
    setRemoteOrderSyncNotice("");
    try {
      const uri = await bindRemoteOrderDirectory();
      if (!uri) {
        setRemoteOrderSyncNotice("未選擇資料夾；既有共享資料夾設定維持不變。");
        return;
      }
      await persistRemoteOrderSyncEnabled(true);
      setRemoteOrderDirectoryUri(uri);
      setRemoteOrderSyncEnabled(true);
      remoteMenuLastSignatureRef.current = "";
      setRemoteOrderSyncNotice("共享資料夾已授權；已啟用自動掃描 incoming_orders（每 2 秒），最新菜單會背景匯出至 menu_sync.json。");
    } catch (error) {
      setRemoteOrderSyncNotice(`共享資料夾設定失敗：${error instanceof Error ? error.message : String(error)}`);
    } finally { setRemoteOrderSyncBusy(false); }
  };
  const toggleRemoteOrderSync = async (enabled: boolean) => {
    setRemoteOrderSyncBusy(true);
    setRemoteOrderSyncNotice("");
    try {
      if (enabled && !remoteOrderDirectoryUri) throw new Error("請先授權 Download/OrangePOS 共享資料夾。");
      await persistRemoteOrderSyncEnabled(enabled);
      setRemoteOrderSyncEnabled(enabled);
      setRemoteOrderSyncNotice(enabled ? "背景訂單掃描已啟用；登入營業畫面時會以 Android 常駐服務每 2 秒檢查。" : "背景訂單掃描已停用；菜單背景匯出仍會在菜單變更時執行。");
    } catch (error) {
      setRemoteOrderSyncNotice(error instanceof Error ? error.message : "共享資料夾同步設定失敗。");
      throw error;
    } finally { setRemoteOrderSyncBusy(false); }
  };
  const toggleScanOrderAlertSound = async (enabled: boolean) => {
    const current = dataRef.current;
    if (!current) throw new Error("POS 本機資料尚未就緒。");
    const updated = { ...current, scanOrderAlertSoundEnabled: enabled };
    await saveLocalState(updated);
    dataRef.current = updated;
    commitData(updated);
  };
  const toggleScanOrderAlertSoundMode = async (mode: ScanOrderAlertSoundMode) => {
    const current = dataRef.current;
    if (!current) throw new Error("POS 本機資料尚未就緒。");
    const updated: PosState = { ...current, scanOrderAlertSoundMode: mode };
    await saveLocalState(updated);
    dataRef.current = updated;
    commitData(updated);
  };
  const toggleScanOrderVisualReminder = async (enabled: boolean) => {
    const current = dataRef.current;
    if (!current) throw new Error("POS 本機資料尚未就緒。");
    const updated: PosState = { ...current, scanOrderVisualReminderEnabled: enabled };
    await saveLocalState(updated);
    dataRef.current = updated;
    commitData(updated);
  };
  const toggleLanDataTransfer = async (enabled: boolean) => {
    const current = dataRef.current;
    if (!current) throw new Error("POS 本機資料尚未就緒。");
    const updated: PosState = { ...current, lanDataTransferEnabled: enabled };
    await saveLocalState(updated);
    dataRef.current = updated;
    commitData(updated);
    if (enabled) void startLanService();
    else if (!firebaseScanAllowed) void stopLanService("stopped");
  };
  const toggleScanOrderMode = async (mode: ScanOrderMode) => {
    const current = dataRef.current;
    if (!current) throw new Error("POS 本機資料尚未就緒。");
    const updated: PosState = { ...current, scanOrderMode: mode };
    await saveLocalState(updated);
    dataRef.current = updated;
    commitData(updated);
  };
  const createPendingMenuUpdate = (uri: string, name: string, content: string, source: "saf" | "lan", packet: unknown): PendingMenuUpdate => {
    const authoritative = parseLanMenuSyncSnapshot(packet, true);
    if (authoritative) {
      const envelope = packet && typeof packet === "object" ? packet as Record<string, unknown> : {};
      const updateId = typeof envelope.updateId === "string" ? envelope.updateId : typeof envelope.id === "string" ? envelope.id : undefined;
      return { uri, name, content, source, snapshot: authoritative.snapshot, parsedLan: authoritative, ...(updateId ? { updateId } : {}) };
    }
    const legacy = parseIncomingMenuUpdate(packet);
    if (!legacy) throw new Error("總部菜單缺少完整有效的統一欄位或相容 MENU_UPDATE 結構；來源檔保留供檢查。");
    return { uri, name, content, source, snapshot: legacy.snapshot, ...(legacy.updateId ? { updateId: legacy.updateId } : {}) };
  };
  const stagePendingMenuUpdate = (pending: PendingMenuUpdate) => {
    const existing = pendingMenuUpdatesByUriRef.current.get(pending.uri);
    if (existing?.content === pending.content) return false;
    pendingMenuUpdatesByUriRef.current.set(pending.uri, pending);
    setPendingMenuUpdates([...pendingMenuUpdatesByUriRef.current.values()]);
    const current = dataRef.current;
    if (current?.scanOrderAlertSoundEnabled !== false && Platform.OS === "android") {
      playOrderAlertTestTone(current?.scanOrderAlertSoundMode ?? "voice1");
    }
    return true;
  };
  lanIncomingMenuHandlerRef.current = async (payload) => {
    const content = JSON.stringify(payload);
    const pending = createPendingMenuUpdate(`lan:${stableContentKey(content)}`, "LAN 總部菜單", content, "lan", payload);
    stagePendingMenuUpdate(pending);
    return { ...(pending.updateId ? { updateId: pending.updateId } : {}), pendingCount: pendingMenuUpdatesByUriRef.current.size };
  };
  const applyNextMenuUpdate = async () => {
    if (menuUpdateApplyBusy) return;
    const pending = pendingMenuUpdates[0];
    const current = dataRef.current;
    if (!pending || !current) {
      Alert.alert("目前沒有待套用菜單", "新菜單尚未完成掃描，或本機資料尚未就緒。");
      return;
    }
    setMenuUpdateApplyBusy(true);
    try {
      if (pending.snapshot.updatedAt === undefined || pending.snapshot.updatedAt <= (current.menuUpdatedAt ?? 0)) {
        pendingMenuUpdatesByUriRef.current.delete(pending.uri);
        setPendingMenuUpdates((previous) => previous.filter((item) => item.uri !== pending.uri));
        Alert.alert("菜單未套用", "這份菜單沒有有效且較新的更新時間，為避免舊資料覆蓋，已略過套用。");
        return;
      }
      if (pending.snapshot.printTemplates !== undefined) {
        try { await importPrintTemplateDocument(pending.snapshot.printTemplates); }
        catch { /* Template import must not block a valid menu update. */ }
      }
      const updated = pending.parsedLan
        ? reconcileLanMenu(current, pending.parsedLan)
        : reconcileHelperMenuSnapshot(current, pending.snapshot);
      const updatedSnapshot = buildHostMenuSyncSnapshot(updated, await getPrintTemplateSnapshot());
      const exportSignature = `${remoteOrderDirectoryUri ?? ""}:${getHostMenuSyncSignature(updatedSnapshot)}`;
      await saveLocalState(updated);
      if (remoteOrderDirectoryUri && Platform.OS === "android") {
        try { await exportRemoteMenuSnapshot(updatedSnapshot); }
        catch (error) { setRemoteOrderSyncNotice(`總部菜單已保存；主機最新快照回寫稍後重試：${error instanceof Error ? error.message : String(error)}`); }
      }
      // Mark before commitData so the menu export effect cannot echo this headquarters update back.
      remoteMenuLastSignatureRef.current = exportSignature;
      processedMenuUpdateFilesRef.current.set(pending.uri, pending.content);
      pendingMenuUpdatesByUriRef.current.delete(pending.uri);
      dataRef.current = updated;
      commitData(updated);
      setPendingMenuUpdates((previous) => previous.filter((item) => item.uri !== pending.uri));
      if (pending.source === "saf") {
        try {
          await deleteIncomingRemoteOrderFile(pending.uri);
          failedRemoteOrderFileContentsRef.current.delete(pending.uri);
          processedMenuUpdateFilesRef.current.delete(pending.uri);
        } catch (error) {
          setRemoteOrderSyncNotice(`新菜單已套用；暫存檔清理失敗，系統會重試刪除：${error instanceof Error ? error.message : String(error)}`);
        }
      }
      if (pendingMenuUpdates.length > 1) {
        Alert.alert("新菜單已套用", `已更新 ${pending.snapshot.categories.length} 個分類、${pending.snapshot.products.length} 個商品與 ${pending.snapshot.modifierGroups.length} 個客製化群組。尚有 ${pendingMenuUpdates.length - 1} 份菜單等待確認。`);
      } else {
        Alert.alert("新菜單已套用", `已更新 ${pending.snapshot.categories.length} 個分類、${pending.snapshot.products.length} 個商品與 ${pending.snapshot.modifierGroups.length} 個客製化群組。現場購物車與訂單資料未被清除。`);
      }
    } catch (error) {
      setRemoteOrderSyncNotice(`新菜單套用失敗，原始檔保留供重試：${error instanceof Error ? error.message : String(error)}`);
      Alert.alert("新菜單未套用", error instanceof Error ? error.message : "本機保存失敗，原始檔仍保留。");
    } finally {
      setMenuUpdateApplyBusy(false);
    }
  };
  const openPendingMenuUpdate = () => {
    const pending = pendingMenuUpdates[0];
    if (!pending) {
      show("held-orders");
      return;
    }
    Alert.alert(
      "收到總部新菜單",
      `${pending.name}${pending.updateId ? `（${pending.updateId}）` : ""}\n分類 ${pending.snapshot.categories.length} 個 · 商品 ${pending.snapshot.products.length} 個 · 客製化群組 ${pending.snapshot.modifierGroups.length} 個\n確認後會完整替換本機菜單；目前購物車及營業訂單會保留。`,
      [
        { text: "稍後處理", style: "cancel" },
        { text: "確認套用新菜單", onPress: () => { void applyNextMenuUpdate(); } },
      ],
    );
  };
  const stageIncomingOrderForManualAcceptance = async (heldOrder: HeldOrder, current: PosState) => {
    const order: Order = {
      id: heldOrder.id,
      number: `R${heldOrder.id.replace(/[^a-z0-9]/gi, "").slice(-7).toUpperCase()}`,
      createdAt: heldOrder.heldAt,
      mode: heldOrder.mode,
      ...(heldOrder.tableName ? { tableName: heldOrder.tableName } : {}),
      ...(heldOrder.phoneNumber ? { phoneNumber: heldOrder.phoneNumber } : {}),
      ...(heldOrder.customerName ? { customerName: heldOrder.customerName } : {}),
      ...(heldOrder.pickupTime ? { pickupTime: heldOrder.pickupTime } : {}),
      ...(heldOrder.pickupNumber ? { pickupNumber: heldOrder.pickupNumber } : {}),
      ...(heldOrder.remoteOrderId ? { remoteOrderId: heldOrder.remoteOrderId } : {}),
      ...(heldOrder.sourceType ? { sourceType: heldOrder.sourceType } : { sourceType: "remote" as const }),
      ...(heldOrder.carrierId ? { carrierId: heldOrder.carrierId } : {}),
      source: "qr",
      status: "待接單",
      statusHistory: [{ status: "待接單", changedAt: heldOrder.heldAt }],
      lines: heldOrder.lines.map((line) => ({ ...line, choices: line.choices.map((choice) => ({ ...choice })) })),
      subtotal: heldOrder.lines.reduce((sum, line) => sum + lineTotal(line), 0),
      payments: [],
      received: 0,
      change: 0,
      note: heldOrder.note,
    };
    const updated: PosState = { ...current, orders: [order, ...current.orders] };
    await saveLocalState(updated);
    dataRef.current = updated;
    commitData(updated);
    show("qr-orders");
    return order;
  };
  const scanIncomingRemoteOrders = async () => {
    if (remoteOrderPollLockRef.current || Date.now() < remoteOrderScanFailureRef.current.retryAt) return;
    remoteOrderPollLockRef.current = true;
    try {
      await refreshPrintTemplateCache();
      if (remoteOrderDirectoryUri) {
        const helperStatus = await syncHelperMenuSnapshot(remoteOrderDirectoryUri);
        if (helperStatus === "invalid") setRemoteOrderSyncNotice("helper 菜單快照格式不完整或無效；本機菜單未變更，來源檔保留。");
      }
      const menuFiles = await listIncomingMenuFiles();
      for (const file of menuFiles) {
        if (remoteOrderFilesInFlightRef.current.has(file.uri)) continue;
        const previousFailure = failedRemoteOrderFileContentsRef.current.get(file.uri);
        if (previousFailure?.content === file.content && Date.now() < previousFailure.retryAt) continue;
        if (previousFailure && previousFailure.content !== file.content) failedRemoteOrderFileContentsRef.current.delete(file.uri);
        remoteOrderFilesInFlightRef.current.add(file.uri);
        try {
          if (processedMenuUpdateFilesRef.current.get(file.uri) === file.content) {
            await deleteIncomingRemoteOrderFile(file.uri);
            processedMenuUpdateFilesRef.current.delete(file.uri);
            failedRemoteOrderFileContentsRef.current.delete(file.uri);
            continue;
          }
          const packet: unknown = JSON.parse(file.content);
          const pending = createPendingMenuUpdate(file.uri, file.name, file.content, "saf", packet);
          const current = dataRef.current;
          if (!current) throw new Error("POS 本機資料尚未就緒，菜單會在下一輪重試。");
          if (pending.snapshot.updatedAt === undefined || pending.snapshot.updatedAt <= (current.menuUpdatedAt ?? 0)) {
            processedMenuUpdateFilesRef.current.set(file.uri, file.content);
            await deleteIncomingRemoteOrderFile(file.uri);
            processedMenuUpdateFilesRef.current.delete(file.uri);
            failedRemoteOrderFileContentsRef.current.delete(file.uri);
            continue;
          }
          const updated = reconcileIncomingHqMenu(current, pending.snapshot, pending.parsedLan);
          const updatedSnapshot = buildHostMenuSyncSnapshot(updated, await getPrintTemplateSnapshot());
          const exportSignature = `${remoteOrderDirectoryUri ?? ""}:${getHostMenuSyncSignature(updatedSnapshot)}`;
          await saveLocalState(updated);
          dataRef.current = updated;
          commitData(updated);
          remoteMenuWriteQueueRef.current = remoteMenuWriteQueueRef.current.catch(() => undefined).then(async () => {
            await exportRemoteMenuSnapshot(updatedSnapshot);
            remoteMenuLastSignatureRef.current = exportSignature;
          });
          await remoteMenuWriteQueueRef.current;
          processedMenuUpdateFilesRef.current.set(file.uri, file.content);
          pendingMenuUpdatesByUriRef.current.delete(file.uri);
          setPendingMenuUpdates((previous) => previous.filter((item) => item.uri !== file.uri));
          await deleteIncomingRemoteOrderFile(file.uri);
          processedMenuUpdateFilesRef.current.delete(file.uri);
          failedRemoteOrderFileContentsRef.current.delete(file.uri);
          setRemoteOrderSyncNotice(`總部菜單 ${file.name} 已自動套用並回寫最新 menu_sync.json。`);
        } catch (error) {
          const prior = failedRemoteOrderFileContentsRef.current.get(file.uri);
          const delayMs = Math.min(prior?.content === file.content ? prior.delayMs * 2 : REMOTE_ORDER_RETRY_BASE_MS, REMOTE_ORDER_RETRY_MAX_MS);
          failedRemoteOrderFileContentsRef.current.set(file.uri, { content: file.content, delayMs, retryAt: Date.now() + delayMs });
          setRemoteOrderSyncNotice(`總部菜單 ${file.name} 尚未完成套用、回寫或暫存清理（來源檔保留供重試）：${error instanceof Error ? error.message : String(error)}`);
        } finally { remoteOrderFilesInFlightRef.current.delete(file.uri); }
      }
      const files = await listIncomingRemoteOrderFiles();
      remoteOrderScanFailureRef.current = { retryAt: 0, delayMs: REMOTE_ORDER_RETRY_BASE_MS };
      for (const file of files) {
        if (remoteOrderFilesInFlightRef.current.has(file.uri)) continue;
        const previousFailure = failedRemoteOrderFileContentsRef.current.get(file.uri);
        if (previousFailure?.content === file.content && Date.now() < previousFailure.retryAt) continue;
        if (previousFailure && previousFailure.content !== file.content) failedRemoteOrderFileContentsRef.current.delete(file.uri);
        remoteOrderFilesInFlightRef.current.add(file.uri);
        try {
          const packet: unknown = JSON.parse(file.content);
          if (isIncomingMenuUpdateEnvelope(packet) || parseLanMenuSyncSnapshot(packet, true)) {
            const processedContent = processedMenuUpdateFilesRef.current.get(file.uri);
            if (processedContent === file.content) {
              try {
                await deleteIncomingRemoteOrderFile(file.uri);
                failedRemoteOrderFileContentsRef.current.delete(file.uri);
                processedMenuUpdateFilesRef.current.delete(file.uri);
              } catch (error) {
                console.warn("已套用的總部菜單暫存檔仍待清理：", error);
              }
              continue;
            }
            if (pendingMenuUpdatesByUriRef.current.get(file.uri)?.content === file.content) continue;
            const pending = createPendingMenuUpdate(file.uri, file.name, file.content, "saf", packet);
            stagePendingMenuUpdate(pending);
            failedRemoteOrderFileContentsRef.current.delete(file.uri);
            continue;
          }
          const parsed = parseIncomingRemoteOrder(packet);
          const current = dataRef.current;
          if (!current) throw new Error("POS 本機資料尚未就緒，訂單會在下一輪重試。");
          const isDuplicate = [...(current.heldOrders ?? []), ...current.orders]
            .some((order) => getRemoteOrderIds(order).includes(parsed.orderId));
          if (isDuplicate) {
            await deleteIncomingRemoteOrderFile(file.uri);
            failedRemoteOrderFileContentsRef.current.delete(file.uri);
            continue;
          }
          const incomingHeldOrder = remoteOrderToHeldOrder(parsed, current, uid());
          const mergedIncomingHeldOrder = current.scanOrderMode === "manual" ? undefined : mergeIncomingHeldOrder(current.heldOrders ?? [], incomingHeldOrder, incomingHeldOrder.heldAt, uid);
          const heldOrder = mergedIncomingHeldOrder ?? incomingHeldOrder;
          if (current.scanOrderMode === "manual") await stageIncomingOrderForManualAcceptance(incomingHeldOrder, current);
          else {
            setIncomingHeldAlertKind(mergedIncomingHeldOrder ? "addon" : null);
            await persistHeldOrderRecord(heldOrder, false, true);
          }
          const enabledLabelPrinters = (current.printerProfiles ?? []).filter((profile) => profile.enabled !== false && getPrinterRole(profile) === "label");
          const skipConfiguredDineInLabels = incomingHeldOrder.mode === "內用" && current.skipDineInProductLabels === true;
          if (enabledLabelPrinters.length > 0 && !skipConfiguredDineInLabels) {
            try {
              await reprintSalesOrder(heldOrderToPrintOrder(incomingHeldOrder), "label", true, (profile) => profile.enabled !== false && getPrinterRole(profile) === "label");
            } catch (error) {
              setPrinterSnackbar(`掃碼單已匯入；TSC 標籤列印未啟動：${error instanceof Error ? error.message : "請檢查標籤機品項分類設定"}`);
            }
          }
          await notifyNewIncomingHeldOrder(heldOrder, current.scanOrderAlertSoundEnabled !== false, current.scanOrderAlertSoundMode ?? "voice1").catch((error) => console.warn("共享資料夾新單聲音提醒未能播放：", error));
          await deleteIncomingRemoteOrderFile(file.uri);
          failedRemoteOrderFileContentsRef.current.delete(file.uri);
        } catch (error) {
          const priorFailure = failedRemoteOrderFileContentsRef.current.get(file.uri);
          const delayMs = Math.min(priorFailure?.content === file.content ? priorFailure.delayMs * 2 : REMOTE_ORDER_RETRY_BASE_MS, REMOTE_ORDER_RETRY_MAX_MS);
          failedRemoteOrderFileContentsRef.current.set(file.uri, { content: file.content, delayMs, retryAt: Date.now() + delayMs });
          if (failedRemoteOrderFileContentsRef.current.size > 200) {
            const oldest = failedRemoteOrderFileContentsRef.current.keys().next().value;
            if (oldest) failedRemoteOrderFileContentsRef.current.delete(oldest);
          }
          setRemoteOrderSyncNotice(`外部訂單 ${file.name} 尚未匯入（檔案保留供重試）：${error instanceof Error ? error.message : String(error)}`);
        } finally { remoteOrderFilesInFlightRef.current.delete(file.uri); }
      }
    } catch (error) {
      const delayMs = Math.min(remoteOrderScanFailureRef.current.retryAt ? remoteOrderScanFailureRef.current.delayMs * 2 : REMOTE_ORDER_RETRY_BASE_MS, REMOTE_ORDER_RETRY_MAX_MS);
      remoteOrderScanFailureRef.current = { retryAt: Date.now() + delayMs, delayMs };
      setRemoteOrderSyncNotice(`共享資料夾掃描失敗：${error instanceof Error ? error.message : String(error)}`);
    } finally { remoteOrderPollLockRef.current = false; }
  };
  remoteOrderScannerRef.current = scanIncomingRemoteOrders;
  lanIncomingOrderHandlerRef.current = (payload) => {
    const receive = async () => {
      const current = dataRef.current;
      if (!current) throw new Error("POS 本機菜單尚未就緒。");
      const parsed = parseLanIncomingOrder(payload, current);
      const existing = [...(current.heldOrders ?? []), ...current.orders].find((order) => getRemoteOrderIds(order).includes(parsed.orderId));
      if (existing) return { orderId: parsed.orderId, heldOrderId: existing.id };
      const incomingHeldOrder = remoteOrderToHeldOrder(parsed, current, uid());
      const mergedIncomingHeldOrder = current.scanOrderMode === "manual" ? undefined : mergeIncomingHeldOrder(current.heldOrders ?? [], incomingHeldOrder, incomingHeldOrder.heldAt, uid);
      const heldOrder = mergedIncomingHeldOrder ?? incomingHeldOrder;
      if (current.scanOrderMode === "manual") await stageIncomingOrderForManualAcceptance(incomingHeldOrder, current);
      else {
        setIncomingHeldAlertKind(mergedIncomingHeldOrder ? "addon" : null);
        await persistHeldOrderRecord(heldOrder, false, true);
      }
      const enabledLabelPrinters = (current.printerProfiles ?? []).filter((profile) => profile.enabled !== false && getPrinterRole(profile) === "label");
      if (enabledLabelPrinters.length > 0 && !(incomingHeldOrder.mode === "內用" && current.skipDineInProductLabels === true)) {
        try { await reprintSalesOrder(heldOrderToPrintOrder(heldOrder), "label", true, (profile) => profile.enabled !== false && getPrinterRole(profile) === "label"); }
        catch (error) { setPrinterSnackbar(`區網訂單已匯入；TSC 標籤列印未啟動：${error instanceof Error ? error.message : "請檢查標籤機品項分類設定"}`); }
      }
      await notifyNewIncomingHeldOrder(heldOrder, current.scanOrderAlertSoundEnabled !== false, current.scanOrderAlertSoundMode ?? "voice1").catch((error) => console.warn("區網新單聲音提醒未能播放：", error));
      return { orderId: parsed.orderId, heldOrderId: current.scanOrderMode === "manual" ? incomingHeldOrder.id : heldOrder.id };
    };
    const queued = lanIncomingOrderQueueRef.current.then(receive, receive);
    lanIncomingOrderQueueRef.current = queued.then(() => undefined, () => undefined);
    return queued;
  };
  const notifyRemoteReadyInBackground = (remoteOrderIds: readonly string[], readyAt: string) => {
    const storeId = firebaseSession?.store.storeId;
    if (!storeId) return;
    void readCloudflareAccessToken().then((token) => postProductionReadyStatus(storeId, remoteOrderIds, readyAt, { token })).then((results) => {
      const failed = results.filter((result) => !result.ok);
      if (failed.length) console.warn("取餐狀態已保存在本機／共享資料夾，但正式網域同步重試後仍失敗：", failed);
    }).catch((error) => console.warn("取餐狀態雲端背景同步失敗：", error));
  };
  const notifyHeldRemoteOrderReady = async (heldOrderId: string) => {
    const lockKey = `held:${heldOrderId}`;
    if (remoteReadyLocksRef.current.has(lockKey)) return;
    remoteReadyLocksRef.current.add(lockKey);
    try {
      const current = dataRef.current;
      const heldOrder = current?.heldOrders?.find((item) => item.id === heldOrderId);
      if (!current || !heldOrder?.remoteOrderId) throw new Error("找不到此遠端掛單或外部訂單編號。");
      if (heldOrder.readyNotifiedAt) return;
      const readyAt = new Date().toISOString();
      await Promise.all(getRemoteOrderIds(heldOrder).map((orderId) => writeRemoteReadyOrder(orderId, readyAt)));
      const updatedHeldOrder = { ...heldOrder, readyNotifiedAt: readyAt };
      const updated = { ...current, heldOrders: (current.heldOrders ?? []).map((item) => item.id === heldOrderId ? updatedHeldOrder : item) };
      await saveLocalState(updated);
      commitData(updated);
      notifyRemoteReadyInBackground(getRemoteOrderIds(heldOrder), readyAt);
    } finally { remoteReadyLocksRef.current.delete(lockKey); }
  };
  const notifySalesRemoteOrderReady = async (orderId: string) => {
    const lockKey = `sale:${orderId}`;
    if (remoteReadyLocksRef.current.has(lockKey)) return;
    remoteReadyLocksRef.current.add(lockKey);
    try {
      const order = await getLocalOrderById(orderId);
      if (!order?.remoteOrderId) throw new Error("找不到此遠端銷售單據或外部訂單編號。");
      if (order.readyNotifiedAt) return;
      const readyAt = new Date().toISOString();
      await Promise.all(getRemoteOrderIds(order).map((remoteOrderId) => writeRemoteReadyOrder(remoteOrderId, readyAt)));
      const current = dataRef.current;
      if (!current) throw new Error("本機資料庫尚未就緒。");
      const updatedOrder = { ...order, readyNotifiedAt: readyAt };
      const updated = { ...current, orders: [updatedOrder, ...current.orders.filter((item) => item.id !== orderId)] };
      await saveLocalState(updated);
      commitData(updated);
      notifyRemoteReadyInBackground(getRemoteOrderIds(order), readyAt);
    } finally { remoteReadyLocksRef.current.delete(lockKey); }
  };
  const clearCurrentCart = () => {
    if (loadedQrOrderIdRef.current) return;
    if (!cartRef.current.length) {
      setPrinterSnackbar("目前購物車無商品");
      return;
    }
    const message = "確定要清空目前購物車內的全部商品嗎？";
    const clear = () => {
      cartRef.current = [];
      setCart([]);
      setNote("");
      setPhoneNumber("");
      setTable("");
      setLoadedHeldOrderId(null);
    };
    if (Platform.OS === "web") {
      if (typeof window !== "undefined" && window.confirm(message)) clear();
      return;
    }
    Alert.alert("全部刪除購物車品項", message, [
      { text: "取消", style: "cancel" },
      { text: "確定", style: "destructive", onPress: clear },
    ], { cancelable: true });
  };
  const resumeHeldOrder = async (id: string) => {
    if (cartRef.current.length || loadedQrOrderIdRef.current || heldOrderBusy || heldOrderOperationLockRef.current) return;
    const current = dataRef.current;
    const heldOrder = current?.heldOrders?.find((order) => order.id === id);
    if (!current || !heldOrder) return;
    const qrOrder = current.orders.find((order) => order.id === heldOrder.id && order.source === "qr" && getOrderStatus(order) === "已接單");
    if (current.activeQrOrderId && current.activeQrOrderId !== qrOrder?.id) {
      Alert.alert("尚有另一筆掃碼單待收款", "請先取回該筆掃碼掛單並完成結帳，再取回其他掛單。購物車內容未變更。");
      return;
    }
    if (qrOrder) {
      const updated = { ...current, activeQrOrderId: qrOrder.id };
      heldOrderOperationLockRef.current = true;
      setHeldOrderBusy(true);
      try {
        await saveLocalState(updated);
        dataRef.current = updated;
        commitData(updated);
      } catch (error) {
        Alert.alert("恢復掃碼掛單失敗", error instanceof Error ? error.message : "原掃碼訂單與掛單均已保留；購物車未變更。");
        return;
      } finally { heldOrderOperationLockRef.current = false; setHeldOrderBusy(false); }
    }
    const restoredCart = heldOrder.lines.map((line) => ({ ...line, choices: line.choices.map((choice) => ({ ...choice })) }));
    cartRef.current = restoredCart;
    setCart(restoredCart);
    setMode(heldOrder.mode);
    setTable(heldOrder.tableName ?? "");
    setPhoneNumber(heldOrder.phoneNumber ?? "");
    setNote(heldOrder.note);
    setLoadedHeldOrderId(heldOrder.id);
    setLoadedQrOrderId(qrOrder?.id ?? null);
    loadedQrOrderIdRef.current = qrOrder?.id ?? null;
    setPanel(null);
  };
  const deleteHeldOrder = (id: string) => {
    const target = dataRef.current?.heldOrders?.find((order) => order.id === id);
    if (!target || heldOrderBusy) return;
    const context = target.mode === "電話" ? `電話訂單 ${target.phoneNumber ?? ""}` : target.mode === "內用" ? `內用${target.tableName ? ` ${target.tableName}` : ""}` : "外帶訂單";
    Alert.alert("刪除掛單", `確定刪除${context}？此動作無法復原。`, [
      { text: "取消", style: "cancel" },
      { text: "刪除", style: "destructive", onPress: () => {
        const current = dataRef.current;
        if (!current) return;
        const updated = { ...current, heldOrders: (current.heldOrders ?? []).filter((order) => order.id !== id) };
        setHeldOrderBusy(true);
        void saveLocalState(updated).then(() => { commitData(updated); if (loadedHeldOrderId === id) setLoadedHeldOrderId(null); }).catch((error) => Alert.alert("刪除掛單失敗", error instanceof Error ? error.message : "資料尚未保存。" )).finally(() => setHeldOrderBusy(false));
      } },
    ]);
  };
  const mergeHeldOrderRecordsInState = async (ids: string[]) => {
    if (heldOrderBusy) throw new Error("掛單正在更新，請稍後再試。");
    const current = dataRef.current;
    if (!current) throw new Error("本機資料庫尚未就緒。");
    if (loadedHeldOrderId && ids.includes(loadedHeldOrderId)) throw new Error("此掛單已取回至購物車；請先結帳或清空購物車後再並單。");
    const selected = ids.map((id) => current.heldOrders?.find((order) => order.id === id)).filter((order): order is HeldOrder => Boolean(order));
    if (selected.length !== ids.length) throw new Error("部分掛單已不存在，請重新選取。");
    const merged = mergeHeldOrderRecords(selected, new Date().toISOString(), uid);
    const selectedIds = new Set(ids);
    const updated = { ...current, heldOrders: [merged, ...(current.heldOrders ?? []).filter((order) => !selectedIds.has(order.id))] };
    setHeldOrderBusy(true);
    try { await saveLocalState(updated); commitData(updated); }
    finally { setHeldOrderBusy(false); }
  };
  const splitHeldOrderInState = async (id: string, quantitiesToMove: Record<string, number>) => {
    if (heldOrderBusy) throw new Error("掛單正在更新，請稍後再試。");
    const current = dataRef.current;
    if (!current) throw new Error("本機資料庫尚未就緒。");
    if (loadedHeldOrderId === id) throw new Error("此掛單已取回至購物車；請先結帳或清空購物車後再分單。");
    const target = current.heldOrders?.find((order) => order.id === id);
    if (!target) throw new Error("找不到要分單的掛單。");
    const { remaining, split } = splitHeldOrderRecord(target, quantitiesToMove, uid(), new Date().toISOString(), uid);
    const updated = { ...current, heldOrders: [split, ...(current.heldOrders ?? []).map((order) => order.id === id ? remaining : order)] };
    setHeldOrderBusy(true);
    try { await saveLocalState(updated); commitData(updated); }
    finally { setHeldOrderBusy(false); }
  };
  const openPaymentPanel = () => {
    receivedRef.current = ""; receivedManualRef.current = false; replaceReceivedOnNextDigitRef.current = false;
    setReceived(""); setReceivedManual(false); setPayments([]); setCheckoutDiscountAmount(0); setCheckoutDiscountLabel("");
    setCheckoutDiscountExpanded(false); setManualDiscountText(""); setPayMethod("現金");
    const heldCarrierId = loadedHeldOrderId
      ? dataRef.current?.heldOrders?.find((order) => order.id === loadedHeldOrderId)?.carrierId
      : undefined;
    setInvoiceDraft({ ...createInvoiceCheckoutDraft(), ...(heldCarrierId ? { mode: "carrier" as const, carrierCode: heldCarrierId } : {}) });
    show("checkout");
  };
  const startCheckout = () => {
    if (!cart.length || (mode === "電話" && !phoneNumber.trim())) return;
    if (data?.checkoutOrderNotesEnabled !== false) {
      orderNoteCheckoutProcessedRef.current = false;
      setOrderNoteSelections({});
      setOrderNoteManualDraft(note);
      show("order-note-checkout");
      return;
    }
    openPaymentPanel();
  };
  const confirmOrderNoteCheckout = () => {
    if (orderNoteCheckoutProcessedRef.current) return;
    orderNoteCheckoutProcessedRef.current = true;
    const groups = data?.orderNoteGroups ?? [];
    const freeSelections: Record<string, string[]> = {};
    const chargeLines: CartLine[] = [];
    for (const group of groups) {
      for (const option of group.options) {
        if (!(orderNoteSelections[group.id] ?? []).includes(option.id)) continue;
        const price = Number.isSafeInteger(option.price) && (option.price ?? 0) > 0 ? option.price! : 0;
        if (price > 0) {
          chargeLines.push({ id: uid(), productId: `order-note-charge:${option.id.slice(0, 180)}`, name: option.name, unitPrice: price, baseUnitPrice: price, quantity: 1, choices: [] });
        } else {
          freeSelections[group.id] = [...(freeSelections[group.id] ?? []), option.id];
        }
      }
    }
    setCart((current) => [...current, ...chargeLines]);
    setNote(composeOrderNote(groups, freeSelections, orderNoteManualDraft));
    openPaymentPanel();
  };
  const skipOrderNoteCheckout = () => {
    if (orderNoteCheckoutProcessedRef.current) return;
    orderNoteCheckoutProcessedRef.current = true;
    setNote("");
    setOrderNoteSelections({});
    setOrderNoteManualDraft("");
    openPaymentPanel();
  };
  const paymentTotal = payments.reduce((sum,p)=>sum+p.amount,0);
  const appliedDiscount = Math.min(total, Math.max(0, Math.round(checkoutDiscountAmount)));
  const payableTotal = Math.max(0, total - appliedDiscount);
  const cashReceived = receivedManual ? (Number(received) || 0) : Math.max(0,payableTotal-paymentTotal);
  const paid = paymentTotal+cashReceived;
  const change = Math.max(0,paid-payableTotal);
  const invoiceAuthorized = featureActivationStatus["e-invoice"] === true;
  const invoiceProvider = data?.einvoiceSettings?.integrationMode === "ecpay" || data?.einvoiceSettings?.integrationMode === "amego"
    ? data.einvoiceSettings.integrationMode
    : "none";
  const invoiceReminderProvider: EInvoiceReminderProvider = invoiceProvider === "none" ? null : invoiceProvider;
  const invoiceRemainingCount = getEffectiveInvoiceRemainingCount(data?.einvoiceSettings);
  const invoiceLowWatermark = data?.einvoiceSettings?.invoiceLowWatermark ?? 50;
  const invoiceBalanceIsLow = invoiceAuthorized && invoiceReminderProvider !== null
    && invoiceRemainingCount !== undefined && invoiceRemainingCount <= invoiceLowWatermark;
  const rolloverReminderActive = invoiceAuthorized && invoiceReminderProvider !== null
    && clockNow.getMonth() % 2 === 1 && clockNow.getDate() >= 20;
  const openInvoiceReminderManually = () => {
    if (!invoiceAuthorized || !invoiceReminderProvider) {
      setPrinterSnackbar("請先開通電子發票並在設定中選擇光貿或綠界服務商。");
      return;
    }
    setInvoiceReminderCause(invoiceBalanceIsLow ? "low-balance" : "renewal");
  };
  const dismissInvoiceReminderToday = () => {
    if (!invoiceReminderCause || !invoiceReminderProvider) return;
    const bucket = reminderBucket(invoiceReminderCause);
    const key = reminderPreferenceKey(invoiceReminderProvider, bucket);
    const today = localDateKey(clockNow);
    void persistInvoiceReminderPreferences({
      ...invoiceReminderPreferences,
      dismissedOn: { ...invoiceReminderPreferences.dismissedOn, [key]: today, daily: today },
    });
    setInvoiceReminderCause(null);
  };
  const completeInvoiceReminderTask = () => {
    if (!invoiceReminderCause || !invoiceReminderProvider) return;
    const bucket = reminderBucket(invoiceReminderCause);
    const key = reminderPreferenceKey(invoiceReminderProvider, bucket);
    const today = localDateKey(clockNow);
    void persistInvoiceReminderPreferences({
      ...invoiceReminderPreferences,
      completedPeriod: { ...invoiceReminderPreferences.completedPeriod, [key]: invoicePeriodKey(clockNow) },
      dismissedOn: { ...invoiceReminderPreferences.dismissedOn, daily: today },
    });
    setInvoiceReminderCause(null);
  };
  const openInvoiceBackend = (url: string) => {
    void Linking.openURL(url).catch(() => setPrinterSnackbar("無法開啟服務商後台網址，請確認裝置網路或瀏覽器設定。"));
  };
  const showInvoiceBalanceToast = (remainingCount: number) => {
    if (remainingCount > invoiceLowWatermark) return;
    setInvoiceBalanceToast(`注意：本期電子發票僅剩 ${Math.max(0, Math.floor(remainingCount))} 張，請盡快至後台申請增配字軌！`);
    if (invoiceBalanceToastTimerRef.current) clearTimeout(invoiceBalanceToastTimerRef.current);
    invoiceBalanceToastTimerRef.current = setTimeout(() => {
      setInvoiceBalanceToast("");
      invoiceBalanceToastTimerRef.current = null;
    }, 3000);
  };

  useEffect(() => () => {
    if (invoiceBalanceToastTimerRef.current) clearTimeout(invoiceBalanceToastTimerRef.current);
  }, []);

  useEffect(() => {
    if (!invoiceReminderPreferencesLoaded || !data || !loggedInEmployeeId || !invoiceAuthorized || !invoiceReminderProvider
      || invoiceReminderCause || panel !== null || busy || completedOrder || checkoutProcessingRef.current || invoiceIssueInProgressRef.current) return;
    const today = localDateKey(clockNow);
    if (invoiceReminderPreferences.autoShownOn.daily === today || invoiceReminderPreferences.dismissedOn.daily === today) return;
    const due = eligibleAutomaticInvoiceReminders({
      enabled: true,
      provider: invoiceReminderProvider,
      date: clockNow,
      remainingCount: invoiceRemainingCount,
      lowWatermark: invoiceLowWatermark,
      preferences: invoiceReminderPreferences,
    });
    const bucket = due[0];
    if (!bucket) return;
    const key = reminderPreferenceKey(invoiceReminderProvider, bucket);
    void persistInvoiceReminderPreferences({
      ...invoiceReminderPreferences,
      autoShownOn: { ...invoiceReminderPreferences.autoShownOn, [key]: today, daily: today },
    });
    setInvoiceReminderCause(bucket);
  }, [invoiceReminderPreferencesLoaded, data, loggedInEmployeeId, invoiceAuthorized, invoiceReminderProvider, invoiceReminderCause, panel, busy, completedOrder, localDateKey(clockNow), invoiceRemainingCount, invoiceLowWatermark, invoiceReminderPreferences, invoiceIssueSettledTick]);

  const invoiceEnvironment = data?.einvoiceSettings?.environment ?? "test";
  const invoiceError = invoiceAuthorized
    ? invoiceProvider === "none"
      ? "請先在電子發票設定選擇綠界或光貿服務商。"
      : !isInvoiceEnvironmentAllowed(invoiceEnvironment, productionIssuePermissionLoaded, productionIssueEnabled)
        ? "正式環境尚未允許開立真實發票；請先到電子發票設定勾選確認。"
        : validateInvoiceCheckoutDraft(invoiceDraft, invoiceProvider)
    : null;
  const keypad = (v:string) => {
    const next = applyCashKeypadInput(receivedRef.current, receivedManualRef.current, v, replaceReceivedOnNextDigitRef.current);
    replaceReceivedOnNextDigitRef.current = false;
    receivedRef.current = next.value;
    receivedManualRef.current = next.manual;
    setReceived(next.value);
    setReceivedManual(next.manual);
  };
  const completePayment = async () => {
    if (!data || !cart.length || paid < payableTotal || busy || checkoutProcessingRef.current || (mode === "電話" && !phoneNumber.trim())) return;
    checkoutProcessingRef.current = true;
    const current = dataRef.current;
    if (!current) { checkoutProcessingRef.current = false; return; }
    const checkoutInvoiceProvider = current.einvoiceSettings?.integrationMode === "ecpay" || current.einvoiceSettings?.integrationMode === "amego"
      ? current.einvoiceSettings.integrationMode
      : "none";
    const checkoutInvoiceEnvironment = current.einvoiceSettings?.environment ?? "test";
    const latestInvoiceError = invoiceAuthorized
      ? checkoutInvoiceProvider === "none"
        ? "請先在電子發票設定選擇綠界或光貿服務商。"
        : !isInvoiceEnvironmentAllowed(checkoutInvoiceEnvironment, productionIssuePermissionLoaded, productionIssueEnabled)
          ? "正式環境尚未允許開立真實發票；請先到電子發票設定勾選確認。"
          : validateInvoiceCheckoutDraft(invoiceDraft, checkoutInvoiceProvider)
      : null;
    if (latestInvoiceError) {
      checkoutProcessingRef.current = false;
      setPrinterSnackbar(latestInvoiceError);
      return;
    }
    const createdAt = new Date().toISOString();
    let order: Order;
    let updatedData: PosState;
    if (loadedQrOrderIdRef.current) {
      try {
        const settled = settleQrOrderInState(
          current,
          loadedQrOrderIdRef.current,
          cart,
          [...payments, ...(cashReceived ? [{ method: payMethod, amount: cashReceived }] : [])],
          paid,
          change,
          note,
          createdAt,
        );
        order = settled.order;
        if (appliedDiscount > 0) {
          order = { ...order, discountAmount: appliedDiscount, discountLabel: checkoutDiscountLabel || "手動折讓" };
          updatedData = { ...settled.state, orders: settled.state.orders.map((item) => item.id === order.id ? order : item) };
        } else updatedData = settled.state;
      } catch (error) {
        setBusy(false);
        Alert.alert("掃碼訂單狀態已變更", error instanceof Error ? error.message : "本次未完成付款。");
        checkoutProcessingRef.current = false;
        return;
      }
    } else {
      order = { id: uid(), number: orderNumber, createdAt, mode, tableName: mode === "內用" ? table || undefined : undefined, pickupNumber: serialText, phoneNumber: mode === "電話" ? phoneNumber.trim() : undefined, lines: cart.map((line) => ({ ...line, choices: [...line.choices] })), subtotal: total, ...(appliedDiscount > 0 ? { discountAmount: appliedDiscount, discountLabel: checkoutDiscountLabel || "手動折讓" } : {}), payments: [...payments, ...(cashReceived ? [{ method: payMethod, amount: cashReceived }] : [])], received: paid, change, note, status: "已結帳", statusHistory: [{ status: "已結帳", changedAt: createdAt }], source: "pos" };
      updatedData = { ...current, orders: [order, ...current.orders] };
    }
    if (invoiceAuthorized && checkoutInvoiceProvider !== "none") {
      order = { ...order, einvoice: {
        ...createPendingInvoiceSnapshot(checkoutInvoiceProvider, checkoutInvoiceEnvironment),
        mode: invoiceDraft.mode,
        ...(invoiceDraft.mode === "carrier" ? { carrierCode: invoiceDraft.carrierCode.trim().toUpperCase() } : {}),
        ...(invoiceDraft.mode === "donation" ? { donationCode: invoiceDraft.donationCode.trim() } : {}),
        ...(invoiceDraft.mode === "business" ? { buyerTaxId: invoiceDraft.buyerTaxId.trim() } : {}),
      } };
      updatedData = { ...updatedData, orders: updatedData.orders.map((item) => item.id === order.id ? order : item) };
    }
    if (order.source === "pos" && order.pickupNumber) {
      const currentNext = current.pickupNumberNext ?? {
        "內用": current.orders.filter((item) => item.mode === "內用").length + 1,
        "外帶": current.orders.filter((item) => item.mode === "外帶").length + 1,
        "電話": current.orders.filter((item) => item.mode === "電話").length + 1,
      };
      updatedData = { ...updatedData, pickupNumberNext: { ...currentNext, [order.mode]: Number(order.pickupNumber) + 1 } };
    }
    if (loadedHeldOrderId) {
      const resumedHeldOrder = current.heldOrders?.find((heldOrder) => heldOrder.id === loadedHeldOrderId);
      if (resumedHeldOrder?.remoteOrderId) {
        order = {
          ...order,
          remoteOrderId: resumedHeldOrder.remoteOrderId,
          ...(resumedHeldOrder.mergedOrderIds?.length ? { mergedOrderIds: [...resumedHeldOrder.mergedOrderIds] } : {}),
          ...(resumedHeldOrder.sourceType ? { sourceType: resumedHeldOrder.sourceType } : {}),
          ...(resumedHeldOrder.carrierId ? { carrierId: resumedHeldOrder.carrierId } : {}),
          ...(resumedHeldOrder.readyNotifiedAt ? { readyNotifiedAt: resumedHeldOrder.readyNotifiedAt } : {}),
          ...(resumedHeldOrder.phoneNumber ? { phoneNumber: resumedHeldOrder.phoneNumber } : {}),
          ...(resumedHeldOrder.customerName ? { customerName: resumedHeldOrder.customerName } : {}),
          ...(resumedHeldOrder.pickupTime ? { pickupTime: resumedHeldOrder.pickupTime } : {}),
        };
        updatedData = { ...updatedData, orders: updatedData.orders.map((item) => item.id === order.id ? order : item) };
      }
      updatedData = { ...updatedData, heldOrders: (updatedData.heldOrders ?? []).filter((heldOrder) => heldOrder.id !== loadedHeldOrderId) };
    }
    const actor = currentActor(current);
    if (actor) updatedData = appendAuditEvent(updatedData, createAuditEvent(actor, "order.checkout", `訂單 ${order.number} 結帳 ${fmt(Math.max(0, order.subtotal - (order.discountAmount ?? 0)))}${order.discountAmount ? `（折讓 ${fmt(order.discountAmount)}）` : ""}`, { targetType: "order", targetId: order.id, before: order.source === "qr" ? "已接單／未付款" : "購物車／未付款", after: JSON.stringify({ status: "已結帳", payments: order.payments, received: order.received, change: order.change }), result: "success" }));
    const sessionRevision = firebaseSession?.getSessionRevision();
    try {
      setBusy(true);
    } finally {
      setCart([]);
      setLoadedQrOrderId(null);
      loadedQrOrderIdRef.current = null;
      setLoadedHeldOrderId(null);
      setPhoneNumber("");
      setNote("");
      setPanel(null);
      setCompletedOrder(null);
    }
    setTimeout(() => {
      void (async () => {
      try {
        const allPrinterRequests = createPrinterBatchJobs(order, current.printerProfiles ?? [], current.products, current.merchantProfile?.businessName, current.merchantProfile?.phone, current.merchantProfile?.address, current.categories, false, current.deliverySmartRouting);
        const autoPrintReceipt = current.autoPrintReceipt !== false;
        const heldOrderReceiptOnly = Boolean(loadedHeldOrderId && current.heldOrderReceiptOnly !== false);
        const printerRequests = filterPrinterJobsByReceiptPreference(allPrinterRequests, autoPrintReceipt).filter((request) =>
          !heldOrderReceiptOnly || (request.ticketType !== "pickup-ticket" && getPrinterRole(request.profile) !== "kitchen"));
        if (current.pickupTicketAutoPrint !== false) {
          const customerReceipt = allPrinterRequests.find((request) => request.printFullOrder && request.ticketType !== "pickup-ticket");
          if (customerReceipt && !printerRequests.some((request) => request.id === customerReceipt.id)) printerRequests.push(customerReceipt);
          const ticketPrinter = selectPrinterForPickupTicket(current.printerProfiles ?? [], current.pickupTicketPrinterId ?? "");
          if (ticketPrinter) printerRequests.push(createPickupTicketJob(order, ticketPrinter, current.merchantProfile?.businessName, current.merchantProfile?.phone, current.merchantProfile?.address));
          else if (!(order.mode === "內用" && current.skipDineInPickupTicket === true)) setPrinterSnackbar("叫號單未列印：請先新增並啟用 ESC/POS 客戶聯出單機。");
        }
        const checkoutPrinterRequests = filterCheckoutJobsForDineIn(printerRequests, {
          skipDineInPickupTicket: current.skipDineInPickupTicket,
          skipDineInProductLabels: current.skipDineInProductLabels,
        });
        checkoutPrinterRequests.sort((a, b) => {
          const rank = (job: PrinterBatchJob) => job.ticketType === "pickup-ticket" ? 1 : job.printFullOrder ? 0 : 2;
          return rank(a) - rank(b);
        });
        const deferCustomerReceipt = invoiceAuthorized && checkoutInvoiceProvider !== "none";
        const deferredCustomerReceiptIds = new Set(deferCustomerReceipt
          ? checkoutPrinterRequests.filter((request) => getPrinterRole(request.profile) === "receipt" && request.ticketType !== "pickup-ticket").map((request) => request.id)
          : []);
        const immediatePrinterRequests = checkoutPrinterRequests.filter((request) => !deferredCustomerReceiptIds.has(request.id));
        const openDrawerAfterReceipt = autoPrintReceipt && current.autoOpenCashDrawer !== false && hasCashPayment(order.payments);
        if (firebaseSession && !(await firebaseSession.ensureStoreActive(sessionRevision))) {
          setPrinterSnackbar("商家目前未啟用，訂單尚未保存；請確認商家狀態後重新處理。");
          return;
        }
        if (firebaseSession && !firebaseSession.isSessionRevisionCurrent(sessionRevision!)) {
          setPrinterSnackbar("登入狀態已變更，訂單尚未保存。");
          return;
        }
        await saveLocalState(updatedData, firebaseSession ? { shouldCommit: () => firebaseSession.isSessionRevisionCurrent(sessionRevision!) } : undefined);
        if (firebaseSession && !firebaseSession.isSessionRevisionCurrent(sessionRevision!)) return;
        if (order.remoteOrderId && !order.readyNotifiedAt) {
          const readyAt = new Date().toISOString();
          try {
            await Promise.all(getRemoteOrderIds(order).map((remoteOrderId) => writeRemoteReadyOrder(remoteOrderId, readyAt)));
            const notifiedOrder = { ...order, readyNotifiedAt: readyAt };
            const notifiedState = { ...updatedData, orders: updatedData.orders.map((item) => item.id === order.id ? notifiedOrder : item) };
            await saveLocalState(notifiedState, firebaseSession ? { shouldCommit: () => firebaseSession.isSessionRevisionCurrent(sessionRevision!) } : undefined);
            if (firebaseSession && !firebaseSession.isSessionRevisionCurrent(sessionRevision!)) return;
            updatedData = notifiedState;
            order = notifiedOrder;
          } catch (error) {
            setRemoteOrderSyncNotice(`結帳已完成，但自動通知取餐失敗；可稍後到銷售單據重試：${error instanceof Error ? error.message : String(error)}`);
          }
        }
        dataRef.current = updatedData;
        commitData(updatedData);
        checkoutProcessingRef.current = false;
        setBusy(false);
        dispatchNativePrinterBatch(immediatePrinterRequests, openDrawerAfterReceipt && deferredCustomerReceiptIds.size === 0);

        if (invoiceAuthorized && checkoutInvoiceProvider !== "none") {
          invoiceIssueInProgressRef.current = true;
          const buildInvoiceSavedState = (latest: PosState, snapshot: ElectronicInvoiceOrderSnapshot, apiRemainingCount?: number): PosState => {
            let einvoiceSettings = latest.einvoiceSettings;
            if (snapshot.issueStatus === "issued" && snapshot.invoiceNumber) {
              const estimate = calculateInvoiceRemainingCount(einvoiceSettings?.invoiceRangeEndNumber, snapshot.invoiceNumber);
              const remainingCount = apiRemainingCount ?? estimate;
              einvoiceSettings = {
                ...(einvoiceSettings ?? createDefaultElectronicInvoiceSettings()),
                lastIssuedInvoiceNumber: snapshot.invoiceNumber,
                ...(remainingCount === undefined ? {} : {
                  invoiceRemainingCount: remainingCount,
                  invoiceRemainingSource: apiRemainingCount !== undefined ? "api" : "estimate",
                }),
              };
            }
            return {
              ...latest,
              ...(einvoiceSettings ? { einvoiceSettings } : {}),
              orders: latest.orders.map((item) => item.id === order.id ? { ...order, einvoice: snapshot } : item),
            };
          };
          const saveInvoiceSnapshot = async (snapshot: ElectronicInvoiceOrderSnapshot, apiRemainingCount?: number) => {
            const latest = dataRef.current ?? updatedData;
            const savedOrder = { ...order, einvoice: snapshot };
            const next = buildInvoiceSavedState(latest, snapshot, apiRemainingCount);
            await saveLocalState(next);
            order = savedOrder;
            dataRef.current = next;
            commitData(next);
          };
          try {
            if (checkoutInvoiceProvider === "ecpay" && !current.merchantProfile?.taxId?.trim()) throw new Error("請先在電子發票設定填寫賣方統一編號。");
            const invoiceCredentials = await loadEInvoiceCredentials();
            const selectedCredentials = checkoutInvoiceProvider === "ecpay" ? invoiceCredentials.ecpay[checkoutInvoiceEnvironment] : invoiceCredentials.amego[checkoutInvoiceEnvironment];
            if (!hasRequiredEInvoiceCredentials(checkoutInvoiceProvider, selectedCredentials)) throw new Error("請先完成所選服務商目前環境的必要 API 憑證設定。");
            const result = checkoutInvoiceProvider === "ecpay"
              ? await issueEInvoiceApi("ecpay", checkoutInvoiceEnvironment, invoiceCredentials.ecpay[checkoutInvoiceEnvironment], buildEcpayIssuePayload(order, invoiceDraft, invoiceCredentials.ecpay[checkoutInvoiceEnvironment].merchantId, current.merchantProfile?.email ?? "", current.merchantProfile?.address ?? ""))
              : await issueEInvoiceApi("amego", checkoutInvoiceEnvironment, invoiceCredentials.amego[checkoutInvoiceEnvironment], buildAmegoIssuePayload(order, invoiceDraft));
            const issuedAt = result.issuedAt;
            const proofFallbackDate = new Date();
            const sellerName = current.merchantProfile?.businessName?.trim() ?? "";
            const sellerTaxId = checkoutInvoiceProvider === "ecpay"
              ? current.merchantProfile?.taxId?.trim() ?? ""
              : invoiceCredentials.amego[checkoutInvoiceEnvironment].sellerTaxId.trim();
            const buyerTaxId = invoiceDraft.mode === "business" ? invoiceDraft.buyerTaxId.trim() : "";
            const proofLines = [
              ...order.lines.map((line) => ({ name: line.name, quantity: line.quantity, amount: lineTotal(line) })),
              ...(order.discountAmount ? [{ name: order.discountLabel || "整單折讓", quantity: 1, amount: -order.discountAmount }] : []),
            ];
            let generatedQr: ReturnType<typeof buildTaiwanInvoiceProofData> | undefined;
            let proofBuildError = "";
            if (!result.leftQrString.trim() || !result.rightQrString.trim()) {
              try {
                generatedQr = buildTaiwanInvoiceProofData({
                  invoiceNumber: result.invoiceNumber,
                  issuedAt,
                  randomCode: result.randomCode,
                  totalAmount: orderPayableTotal(order),
                  salesAmount: buyerTaxId ? Math.round(orderPayableTotal(order) / 1.05) : 0,
                  sellerTaxId,
                  ...(buyerTaxId ? { buyerTaxId } : {}),
                  qrAesKey: resolveInvoiceQrAesKey(checkoutInvoiceEnvironment, selectedCredentials.qrAesKey),
                  lines: proofLines,
                }, proofFallbackDate);
              } catch (error) {
                proofBuildError = error instanceof Error ? error.message : String(error);
              }
            }
            let barcodeFallback = "";
            try { barcodeFallback = buildInvoiceBarcodeString(result.invoiceNumber, issuedAt, result.randomCode, proofFallbackDate); } catch { /* Keep confirmed invoice data; printing will show the missing proof field. */ }
            const issuedSnapshot: ElectronicInvoiceOrderSnapshot = {
              ...order.einvoice!,
              issueStatus: "issued",
              invoiceNumber: result.invoiceNumber,
              issuedAt,
              invoicePeriod: formatTaiwanInvoicePeriod(issuedAt, proofFallbackDate),
              sellerName,
              sellerTaxId,
              randomCode: result.randomCode,
              barcodeString: result.barcodeString || barcodeFallback,
              leftQrString: result.leftQrString || generatedQr?.leftQrString || "",
              rightQrString: result.rightQrString || generatedQr?.rightQrString || "",
              lastMessage: undefined,
            };
            try {
              await saveInvoiceSnapshot(issuedSnapshot, result.remainingInvoiceCount);
              const remainingAfterIssue = getEffectiveInvoiceRemainingCount(dataRef.current?.einvoiceSettings);
              if (remainingAfterIssue !== undefined) showInvoiceBalanceToast(remainingAfterIssue);
            } catch {
              const latest = dataRef.current ?? updatedData;
              const savedOrder = { ...order, einvoice: issuedSnapshot };
              const next = buildInvoiceSavedState(latest, issuedSnapshot, result.remainingInvoiceCount);
              order = savedOrder;
              dataRef.current = next;
              commitData(next);
              setPrinterSnackbar(`發票 ${result.invoiceNumber} 已由服務商確認開立，但本機保存失敗；請立即檢查裝置儲存空間。`);
              const remainingAfterIssue = getEffectiveInvoiceRemainingCount(next.einvoiceSettings);
              if (remainingAfterIssue !== undefined) showInvoiceBalanceToast(remainingAfterIssue);
            }
            if (invoiceRequiresPaper(invoiceDraft.mode)) {
              if (!hasCompleteInvoiceProof(issuedSnapshot)) {
                const detail = proofBuildError ? `（${proofBuildError}）` : "（請檢查賣方統編及服務商回傳資料）";
                setPrinterSnackbar(`發票 ${result.invoiceNumber} 已開立，但證明聯 QR/賣方資料不足，未送印${detail}`);
              } else {
                const invoicePrinter = selectPrinterForEInvoice(current.printerProfiles ?? []);
                if (!invoicePrinter) setPrinterSnackbar(`發票 ${result.invoiceNumber} 已開立，但尚無已啟用的電子發票機。`);
                else {
                  const proof = {
                    sellerName: issuedSnapshot.sellerName ?? "",
                    invoicePeriod: issuedSnapshot.invoicePeriod,
                    invoiceNumber: result.invoiceNumber,
                    issuedAt,
                    randomCode: result.randomCode,
                    totalAmount: orderPayableTotal(order),
                    sellerTaxId: issuedSnapshot.sellerTaxId ?? "",
                    ...(buyerTaxId ? { buyerTaxId } : {}),
                    barcodeString: issuedSnapshot.barcodeString ?? "",
                    leftQrString: issuedSnapshot.leftQrString ?? "",
                    rightQrString: issuedSnapshot.rightQrString ?? "",
                    lines: proofLines,
                  };
                  const invoiceJob = createEInvoicePrinterJob(proof, invoicePrinter);
                  try {
                    const rawProofBytes = formatEInvoicePrinterJobBytes(invoiceJob);
                    void sendRawBytesToBridge(invoicePrinter, rawProofBytes).catch((error) => {
                      setPrinterSnackbar(`發票 ${result.invoiceNumber} 已開立，但 Raw ESC/POS 證明聯列印失敗：${error instanceof Error ? error.message : String(error)}`);
                    });
                  } catch (error) {
                    setPrinterSnackbar(`發票 ${result.invoiceNumber} 已開立，但證明聯資料不完整，未送印：${error instanceof Error ? error.message : String(error)}`);
                  }
                }
              }
            }
          } catch (error) {
            const unknown = error instanceof EInvoiceApiError && error.outcomeUnknown;
            const message = error instanceof Error ? error.message : String(error);
            const failedSnapshot: ElectronicInvoiceOrderSnapshot = {
              ...order.einvoice!,
              issueStatus: unknown ? "unknown" : "rejected",
              lastMessage: message,
            };
            try { await saveInvoiceSnapshot(failedSnapshot); }
            catch { setPrinterSnackbar("電子發票結果未能保存至本機；請勿重送，先查詢服務商與本機訂單狀態。"); }
            setPrinterSnackbar(unknown
              ? `發票開立結果不明，系統未重送。請先向服務商查詢訂單 ${order.number} 的狀態。`
              : `發票開立失敗：${message}`);
            if (!unknown && isInvoiceStockoutError(message)) {
              setInvoiceReminderCause("stockout");
            }
          } finally {
            invoiceIssueInProgressRef.current = false;
            setInvoiceIssueSettledTick((tick) => tick + 1);
          }
        }
        if (deferredCustomerReceiptIds.size > 0) {
          const refreshedJobs = createPrinterBatchJobs(order, current.printerProfiles ?? [], current.products, current.merchantProfile?.businessName, current.merchantProfile?.phone, current.merchantProfile?.address, current.categories, false, current.deliverySmartRouting);
          const confirmedReceiptRequests = refreshedJobs.filter((request) => deferredCustomerReceiptIds.has(request.id));
          dispatchNativePrinterBatch(confirmedReceiptRequests, openDrawerAfterReceipt);
        }
      } catch (error) {
        setPrinterSnackbar(`結帳背景處理失敗：${error instanceof Error ? error.message : "訂單保存失敗，請確認本機資料。"}`);
      } finally {
        checkoutProcessingRef.current = false;
        setBusy(false);
      }
      })();
    }, 0);
  };

  const finishNativePrinterBatch = async (requests: PrinterBatchJob[], results: PrinterBatchResult[], openDrawerAfterReceipt = false) => {
    const current = dataRef.current;
    if (!current) return;
    const failed = results.filter(result => !result.success);
    if (failed.length) {
      const heldPrint = requests.some((request) => request.order.precheckout);
      setPrinterSnackbar(`${failed.length} 台出單機列印失敗；${heldPrint ? "掛單仍保留，請回到掛單清單重新補印。" : "訂單仍已保存，必要時可在「銷售單據」中補印。"}`);
    }
    else if (requests.length) setPrinterSnackbar(`${requests.length} 台出單機已接收列印資料，請確認實際出紙。`);
    if (openDrawerAfterReceipt) {
      const drawerPrinter = selectCashDrawerPrinter(current.printerProfiles ?? []);
      const successfulReceipt = findSuccessfullyDispatchedReceipt(requests, results, drawerPrinter);
      if (drawerPrinter && successfulReceipt) {
        try { await dispatchCashDrawerPulse(drawerPrinter, "after_receipt", successfulReceipt.order.id); }
        catch (error) {
          const detail = error instanceof Error ? error.toString() : String(error);
          setPrinterSnackbar(`收據已成功送印，但自動開錢箱失敗：${detail}`);
        }
      }
    }
  };

  const dispatchNativePrinterBatch = (requests: PrinterBatchJob[], openDrawerAfterReceipt = false) => {
    if (!requests.length) return;
    void (async () => {
      try {
        const templates = await refreshPrintTemplateCache();
        const printable: PrinterBatchJob[] = [];
        const parentRequestByJobId = new Map<string, string>();
        const materializationFailures: PrinterBatchResult[] = [];
        for (const request of requests) {
          try {
            const materialized = await materializePrinterBatchJobs([request], templates, dataRef.current?.kitchenCutMode ?? "whole-order");
            for (const job of materialized) parentRequestByJobId.set(job.id, request.id);
            printable.push(...materialized);
          } catch (error) {
            materializationFailures.push({ id: request.id, success: false, error: error instanceof Error ? error.toString() : String(error) });
          }
        }
        const dispatchedResults = printable.length ? await printPrinterBatch(printable) : [];
        const groupedResults = new Map<string, PrinterBatchResult[]>();
        for (const result of dispatchedResults) {
          const parentId = parentRequestByJobId.get(result.id) ?? result.id;
          groupedResults.set(parentId, [...(groupedResults.get(parentId) ?? []), result]);
        }
        const results = [...groupedResults].map(([id, grouped]) => ({
          id,
          success: grouped.every((result) => result.success),
          ...(!grouped.every((result) => result.success) ? { error: grouped.filter((result) => !result.success).map((result) => result.error).filter(Boolean).join("；") } : {}),
        }));
        await finishNativePrinterBatch(requests, [...results, ...materializationFailures], openDrawerAfterReceipt);
      } catch (error) {
        const detail = error instanceof Error ? error.toString() : String(error);
        await finishNativePrinterBatch(requests, requests.map(request => ({ id: request.id, success: false, error: detail })), openDrawerAfterReceipt);
      }
    })();
  };

  const reprintSalesOrder = async (order: Order, kind: PrinterReprintKind, precheckout = false, profileFilter?: (profile: PrinterProfile) => boolean, isReversal = false) => {
    const current = dataRef.current;
    if (!current) throw new Error("本機資料庫尚未就緒。");
    const profiles = (current.printerProfiles ?? []).filter(profile => !profileFilter || profileFilter(profile));
    const targets = selectPrintersForReprint(profiles, kind);
    if (!targets.length) throw new Error(`沒有已啟用的${kind === "receipt" ? "收據機" : kind === "kitchen" ? "廚房機" : "標籤機"}可補印。`);
    const generated = createPrinterBatchJobs(order, targets, current.products, current.merchantProfile?.businessName, current.merchantProfile?.phone, current.merchantProfile?.address, current.categories, isReversal, current.deliverySmartRouting);
    if (!generated.length) throw new Error("所選出單機沒有分到此訂單的品項；請檢查分類綁定設定。");
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const requests = generated.map((request) => ({
      ...request,
      id: `reprint:${kind}:${order.id}:${request.profile.id}:${stamp}`,
      ...(precheckout ? { order: { ...request.order, sourceLabel: "掛單／未付款", precheckout: true } } : {}),
    }));
    dispatchNativePrinterBatch(requests);
  };

  const reprintInvoiceProof = async (order: Order) => {
    const current = dataRef.current;
    const invoice = order.einvoice;
    if (!current || !invoice || invoice.issueStatus !== "issued" || invoice.voidStatus === "voided" || !hasCompleteInvoiceProof(invoice)) {
      throw new Error("此訂單沒有可補印的完整服務商證明資料；系統未生成替代發票內容。");
    }
    const printer = selectPrinterForEInvoice(current.printerProfiles ?? []);
    if (!printer) throw new Error("找不到已啟用的電子發票機，請檢查 58mm ESC/POS 設備設定。");
    const proof = {
      sellerName: invoice.sellerName ?? "",
      invoicePeriod: invoice.invoicePeriod,
      invoiceNumber: invoice.invoiceNumber ?? "",
      issuedAt: invoice.issuedAt ?? "",
      randomCode: invoice.randomCode ?? "",
      totalAmount: orderPayableTotal(order),
      sellerTaxId: invoice.sellerTaxId ?? "",
      barcodeString: invoice.barcodeString ?? "",
      leftQrString: invoice.leftQrString ?? "",
      rightQrString: invoice.rightQrString ?? "",
      lines: [
        ...order.lines.map((line) => ({ name: line.name, quantity: line.quantity, amount: lineTotal(line) })),
        ...(order.discountAmount ? [{ name: order.discountLabel || "整單折讓", quantity: 1, amount: -order.discountAmount }] : []),
      ],
    };
    const rawBytes = formatEInvoicePrinterJobBytes(createEInvoicePrinterJob(proof, printer));
    await sendRawBytesToBridge(printer, rawBytes);
  };

  const reprintHeldOrder = async (id: string, kind: "receipt" | "kitchen") => {
    const current = dataRef.current;
    if (!current) throw new Error("本機資料庫尚未就緒。");
    if (loadedHeldOrderId === id) throw new Error("此掛單已取回並正在編輯；請先結帳或清空購物車後再列印原掛單。");
    const heldOrder = current.heldOrders?.find((order) => order.id === id);
    if (!heldOrder) throw new Error("找不到要列印的掛單。");
    await reprintSalesOrder(heldOrderToPrintOrder(heldOrder), kind, true);
  };

  const acceptQrOrderToHeld = async (orderId: string) => {
    if (heldOrderOperationLockRef.current) throw new Error("掛單正在更新，請稍後再試。");
    const current = dataRef.current;
    if (!current) throw new Error("本機資料庫尚未就緒。");
    if (current.heldOrders?.some((heldOrder) => heldOrder.id === orderId)) {
      show("held-orders");
      return;
    }
    heldOrderOperationLockRef.current = true;
    setHeldOrderBusy(true);
    try {
      const sourceOrder = current.orders.find((order) => order.id === orderId);
      if (!sourceOrder || sourceOrder.source !== "qr" || getOrderStatus(sourceOrder) !== "待接單") throw new Error("找不到待接單的掃碼訂單。");
      const acceptedAt = new Date().toISOString();
      const acceptedOrder: Order = {
        ...sourceOrder,
        status: "已接單",
        acceptedAt,
        ...(sourceOrder.p2pPayment ? { fulfillmentStatus: "製作中" } : {}),
        statusHistory: [...(sourceOrder.statusHistory?.length ? sourceOrder.statusHistory : [{ status: "待接單" as const, changedAt: sourceOrder.createdAt }]), { status: "已接單", changedAt: acceptedAt }],
      };
      const heldOrder: HeldOrder = {
        id: acceptedOrder.id,
        heldAt: acceptedAt,
        mode: acceptedOrder.mode,
        ...(acceptedOrder.tableName ? { tableName: acceptedOrder.tableName } : {}),
        ...(acceptedOrder.phoneNumber ? { phoneNumber: acceptedOrder.phoneNumber } : {}),
        ...(acceptedOrder.customerName ? { customerName: acceptedOrder.customerName } : {}),
        ...(acceptedOrder.pickupTime ? { pickupTime: acceptedOrder.pickupTime } : {}),
        ...(acceptedOrder.sourceType ? { sourceType: acceptedOrder.sourceType } : {}),
        ...(acceptedOrder.remoteOrderId ? { remoteOrderId: acceptedOrder.remoteOrderId } : {}),
        ...(acceptedOrder.carrierId ? { carrierId: acceptedOrder.carrierId } : {}),
        note: acceptedOrder.note,
        lines: acceptedOrder.lines.map((line) => ({ ...line, choices: line.choices.map((choice) => ({ ...choice })) })),
      };
      const updated: PosState = {
        ...current,
        activeQrOrderId: undefined,
        orders: current.orders.map((order) => order.id === orderId ? acceptedOrder : order),
        heldOrders: [heldOrder, ...(current.heldOrders ?? []).filter((order) => order.id !== heldOrder.id)],
      };
      await saveLocalState(updated);
      dataRef.current = updated;
      commitData(updated);
      show(null);
      try {
        const printOrder = heldOrderToPrintOrder(heldOrder);
        const profiles = updated.printerProfiles ?? [];
        const holdProfiles = profiles.filter((profile) => profile.enabled !== false
          && (getPrinterRole(profile) === "kitchen" || (getPrinterRole(profile) === "receipt" && profile.printOnHold === true)));
        const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const requests: PrinterBatchJob[] = createPrinterBatchJobs(printOrder, holdProfiles, updated.products, updated.merchantProfile?.businessName, updated.merchantProfile?.phone, updated.merchantProfile?.address, updated.categories, false, updated.deliverySmartRouting)
          .map((request) => ({
            ...request,
            id: `qr-hold:${printOrder.id}:${request.profile.id}:${stamp}`,
            order: { ...request.order, sourceLabel: "掃碼單掛單／未付款", ...(getPrinterRole(request.profile) === "receipt" ? { precheckout: true } : {}) },
          }));
        const ticketPrinter = selectPrinterForPickupTicket(profiles, updated.pickupTicketPrinterId ?? "");
        if (ticketPrinter) requests.push(createPickupTicketJob(printOrder, ticketPrinter, updated.merchantProfile?.businessName, updated.merchantProfile?.phone, updated.merchantProfile?.address));
        dispatchNativePrinterBatch(requests);
      } catch (printError) {
        const message = printError instanceof Error ? printError.message : "請檢查本機印表機設定。";
        setPrinterSnackbar(`掃碼訂單已接單並保存至掛單區；廚房單／叫號單列印未完成：${message}`);
      }
    } finally {
      heldOrderOperationLockRef.current = false;
      setHeldOrderBusy(false);
    }
  };

  useEffect(() => {
    if (!data || data.scanOrderMode !== "automatic") return;
    const pending = getOpenQrOrders(data.orders).find((order) => getOrderStatus(order) === "待接單");
    if (!pending) return;
    void acceptQrOrderToHeld(pending.id).catch((error) => {
      setPrinterSnackbar(`掃碼新單仍待處理：${error instanceof Error ? error.message : "請至掃碼訂單清單接單"}`);
    });
  }, [data?.orders, data?.scanOrderMode]);

  const acceptQrOrder = async (orderId: string) => {
    const current = dataRef.current;
    if (!current) throw new Error("本機資料庫尚未就緒。");
    const order = current.orders.find((item) => item.id === orderId);
    if (!order || order.source !== "qr") throw new Error("找不到這筆掃碼訂單。");
    if (current.heldOrders?.some((heldOrder) => heldOrder.id === orderId)) {
      show("held-orders");
      return;
    }
    if (getOrderStatus(order) === "待接單" && current.scanOrderMode === "automatic") {
      await acceptQrOrderToHeld(orderId);
      return;
    }
    const accepted = acceptQrOrderInState(current, orderId, cartRef.current, loadedQrOrderIdRef.current);
    if (accepted.alreadyLoaded) {
      show(null);
      return;
    }
    await saveLocalState(accepted.state);
    commitData(accepted.state);
    cartRef.current = accepted.cart;
    setCart(accepted.cart);
    setMode(accepted.order.mode);
    setTable(accepted.order.tableName ?? "");
    setPhoneNumber("");
    setNote(accepted.order.note);
    setPayments([]);
    receivedRef.current="";
    receivedManualRef.current=false;
    replaceReceivedOnNextDigitRef.current=false;
    setReceived("");
    setReceivedManual(false);
    setLoadedQrOrderId(orderId);
    loadedQrOrderIdRef.current = orderId;
    show(null);
  };

  const performOrderStatusChange = async (orderId: string) => {
    const current = dataRef.current;
    if (!current) throw new Error("本機資料庫尚未就緒。");
    const currentOrder = await getLocalOrderById(orderId) ?? current.orders.find((order) => order.id === orderId);
    if (!currentOrder) throw new Error("找不到這筆本機單據。");
    const invoiceToVoid = invoiceAuthorized && canVoidConfirmedInvoice(currentOrder.einvoice) ? currentOrder.einvoice : undefined;
    const orderBeforeTransition = invoiceToVoid
      ? { ...currentOrder, einvoice: { ...invoiceToVoid, voidStatus: "voiding" as const } }
      : currentOrder;
    const changedOrder = transitionSettledOrder(orderBeforeTransition);
    const hasOrder = current.orders.some((order) => order.id === orderId);
    let updatedData: PosState = { ...current, orders: hasOrder ? current.orders.map((order) => order.id === orderId ? changedOrder : order) : [changedOrder, ...current.orders] };
    const actor = currentActor(current);
    if (actor) updatedData = appendAuditEvent(updatedData, createAuditEvent(actor, "order.void", `訂單 ${currentOrder.number} 反結帳`, { targetType: "order", targetId: currentOrder.id, before: currentOrder.status ?? "已結帳", after: changedOrder.status ?? "已結帳", result: "success" }));
    await saveLocalState(updatedData);
    commitData(updatedData);
    if (invoiceToVoid) {
      try {
        const credentials = await loadEInvoiceCredentials();
        if (invoiceToVoid.provider === "ecpay") {
          await voidEInvoiceApi("ecpay", invoiceToVoid.environment, credentials.ecpay[invoiceToVoid.environment], {
            invoiceNumber: invoiceToVoid.invoiceNumber,
            invoiceDate: invoiceToVoid.issuedAt,
            reason: "反結帳",
          });
        } else {
          await voidEInvoiceApi("amego", invoiceToVoid.environment, credentials.amego[invoiceToVoid.environment], {
            invoiceNumber: invoiceToVoid.invoiceNumber,
            reason: "反結帳",
          });
        }
        const voidedOrder = { ...changedOrder, einvoice: { ...invoiceToVoid, voidStatus: "voided" as const, voidedAt: new Date().toISOString(), lastMessage: undefined } };
        const latest = dataRef.current ?? updatedData;
        const voidedData: PosState = { ...latest, orders: latest.orders.map((order) => order.id === orderId ? voidedOrder : order) };
        await saveLocalState(voidedData);
        commitData(voidedData);
      } catch (error) {
        const outcomeUnknown = error instanceof EInvoiceApiError && error.outcomeUnknown;
        const message = error instanceof Error ? error.message : String(error);
        const failedOrder = {
          ...changedOrder,
          einvoice: {
            ...invoiceToVoid,
            voidStatus: outcomeUnknown ? "unknown" as const : "rejected" as const,
            lastMessage: message,
          },
        };
        const latest = dataRef.current ?? updatedData;
        const failedData: PosState = { ...latest, orders: latest.orders.map((order) => order.id === orderId ? failedOrder : order) };
        try { await saveLocalState(failedData); } catch { /* The pre-request voiding state remains saved; never retry automatically. */ }
        commitData(failedData);
        setPrinterSnackbar(outcomeUnknown
          ? `反結帳已保存，但發票作廢結果不明；系統未重送，請先查詢發票 ${invoiceToVoid.invoiceNumber}。`
          : `反結帳已保存，但發票作廢失敗：${message}`);
        if (Platform.OS === "web") window.alert(outcomeUnknown ? `發票作廢結果不明，系統未重送。\n${message}` : message);
        else Alert.alert(outcomeUnknown ? "作廢結果不明，請先查詢" : "發票作廢失敗", message);
      }
    } else if (currentOrder.einvoice?.issueStatus === "unknown" || currentOrder.einvoice?.voidStatus === "unknown" || currentOrder.einvoice?.voidStatus === "voiding") {
      setPrinterSnackbar("反結帳已保存；電子發票狀態不明或正在作廢，系統未重送，請先向服務商查詢。");
    }
    if ((current.printerProfiles ?? []).some(profile => profile.enabled !== false && profile.printOnReversal === true)) {
      try { await reprintSalesOrder(changedOrder, "receipt", false, profile => profile.enabled !== false && profile.printOnReversal === true, true); }
      catch (printError) { Alert.alert("反結帳已保存，列印未完成", printError instanceof Error ? printError.message : "請檢查本機印表機設定。"); }
    }
  };
  const updateOrderStatus = (orderId: string) => requireOwnerApproval("訂單反結帳", () => performOrderStatusChange(orderId));

  const performOrderItemReturn = async (orderId: string, lineId: string) => {
    const current = dataRef.current;
    if (!current) throw new Error("本機資料庫尚未就緒。");
    const currentOrder = await getLocalOrderById(orderId) ?? current.orders.find((order) => order.id === orderId);
    if (!currentOrder) throw new Error("找不到這筆本機單據。");
    const changedOrder = returnOrderLine(currentOrder, lineId);
    const hasOrder = current.orders.some((order) => order.id === orderId);
    let updatedData: PosState = { ...current, orders: hasOrder ? current.orders.map((order) => order.id === orderId ? changedOrder : order) : [changedOrder, ...current.orders] };
    const actor = currentActor(current);
    if (actor) updatedData = appendAuditEvent(updatedData, createAuditEvent(actor, "order.return", `訂單 ${currentOrder.number} 品項退貨`, { targetType: "order", targetId: currentOrder.id, before: JSON.stringify(currentOrder.itemReturns ?? []), after: JSON.stringify(changedOrder.itemReturns ?? []), result: "success" }));
    await saveLocalState(updatedData);
    commitData(updatedData);
  };
  const updateOrderItemReturn = (orderId: string, lineId: string) => requireOwnerApproval("品項退貨（不代表外部金流退款）", () => performOrderItemReturn(orderId, lineId));

  const openForm = (kind: Panel, item?: any) => {
    const categories = data?.categories ?? [];
    const products = data?.products ?? [];
    const selectedProductIds = kind === "group-form" && item?.id
      ? products.filter(product => product.groupIds.includes(item.id)).map(product => product.id)
      : [];
    const firstSelectedProduct = products.find(product => selectedProductIds.includes(product.id));
    const firstCategoryWithProducts = categories.find(category => products.some(product => product.categoryId === category.id))?.id;
    const hasUncategorizedProducts = products.some(product => !categories.some(category => category.id === product.categoryId));
    const defaultAssignmentCategoryId = firstSelectedProduct
      ? categories.some(category => category.id === firstSelectedProduct.categoryId)
        ? firstSelectedProduct.categoryId
        : UNASSIGNED_PRODUCT_CATEGORY_ID
      : firstCategoryWithProducts ?? categories[0]?.id ?? (hasUncategorizedProducts ? UNASSIGNED_PRODUCT_CATEGORY_ID : "");

    setFormId(item?.id ?? null);
    setFormImageUri(item?.imageUri);
    setFormName(item?.name ?? "");
    setFormPrice(item?.price != null ? String(item.price) : "");
    setFormIsVariablePrice(item?.isVariablePrice === true);
    setFormCategory(item?.categoryId ?? categories[0]?.id ?? "");
    setFormGroupIds(item?.groupIds ?? []);
    setFormProductIds(selectedProductIds);
    setFormProductCategoryId(kind === "group-form" ? defaultAssignmentCategoryId : "");
    setFormRequired(item?.required ?? true);
    setFormMulti(item?.multi ?? false);
    setFormMaxSelect(item?.maxSelect ? String(item.maxSelect) : "");
    setFormMaxSelectError("");
    setFormOptionText(item?.options?.map((option: any) => `${option.name}:${option.price}`).join("\n") ?? "");
    show(kind);
  };
  const pickImage = async () => {
    const result=await ImagePicker.launchImageLibraryAsync({mediaTypes:["images"],allowsEditing:true,aspect:[1,1],quality:0.85});
    if(result.canceled||!result.assets[0])return;
    try { const source=new File(result.assets[0].uri); const target=new File(Paths.document,`orangepos-${uid()}.jpg`);source.copy(target);setFormImageUri(target.uri); }
    catch { if(Platform.OS==="web") Alert.alert("照片已選取", "瀏覽器預覽無法複製本機相片到原生檔案系統。"); }
  };
  const saveForm = () => {
    if(!data||!formName.trim())return;
    const name=formName.trim();
    const parsedMaxSelect=formMaxSelect.trim()===""?0:Number(formMaxSelect.trim());
    if(panel==="group-form"&&(!Number.isSafeInteger(parsedMaxSelect)||parsedMaxSelect<0)){setFormMaxSelectError("請輸入 0 或正整數；留空或 0 代表不限制。");return;}
    if(panel==="product-form") { const item:Product={id:formId??uid(),name,subtitle:formId ? (data.products.find(p=>p.id===formId)?.subtitle ?? "") : "",price:Math.max(0,Number(formPrice)||0),categoryId:formCategory,groupIds:formGroupIds,active:formId?(data.products.find(p=>p.id===formId)?.active??true):true,imageUri:formImageUri,isVariablePrice:formIsVariablePrice};patchData(s=>({...s,products:upsertProduct(s.products,item)}));setManagementNotice(`商品「${name}」已${formId?"更新":"新增"}。`);show("products"); }
    if(panel==="category-form") {const item:Category={id:formId??uid(),name,color:["#F5B341","#F7CD79","#C6DED0","#E9C9AF"][data.categories.length%4],sort:formId?(data.categories.find(c=>c.id===formId)?.sort??0):data.categories.length};patchData(s=>({...s,categories:upsertCategory(s.categories,item)}));setManagementNotice(`分類「${name}」已${formId?"更新":"新增"}。`);show("categories");}
    if(panel==="group-form") { const id=formId??uid();const options=formOptionText.split("\n").filter(Boolean).map(line=>{const [n,p="0"]=line.split(":");return{id:uid(),name:n.trim(),price:Number(p)||0}});const item:ModifierGroup={id,name,required:formRequired,multi:formMulti,...(parsedMaxSelect>0?{maxSelect:parsedMaxSelect}:{}),options};patchData(s=>({...s,groups:formId?s.groups.map(g=>g.id===formId?item:g):[...s.groups,item],products:syncModifierGroupProducts(s.products,id,formProductIds)}));setManagementNotice(`客製群組「${name}」已${formId?"更新":"新增"}。`);show("modifiers");}
    if(panel==="table-form"){patchData(s=>({...s,tables:formId?s.tables.map(t=>t===formId?name:t):[...s.tables,name]}));setManagementNotice(`桌號「${name}」已${formId?"更新":"新增"}。`);show("tables");}
  };
  const toggleManagementSelection = (kind: ManagementKind, id: string) => setSelectedManagement(current => ({
    kind,
    ids: current.kind === kind ? (current.ids.includes(id) ? current.ids.filter(item => item !== id) : [...current.ids, id]) : [id],
  }));
  const selectAllManagement = (kind: ManagementKind, ids: string[]) => setSelectedManagement(current => ({
    kind,
    ids: ids.length > 0 && current.kind === kind && ids.every(id => current.ids.includes(id)) ? [] : ids,
  }));
  const deleteSelectedManagement = (kind: ManagementKind, ids: string[]) => {
    if (ids.length) setBulkDeleteConfirmation({ kind, ids: [...ids] });
  };
  const confirmSelectedManagementDelete = () => {
    const confirmation = bulkDeleteConfirmation;
    if (!confirmation) return;
    const { kind, ids } = confirmation;
    const current = dataRef.current;
    if (!current) return;
    const selected = new Set(ids);
    let updated: PosState;
    if (kind === "products") updated = { ...current, products: current.products.filter(item => !selected.has(item.id)) };
    else if (kind === "categories") updated = { ...current, categories: current.categories.filter(item => !selected.has(item.id)), products: current.products.map(item => selected.has(item.categoryId) ? { ...item, categoryId: "" } : item) };
    else if (kind === "modifiers") updated = { ...current, groups: current.groups.filter(item => !selected.has(item.id)), products: current.products.map(item => ({ ...item, groupIds: item.groupIds.filter(groupId => !selected.has(groupId)) })) };
    else updated = { ...current, tables: current.tables.filter(item => !selected.has(item)) };
    void saveLocalState(updated).then(() => {
      commitData(updated);
      setSelectedManagement({ kind, ids: [] });
      setManagementNotice(`已刪除 ${ids.length} 項資料。`);
      setBulkDeleteConfirmation(null);
    }).catch(error => Alert.alert("刪除失敗", error instanceof Error ? error.message : "本機資料未能保存，請稍後再試。"));
  };

  const beginQuickPriceAdjustment = () => {
    setQuickPriceDraft({});
    setQuickPriceNotice("");
    setQuickPriceTarget(null);
    setPanel(null);
    setAdminOpen(false);
    setQuickPriceAdjustment(true);
  };
  const openQuickPriceEditor = (product: Product) => {
    setQuickPriceTarget(product);
    setQuickPriceValue(String(quickPriceDraft[product.id] ?? product.price));
  };
  const stageQuickPrice = () => {
    const target = quickPriceTarget;
    const price = Number(quickPriceValue);
    if (!target || !quickPriceValue.trim() || !Number.isFinite(price) || price < 0) return;
    setQuickPriceDraft(current => ({ ...current, [target.id]: price }));
    setQuickPriceTarget(null);
  };
  const cancelQuickPriceAdjustment = () => {
    setQuickPriceAdjustment(false);
    setQuickPriceTarget(null);
    setQuickPriceDraft({});
    setQuickPriceNotice("");
  };
  const saveQuickPriceAdjustments = async () => {
    const current = dataRef.current;
    if (!current || !Object.keys(quickPriceDraft).length || quickPriceSaving) return;
    const changes = Object.entries(quickPriceDraft).map(([id, price]) => ({ product: current.products.find(item => item.id === id), price })).filter((item): item is { product: Product; price: number } => !!item.product);
    const actor = currentActor(current);
    if (!actor) throw new Error("請先以員工工號登入後再調價。");
    let updated: PosState = { ...current, products: current.products.map(product => Object.prototype.hasOwnProperty.call(quickPriceDraft, product.id) ? { ...product, price: quickPriceDraft[product.id] } : product) };
    for (const change of changes) updated = appendAuditEvent(updated, createAuditEvent(actor, "price.change", `${change.product.name} 調價 ${fmt(change.product.price)} → ${fmt(change.price)}`, { targetType: "product", targetId: change.product.id, before: String(change.product.price), after: String(change.price), result: "success" }));
    setQuickPriceSaving(true);
    setQuickPriceNotice("");
    try {
      await saveLocalState(updated);
      commitData(updated);
      setQuickPriceAdjustment(false);
      setQuickPriceTarget(null);
      setQuickPriceDraft({});
    } catch (error) {
      setQuickPriceNotice(`保存失敗，調價尚未套用：${error instanceof Error ? error.message : "請稍後再試。"}`);
    } finally {
      setQuickPriceSaving(false);
    }
  };
  const commitQuickPriceAdjustments = () => { void requireOwnerApproval("快速調價", saveQuickPriceAdjustments).catch(() => {}); };
  const quickPriceValueValid = quickPriceValue.trim().length > 0 && Number.isFinite(Number(quickPriceValue)) && Number(quickPriceValue) >= 0;

  const getPrinterTarget = (printer: PrinterProfile): PrinterTarget => printer.connection === "network"
    ? { connection: "network", host: printer.host ?? "", port: printer.port }
    : printer.connection === "bluetooth-spp"
      ? { connection: "bluetooth-spp", address: printer.bluetoothAddress ?? "" }
      : { connection: "usb", deviceId: printer.usbDeviceId ?? "" };

  const dispatchCashDrawerPulse = async (printer: PrinterProfile, trigger: "manual" | "after_receipt", orderId?: string) => {
    if (Platform.OS !== "android") throw new Error("開錢箱需使用已安裝原生打印模組的 Android 裝置。");
    setCashDrawerBusy(true);
    const record = async (result: "success" | "failed", detail: string) => {
      const latest = dataRef.current;
      const actor = currentActor(latest);
      if (!latest || !actor) return;
      const summary = trigger === "manual" ? "手動開錢箱指令" : "收據成功派送後自動開錢箱指令";
      const updated = appendAuditEvent(latest, createAuditEvent(actor, "cash-drawer.command", summary, {
        targetType: "printer", targetId: printer.id, reason: orderId ? `結帳收據訂單 ${orderId}` : trigger,
        after: `${printer.name} · ${detail}`, result,
      }));
      await saveLocalState(updated);
      commitData(updated);
    };
    try {
      const sent = await sendPrinterBytes(getPrinterTarget(printer), encodePrinterPayload(Uint8Array.from(CASH_DRAWER_OPEN_PULSE)));
      try {
        await record("success", `${sent.bytesWritten} bytes`);
        const count = countSuccessfulCashDrawerCommands(dataRef.current?.auditEvents ?? [], dataRef.current?.cashDrawerCommandCount ?? 0);
        setPrinterSnackbar(trigger === "manual"
          ? `已送出開錢箱指令至「${printer.name}」。傳輸成功不代表已確認實際開啟；累計送出 ${count} 次。`
          : `收據已送達「${printer.name}」，並已送出開錢箱指令；累計送出 ${count} 次。`);
      } catch (auditError) {
        setPrinterSnackbar(`開錢箱指令已送出，但稽核紀錄保存失敗：${auditError instanceof Error ? auditError.message : String(auditError)}`);
      }
    } catch (error) {
      const detail = error instanceof Error ? error.toString() : String(error);
      try { await record("failed", detail); } catch { /* Preserve the original transport error. */ }
      throw error;
    } finally {
      setCashDrawerBusy(false);
    }
  };

  const updateReceiptAutoPrint = async (enabled: boolean) => {
    const current = dataRef.current;
    if (!current || receiptPreferenceBusy || current.autoPrintReceipt === enabled) return;
    setReceiptPreferenceBusy(true);
    try {
      const actor = currentActor(current);
      let updated: PosState = { ...current, autoPrintReceipt: enabled };
      if (actor) updated = appendAuditEvent(updated, createAuditEvent(actor, "settings.change", `自動列印收據${enabled ? "已啟用" : "已停用"}`, {
        targetType: "receipt-auto-print", before: current.autoPrintReceipt === false ? "停用" : "啟用", after: enabled ? "啟用" : "停用", result: "success",
      }));
      await saveLocalState(updated);
      commitData(updated);
      setPrinterSnackbar(`自動列印收據已${enabled ? "開啟" : "關閉"}；設定會持續保存，不需每筆訂單重設。`);
    } catch (error) {
      const detail = error instanceof Error ? error.toString() : String(error);
      setPrinterSnackbar(`收據列印設定保存失敗：${detail}`);
      if (Platform.OS !== "web") Alert.alert("設定保存失敗", detail);
    } finally {
      setReceiptPreferenceBusy(false);
    }
  };

  const openCashDrawer = async () => {
    const current = dataRef.current;
    if (!current || cashDrawerBusy) return;
    try { assertPermission(currentEmployee?.role, "staff:manage"); }
    catch { Alert.alert("無權限開啟錢箱", "請由店主或店長操作錢箱。"); return; }
    const printer = selectCashDrawerPrinter(current.printerProfiles ?? []);
    if (!printer) {
      Alert.alert("找不到櫃檯收據機", "請先在打印機管理啟用一台 ESC/POS 打印機，並開啟「列印完整結帳總單」。");
      return;
    }
    try { await dispatchCashDrawerPulse(printer, "manual"); }
    catch (error) {
      const detail = error instanceof Error ? error.toString() : String(error);
      setPrinterSnackbar(`開錢箱失敗：${detail}`);
      Alert.alert("開錢箱失敗", detail);
    }
  };

  const cashDrawerCommandCount = countSuccessfulCashDrawerCommands(data?.auditEvents ?? [], data?.cashDrawerCommandCount ?? 0);
  const qrOrderingAuthorized = featureActivationStatus["qr-ordering"] === true;
  const scanOrderVisualReminderEnabled = data?.scanOrderVisualReminderEnabled !== false;
  const showIncomingOrderAlert = qrOrderingAuthorized || pendingQrOrderCount > 0 || pendingMenuUpdates.length > 0 || incomingHeldOrderCount > 0;
  const handleIncomingOrderAlertPress = () => {
    if (firstPendingQrOrder) {
      void acceptQrOrder(firstPendingQrOrder.id).catch((error) => Alert.alert("掃碼單接單失敗", error instanceof Error ? error.message : "掃碼訂單仍保留，原購物車未變更。"));
      return;
    }
    if (pendingMenuUpdates.length > 0) { openPendingMenuUpdate(); return; }
    if (incomingHeldOrderCount > 0) { show("held-orders"); return; }
    if (openQrOrders.length > 0) { show("qr-orders"); return; }
    show("held-orders");
  };
  const Header = () => (
    <View style={[s.header, largePosMode && s.headerLarge, narrowPhone && { height: openQrOrders.length > 0 || incomingHeldOrderCount > 0 ? 94 : 66, paddingHorizontal: 4 }]}>
      <View style={[s.brand, largePosMode && { width: undefined, flex: 1, minWidth: 110, flexShrink: 1, gap: 8 }, narrowPhone && { width: width < 380 ? 96 : 110, gap: 5 }]}>
        <Image source={require("@/assets/images/icon.png")} style={[s.logoImage, narrowPhone && { width: 32, height: 32 }]} />
        <View style={{ flexShrink: 1, minWidth: 0 }}><Text numberOfLines={1} style={[s.brandTitle, narrowPhone && { fontSize: 14 }]}>橘點 POS</Text>{!narrowPhone && <Text numberOfLines={1} style={s.brandSub}>離線收銀台 · 本機資料 · v{Constants.expoConfig?.version ?? "1.0.78"}</Text>}</View>
      </View>
      <FeedbackPressable accessibilityRole="button" accessibilityLabel="員工打卡" onPress={() => show("staff")} style={[s.headerAction, s.headerActionProminent, largePosMode && { width: undefined, flex: 1, minWidth: 0, height: 48, marginLeft: 0, paddingHorizontal: 4, gap: 3, borderRadius: 11, borderWidth: 1, borderLeftWidth: 1 }, narrowPhone && { minWidth: width < 380 ? 78 : 90, height: 38, paddingHorizontal: 4, gap: 3, marginLeft: 2 }]}>
        <Text style={[s.headerActionIcon, narrowPhone && { fontSize: 14 }]}>◷</Text><Text numberOfLines={1} style={[s.headerActionText, { color: C.orangeDark, fontSize: narrowPhone ? 12 : 16, flexShrink: 1 }]}>{narrowPhone ? "打卡" : "員工打卡"}</Text>{!largePosMode&&<Text style={[s.headerActionChevron, narrowPhone && { fontSize: 11 }]}>›</Text>}
      </FeedbackPressable>
      <FeedbackPressable accessibilityRole="button" accessibilityLabel={`手動開錢箱；已成功送出 ${cashDrawerCommandCount} 次`} accessibilityHint="將標準 ESC/POS 開箱脈衝送至已設定的櫃檯收據機；不代表印表機已確認實際開啟。" disabled={cashDrawerBusy} onPress={() => void openCashDrawer()} style={[s.headerAction, s.headerActionProminent, cashDrawerBusy && { opacity: 0.55 }, largePosMode && { width: undefined, flex: 1, minWidth: 0, height: 48, marginLeft: 0, paddingHorizontal: 4, gap: 3, borderRadius: 11, borderWidth: 1, borderLeftWidth: 1 }, narrowPhone && { minWidth: width < 380 ? 48 : 58, height: 38, paddingHorizontal: 4, gap: 3, marginLeft: 2 }]}>
        <Text style={[s.headerActionIcon, narrowPhone && { fontSize: 14 }]}>▣</Text><Text numberOfLines={1} style={[s.headerActionText, { color: C.orangeDark, fontSize: narrowPhone ? 12 : 16, flexShrink: 1 }]}>{cashDrawerBusy ? (narrowPhone ? "送出…" : "開啟中…") : (narrowPhone ? "錢箱" : "開錢箱")}</Text>{!narrowPhone&&!largePosMode&&<Text style={[s.headerActionChevron, { fontSize: 10 }]}>{cashDrawerCommandCount}</Text>}
      </FeedbackPressable>
      <FeedbackPressable accessibilityRole="button" accessibilityLabel={adminOpen ? "收合工作台管理選單" : "開啟工作台管理選單"} style={[s.headerAction, s.headerActionProminent, adminOpen && s.headerActionActive, largePosMode && { width: undefined, flex: 1, minWidth: 0, height: 48, marginLeft: 0, paddingHorizontal: 4, gap: 3, borderRadius: 11, borderWidth: 1, borderLeftWidth: 1 }, narrowPhone && { minWidth: width < 380 ? 78 : 90, height: 38, paddingHorizontal: 4, gap: 3, marginLeft: 2 }]} onPress={() => setAdminOpen(v => !v)}>
        <Text style={[s.headerActionIcon, narrowPhone && { fontSize: 14 }]}>☷</Text><Text numberOfLines={1} style={[s.headerActionText, { color: C.orangeDark, fontSize: narrowPhone ? 12 : 16, flexShrink: 1 }]}>工作台</Text>{!largePosMode&&<Text style={[s.headerActionChevron, narrowPhone && { fontSize: 11 }]}>{adminOpen ? "⌃" : "⌄"}</Text>}
      </FeedbackPressable>
      {largePosMode && <View accessibilityLabel={`遠端連線：${remoteHelperOnline ? "正常" : "離線"}`} style={[s.headerRemote, { width: undefined, flex: 1, minWidth: 0, height: 48 }]}><View style={[s.headerRemoteLamp, { backgroundColor: remoteHelperOnline ? C.green : "#E44C4C" }]} /><Text numberOfLines={1} style={s.headerRemoteText}>遠端連線：{remoteHelperOnline ? "正常" : "離線"}</Text></View>}
      {showIncomingOrderAlert && <FeedbackPressable accessibilityRole="button" accessibilityLabel={firstPendingQrOrder ? `${incomingOrderAlertTitle}；${incomingOrderAlertDetail}；點擊${data?.scanOrderMode === "automatic" ? "接單並轉入掛單" : "確認接單並載入購物車"}` : pendingMenuUpdates.length > 0 ? `${incomingOrderAlertTitle}；${incomingOrderAlertDetail}；點擊檢視並確認套用` : `${incomingOrderAlertTitle}；${incomingOrderAlertDetail}；點擊開啟掛單或掃碼訂單管理`} onPress={handleIncomingOrderAlertPress} style={[s.incomingOrderAlert, scanOrderVisualReminderEnabled && incomingAlertKind === "order" ? s.incomingOrderAlertActive : scanOrderVisualReminderEnabled && incomingAlertKind === "green" ? s.incomingOrderAlertGreen : s.incomingOrderAlertIdle, largePosMode && { width: undefined, flex: 1, minWidth: 0, maxWidth: undefined, flexShrink: 1, marginLeft: 0, height: 48, minHeight: 48, paddingHorizontal: 6, borderRadius: 11 }, tabletLayout && { minWidth: 172, minHeight: 48, height: 48, paddingHorizontal: 10 }, narrowPhone && { position: "absolute", left: 8, right: 8, bottom: 3, minHeight: 48, height: 48, paddingHorizontal: 8, flexDirection: "row", gap: 5 }]}>
        <View style={[s.incomingOrderLamp, scanOrderVisualReminderEnabled && incomingAlertKind !== "idle" && s.incomingOrderLampActive]} />
        {narrowPhone
          ? <Text numberOfLines={1} style={s.incomingOrderAlertText}>{incomingOrderAlertTitle}{pendingQrOrderCount > 0 ? ` · 點擊接單轉掛單（${pendingQrOrderCount}）` : pendingMenuUpdates.length > 0 ? ` · 點擊確認套用（${pendingMenuUpdates.length}）` : remoteHeldOrderCount > 0 ? ` · 電話 ${latestRemoteHeldOrder?.phoneNumber || "未提供"}（${remoteHeldOrderCount}）` : ` · ${incomingHeldOrderCount} 筆`}</Text>
          : <View style={{ flexShrink: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={s.incomingOrderAlertTitle}>{pendingMenuUpdates.length > 0 || incomingHeldOrderCount > 0 ? incomingOrderAlertTitle : "掃碼新單"}</Text>
            <Text numberOfLines={1} style={s.incomingOrderAlertText}>{pendingQrOrderCount > 0 || pendingMenuUpdates.length > 0 || incomingHeldOrderCount > 0 ? incomingOrderAlertDetail : openQrOrders.length > 0 ? `目前沒有新單 · 未結帳 ${openQrOrders.length} 筆` : "目前沒有待處理訂單"}</Text>
          </View>}
      </FeedbackPressable>}
      <View style={[s.headerClock, largePosMode && { width: undefined, flex: 1, minWidth: 176, height: 48, marginLeft: 0, marginRight: 4, paddingRight: 28 }, { minWidth: narrowPhone ? 72 : largePosMode ? 176 : 140 }]}>
        {!largePosMode && <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 4, marginBottom: 1 }}><View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: remoteHelperOnline ? C.green : "#E44C4C" }} /><Text numberOfLines={1} style={{ color: "white", fontSize: narrowPhone ? 8 : 10, fontWeight: "800" }}>遠端連線：{remoteHelperOnline ? "正常" : "離線"}</Text></View>}
        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ color: "white", fontSize: narrowPhone ? 9 : 13, fontWeight: "700", opacity: 0.9 }}>{`${clockNow.getFullYear()}/${String(clockNow.getMonth() + 1).padStart(2, "0")}/${String(clockNow.getDate()).padStart(2, "0")} (${"日一二三四五六"[clockNow.getDay()]})`}</Text>
        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ color: "white", fontSize: narrowPhone ? 16 : 26, fontWeight: "900", lineHeight: narrowPhone ? 19 : 30 }}>{clockNow.toLocaleTimeString("zh-TW", { hour12: false })}</Text>
      </View>
    </View>
  );
  const CategoryBar=()=> <View style={[s.categoryBar,{height:Math.round(58*densityScale)}]}><ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.categoryScroller}><FeedbackPressable android_ripple={{color:"#F3C6AF"}} onPress={()=>setCategoryId("all")} style={[s.catTab,{minWidth:Math.round(150*densityScale),paddingHorizontal:Math.round(20*densityScale)},categoryId==="all"&&s.catActive]}><Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={[s.catText,categoryId==="all"&&s.catTextActive]}>{"全部"}</Text></FeedbackPressable>{data?.categories.map(c=><FeedbackPressable key={c.id} android_ripple={{color:"#F3C6AF"}} onPress={()=>setCategoryId(c.id)} style={[s.catTab,{minWidth:Math.round(150*densityScale),paddingHorizontal:Math.round(20*densityScale)},categoryId===c.id&&s.catActive]}><Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={[s.catText,categoryId===c.id&&s.catTextActive]}>{c.name}</Text></FeedbackPressable>)}</ScrollView></View>;
  const HeaderProducts=()=> <View style={[s.sectionTop,{minHeight:Math.round(48*densityScale),marginBottom:Math.round(10*densityScale)}]}><View style={{flex:1,minWidth:0}}><Text style={s.sectionTitle}>選擇商品</Text><Text style={s.sectionCaption}>{cloudMenuMissing?"目前尚無菜單資料，請至總管後台匯入 Excel 菜單":`${visibleProducts.length} 項商品 · 輕點圖片客製，點商品名稱快速加入`}</Text></View>{adminOpen&&<FeedbackPressable android_ripple={{color:"#F3C6AF"}} onPress={()=>{setFormId(null);setFormImageUri(undefined);setFormName("");setFormPrice("");setFormIsVariablePrice(false);setFormCategory(data?.categories[0]?.id??"");setFormGroupIds([]);show("product-form")}} style={s.addProduct}><Text style={{color:"white",fontSize:18}}>＋ 新增商品</Text></FeedbackPressable>}</View>;
  const CartRow=({line}:{line:CartLine})=><View style={s.cartRow}><FeedbackPressable onPress={()=>{const p=data?.products.find(x=>x.id===line.productId);if(p)openProduct(p,line)}} style={s.cartItem}><View style={{flex:1}}><Text style={s.cartName}>{line.name} × {line.quantity}</Text><Text numberOfLines={1} style={s.cartMods}>{line.choices.map(c=>`${c.optionName}${c.quantity>1?` ×${c.quantity}`:""}`).join("、")||"無客製"}</Text></View><Text style={s.cartPrice}>{fmt(lineTotal(line))}</Text></FeedbackPressable><View style={s.qtyActions}><FeedbackPressable onPress={()=>changeQty(line.id,-1)} style={s.qtyCircle}><Text style={s.qtyGlyph}>−</Text></FeedbackPressable><Text style={s.qty}>{line.quantity}</Text><FeedbackPressable onPress={()=>changeQty(line.id,1)} style={s.qtyCircle}><Text style={s.qtyGlyph}>＋</Text></FeedbackPressable></View></View>;

  if(loadError)return <View style={s.loading}><Text style={s.error}>本機資料載入失敗：{loadError}</Text></View>;
  const gateEmployees = data?.employees ?? loginAccessState?.employees ?? [];
  const gateAttendanceRecords = data?.attendanceRecords ?? loginAccessState?.attendanceRecords ?? [];
  const temporaryLocalSession = hasLocalSessionRef.current && !temporaryAccessCleared && data !== null && !(data.employees ?? []).length;
  const currentEmployee = (hasLocalSessionRef.current ? data?.employees?.find((employee) => employee.id === loggedInEmployeeId) : undefined)
    ?? (temporaryLocalSession ? temporaryOwner : undefined);
  const handleEmployeeLogin = (employeeId: string) => {
    hasLocalSessionRef.current = true;
    setTemporaryAccessCleared(false);
    setLoggedInEmployeeId(employeeId);
    setAccessNotice("");
    void ensureFullDataLoaded().catch(() => undefined);
  };
  const handleHandoverComplete = () => {
    hasLocalSessionRef.current = false;
    setLoggedInEmployeeId(null);
    setOwnerApproval(null);
    setOwnerPinInput("");
    setOwnerPinError("");
    setCompletedOrder(null);
    setPanel(null);
    setAdminOpen(false);
    setTemporaryAccessCleared(true);
    setAccessNotice("交接班完成，請選擇人員並輸入自己的 PIN 登入；尚未設定 PIN 的員工請聯絡店主。");
    show(null);
  };
  if ((!loggedInEmployeeId || (data !== null && !currentEmployee)) && !temporaryLocalSession) {
    if (!data && !loginAccessState) return <View style={s.loading}><Text style={{color:C.orange,fontSize:20,fontWeight:"800"}}>橘點 POS</Text><Text style={{color:C.muted}}>正在準備員工登入資料…</Text></View>;
    return <EmployeeAccessGate employees={gateEmployees} attendanceRecords={gateAttendanceRecords} notice={accessNotice} onLogin={handleEmployeeLogin} onClockIn={clockInEmployee} onCreateFirstEmployee={createFirstOwnerLocally} onSetOwnerPassword={async(employeeId,pin)=>{await ensureFullDataLoaded();await setOwnerPin(employeeId,pin);}} />;
  }
  if (!data) return <View style={s.loading}><Text style={{color:C.orange,fontSize:20,fontWeight:"800"}}>橘點 POS</Text><Text style={{color:C.muted}}>登入驗證完成，正在載入點餐資料…</Text></View>;
  if (!currentEmployee) return <View style={s.loading}><Text style={s.error}>找不到目前登入的員工，請返回登入畫面。</Text></View>;
  const displayPreferences = data.productDisplay ?? createDefaultProductDisplayPreferences();
  const screenDisplay = data.screenDisplay ?? createDefaultScreenDisplayPreferences();
  const layoutMetrics = getPosLayoutMetrics(screenDisplay.density, screenDisplay.orientation);
  const densityScale = layoutMetrics.densityScale;
  const portraitStacked = layoutTier === "compact" || layoutMetrics.isPortraitLayout;
  const headerHeight = narrowPhone && openQrOrders.length > 0 ? 92 : 66;
  const productSizeLevel = Math.max(0, (["small", "medium", "large", "extraLarge", "xxLarge"] as const).indexOf(displayPreferences.fontSize));
  const productScale = [1, 1.12, 1.25, 1.42, 1.6][productSizeLevel] * densityScale;
  const productCardGap = Math.max(4, Math.round(6 * densityScale));
  const sixColumnWidth = (productGridWidth - productCardGap * 5) / 6;
  const productColumns = productSizeLevel === 0
    ? (productGridWidth > 0 && sixColumnWidth >= Math.round(104 * densityScale) ? 6 : 5)
    : productSizeLevel === 1 ? 5 : 4;
  const measuredCardWidth = productGridWidth > 0
    ? Math.floor((productGridWidth - productCardGap * (productColumns - 1)) / productColumns)
    : undefined;
  const cardWidth: number | string = measuredCardWidth ?? `${Math.floor((100 - (productColumns - 1) * 1.4) / productColumns)}%`;
  const checkoutPhoneLayout = portraitStacked || narrowPhone;
  const shortCheckout = height < 560;
  const PayRightContent: any = shortCheckout && !checkoutPhoneLayout ? ScrollView : View;
  const fontScale = ({ small: 0.88, medium: 1, large: 1.2, extraLarge: 1.4, xxLarge: 1.6 }[displayPreferences.fontSize]) * densityScale;
  const cashierFontScale = ({ small: 0.88, medium: 1, large: 1.18, extraLarge: 1.36, xxLarge: 1.54 }[data?.screenDisplay?.cashierFontSize ?? "medium"]);
  const productNameFontSize = Math.round(14 * productScale);
  const productPriceFontSize = Math.round(11 * productScale);
  const quickAddFontSize = Math.round(13 * productScale);
  const productImageSize = displayPreferences.showImages
    ? Math.min(Math.round(74 * productScale), Math.floor((measuredCardWidth ?? 180) * 0.36))
    : 0;
  const cardHeight = Math.max(
    displayPreferences.showImages ? productImageSize + Math.round(10 * densityScale) : 0,
    Math.round(productNameFontSize * 3.36 + productPriceFontSize + 22 * densityScale),
  );
  const productNameLines = Math.max(2, Math.min(4, Math.floor((cardHeight - productPriceFontSize - 26 * densityScale) / Math.max(14, productNameFontSize * 1.12))));
  const addCashShortcut = (amount: number) => {
    const next = applyCashShortcutAmount(receivedManual ? receivedRef.current : "", amount);
    receivedRef.current = next; receivedManualRef.current = true; replaceReceivedOnNextDigitRef.current = true;
    setReceived(next); setReceivedManual(true);
  };
  const confirmUsbBackupRestore = (fileName: string, storeName: string, createdAt: string, sourceMachineCode: string) => {
    const backupDate = new Date(createdAt);
    const backupTime = Number.isFinite(backupDate.getTime()) ? backupDate.toLocaleString("zh-TW", { hour12: false }) : createdAt;
    const message = `備份檔：${fileName}\n店名：${storeName || "（未設定）"}\n備份時間：${backupTime}\n來源機台：${sourceMachineCode}\n\n還原會取代目前本機店務資料，但保留此新主機已開通的主授權、申請碼與二次模組授權狀態。是否繼續？`;
    if (Platform.OS === "web") return Promise.resolve(window.confirm(message));
    return new Promise<boolean>((resolve) => Alert.alert("確認整機備份還原", message, [
      { text: "取消", style: "cancel", onPress: () => resolve(false) },
      { text: "驗證 PIN 並還原", style: "destructive", onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) }));
  };

  const handleUsbBackup = async () => {
    const current = dataRef.current;
    if (!current || backupBusy) return;
    setBackupBusy(true); setBackupNotice("");
    try {
      await requireFreshOwnerApproval("USB 整機 JSON 備份", async () => {
        const backupState: PosState = { ...current, orders: await queryAllLocalOrders() };
        const result = await saveUsbPosBackup(backupState, await getMachineCode());
        setBackupNotice(result);
      });
    } catch (error) {
      setBackupNotice(error instanceof Error ? error.message : "USB JSON 備份失敗。");
    } finally { setBackupBusy(false); }
  };

  const buildHandoverCommittedState = (base: PosState, record: NonNullable<PosState["handoverRecords"]>[number]): PosState => {
    const handoverRecords = pruneRecentHandoverRecords([...(base.handoverRecords ?? []).filter((item) => item.id !== record.id), record]);
    const attendanceRecords = (base.attendanceRecords ?? []).map((item) =>
      item.employeeId === loggedInEmployeeId && !item.clockOut && Date.parse(item.clockIn) <= Date.parse(record.recordedAt)
        ? { ...item, clockOut: record.recordedAt }
        : item,
    );
    let updated: PosState = { ...base, handoverRecords, attendanceRecords };
    const actor = currentActor(base);
    if (actor) updated = appendAuditEvent(updated, createAuditEvent(actor, "handover.record", `完成交接班 ${record.reportLabel} · ${fmt(record.totalSalesAmount ?? 0)}`, {
      targetType: "handover",
      targetId: record.id,
      after: JSON.stringify({ reportLabel: record.reportLabel, totalSalesAmount: record.totalSalesAmount, productCount: record.productSales?.length ?? 0, attendanceCount: record.attendanceDetails?.length ?? 0 }),
      result: "success",
    }));
    return updated;
  };

  const persistHandoverRecord = async (record: NonNullable<PosState["handoverRecords"]>[number]) => {
    const current = dataRef.current;
    if (!current) throw new Error("本機資料庫尚未就緒，交班記錄未保存。");
    const updated = buildHandoverCommittedState(current, record);
    await saveLocalState(updated);
    commitData(updated);
  };

  const handleHandoverBackup = async (request: {
    record: NonNullable<PosState["handoverRecords"]>[number];
    dailyCsvRows: (string | number | boolean | null | undefined)[][];
    emailSubject: string;
    emailBody: string;
    recipients: string[];
    sendEmail: boolean;
  }): Promise<string> => {
    if (!dataRef.current || backupBusy) throw new Error("本機資料庫未就緒或另一項備份仍在執行。");
    setBackupBusy(true);
    setBackupNotice("");
    let completedMessage = "交班雙檔備份完成。";
    try {
      await requireFreshOwnerApproval("交班 USB 雙檔備份", async () => {
        if (request.sendEmail && request.recipients.length === 0) throw new Error("沒有有效收件地址，請先設定老闆 Email。");
        const current = dataRef.current;
        if (!current) throw new Error("本機資料庫已關閉，交班備份未建立。");
        const committed = buildHandoverCommittedState(current, request.record);
        const backupState: PosState = { ...committed, orders: await queryAllLocalOrders() };
        const fileSet = await createUsbPosBackupFileSet(backupState, await getMachineCode());
        const { backup, csvFileName, csvContent, files } = fileSet;
        const writeNotice = await writeUsbPosBackupFileSet(files);
        await saveLocalState(committed);
        commitData(committed);

        let emailStatus = "";
        if (request.sendEmail) {
          try {
            emailStatus = await sendHandoverBackupEmail(request.emailSubject, request.emailBody, request.recipients, [
              { fileName: backup.fileName, content: backup.json, mimeType: "application/json" },
              { fileName: csvFileName, content: csvContent, mimeType: "text/csv" },
            ]);
          } catch {
            emailStatus = "郵件流程無法開啟；交班雙檔仍已保存。";
          }
        }
        completedMessage = `${writeNotice}${emailStatus ? `。${emailStatus}` : "。"}`;
        setBackupNotice(completedMessage);
      });
      return completedMessage;
    } catch (error) {
      const message = error instanceof Error ? error.message : "USB 雙檔備份失敗。";
      setBackupNotice(message);
      throw error;
    } finally {
      setBackupBusy(false);
    }
  };

  const saveHandoverBackupMode = async (mode: "usb-email" | "usb-only") => {
    const current = dataRef.current;
    if (!current) throw new Error("本機資料庫尚未就緒。");
    const updated: PosState = { ...current, handoverBackupMode: mode };
    await saveLocalState(updated);
    commitData(updated);
  };

  const handleUsbRestore = async (selectionMode: "latest" | "manual") => {
    if (!dataRef.current || backupBusy) return;
    setBackupBusy(true); setBackupNotice("");
    try {
      if (!(await hasLocalActivation())) throw new Error("新平板尚未完成主授權；請先用新申請碼取得授權碼並開通，再進行 USB 還原。");
      const selected = selectionMode === "latest" ? await scanLatestUsbPosBackup() : await selectUsbPosBackupManually();
      if (!selected) return;
      const { backup, fileName } = selected;
      const storeName = backup.payload.state.merchantProfile?.businessName?.trim() ?? "";
      if (!(await confirmUsbBackupRestore(fileName, storeName, backup.createdAt, backup.sourceMachineCode))) return;
      await requireFreshOwnerApproval("USB 整機備份還原", async () => {
        const restored = restorePosBackup(backup.payload);
        const previousEvents = dataRef.current?.auditEvents ?? [];
        let restoredWithAudit: PosState = { ...restored, auditEvents: [...(restored.auditEvents ?? []), ...previousEvents] };
        const actor = currentActor(dataRef.current);
        if (actor) restoredWithAudit = appendAuditEvent(restoredWithAudit, createAuditEvent(actor, "backup.restore", `從裝置 ${backup.sourceMachineCode} 還原 USB 備份`, { targetType: "backup", targetId: backup.backupId, result: "success" }));
        await importEmployeeCredentialRecordsWithCommit(
          backup.employeeCredentials,
          (restoredWithAudit.employees ?? []).map((employee) => employee.id),
          () => saveLocalState(restoredWithAudit, { replaceOrders: true }),
        );
        await maybeMarkLocalSetupComplete(restoredWithAudit);
        commitData(restoredWithAudit); setCart([]); setTable(""); setPhoneNumber(""); setNote(""); setCategoryId("all");
        setBackupNotice(`整機 JSON 還原完成：${storeName || "（未設定店名）"}。已保留此新主機的主授權、申請碼與授權狀態。`);
      });
    } catch (error) {
      setBackupNotice(error instanceof Error ? error.message : "USB 備份還原失敗；本機店務資料未變更。");
    } finally { setBackupBusy(false); }
  };

  const handleProductExcelExport = async () => {
    if (!data || catalogBusy) return;
    setCatalogBusy(true); setCatalogNotice("");
    try { setCatalogNotice(await exportProductWorkbook(data.products, data.categories, data.groups)); }
    catch (error) { setCatalogNotice(`商品 Excel 匯出失敗：${error instanceof Error ? error.message : "未知錯誤"}`); }
    finally { setCatalogBusy(false); }
  };
  const confirmProductExcelImport = (fileName: string, rowCount: number) => {
    const message = `將從「${fileName}」匯入 ${rowCount} 筆商品。相同分類及商品名稱會更新金額，其他商品保留不刪除；是否繼續？`;
    if (Platform.OS === "web") return Promise.resolve(window.confirm(message));
    return new Promise<boolean>((resolve) => Alert.alert("確認匯入商品 Excel", message, [
      { text: "取消", style: "cancel", onPress: () => { resolve(false); } },
      { text: "匯入並更新", onPress: () => { resolve(true); } },
    ], { cancelable: true, onDismiss: () => { resolve(false); } }));
  };
  const handleProductExcelImport = async () => {
    if (!data || catalogBusy) return;
    setCatalogBusy(true); setCatalogNotice("");
    try {
      const selected = await selectProductWorkbook(data);
      if (!selected || !(await confirmProductExcelImport(selected.fileName, selected.rows.length))) return;
      const imported = mergeProductSpreadsheet(data, selected.rows, uid);
      const categoryName = new Map(selected.menu.categories.map((category) => [category.id, category.name.toLocaleLowerCase()]));
      const importedProductByIdentity = new Map(selected.menu.products.map((product) => [`${categoryName.get(product.categoryId) ?? ""}\u0000${product.name.toLocaleLowerCase()}`, product]));
      const products = imported.state.products.map((product) => {
        const category = imported.state.categories.find((item) => item.id === product.categoryId);
        const shared = category ? importedProductByIdentity.get(`${category.name.toLocaleLowerCase()}\u0000${product.name.toLocaleLowerCase()}`) : undefined;
        return shared ? { ...product, groupIds: shared.groupIds } : product;
      });
      const mergedGroups = [...imported.state.groups.filter((group) => !selected.menu.groups.some((item) => item.name.toLocaleLowerCase() === group.name.toLocaleLowerCase())), ...selected.menu.groups];
      const nextState = { ...imported.state, products, groups: mergedGroups };
      await saveLocalState(nextState);
      commitData(nextState);
      setCatalogNotice(`匯入完成：新增 ${imported.createdCount} 項、更新 ${imported.updatedCount} 項；未列於 Excel 的商品保留不變。`);
    } catch (error) {
      setCatalogNotice(`商品 Excel 匯入失敗，本機商品未套用：${error instanceof Error ? error.message : "未知錯誤"}`);
    } finally { setCatalogBusy(false); }
  };
  const managementKind: ManagementKind | null = panel === "products" || panel === "categories" || panel === "modifiers" || panel === "tables" ? panel : null;
  const managementIds = managementKind === "products" ? data?.products.map(item => item.id) ?? []
    : managementKind === "categories" ? data?.categories.map(item => item.id) ?? []
    : managementKind === "modifiers" ? data?.groups.map(item => item.id) ?? []
    : managementKind === "tables" ? data?.tables ?? [] : [];
  const selectedManagementIds = selectedManagement.kind === managementKind ? selectedManagement.ids.filter(id => managementIds.includes(id)) : [];
  const managementAllSelected = managementIds.length > 0 && managementIds.every(id => selectedManagementIds.includes(id));
  return <View style={s.root}><StatusBar hidden/>{Header()}

    <FeatureAuthorizationModal feature={featureAuthorization} onCancel={cancelFeatureAuthorization} onAuthorized={handleFeatureAuthorized}/>
    {productArrangement&&<View style={s.quickPriceBanner}><View style={{flex:1,minWidth:120}}><Text style={s.quickPriceBannerTitle}>商品排列中</Text><Text style={s.quickPriceBannerText}>{arrangementSelectedId?"已選取商品，請再點目標位置移動；僅限同分類。":"依序點選商品與目標位置調整順序。"}</Text>{!!arrangementNotice&&<Text style={s.quickPriceError}>{arrangementNotice}</Text>}</View><FeedbackPressable accessibilityRole="button" onPress={cancelProductArrangement} disabled={arrangementSaving} style={s.quickPriceCancel}><Text style={s.quickPriceCancelText}>取消</Text></FeedbackPressable><FeedbackPressable accessibilityRole="button" onPress={()=>void saveProductArrangement()} disabled={arrangementSaving||arrangementDraftIds.length===0} style={[s.quickPriceCommit,(arrangementSaving||arrangementDraftIds.length===0)&&{opacity:0.45}]}><Text style={s.quickPriceCommitText}>{arrangementSaving?"保存中…":"保存排列"}</Text></FeedbackPressable></View>}
    {quickPriceAdjustment&&<View style={s.quickPriceBanner}><View style={{flex:1,minWidth:120}}><Text style={s.quickPriceBannerTitle}>快速調價中</Text><Text style={s.quickPriceBannerText}>點選商品輸入新價格；目前暫存 {Object.keys(quickPriceDraft).length} 項</Text>{!!quickPriceNotice&&<Text style={s.quickPriceError}>{quickPriceNotice}</Text>}</View><FeedbackPressable accessibilityRole="button" onPress={cancelQuickPriceAdjustment} disabled={quickPriceSaving} style={s.quickPriceCancel}><Text style={s.quickPriceCancelText}>取消</Text></FeedbackPressable><FeedbackPressable accessibilityRole="button" onPress={()=>void commitQuickPriceAdjustments()} disabled={!Object.keys(quickPriceDraft).length||quickPriceSaving} style={[s.quickPriceCommit,(!Object.keys(quickPriceDraft).length||quickPriceSaving)&&{opacity:0.45}]}><Text style={s.quickPriceCommitText}>{quickPriceSaving?"保存中…":`確認保存 (${Object.keys(quickPriceDraft).length})`}</Text></FeedbackPressable></View>}
    <View style={[s.body,portraitStacked&&{flexDirection:"column"}]}>
      {adminOpen && <ScrollView style={[s.adminSide,largePosMode&&{width:220,maxWidth:220},tabletLayout&&{width:200,maxWidth:200},portraitStacked&&{position:"absolute",left:0,top:0,bottom:0,width:Math.min(230,width*0.72),maxWidth:Math.min(230,width*0.72),zIndex:20,elevation:10,borderRightWidth:1}]} showsVerticalScrollIndicator>
        <Text style={s.adminTitle}>工作台</Text>
        {[["商品區", "catalog"], ["銷售單據", "orders"], ["掃碼點餐", "qr"], ["交接班營收", "handover"], ["電子發票", "einvoice"], ["打印機管理", "printers"], ["帳號管理", "account"] ].map(([label, key]) => {
          const feature = getFeatureAuthorizationForPanel(key);
          const locked = Boolean(feature && featureActivationStatus[feature] !== true);
          return <FeedbackPressable key={key} accessibilityRole="button" accessibilityLabel={locked ? `${label}，尚未授權` : label} onPress={() => show(key as Panel)} style={s.adminItem}>
            <Text style={s.adminLabel}>{label}</Text>
            <Text style={s.adminArrow}>›</Text>
            {locked && <View pointerEvents="none" style={s.adminLockedOverlay}><Text style={s.adminLockedText}>需授權</Text></View>}
          </FeedbackPressable>;
        })}
        {POS_QA_MODE_ENABLED && <FeedbackPressable accessibilityRole="button" accessibilityLabel="開啟開發／QA 工程師自我測試中心" onPress={() => setQaCenterOpen(true)} style={[s.adminItem,{borderColor:"#D9E9DC",backgroundColor:"#F2F8F3"}]}><View style={{flex:1}}><Text style={[s.adminLabel,{color:C.green}]}>工程師自我測試</Text><Text style={{color:C.muted,fontSize:9,marginTop:2}}>僅 QA 版 · 隔離樣本</Text></View><Text style={s.adminArrow}>›</Text></FeedbackPressable>}
        <Text style={s.localOnly}>● 資料僅存本機</Text>
        {POS_QA_MODE_ENABLED && <EngineerQaTestCenter visible={qaCenterOpen} onClose={() => setQaCenterOpen(false)} />}
      </ScrollView>}
      {!portraitStacked && <View style={[s.cartPanel,{width:`${(largePosMode?(adminOpen?24:26):tabletLayout?(adminOpen?25:28):(adminOpen?28:32))+layoutMetrics.landscapeCartWidthAdjustment}%`,minWidth:largePosMode?310:tabletLayout?270:220,padding:Math.round((largePosMode?18:tabletLayout?16:14)*densityScale)}]}><View style={s.cartHead}><View><Text style={s.cartTitle}>目前點餐</Text><Text style={s.sectionCaption}>{cart.reduce((n,l)=>n+l.quantity,0)} 項商品{loadedQrOrderId?" · 掃碼待結帳":""}</Text></View><View style={s.modeSwitch}>{(["內用","外帶","電話"] as DiningMode[]).map(m=><FeedbackPressable key={m} onPress={()=>{setMode(m);if(m!=="內用")setTable("");if(m!=="電話")setPhoneNumber("")}} style={[s.modeBtn,mode===m&&s.modeSelected]}><Text style={[s.modeText,mode===m&&s.modeTextSelected]}>{m}</Text></FeedbackPressable>)}</View></View>
      <View style={s.cartActionRow}>
        <FeedbackPressable accessibilityRole="button" accessibilityLabel="掛起目前訂單" disabled={!cart.length||heldOrderBusy||Boolean(loadedQrOrderId)} onPress={()=>void holdCurrentCart()} style={[s.cartActionButton,s.cartHoldButton,(!cart.length||heldOrderBusy||loadedQrOrderId)&&s.cartActionDisabled]}><Text style={[s.cartActionText,s.cartHoldText]}>{heldOrderBusy?"處理中…":"掛單"}</Text></FeedbackPressable>
        <FeedbackPressable accessibilityRole="button" accessibilityLabel={`查看掛單，${data.heldOrders?.length??0} 筆`} disabled={!(data.heldOrders?.length)} onPress={()=>show("held-orders")} style={[s.cartActionButton,s.cartHeldButton,!(data.heldOrders?.length)&&s.cartActionDisabled]}><Text style={s.cartActionText}>取單 {data.heldOrders?.length??0}</Text></FeedbackPressable>
        <FeedbackPressable accessibilityRole="button" accessibilityLabel="全部刪除購物車品項" disabled={Boolean(loadedQrOrderId)} onPress={clearCurrentCart} style={[s.cartActionButton,s.cartClearButton,Boolean(loadedQrOrderId)&&s.cartActionDisabled]}><Text style={[s.cartActionText,s.cartClearText]}>全部刪除</Text></FeedbackPressable>
      </View>
      {mode==="內用"&&<View style={s.tableBar}><Text style={s.tableLabel}>桌號</Text><ScrollView horizontal showsHorizontalScrollIndicator={false}>{data.tables.map(t=><FeedbackPressable key={t} onPress={()=>setTable(table===t?"":t)} style={[s.tableChip,table===t&&s.tableSelected]}><Text style={[s.tableText,table===t&&s.tableTextSelected]}>{t}</Text></FeedbackPressable>)}<FeedbackPressable onPress={()=>setTable("")} style={[s.tableChip,!table&&s.tableSelected]}><Text style={[s.tableText,!table&&s.tableTextSelected]}>不指定</Text></FeedbackPressable></ScrollView></View>}
      <ScrollView style={s.cartList} contentContainerStyle={{flexGrow:1}} keyboardShouldPersistTaps="handled">{cart.length?cart.map(line=><View key={line.id}>{CartRow({line})}</View>):<View style={s.empty}><Text style={s.emptyTitle}>購物車是空的</Text><Text style={s.sectionCaption}>從右側選擇商品開始點餐</Text></View>}</ScrollView>
      {mode==="電話"&&<View style={s.phoneRow}><Text style={s.sectionCaption}>訂購電話</Text><AppNumericInput value={phoneNumber} onChangeText={setPhoneNumber} placeholder="必填，請輸入電話" keyboardType="phone-pad" style={s.pickupInput}/></View>}<FeedbackPressable accessibilityRole="button" accessibilityLabel={`修改牌號起始號，目前 ${serialText}`} accessibilityHint="輸入的號碼會立即成為本單牌號，結帳後下一單自動加一。" disabled={Boolean(loadedQrOrderId)} onPress={openPickupNumberSettings} style={[s.pickupRow, loadedQrOrderId && { opacity: 0.55 }]}><Text style={s.sectionCaption}>牌號 · {mode}　點擊修改</Text><Text style={s.pickupValue}>{serialText}　›</Text></FeedbackPressable>
<View style={s.totalArea}><Text style={s.sectionCaption}>應收金額</Text><Text style={s.total}>{fmt(total)}</Text></View><FeedbackPressable onPress={startCheckout} disabled={productArrangement||quickPriceAdjustment||!cart.length||(mode==="電話"&&!phoneNumber.trim())} style={[s.checkoutButton,{height:Math.max(44,Math.round(54*densityScale))},(!cart.length||(mode==="電話"&&!phoneNumber.trim()))&&{opacity:.5}]}><Text style={{color:"white",fontSize:18,fontWeight:"800"}}>{quickPriceAdjustment?"快速調價中":mode==="電話"&&!phoneNumber.trim()?"請輸入電話":"▣　前往收銀"}</Text></FeedbackPressable>
      </View>}
      <View style={[s.productsPanel,largePosMode&&{paddingHorizontal:20,paddingTop:18},tabletLayout&&{paddingHorizontal:14,paddingTop:12},portraitStacked&&{paddingHorizontal:Math.max(6,Math.round(10*densityScale)),paddingTop:Math.round(8*densityScale)}]}>{portraitStacked&&<View style={s.portraitOrderControls}><View style={s.portraitModeSwitch}>{(["內用","外帶","電話"] as DiningMode[]).map(m=><FeedbackPressable key={m} onPress={()=>{setMode(m);if(m!=="內用")setTable("");if(m!=="電話")setPhoneNumber("")}} style={[s.portraitModeButton,mode===m&&s.modeSelected]}><Text style={[s.modeText,mode===m&&s.modeTextSelected]}>{m}</Text></FeedbackPressable>)}</View>{mode==="內用"&&<View style={s.portraitTableBar}><Text style={s.tableLabel}>桌號</Text><ScrollView horizontal showsHorizontalScrollIndicator={false}>{data.tables.map(t=><FeedbackPressable key={t} onPress={()=>setTable(table===t?"":t)} style={[s.tableChip,table===t&&s.tableSelected]}><Text style={[s.tableText,table===t&&s.tableTextSelected]}>{t}</Text></FeedbackPressable>)}<FeedbackPressable onPress={()=>setTable("")} style={[s.tableChip,!table&&s.tableSelected]}><Text style={[s.tableText,!table&&s.tableTextSelected]}>不指定</Text></FeedbackPressable></ScrollView></View>}{mode==="電話"&&<View style={s.portraitPhoneRow}><Text style={s.sectionCaption}>訂購電話</Text><AppNumericInput value={phoneNumber} onChangeText={setPhoneNumber} placeholder="必填，請輸入電話" keyboardType="phone-pad" style={s.pickupInput}/></View>}</View>}{CategoryBar()}{HeaderProducts()}<View style={s.gridWrap} onLayout={(event) => { const measured = Math.floor(event.nativeEvent.layout.width); setProductGridWidth((previous) => previous === measured ? previous : measured); }}><FlatList data={visibleProducts} key={`${compact?"compact":"wide"}-${productColumns}`} numColumns={productColumns} columnWrapperStyle={{gap:productCardGap}} keyExtractor={i=>i.id} showsVerticalScrollIndicator contentContainerStyle={s.grid} renderItem={({item})=>{const hasProductImage=displayPreferences.showImages&&Boolean(item.imageUri?.trim());return <View style={[s.productCard,hasProductImage&&s.productCardWithPhoto,{width:cardWidth,height:cardHeight},productArrangement&&arrangementSelectedId===item.id&&{borderWidth:3,borderColor:C.orange,backgroundColor:C.pale}]}>{hasProductImage&&<FeedbackPressable style={[s.productPhoto,s.productPhotoSide,{width:productImageSize,height:productImageSize,alignSelf:"center"}]} android_ripple={{color:"#F3C6AF"}} onPress={()=>productArrangement?selectArrangementProduct(item.id):quickPriceAdjustment?openQuickPriceEditor(item):openProduct(item)}><Image source={{uri:item.imageUri!}} style={s.productImage}/></FeedbackPressable>}<FeedbackPressable android_ripple={{color:"#F3C6AF"}} style={[s.productInfo,hasProductImage&&s.productInfoWithPhoto,productArrangement&&arrangementSelectedId===item.id&&{backgroundColor:C.pale,borderWidth:2,borderColor:C.orange},{paddingHorizontal:Math.max(3,Math.round(9*densityScale)),paddingVertical:Math.max(1,Math.round(6*densityScale))},!hasProductImage&&s.productInfoNoImage,height<520&&s.productInfoTight]} onPress={()=>productArrangement?selectArrangementProduct(item.id):quickPriceAdjustment?openQuickPriceEditor(item):quickAdd(item)} onLongPress={()=>!productArrangement&&!quickPriceAdjustment&&openProduct(item)}><Text numberOfLines={Math.max(productNameLines, Math.min(10, item.name.length))} adjustsFontSizeToFit minimumFontScale={0.4} style={[s.productName,height<520&&s.productNameTight,{fontSize:productNameFontSize,lineHeight:Math.round(productNameFontSize*1.12),width:"100%",minWidth:0,flexShrink:1},!hasProductImage&&{textAlign:"center"}]}>{item.name}</Text><View style={s.productFoot}><Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={[s.productPrice,height<520&&s.productPriceTight,{fontSize:productPriceFontSize,lineHeight:productPriceFontSize+1}]}>{item.isVariablePrice?"時價":fmt(quickPriceDraft[item.id] ?? item.price)}</Text><Text style={[s.quickAdd,height<520&&s.quickAddTight,{fontSize:quickAddFontSize,lineHeight:quickAddFontSize+2}]}>＋</Text></View></FeedbackPressable>{portraitStacked&&(cartQuantityByProduct.get(item.id)??0)>0&&<View pointerEvents="none" style={s.productQtyBadge}><Text style={s.productQtyBadgeText}>×{cartQuantityByProduct.get(item.id)}</Text></View>}</View>}}/></View>{portraitStacked&&<View style={s.portraitCartActions}>
        <FeedbackPressable accessibilityRole="button" accessibilityLabel="掛起目前訂單" disabled={!cart.length||heldOrderBusy||Boolean(loadedQrOrderId)} onPress={()=>void holdCurrentCart()} style={[s.cartActionButton,s.cartHoldButton,(!cart.length||heldOrderBusy||loadedQrOrderId)&&s.cartActionDisabled]}><Text style={[s.cartActionText,s.cartHoldText]}>{heldOrderBusy?"處理中…":"掛單"}</Text></FeedbackPressable>
        <FeedbackPressable accessibilityRole="button" accessibilityLabel={`查看掛單，${data.heldOrders?.length??0} 筆`} disabled={!(data.heldOrders?.length)} onPress={()=>show("held-orders")} style={[s.cartActionButton,s.cartHeldButton,!(data.heldOrders?.length)&&s.cartActionDisabled]}><Text style={s.cartActionText}>取單 {data.heldOrders?.length??0}</Text></FeedbackPressable>
        <FeedbackPressable accessibilityRole="button" accessibilityLabel="全部刪除購物車品項" disabled={Boolean(loadedQrOrderId)} onPress={clearCurrentCart} style={[s.cartActionButton,s.cartClearButton,Boolean(loadedQrOrderId)&&s.cartActionDisabled]}><Text style={[s.cartActionText,s.cartClearText]}>全刪</Text></FeedbackPressable>
      </View>}{portraitStacked&&<View style={s.portraitCheckoutBar}><View style={{flex:1}}><Text style={s.portraitCheckoutCount}>商品 {cart.reduce((n,line)=>n+line.quantity,0)} 件</Text><Text style={s.portraitCheckoutTotal}>應收 {fmt(total)}</Text></View><FeedbackPressable accessibilityRole="button" onPress={startCheckout} disabled={productArrangement||quickPriceAdjustment||!cart.length||(mode==="電話"&&!phoneNumber.trim())} style={[s.portraitCheckoutButton,(!cart.length||(mode==="電話"&&!phoneNumber.trim()))&&{opacity:0.5}]}><Text style={s.portraitCheckoutButtonText}>{mode==="電話"&&!phoneNumber.trim()?"請輸入電話":"前往收銀　›"}</Text></FeedbackPressable></View>}</View></View>
    <Modal visible={!!panel&&panel!=="handover"} animationType="fade" transparent onRequestClose={()=>show(null)}><View style={[s.scrim,panel==="checkout"&&largePosMode&&!checkoutPhoneLayout&&{padding:0,backgroundColor:"#FFFDF9",alignItems:"stretch",justifyContent:"center"},panel==="checkout"&&checkoutPhoneLayout&&s.scrimFullScreen,panel==="checkout"&&shortCheckout&&!checkoutPhoneLayout&&{padding:4}]}><KeyboardAvoidingView behavior={Platform.OS==="ios"?"padding":undefined} style={[s.modalFrame,panel==="qr"&&{width:"94%",height:"92%",maxHeight:"94%"},panel==="modifier"&&largePosMode&&{width:"78%",height:"84%",maxWidth:1500,maxHeight:"90%"},panel==="checkout"&&(checkoutPhoneLayout?s.checkoutFramePhone:s.checkoutFrameTablet),panel==="checkout"&&largePosMode&&!checkoutPhoneLayout&&{width:"100%",height:"100%",maxWidth:"100%",maxHeight:"100%",margin:0,borderRadius:0},panel==="checkout"&&tabletLayout&&!checkoutPhoneLayout&&{width:"96%",maxWidth:930},panel==="checkout"&&shortCheckout&&!checkoutPhoneLayout&&{height:"100%",maxHeight:"100%"}]}><View style={[s.modalCard,(panel==="checkout"||panel==="modifier"||panel==="orders"||panel==="qr-orders"||panel==="einvoice"||panel==="printers"||panel==="audit"||panel==="held-orders"||panel==="order-notes"||panel==="order-note-checkout")&&s.wideModal,panel==="qr"&&{flex:1,height:"100%",maxHeight:"100%"},panel==="checkout"&&(checkoutPhoneLayout?s.checkoutCardPhone:{flex:1}),panel==="checkout"&&largePosMode&&!checkoutPhoneLayout&&{width:"100%",maxWidth:"100%",height:"100%",maxHeight:"100%",flex:1,borderRadius:0},panel==="modifier"&&largePosMode&&{width:"100%",maxWidth:1500,height:"100%",flex:1}] }>
      {panel==="modifier"&&productTarget&&<><ModalHeader title="商品客製" subtitle={productTarget.name} largeScreen={largePosMode} onClose={()=>show(null)}/><View style={[{marginHorizontal:18,marginTop:10,padding:12,borderRadius:11,backgroundColor:"#FFF4EC",borderWidth:1,borderColor:"#F3D8C8",gap:9},largePosMode&&{marginHorizontal:26,marginTop:14,padding:18,gap:12}]}>{productTarget.isVariablePrice&&<View><Text style={s.fieldLabel}>輸入今日時價（NT$）</Text><AppNumericInput accessibilityLabel="輸入今日時價（NT$）" value={draftUnitPrice} onChangeText={value=>{setDraftUnitPrice(value);setDraftPriceError("");}} keyboardType="decimal-pad" autoFocus selectTextOnFocus placeholder="必填，金額需大於 0" style={[s.input,{fontSize:18,fontWeight:"900"}]}/>{!!draftPriceError&&<Text style={{fontSize:12,color:"#A12E25",fontWeight:"800",marginTop:5}}>{draftPriceError}</Text>}</View>}<View style={{flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:10}}><View style={{flex:1}}><Text numberOfLines={2} style={[{fontSize:13,fontWeight:"900",color:C.ink},largePosMode&&{fontSize:17,flexShrink:1}]} adjustsFontSizeToFit minimumFontScale={0.72}>🎁 贈送此商品（只折抵商品本體，加料照算）</Text><Text style={s.sectionCaption}>贈送後商品本體為 NT$ 0，選取的加料仍照常收費。</Text></View><Switch accessibilityRole="switch" accessibilityLabel="贈送此商品" value={draftGifted} onValueChange={setDraftGifted} trackColor={{false:"#D1CCC5",true:C.orange}} thumbColor="#FFFFFF"/></View></View><ScrollView style={[s.modalScroll,largePosMode&&{flex:1,maxHeight:undefined,minHeight:0,paddingHorizontal:26}]}>{productModifierGroups(productTarget).map(g=>{const optionColumns=getModifierOptionColumns(g.options.map(o=>o.name));const optionWidth=optionColumns===5?"18%":optionColumns===3?"31.5%":"48.5%";const maxSelect=normalizeModifierMaxSelect(g.maxSelect);return <View key={g.id} style={[s.groupBlock,largePosMode&&{paddingVertical:14}]}><View style={s.groupHeader}><Text numberOfLines={1} style={[s.groupName,largePosMode&&{fontSize:18,flexShrink:1}]}>{g.name}</Text><Text numberOfLines={1} style={[s.groupRule,largePosMode&&{fontSize:13,flexShrink:1,textAlign:"right"}]} adjustsFontSizeToFit minimumFontScale={0.72}>{[g.multi?"多選":"單選",g.required?"必選":"非必選",maxSelect?`限選 ${maxSelect} 份`:undefined].filter(Boolean).join("・")}</Text></View><View style={s.optionGrid}>{g.options.map(o=>{const selected=draftChoices.some(c=>c.groupId===g.id&&c.optionId===o.id);const chosen=draftChoices.find(c=>c.groupId===g.id&&c.optionId===o.id);const locked=isModifierOptionLocked(g,draftChoices,o.id);const quantityLocked=isModifierQuantityIncreaseLocked(g,draftChoices);return <View key={o.id} style={[s.optionCard,{width:optionWidth,minHeight:largePosMode?68:optionColumns===5?46:54},largePosMode&&{paddingHorizontal:8,paddingVertical:6},selected&&s.optionSelected,locked&&s.optionLimitReached]}><FeedbackPressable accessibilityRole="button" accessibilityState={{selected,disabled:locked}} accessibilityHint={locked&&maxSelect?`「${g.name}」最多只能選擇 ${maxSelect} 份`:undefined} onPress={()=>toggleChoice(g,o.id)} style={[s.optionSelect,largePosMode&&{minHeight:54}]}><View style={[s.optionCheckRow,largePosMode&&{height:20}]}><View style={[s.checkMark,largePosMode&&{width:18,height:18,borderRadius:9},selected&&s.checkSelected]}><Text style={{fontSize:10,color:"white"}}>{selected?"✓":""}</Text></View></View><Text numberOfLines={optionColumns===5?1:3} adjustsFontSizeToFit minimumFontScale={0.65} style={[s.optionName,largePosMode&&{fontSize:14,lineHeight:18},selected&&s.optionNameSelected]}>{o.name}</Text><Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72} style={[s.optionPrice,largePosMode&&{fontSize:12},selected&&s.optionNameSelected]}>{o.price?`+${fmt(o.price)}`:"原價"}</Text></FeedbackPressable>{selected&&g.multi&&<View style={s.optionQty}><FeedbackPressable onPress={()=>bumpChoice(g.id,o.id,-1)} style={s.smallQty}><Text>−</Text></FeedbackPressable><Text style={{fontWeight:"700"}}>{chosen?.quantity??1} 份</Text><FeedbackPressable onPress={()=>bumpChoice(g.id,o.id,1)} style={[s.smallQty,quantityLocked&&{opacity:0.45}]} accessibilityState={{disabled:quantityLocked}}><Text>＋</Text></FeedbackPressable></View>}</View>})}</View></View>})}</ScrollView><View style={[s.modalBottom,largePosMode&&{padding:20,gap:14}]}><View><Text style={s.sectionCaption}>本項單價（含客製）</Text><Text style={s.priceLarge}>{fmt(calculateModifierUnitPrice(productTarget.isVariablePrice?(Number(draftUnitPrice)||0):(cart.find(l=>l.id===editingLineId)?.baseUnitPrice??cart.find(l=>l.id===editingLineId)?.unitPrice??productTarget.price),draftChoices,draftGifted))}</Text></View>{missingRequired&&<Text accessibilityLiveRegion="polite" style={s.sectionCaption}>請先選擇「{missingRequiredGroup?.name}」必選項</Text>}<FeedbackPressable onPress={confirmModifiers} style={s.primaryBtn}><Text style={s.primaryText}>{editingLineId?"確認修改":"加入購物車"}</Text></FeedbackPressable></View></>}
      {panel==="checkout"&&<><View style={[s.payHeader,largePosMode&&!checkoutPhoneLayout&&{height:72,paddingHorizontal:22,gap:16},checkoutPhoneLayout&&s.payHeaderPhone]}><FeedbackPressable onPress={()=>show(null)} style={[s.backBtn,checkoutPhoneLayout&&s.backBtnPhone]}><Text style={{fontSize:22}}>‹</Text></FeedbackPressable><View style={{flex:1}}><Text style={s.modalTitle}>收款</Text><Text style={s.sectionCaption}>{mode==="電話"?`電話訂單 · ${phoneNumber}`:`現場收銀 · ${mode}`}</Text></View><FeedbackPressable accessibilityRole="button" accessibilityLabel={`修改牌號起始號，目前 ${serialText}`} disabled={Boolean(loadedQrOrderId)} onPress={openPickupNumberSettings} style={[s.pickupPillButton,checkoutPhoneLayout&&{paddingHorizontal:6,paddingVertical:7},loadedQrOrderId&&{opacity:0.55}]}><Text numberOfLines={1} style={{color:C.ink,fontWeight:"800",fontSize:checkoutPhoneLayout?10:16}}>牌號　{checkoutPhoneLayout?serialText:`${mode} ${serialText}`}　✎</Text></FeedbackPressable><View style={[s.receiptAutoControl,checkoutPhoneLayout&&{paddingHorizontal:4,gap:2,minHeight:36}]}><Text style={[s.receiptAutoLabel,checkoutPhoneLayout&&{fontSize:10}]}>{checkoutPhoneLayout?"收據":"自動列印"}</Text><Switch accessibilityRole="switch" accessibilityLabel="自動列印收據" accessibilityHint="此設定會持續保存；收據成功派送後自動開錢箱。" value={data.autoPrintReceipt !== false} disabled={receiptPreferenceBusy} onValueChange={(enabled)=>void updateReceiptAutoPrint(enabled)} trackColor={{false:C.line,true:"#F7B69E"}} thumbColor={data.autoPrintReceipt !== false?C.orange:"#F4F3F1"} style={checkoutPhoneLayout?{transform:[{scale:0.75}]}:undefined}/></View><FeedbackPressable onPress={()=>show("orders")} style={[s.ordersPill,checkoutPhoneLayout&&{paddingHorizontal:6,paddingVertical:7}]}><Text style={s.ordersPillText}>▤　訂單</Text></FeedbackPressable></View><View style={[s.paymentBody,checkoutPhoneLayout&&s.paymentBodyPhone]}><View style={[s.payLeft,largePosMode&&!checkoutPhoneLayout&&{width:"29%",padding:20},checkoutPhoneLayout&&s.payLeftPhone]}><View style={s.payCartHead}><Text style={s.cartTitle}>購物車明細</Text><Text style={s.sectionCaption}>{mode}{table?` · ${table} 桌`:""}{mode==="電話"?` · ${phoneNumber}`:""}</Text></View><ScrollView style={{flex:1}}>{cart.map(l=><View key={l.id} style={[s.payLine,largePosMode&&!checkoutPhoneLayout&&s.payLineLarge]}><View style={{flex:1}}><Text style={[s.cartName,largePosMode&&!checkoutPhoneLayout&&s.payCartNameLarge]}>{l.name} × {l.quantity}</Text><Text style={[s.cartMods,largePosMode&&!checkoutPhoneLayout&&s.payCartModsLarge]}>{l.choices.map(c=>`${c.optionName}${c.quantity>1?` ×${c.quantity}`:""}`).join("、")}</Text></View><Text style={[s.cartPrice,largePosMode&&!checkoutPhoneLayout&&s.payCartPriceLarge]}>{fmt(lineTotal(l))}</Text></View>)}</ScrollView><TextInput value={note} onChangeText={setNote} placeholder="整單備註（可留空）" placeholderTextColor={C.muted} style={s.noteInput}/><View style={s.payTotalLeft}><Text style={s.cartTitle}>折後應收</Text><Text style={s.priceLarge}>{fmt(payableTotal)}</Text></View></View><PayRightContent style={[s.payRight,largePosMode&&!checkoutPhoneLayout&&{padding:24,gap:14,justifyContent:"space-between"},checkoutPhoneLayout&&s.payRightPhone,shortCheckout&&!checkoutPhoneLayout&&s.payRightShort]} {...(shortCheckout&&!checkoutPhoneLayout?{contentContainerStyle:{flexGrow:1}}:{})}>
  <View style={[s.summaryRow,largePosMode&&!checkoutPhoneLayout&&{gap:10,borderBottomWidth:0,paddingBottom:0},shortCheckout&&!checkoutPhoneLayout&&s.summaryRowShort]}>
    <Summary label="折後應收" value={payableTotal} color={C.ink} emphasized fontScale={cashierFontScale} large={largePosMode&&!checkoutPhoneLayout} />
    <Summary label={`實收：${payments.map(p=>p.method).join("＋")||payMethod}`} value={paid} color={C.orange} emphasized fontScale={cashierFontScale} large={largePosMode&&!checkoutPhoneLayout} />
    <Summary label="找零" value={change} color={C.muted} fontScale={cashierFontScale} large={largePosMode&&!checkoutPhoneLayout} />
  </View>
  <View style={[s.discountInvoiceRow,largePosMode&&!checkoutPhoneLayout&&{minHeight:70,gap:12,alignItems:"stretch"}]}>
    <FeedbackPressable accessibilityRole="button" accessibilityLabel="開啟整單折扣與折讓設定" onPress={() => setCheckoutDiscountExpanded(true)} style={[s.discountToggle,largePosMode&&!checkoutPhoneLayout&&{flexGrow:0,flexShrink:0,flexBasis:"32%",width:"32%",minHeight:62,paddingHorizontal:16}]}>
      <Text numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.7} style={s.discountToggleText}>{checkoutDiscountLabel ? `整單折扣 / 折讓
${checkoutDiscountLabel}` : "整單折扣 / 折讓"}</Text>
    </FeedbackPressable>
    {invoiceAuthorized && <EInvoiceCheckoutControls value={invoiceDraft} onChange={setInvoiceDraft} donationOptions={data?.einvoiceSettings?.donationCodes ?? []} provider={invoiceProvider} portraitMode={portraitStacked} />}
  </View>
  <Modal visible={checkoutDiscountExpanded} transparent animationType="fade" onRequestClose={() => setCheckoutDiscountExpanded(false)}>
    <View style={s.discountModalBackdrop}><View style={s.discountModalCard}>
      <View style={s.discountModalHeader}><Text style={s.discountModalTitle}>整單折扣 / 折讓</Text><FeedbackPressable accessibilityRole="button" onPress={() => setCheckoutDiscountExpanded(false)} style={s.closeBtn}><Text style={{fontSize:20}}>×</Text></FeedbackPressable></View>
      <View style={s.discountModalChoices}>
        {([{label:"9折",rate:0.1},{label:"85折",rate:0.15},{label:"8折",rate:0.2}] as const).map((item) => <FeedbackPressable key={item.label} accessibilityRole="button" accessibilityState={{ selected: checkoutDiscountLabel===item.label }} onPress={() => { const amount=calculateDiscountAmount(total,{kind:"percent",rate:item.rate}); setCheckoutDiscountAmount(amount); setCheckoutDiscountLabel(item.label); setManualDiscountText(""); }} style={[s.discountModalChoice,checkoutDiscountLabel===item.label&&s.discountChoiceActive]}><Text numberOfLines={1} adjustsFontSizeToFit style={[s.discountChoiceText,checkoutDiscountLabel===item.label&&s.discountChoiceTextActive]}>{item.label}</Text></FeedbackPressable>)}
      </View>
      <AppNumericInput accessibilityLabel="折讓金額" value={manualDiscountText} onChangeText={(value) => { const clean=value.replace(/[^0-9]/g,""); setManualDiscountText(clean); setCheckoutDiscountAmount(calculateDiscountAmount(total,{kind:"amount",amount:Number(clean)||0})); setCheckoutDiscountLabel(clean?"手動折讓":""); }} placeholder="折讓金額" keyboardType="number-pad" style={s.discountModalInput} />
      <View style={s.discountModalActions}><FeedbackPressable accessibilityRole="button" onPress={() => {setCheckoutDiscountAmount(0);setCheckoutDiscountLabel("");setManualDiscountText("");setCheckoutDiscountExpanded(false);}} style={[s.secondaryBtn,{flex:1,marginVertical:0}]}><Text style={s.secondaryText}>清除折扣</Text></FeedbackPressable><FeedbackPressable accessibilityRole="button" onPress={() => setCheckoutDiscountExpanded(false)} style={[s.primaryBtn,{flex:1}]}><Text style={s.primaryText}>套用折扣</Text></FeedbackPressable></View>
    </View></View>
  </Modal>
  <View style={[s.keyAndConfirm,largePosMode&&!checkoutPhoneLayout&&{gap:18},checkoutPhoneLayout&&s.keyAndConfirmPhone,shortCheckout&&!checkoutPhoneLayout&&s.keyAndConfirmShort]}>
    <View style={[s.keypadArea,checkoutPhoneLayout&&s.keypadAreaPhone,shortCheckout&&!checkoutPhoneLayout&&s.keypadAreaShort,checkoutPhoneLayout&&s.cashKeypadAreaPhone,!checkoutPhoneLayout&&height<500&&s.cashKeypadAreaShortLarge,!checkoutPhoneLayout&&height>=500&&s.cashKeypadAreaLarge,largePosMode&&!checkoutPhoneLayout&&{flex:1.35,gap:10},largePosMode&&!checkoutPhoneLayout&&height>=500&&s.cashKeypadAreaLargeAligned]}>
      <View style={[s.cashShortcutRow,largePosMode&&!checkoutPhoneLayout&&{height:48,gap:10},shortCheckout&&!checkoutPhoneLayout&&s.cashShortcutRowShort]}>
        {[1000,500,100].map((amount) => <FeedbackPressable key={amount} accessibilityRole="button" accessibilityLabel={`累加收取 ${amount} 元`} onPress={()=>addCashShortcut(amount)} style={[s.cashShortcut,amount===1000&&s.cashShortcutEmphasis]}>
          <Text numberOfLines={1} adjustsFontSizeToFit style={[s.cashShortcutText,amount===1000&&s.cashShortcutTextEmphasis]}>收取 ${amount.toLocaleString("zh-TW")}</Text>
        </FeedbackPressable>)}
      </View>
      <View style={[s.keypad,shortCheckout&&!checkoutPhoneLayout&&s.keypadShort,checkoutPhoneLayout&&s.cashKeypadPhone,!checkoutPhoneLayout&&height<500&&s.cashKeypadShortLarge,!checkoutPhoneLayout&&height>=500&&s.cashKeypadLarge,largePosMode&&!checkoutPhoneLayout&&{height:276,gap:4},largePosMode&&!checkoutPhoneLayout&&height>=500&&s.cashKeypadLargeExpanded]}>
        {[["1","2","3"],["4","5","6"],["7","8","9"],["清除","0","⌫"]].map((row,rowIndex)=><View key={`cash-key-row-${rowIndex}`} style={[s.keyRow,shortCheckout&&!checkoutPhoneLayout&&s.keyRowShort,checkoutPhoneLayout&&s.cashKeyRowPhone,!checkoutPhoneLayout&&height<500&&s.cashKeyRowShortLarge,!checkoutPhoneLayout&&height>=500&&s.cashKeyRowLarge,largePosMode&&!checkoutPhoneLayout&&height>=500&&s.cashKeyRowLargeExpanded]}>
          {row.map(value=><FeedbackPressable key={value} accessibilityRole="button" accessibilityLabel={value==="⌫"?"退格":value} onPress={()=>keypad(value)} style={[s.key,shortCheckout&&!checkoutPhoneLayout&&s.keyShort,value==="清除"&&s.keyUtility,checkoutPhoneLayout&&s.cashKeyPhone,!checkoutPhoneLayout&&height<500&&s.cashKeyShortLarge,!checkoutPhoneLayout&&height>=500&&s.cashKeyLarge,largePosMode&&!checkoutPhoneLayout&&height>=500&&s.cashKeyLargeExpanded]}>
            <Text style={[s.keyText,{fontSize:Math.round(24*cashierFontScale)},value==="清除"&&s.keyUtilityText]}>{value}</Text>
          </FeedbackPressable>)}
        </View>)}
      </View>
    </View>
    <View style={[s.confirmColumn,checkoutPhoneLayout&&s.confirmColumnPhone,shortCheckout&&!checkoutPhoneLayout&&s.confirmColumnShort,!checkoutPhoneLayout&&s.confirmColumnNarrow,largePosMode&&!checkoutPhoneLayout&&{flex:1,minWidth:320,justifyContent:"space-between",gap:14}]}>
      <PaymentMethodGrid payMethod={payMethod} setPayMethod={setPayMethod} fontScale={cashierFontScale} large={largePosMode&&!checkoutPhoneLayout} />
      <FeedbackPressable accessibilityRole="button" accessibilityLabel={`${payMethod==="現金"?"現金實收":"本次收款金額"} ${fmt(cashReceived)}；${change>0?`找零 ${fmt(change)}`:`尚差 ${fmt(Math.max(0,payableTotal-paid))}`}；${invoiceError?"請先修正發票資料":paid<payableTotal?"收款不足":"確定結帳"}`} accessibilityState={{disabled:paid<payableTotal||busy||Boolean(invoiceError)}} android_ripple={{color:"rgba(255,255,255,0.24)"}} onPress={completePayment} disabled={paid<payableTotal||busy||Boolean(invoiceError)} style={({pressed})=>[s.amountInfo,s.checkoutAmountAction,largePosMode&&!checkoutPhoneLayout&&{minHeight:116,padding:14,flexShrink:0},checkoutPhoneLayout&&{minHeight:82},shortCheckout&&!checkoutPhoneLayout&&{minHeight:82},!checkoutPhoneLayout&&s.amountInfoNarrow,(paid<payableTotal||busy||invoiceError)&&s.checkoutAmountDisabled,pressed&&paid>=payableTotal&&!busy&&!invoiceError&&s.checkoutAmountPressed]}>
        <View style={s.checkoutAmountDetails}>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={[s.sectionCaption,{fontSize:Math.round((largePosMode&&!checkoutPhoneLayout?17:15)*cashierFontScale),fontWeight:"900",color:"white"}]}>{payMethod==="現金"?"現金實收":"本次收款金額"}</Text>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={[s.amountInput,{fontSize:Math.round((largePosMode&&!checkoutPhoneLayout?32:28)*cashierFontScale),lineHeight:Math.round((largePosMode&&!checkoutPhoneLayout?40:34)*cashierFontScale),marginTop:2,flexShrink:1,color:"white"}]}>{fmt(cashReceived)}</Text>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={[s.changeInfo,{fontSize:Math.round((largePosMode&&!checkoutPhoneLayout?18:14)*cashierFontScale),color:"#FFF5F0",marginTop:2}]}>{change>0?`找零 ${fmt(change)}`:`尚差 ${fmt(Math.max(0,payableTotal-paid))}`}</Text>
        </View>
        {invoiceAuthorized&&invoiceProvider!=="none"&&invoiceRemainingCount!==undefined&&<View style={{flex:1,minWidth:0,alignItems:"center",justifyContent:"center",paddingHorizontal:3}}><Text numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.72} style={{fontSize:Math.round(12*cashierFontScale),lineHeight:Math.round(16*cashierFontScale),fontWeight:"900",textAlign:"center",color:invoiceRemainingCount<=50?"#FFE27A":"#FFF8F1"}}>{invoiceRemainingCount<=50?`⚠ 發票僅剩 ${invoiceRemainingCount} 張`:`發票剩餘：${invoiceRemainingCount} 張`}</Text></View>}
        <View style={s.checkoutAmountConfirm}><Text style={s.checkoutAmountConfirmTitle}>{busy?"處理中…":invoiceError?"修正發票":paid<payableTotal?"未收足":"確定"}</Text><Text style={s.checkoutAmountConfirmSub}>結帳　›</Text></View>
      </FeedbackPressable>
    </View>
  </View>
</PayRightContent></View></>}
      {["display","catalog","product-settings","products","categories","modifiers","tables","orders","qr-orders","account","staff","qr","einvoice","printers","held-orders","order-notes","order-note-checkout"].includes(panel??"")&&<>{managementKind&&<FeedbackPressable accessibilityRole="button" onPress={()=>show("catalog")} style={s.catalogBack}><Text style={s.catalogBackText}>‹　商品區</Text></FeedbackPressable>}<ModalHeader title={({display:"畫面大小",catalog:"商品區",products:"商品管理",categories:"分類管理",modifiers:"客製化管理",tables:"桌號管理",orders:"銷售單據","qr-orders":"掃碼訂單",account:"帳號管理",staff:"員工打卡",qr:"掃碼點餐",einvoice:"電子發票設定",printers:"打印機管理","product-settings":"商品設置",audit:"稽核紀錄","held-orders":"掛單管理","order-notes":"備註管理","order-note-checkout":"整單備註選擇"} as any)[panel!]} subtitle={panel==="catalog"?"商品與點餐相關設定":panel==="product-settings"?"客製、廚房機與商品排列":panel==="display"?"套用較精簡、標準或較寬鬆尺寸到整個收銀畫面":panel==="orders"?"依日期與狀態查詢本機歷史單據":panel==="audit"?"僅管理角色可查閱的本機操作紀錄":panel==="qr-orders"?`${openQrOrders.length} 筆 QR 未收款訂單`:panel==="account"?"本機商家資料、備份與還原":panel==="printers"?"設備設定、列舉與測試資料只使用本機":panel==="einvoice"?"服務商與商家開票資料只保存於本機":panel==="staff"?"員工名冊、打卡時間與工時皆存於本機":panel==="held-orders"?"暫存中的內用、外帶與電話訂單；可補印、並單、分單或取回結帳":panel==="order-notes"?"管理整單常用備註與結帳前開關":panel==="order-note-checkout"?"選擇常用備註或輸入臨時文字；確認後進入收銀":panel==="qr"?"同 Wi‑Fi 掃碼點餐與橘點小助手設定":"管理資料儲存在此裝置"} onClose={()=>show(null)}/>{!!managementNotice&&managementKind&&<Text accessibilityLiveRegion="polite" style={{color:C.green,fontWeight:"800",paddingHorizontal:14,paddingVertical:8}}>{managementNotice}</Text>}<ScrollView style={[s.modalScroll,panel==="qr"&&{flex:1,maxHeight:undefined,minHeight:0}]} contentContainerStyle={panel==="qr"?{paddingBottom:24}:undefined}>{panel==="order-notes"&&<OrderNoteManagement groups={data.orderNoteGroups??[]} enabled={data.checkoutOrderNotesEnabled!==false} createId={uid} onChange={async(orderNoteGroups)=>{const current=dataRef.current;if(!current)throw new Error("本機資料庫尚未就緒。");const updated={...current,orderNoteGroups};await saveLocalState(updated);commitData(updated);}} onEnabledChange={async(checkoutOrderNotesEnabled)=>{const current=dataRef.current;if(!current)throw new Error("本機資料庫尚未就緒。");const updated={...current,checkoutOrderNotesEnabled};await saveLocalState(updated);commitData(updated);}}/>}{panel==="order-note-checkout"&&<View style={{paddingHorizontal:18,paddingVertical:14,gap:12}}><Text style={{fontSize:16,fontWeight:"900",color:C.ink}}>選擇此張訂單的整單備註</Text><Text style={s.sectionCaption}>免費選項會寫入整單備註；有價格的選項會另列為購物車收費項。</Text>{(data.orderNoteGroups??[]).map(group=>{const selectedIds=new Set(orderNoteSelections[group.id]??[]);const limit=group.multi?(group.maxSelect??0):1;return <View key={group.id} style={{padding:11,borderRadius:10,borderWidth:1,borderColor:C.line,backgroundColor:"#FFFCFA",gap:8}}><View style={{flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:8}}><Text style={{fontSize:13,fontWeight:"900",color:C.ink}}>{group.name}</Text><Text style={s.sectionCaption}>{group.multi?"多選":"單選"}{limit?`・限選 ${limit} 項`:""}</Text></View><View style={{flexDirection:"row",flexWrap:"wrap",justifyContent:"space-between",rowGap:6}}>{group.options.map(option=>{const selected=selectedIds.has(option.id);return <FeedbackPressable key={option.id} accessibilityRole="button" accessibilityState={{selected}} onPress={()=>{const result=toggleOrderNoteOption(group,orderNoteSelections,option.id);if(result.limitReached){Alert.alert("已達選取上限",`「${group.name}」最多只能選擇 ${limit} 項。`);return;}setOrderNoteSelections(current=>({...current,[group.id]:result.selections}));}} style={{width:"18%",minHeight:42,paddingHorizontal:4,paddingVertical:5,borderRadius:8,borderWidth:1,borderColor:selected?C.orange:C.line,backgroundColor:selected?C.orange:"white",alignItems:"center",justifyContent:"center"}}><Text numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.7} style={{fontSize:11,fontWeight:"800",color:selected?"white":C.ink,textAlign:"center"}}>{(option.price??0)>0?`${option.name} +$${option.price}`:option.name}</Text></FeedbackPressable>})}</View></View>})}{(data.orderNoteGroups??[]).length===0&&<Text style={[s.sectionCaption,{paddingVertical:8}]}>尚未建立常用備註群組，可直接輸入文字或略過。</Text>}<View style={{gap:6}}><Text style={{fontSize:12,fontWeight:"900",color:C.ink}}>手動輸入其他備註</Text><TextInput accessibilityLabel="手動輸入整單備註" value={orderNoteManualDraft} onChangeText={setOrderNoteManualDraft} placeholder="例如：VIP 招待、先送飲料" placeholderTextColor={C.muted} multiline textAlignVertical="top" maxLength={500} style={{minHeight:72,borderWidth:1,borderColor:C.line,borderRadius:9,padding:10,color:C.ink,backgroundColor:"white",fontSize:13}}/></View><View style={{flexDirection:"row",gap:8,paddingTop:4}}><FeedbackPressable accessibilityRole="button" onPress={skipOrderNoteCheckout} style={[s.secondaryBtn,{flex:1,minHeight:44}]}><Text style={s.secondaryText}>略過／不需備註</Text></FeedbackPressable><FeedbackPressable accessibilityRole="button" onPress={confirmOrderNoteCheckout} style={[s.primaryBtn,{flex:1,minHeight:44}]}><Text style={s.primaryText}>確認並前往結帳</Text></FeedbackPressable></View></View>}{panel==="held-orders"&&<HeldOrdersPanel orders={data.heldOrders??[]} canResume={!cart.length&&!loadedQrOrderId&&!heldOrderBusy} busy={heldOrderBusy} lockedOrderId={loadedHeldOrderId} onResume={resumeHeldOrder} onDelete={deleteHeldOrder} onPrint={reprintHeldOrder} onNotifyReady={notifyHeldRemoteOrderReady} onMerge={mergeHeldOrderRecordsInState} onSplit={splitHeldOrderInState}/>}{panel==="product-settings"&&<ProductSettings categories={data.categories} products={data.products} groups={data.groups} printers={data.printerProfiles??[]} onManageModifiers={()=>show("modifiers")} onManagePrinters={()=>show("printers")} onAssignModifiers={async(groupId,productIds)=>{const current=dataRef.current;if(!current)throw new Error("本機資料庫尚未就緒。");const updated:PosState={...current,products:syncModifierGroupProducts(current.products,groupId,productIds)};await saveLocalState(updated);commitData(updated);}} onAssignKitchen={async(productIds,printerIds)=>{const current=dataRef.current;if(!current)throw new Error("本機資料庫尚未就緒。");const updated:PosState={...current,products:assignKitchenPrinters(current.products,productIds,printerIds)};await saveLocalState(updated);commitData(updated);}} onClearKitchen={async(productIds)=>{const current=dataRef.current;if(!current)throw new Error("本機資料庫尚未就緒。");const updated:PosState={...current,products:clearKitchenPrinters(current.products,productIds)};await saveLocalState(updated);commitData(updated);}} onSaveArrangement={async(categories,products)=>{const current=dataRef.current;if(!current)throw new Error("本機資料庫尚未就緒。");const updated:PosState={...current,categories,products};await saveLocalState(updated);commitData(updated);}} onOpenArrangement={beginProductArrangement}/>}{panel==="catalog"&&<View style={s.catalogMenu}>{([ ["畫面大小","display","調整收銀畫面尺寸與密度"],["商品設置","product-settings","設定客製化、廚房機與商品排列"],["商品管理","products","管理商品資料、價格與販售狀態"],["分類管理","categories","建立與整理商品分類"],["客製化管理","modifiers","設定口味、加料與客製選項"],["備註管理","order-notes","設定整單備註群組與結帳前選擇"],["桌號管理","tables","管理內用桌號"] ] as const).map(([label,key,detail])=><FeedbackPressable key={key} accessibilityRole="button" onPress={()=>show(key)} style={s.catalogMenuItem}><View style={{flex:1}}><Text style={s.catalogMenuTitle}>{label}</Text><Text style={s.sectionCaption}>{detail}</Text></View><Text style={s.adminArrow}>›</Text></FeedbackPressable>)}</View>}{managementKind&&<View style={s.managementToolbar}><FeedbackPressable accessibilityRole="button" accessibilityLabel={managementAllSelected?"取消全選":"全選"} onPress={()=>selectAllManagement(managementKind,managementIds)} disabled={!managementIds.length} style={[s.managementSelectAll,!managementIds.length&&{opacity:0.5}]}><Text style={s.managementSelectText}>{managementAllSelected?"取消全選":"全選"}</Text></FeedbackPressable><Text style={s.managementCount}>已選 {selectedManagementIds.length} / {managementIds.length}</Text><FeedbackPressable accessibilityRole="button" accessibilityLabel={`刪除已選 ${selectedManagementIds.length} 項`} disabled={!selectedManagementIds.length} onPress={()=>deleteSelectedManagement(managementKind,selectedManagementIds)} style={[s.managementDelete,!selectedManagementIds.length&&{opacity:0.45}]}><Text style={s.managementDeleteText}>批量刪除（{selectedManagementIds.length} 項）</Text></FeedbackPressable></View>}{panel==="display"&&<ScreenDisplayControls density={screenDisplay.density} orientation={screenDisplay.orientation} cashierFontSize={screenDisplay.cashierFontSize} orientationNotice={orientationNotice} onChange={updateScreenDisplay}/ >}{panel==="qr"&&<><QrOrderingPanel supported={isLanOrderServerSupported} status={lanStatus} qrServiceEnabled={firebaseScanAllowed} ipAddress={lanIpAddress} error={lanError} tables={data.tables} pendingCount={pendingQrOrderCount} scanOrderVisualReminderEnabled={data.scanOrderVisualReminderEnabled !== false} lanDataTransferEnabled={data.lanDataTransferEnabled === true} scanOrderMode={data.scanOrderMode ?? "manual"} onToggleScanOrderVisualReminder={toggleScanOrderVisualReminder} onToggleLanDataTransfer={toggleLanDataTransfer} onToggleScanOrderMode={toggleScanOrderMode} onRefreshIp={()=>{void refreshLanIp().catch(()=>undefined);}} onStart={()=>{void startLanService();}} onStop={()=>{void stopLanService();}}/><OrangeHelperSettings remoteOrderDirectoryBound={Boolean(remoteOrderDirectoryUri)} remoteOrderSyncEnabled={remoteOrderSyncEnabled} remoteOrderSyncBusy={remoteOrderSyncBusy} remoteOrderSyncNotice={remoteOrderSyncNotice} onConfigureRemoteOrderDirectory={configureRemoteOrderDirectory} onSetRemoteOrderSyncEnabled={toggleRemoteOrderSync} scanOrderAlertSoundEnabled={data.scanOrderAlertSoundEnabled !== false} scanOrderAlertSoundMode={data.scanOrderAlertSoundMode ?? "voice1"} onSetScanOrderAlertSoundEnabled={toggleScanOrderAlertSound} onSetScanOrderAlertSoundMode={toggleScanOrderAlertSoundMode} onTestScanOrderAlertSound={async(mode)=>{if(!playOrderAlertTestTone(mode))throw new Error("原生提示音僅支援 Android 正式／自訂建置。");}}/></>}{panel==="qr-orders"&&<QrOrders orders={openQrOrders} scanOrderMode={data.scanOrderMode ?? "manual"} onAccept={acceptQrOrder} cloudScanPermission={Boolean(firebaseSession?.store.enableScan)} cloudScanEnabled={Boolean(firebaseSession?.store.customerOrderingEnabled)} storeOpen={Boolean(firebaseSession?.store.isOpen)} onToggleCloudScan={(enabled) => firebaseSession ? firebaseSession.setCustomerOrderingEnabled(enabled) : Promise.resolve()}/>}{panel==="staff"&&<EmployeeAttendancePanel employees={data.employees??[]} attendanceRecords={data.attendanceRecords??[]} currentEmployeeId={currentEmployee.id} emailGroups={data.emailGroups??["",""]} printerProfiles={data.printerProfiles??[]} merchantName={data.merchantProfile?.businessName??""} onSaveEmployeeEmail={async(employeeId,email)=>{const current=dataRef.current;if(!current)throw new Error("本機資料庫尚未就緒。");const updated={...current,employees:(current.employees??[]).map(employee=>employee.id===employeeId?{...employee,email}:employee)};await saveLocalState(updated);commitData(updated);}} canManageEmployees={hasPermission(currentEmployee.role,"staff:manage")} canAssignManager={currentEmployee.role==="owner"} onAddEmployee={async(name,role,pin,pay)=>{assertPermission(currentEmployee.role,"staff:manage");let created:{id:string;employeeNumber:string}|undefined;await requireOwnerApproval("新增員工／設定角色",async()=>{created=await addEmployee(name,pin??"",role,pay)});if(!created)throw new Error("新增員工未完成。");return created}} onSaveEmployeePay={async(employeeId,pay,email)=>{assertPermission(currentEmployee.role,"staff:manage");const current=dataRef.current;if(!current)throw new Error("本機資料庫尚未就緒。");const updated:PosState={...current,employees:(current.employees??[]).map((employee)=>employee.id===employeeId?{...employee,...pay,email}:employee)};await saveLocalState(updated);commitData(updated)}} onSetEmployeePin={async(employeeId,pin)=>{assertPermission(currentEmployee.role,"staff:manage");await requireOwnerApproval("設定員工個人登入 PIN",async()=>{if(!/^\d{4}$/.test(pin))throw new Error("員工 PIN 必須是 4 位數字。");const current=dataRef.current;if(!current)throw new Error("本機資料庫尚未就緒。");const target=current.employees?.find((employee)=>employee.id===employeeId&&employee.active!==false);if(!target)throw new Error("找不到有效員工帳戶。");await setEmployeePin(employeeId,pin);const updated=appendAuditEvent(current,createAuditEvent(currentEmployee,"settings.change",`設定員工個人登入 PIN：${target.name}`,{targetType:"employee",targetId:employeeId,after:"PIN 已更新",result:"success"}));await saveLocalState(updated);commitData(updated);});}} onOffboardEmployee={finalizeEmployeeOffboarding} onRestoreEmployee={(employeeId)=>{assertPermission(currentEmployee.role,"staff:manage");return requireOwnerApproval("還原員工",()=>setEmployeeActive(employeeId,true))}} onClockIn={clockInEmployee} onClockOut={clockOutEmployee} onAdjustAttendance={adjustAttendanceRecord}/ >}{panel==="products"&&<><ProductDisplayControls preferences={displayPreferences} onChange={updateProductDisplay}/><View style={{flexDirection:"row",gap:8}}><FeedbackPressable disabled={catalogBusy} style={[s.secondaryBtn,{flex:1,opacity:catalogBusy?0.55:1}]} onPress={()=>void handleProductExcelExport()}><Text style={s.secondaryText}>{catalogBusy?"處理中…":"匯出商品 Excel"}</Text></FeedbackPressable><FeedbackPressable disabled={catalogBusy} style={[s.secondaryBtn,{flex:1,opacity:catalogBusy?0.55:1}]} onPress={()=>void handleProductExcelImport()}><Text style={s.secondaryText}>匯入商品 Excel</Text></FeedbackPressable></View>{!!catalogNotice&&<Text accessibilityLiveRegion="polite" style={[s.sectionCaption,{color:C.orangeDark}]}>{catalogNotice}</Text>}<FeedbackPressable style={[s.addRow,{backgroundColor:"#FFF4EC",borderColor:"#F3D8C8"}]} onPress={beginQuickPriceAdjustment}><Text style={[s.addRowText,{color:C.orangeDark}]}>快速調價　·　回到點餐畫面選取商品</Text></FeedbackPressable><FeedbackPressable style={s.addRow} onPress={()=>openForm("product-form")}><Text style={s.addRowText}>＋ 新增商品</Text></FeedbackPressable>{data.products.map(p=><ManageRow key={p.id} name={p.name} detail={`${p.isVariablePrice?"時價":fmt(p.price)} · ${data.categories.find(c=>c.id===p.categoryId)?.name??"未分類"}`} active={p.active} onToggle={(active)=>patchData(s=>({...s,products:s.products.map(item=>item.id===p.id?{...item,active}:item)}))} variablePrice={p.isVariablePrice===true} onToggleVariablePrice={(isVariablePrice)=>patchData(s=>({...s,products:s.products.map(item=>item.id===p.id?{...item,isVariablePrice}:item)}))} onEdit={()=>openForm("product-form",p)} onDelete={()=>deleteSelectedManagement("products",[p.id])} selectable selected={selectedManagementIds.includes(p.id)} onSelect={()=>toggleManagementSelection("products",p.id)}/>)}</>}{panel==="categories"&&<><FeedbackPressable style={s.addRow} onPress={()=>openForm("category-form")}><Text style={s.addRowText}>＋ 新增分類</Text></FeedbackPressable><Text style={s.sectionCaption}>{categoryArrangementSaving?"正在保存分類順序…":categoryArrangementSelectedId?"已反白分類；再點目標分類即可移動並立即保存。":"點一下分類卡片反白，再點目標卡片移動排序。"}</Text>{data.categories.map(c=><ManageRow key={c.id} name={c.name} detail="商品分類" onEdit={()=>openForm("category-form",c)} onDelete={()=>deleteSelectedManagement("categories",[c.id])} selectable selected={selectedManagementIds.includes(c.id)} onSelect={()=>toggleManagementSelection("categories",c.id)} arrangementSelected={categoryArrangementSelectedId===c.id} onRowPress={()=>void selectArrangementCategory(c.id)}/>)}</>}{panel==="modifiers"&&<><FeedbackPressable style={s.addRow} onPress={()=>openForm("group-form")}><Text style={s.addRowText}>＋ 新增客製群組</Text></FeedbackPressable>{data.groups.map(g=><ManageRow key={g.id} name={g.name} detail={`${g.required?"必選":"非必選"} · ${g.multi?"多選":"單選"}${normalizeModifierMaxSelect(g.maxSelect)?` · 限選 ${g.maxSelect} 份`:""} · ${g.options.length} 個選項`} onEdit={()=>openForm("group-form",g)} onDelete={()=>deleteSelectedManagement("modifiers",[g.id])} selectable selected={selectedManagementIds.includes(g.id)} onSelect={()=>toggleManagementSelection("modifiers",g.id)}/>)}</>}{panel==="tables"&&<><FeedbackPressable style={s.addRow} onPress={()=>openForm("table-form")}><Text style={s.addRowText}>＋ 新增桌號</Text></FeedbackPressable>{data.tables.map(t=><ManageRow key={t} name={t} detail="內用桌號" onEdit={()=>openForm("table-form",{id:t,name:t})} selectable selected={selectedManagementIds.includes(t)} onSelect={()=>toggleManagementSelection("tables",t)}/>)}</>}{panel==="orders"&&<SalesDocuments categories={data.categories??[]} products={data.products??[]} emailGroups={data.emailGroups??["",""]} einvoiceAuthorized={invoiceAuthorized} onStatusChange={updateOrderStatus} onItemReturn={updateOrderItemReturn} onReprint={reprintSalesOrder} onReprintInvoice={reprintInvoiceProof} onNotifyRemoteReady={notifySalesRemoteOrderReady}/>}{panel==="einvoice"&&<EInvoiceSettings settings={data.einvoiceSettings??createDefaultElectronicInvoiceSettings()} merchantProfile={data.merchantProfile??createDefaultMerchantProfile()} einvoiceAuthorized={invoiceAuthorized} productionIssueEnabled={productionIssueEnabled} productionIssuePermissionLoaded={productionIssuePermissionLoaded} onProductionIssueEnabledChange={(enabled)=>void saveProductionIssuePermission(enabled)} onOpenInvoiceHelper={openInvoiceReminderManually} onRequestAuthorization={()=>setFeatureAuthorization("e-invoice")} onSettingsChange={(einvoiceSettingsPatch)=>patchData(state=>({...state,einvoiceSettings:{...(state.einvoiceSettings??createDefaultElectronicInvoiceSettings()),...einvoiceSettingsPatch}}))} onSaveMerchant={async(profile)=>{const updated:PosState={...data,merchantProfile:profile};const actor=currentActor(data);const audited=actor?appendAuditEvent(updated,createAuditEvent(actor,"settings.change","保存商家基本資料",{targetType:"merchant-profile",after:"資料已更新",result:"success"})):updated;await saveLocalState(audited);commitData(audited);await maybeMarkLocalSetupComplete(audited);}}/>}{panel==="account"&&<AccountManagement merchantProfile={data.merchantProfile} storeId={firebaseSession?.store.storeId} menuSyncBusy={cloudMenuSyncBusy} menuSyncNotice={cloudMenuSyncNotice} onManualMenuSync={handleManualMenuSync} ownerConfigured={ownerConfigured} onConfigureOwner={async(name,pin)=>{const owner=await createFirstOwnerLocally(name,pin);handleEmployeeLogin(owner.id);}} busy={backupBusy} notice={backupNotice} onSaveMerchant={async(profile)=>{const updated:PosState={...data,merchantProfile:profile};const actor=currentActor(data);const audited=actor?appendAuditEvent(updated,createAuditEvent(actor,"settings.change","保存商家基本資料",{targetType:"merchant-profile",after:"資料已更新",result:"success"})):updated;await saveLocalState(audited);commitData(audited);await maybeMarkLocalSetupComplete(audited);}} onUsbBackup={handleUsbBackup} onScanUsbRestore={()=>handleUsbRestore("latest")} onManualUsbRestore={()=>handleUsbRestore("manual")}/>}{panel==="printers"&&<PrinterManagement merchantProfile={data.merchantProfile??createDefaultMerchantProfile()} categories={data.categories} profiles={data.printerProfiles??[]} pickupTicketAutoPrint={data.pickupTicketAutoPrint} pickupTicketPrinterId={data.pickupTicketPrinterId} skipDineInPickupTicket={data.skipDineInPickupTicket} skipDineInProductLabels={data.skipDineInProductLabels} autoOpenCashDrawer={data.autoOpenCashDrawer} heldOrderReceiptOnly={data.heldOrderReceiptOnly} kitchenCutMode={data.kitchenCutMode} deliverySmartRouting={data.deliverySmartRouting} onSaveDeliverySmartRouting={async(settings)=>{const current=dataRef.current;if(!current)throw new Error("本機資料庫尚未就緒。");const updated:PosState={...current,deliverySmartRouting:settings};await saveLocalState(updated);commitData(updated);}} onSaveHeldOrderReceiptOnly={async(enabled)=>{const current=dataRef.current;if(!current)throw new Error("本機資料庫尚未就緒。");const updated:PosState={...current,heldOrderReceiptOnly:enabled};await saveLocalState(updated);commitData(updated);}} onSaveKitchenCutMode={async(mode)=>{const current=dataRef.current;if(!current)throw new Error("本機資料庫尚未就緒。");const updated:PosState={...current,kitchenCutMode:mode};await saveLocalState(updated);commitData(updated);}} onSaveAutoOpenCashDrawer={async(enabled)=>{const current=dataRef.current;if(!current)throw new Error("本機資料庫尚未就緒。");const updated:PosState={...current,autoOpenCashDrawer:enabled};const actor=currentActor(current);const audited=actor?appendAuditEvent(updated,createAuditEvent(actor,"settings.change",`收現金結帳自動開錢箱${enabled?"已啟用":"已停用"}`,{targetType:"cash-drawer-auto-open",before:current.autoOpenCashDrawer===false?"停用":"啟用",after:enabled?"啟用":"停用",result:"success"})):updated;await saveLocalState(audited);commitData(audited);}} onSaveDineInPrintSettings={async(skipTicket,skipLabels)=>{const current=dataRef.current;if(!current)throw new Error("本機資料庫尚未就緒。");const updated:PosState={...current,skipDineInPickupTicket:skipTicket,skipDineInProductLabels:skipLabels};await saveLocalState(updated);commitData(updated);}} onSavePickupTicketSettings={async(enabled,printerId)=>{const current=dataRef.current;if(!current)throw new Error("本機資料庫尚未就緒。");const updated:PosState={...current,pickupTicketAutoPrint:enabled,pickupTicketPrinterId:printerId};await saveLocalState(updated);commitData(updated);}} einvoiceAuthorized={invoiceAuthorized} onRequestEInvoiceAuthorization={()=>setFeatureAuthorization("e-invoice")} onSave={async(printerProfiles)=>{const current=dataRef.current;if(!current)throw new Error("本機資料庫尚未就緒。");const updated:PosState={...current,printerProfiles};const actor=currentActor(current);const audited=actor?appendAuditEvent(updated,createAuditEvent(actor,"settings.change","保存打印機設定",{targetType:"printer-settings",before:`${current.printerProfiles?.length??0} 台`,after:`${printerProfiles.length} 台`,result:"success"})):updated;await saveLocalState(audited);commitData(audited);}}/>}</ScrollView></>}
      {["product-form","category-form","group-form","table-form"].includes(panel??"")&&<>
        <ModalHeader title={formId?"編輯資料":"新增資料"} subtitle="內容儲存在本機 SQLite" onClose={()=>show(panel==="product-form"?"products":panel==="category-form"?"categories":panel==="group-form"?"modifiers":"tables")}/>
        <ScrollView style={s.formScroll}>
          <Field label="名稱" value={formName} onChange={setFormName} placeholder="請輸入名稱"/>
          {panel==="product-form"&&<>
            <Field label="商品價格（NT$）" value={formPrice} onChange={setFormPrice} placeholder="0" keyboardType="numeric"/><View style={{flexDirection:"row",alignItems:"center",justifyContent:"space-between",padding:12,marginBottom:12,borderRadius:10,borderWidth:1,borderColor:C.line,backgroundColor:"#FFFDF9"}}><View style={{flex:1}}><Text style={s.fieldLabel}>時價</Text><Text style={s.sectionCaption}>開啟後，點餐時必須輸入今日價格。</Text></View><Switch accessibilityRole="switch" accessibilityLabel="商品時價" value={formIsVariablePrice} onValueChange={setFormIsVariablePrice} trackColor={{false:"#D1CCC5",true:C.orange}} thumbColor="#FFFFFF"/></View>
            <Text style={s.fieldLabel}>分類</Text>
            <View style={s.formChips}>{data.categories.map(c=><FeedbackPressable key={c.id} onPress={()=>setFormCategory(c.id)} style={[s.tableChip,formCategory===c.id&&s.tableSelected]}><Text style={[s.tableText,formCategory===c.id&&s.tableTextSelected]}>{c.name}</Text></FeedbackPressable>)}</View>
            <Text style={s.fieldLabel}>套用客製群組</Text>
            <View style={s.formChips}>{data.groups.map(g=><FeedbackPressable key={g.id} onPress={()=>setFormGroupIds(ids=>ids.includes(g.id)?ids.filter(i=>i!==g.id):[...ids,g.id])} style={[s.tableChip,formGroupIds.includes(g.id)&&s.tableSelected]}><Text style={[s.tableText,formGroupIds.includes(g.id)&&s.tableTextSelected]}>{g.name}</Text></FeedbackPressable>)}</View>
            <FeedbackPressable style={s.secondaryBtn} onPress={()=>void pickImage()}><Text style={s.secondaryText}>{formImageUri?"▧　商品圖片已選取":"▧　載入／更換商品圖片"}</Text></FeedbackPressable>
          </>}
          {panel==="group-form"&&<>
            <Text style={s.fieldLabel}>選項（每行一個，格式：名稱:加價）</Text>
            <TextInput multiline value={formOptionText} onChangeText={setFormOptionText} placeholder={'不辣:0\n加起司:20'} style={[s.input,s.multiline]}/>
            <View style={s.formChips}>
              <FeedbackPressable onPress={()=>setFormRequired(v=>!v)} style={[s.tableChip,formRequired&&s.tableSelected]}><Text style={[s.tableText,formRequired&&s.tableTextSelected]}>{formRequired?"必選":"非必選"}</Text></FeedbackPressable>
              <FeedbackPressable onPress={()=>setFormMulti(v=>!v)} style={[s.tableChip,formMulti&&s.tableSelected]}><Text style={[s.tableText,formMulti&&s.tableTextSelected]}>{formMulti?"多選":"單選"}</Text></FeedbackPressable>
            </View>
            <Text style={s.fieldLabel}>最多可選數量（限選幾份，留空或填 0 為不限制）</Text>
            <AppNumericInput accessibilityLabel="最多可選數量（留空或 0 不限制）" value={formMaxSelect} onChangeText={value=>{setFormMaxSelect(value.replace(/[^0-9]/g,""));setFormMaxSelectError("");}} keyboardType="number-pad" placeholder="0（不限制）" style={s.input}/>
            {!!formMaxSelectError&&<Text style={{fontSize:12,color:"#A12E25",fontWeight:"800",marginTop:-7,marginBottom:10}}>{formMaxSelectError}</Text>}
            <Text style={s.sectionCaption}>上限依此群組所有已選項目的份數加總；達上限後仍可取消已選項。</Text>
            <Text style={s.fieldLabel}>套用商品</Text>
            <Text style={s.sectionCaption}>選取要使用「{formName || "此客製群組"}」的商品；請先選分類，再勾選商品。</Text>
            <Text style={[s.sectionCaption,{color:C.orangeDark,fontWeight:"800",marginBottom:5}]}>{formProductIds.length} 項已選擇</Text>
            <View style={s.formChips}>{modifierAssignmentCategories.map(category=>{
              const categoryProductCount=filterModifierProductsByCategory(data.products,category.id,modifierCategoryIds).length;
              const active=formProductCategoryId===category.id;
              return <FeedbackPressable key={category.id} accessibilityRole="button" accessibilityState={{selected:active}} onPress={()=>setFormProductCategoryId(category.id)} style={[s.tableChip,active&&s.tableSelected]}>
                <Text style={[s.tableText,active&&s.tableTextSelected]}>{category.name} · {categoryProductCount}</Text>
              </FeedbackPressable>;
            })}</View>
            {modifierAssignmentCategories.length===0?<Text style={s.sectionCaption}>尚未建立商品，請先新增商品後再套用。</Text>:!formProductCategoryId?<Text style={s.sectionCaption}>請先選擇分類以載入商品。</Text>:<>
              <View style={{flexDirection:"row",alignItems:"center",justifyContent:"space-between",marginBottom:6}}>
                <Text style={s.sectionCaption}>{modifierAssignmentCategories.find(category=>category.id===formProductCategoryId)?.name}商品</Text>
                <FeedbackPressable accessibilityRole="button" accessibilityLabel={modifierAssignmentAllSelected?"取消全選目前分類商品":"全選目前分類商品"} disabled={!modifierAssignmentProducts.length} onPress={()=>setFormProductIds(ids=>toggleModifierCategorySelection(ids,modifierAssignmentProducts))} style={[s.secondaryBtn,{paddingVertical:6,paddingHorizontal:12},!modifierAssignmentProducts.length&&{opacity:0.5}]}>
                  <Text style={s.secondaryText}>{modifierAssignmentAllSelected?"取消全選":"全選"}</Text>
                </FeedbackPressable>
              </View>
              {modifierAssignmentProducts.length===0?<Text style={s.sectionCaption}>{data.products.length===0?"尚未建立商品，請先新增商品後再套用。":"此分類尚無商品。"}</Text>:modifierAssignmentProducts.map(product=>{
                const selected=formProductIds.includes(product.id);
                return <FeedbackPressable key={product.id} accessibilityRole="checkbox" accessibilityLabel={`套用客製化至 ${product.name}`} accessibilityState={{checked:selected}} onPress={()=>setFormProductIds(ids=>ids.includes(product.id)?ids.filter(id=>id!==product.id):[...ids,product.id])} style={[s.manageRow,{paddingHorizontal:8,borderRadius:9},selected&&{backgroundColor:C.pale,borderColor:C.orange}]}>
                  <View style={{width:20,height:20,borderRadius:6,borderWidth:1,borderColor:selected?C.orange:C.line,backgroundColor:selected?C.orange:"white",alignItems:"center",justifyContent:"center"}}><Text style={{color:"white",fontSize:13,fontWeight:"900"}}>{selected?"✓":""}</Text></View>
                  <View style={{flex:1}}><Text style={[s.manageName,selected&&{color:C.orangeDark}]}>{product.name}</Text><Text style={s.sectionCaption}>{fmt(product.price)}</Text></View>
                  <Text style={{fontSize:11,fontWeight:"800",color:selected?C.orangeDark:C.muted}}>{selected?"已套用":"選取"}</Text>
                </FeedbackPressable>;
              })}
            </>}
          </>}
        </ScrollView>
        <View style={s.formFooter}><FeedbackPressable onPress={()=>show(panel==="product-form"?"products":panel==="category-form"?"categories":panel==="group-form"?"modifiers":"tables")} style={s.secondaryBtn}><Text style={s.secondaryText}>取消</Text></FeedbackPressable><FeedbackPressable onPress={saveForm} style={s.primaryBtn}><Text style={s.primaryText}>儲存</Text></FeedbackPressable></View>
      </>}
      </View></KeyboardAvoidingView></View></Modal>
    <PickupNumberSettingsModal visible={pickupSettingsOpen} startNumber={data.pickupNumberStart ?? 1} onClose={() => setPickupSettingsOpen(false)} onSave={savePickupNumberStart}/>
    <Modal visible={ownerApproval!==null} animationType="fade" transparent onRequestClose={cancelOwnerApproval}><View style={s.scrim}><View style={[s.modalCard,s.bulkDeleteDialog]}><Text style={s.modalTitle}>需要店主 PIN 授權</Text><Text style={s.sectionCaption}>{ownerApproval?.label} 將在 PIN 驗證成功後立即執行；取消或輸入錯誤不會執行。</Text><AppNumericInput accessibilityLabel="店主四位數 PIN" value={ownerPinInput} onChangeText={value=>setOwnerPinInput(value.replace(/\D/g,"").slice(0,8))} keyboardType="number-pad" maxLength={8} secureTextEntry placeholder="輸入店主 4 位 PIN" style={s.quickPriceInput} onSubmitEditing={()=>void confirmOwnerApproval()}/>{!!ownerPinError&&<Text style={[s.sectionCaption,{color:C.orangeDark}]}>{ownerPinError}</Text>}<View style={s.bulkDeleteActions}><FeedbackPressable disabled={ownerPinBusy} onPress={cancelOwnerApproval} style={s.secondaryBtn}><Text style={s.secondaryText}>取消</Text></FeedbackPressable><FeedbackPressable disabled={!/^(?:\d{4}|\d{8})$/.test(ownerPinInput)||ownerPinBusy} onPress={()=>void confirmOwnerApproval()} style={[s.primaryBtn,(!/^(?:\d{4}|\d{8})$/.test(ownerPinInput)||ownerPinBusy)&&{opacity:0.45}]}><Text style={s.primaryText}>{ownerPinBusy?"驗證中…":"授權並立即執行"}</Text></FeedbackPressable></View></View></View></Modal>
    <Modal visible={quickPriceTarget!==null} animationType="fade" transparent onRequestClose={()=>setQuickPriceTarget(null)}><View style={s.scrim}><KeyboardAvoidingView behavior={Platform.OS==="ios"?"padding":undefined} style={s.priceEditorFrame}><View style={[s.modalCard,s.quickPriceDialog]}><Text style={s.modalTitle}>調整商品價格</Text><Text style={s.sectionCaption}>{quickPriceTarget?.name}　·　目前價格 {quickPriceTarget?fmt(quickPriceDraft[quickPriceTarget.id]??quickPriceTarget.price):""}</Text><AppNumericInput accessibilityLabel="商品新價格" value={quickPriceValue} onChangeText={setQuickPriceValue} keyboardType="decimal-pad" selectTextOnFocus style={s.quickPriceInput} placeholder="輸入新價格"/><Text style={s.sectionCaption}>此價格只會暫存；按下點餐畫面上方「確認保存」後才會套用。</Text><View style={s.bulkDeleteActions}><FeedbackPressable onPress={()=>setQuickPriceTarget(null)} style={s.secondaryBtn}><Text style={s.secondaryText}>返回商品清單</Text></FeedbackPressable><FeedbackPressable disabled={!quickPriceValueValid} onPress={stageQuickPrice} style={[s.primaryBtn,!quickPriceValueValid&&{opacity:0.45}]}><Text style={s.primaryText}>加入待保存</Text></FeedbackPressable></View></View></KeyboardAvoidingView></View></Modal>
    <Modal visible={bulkDeleteConfirmation!==null} animationType="fade" transparent onRequestClose={()=>setBulkDeleteConfirmation(null)}><View style={s.scrim}><View style={[s.modalCard,s.bulkDeleteDialog]}><Text style={s.modalTitle}>確認批次刪除</Text><Text style={s.sectionCaption}>確定刪除選取的 {bulkDeleteConfirmation?.ids.length??0} 項{bulkDeleteConfirmation?.kind==="products"?"商品":bulkDeleteConfirmation?.kind==="categories"?"分類":bulkDeleteConfirmation?.kind==="modifiers"?"客製群組":"桌號"}？</Text><Text style={[s.sectionCaption,{marginTop:5}]}>{bulkDeleteConfirmation?.kind==="products"?"歷史訂單及其商品快照會保留不變。":bulkDeleteConfirmation?.kind==="categories"?"相關商品會保留，並改為未分類。":bulkDeleteConfirmation?.kind==="modifiers"?"相關商品會保留，並移除此客製群組的套用關係。":"既有訂單上的桌號紀錄會保留不變。"}</Text><View style={s.bulkDeleteActions}><FeedbackPressable onPress={()=>setBulkDeleteConfirmation(null)} style={s.secondaryBtn}><Text style={s.secondaryText}>取消</Text></FeedbackPressable><FeedbackPressable onPress={confirmSelectedManagementDelete} style={s.managementDelete}><Text style={s.managementDeleteText}>確認刪除</Text></FeedbackPressable></View></View></View></Modal>
    <Modal visible={completedOrder!==null} animationType="fade" transparent onRequestClose={()=>setCompletedOrder(null)}>
      <View style={s.scrim}><View style={[s.modalCard,s.successCard]}>
        <View style={s.successMark}><Text style={s.successMarkText}>✓</Text></View>
        <Text style={s.successTitle}>結帳完成</Text>
        <Text style={s.successThanks}>感謝您的光臨，期待再次為您服務。</Text>
        {completedOrder&&<View style={s.successInfo}>
          <View style={s.successInfoRow}><Text style={s.successInfoLabel}>訂單編號</Text><Text style={s.successInfoValue}>{completedOrder.number}</Text></View>
          <View style={s.successInfoRow}><Text style={s.successInfoLabel}>應收金額</Text><Text style={s.successInfoValue}>{fmt(completedOrder.subtotal)}</Text></View>
          <View style={s.successInfoRow}><Text style={s.successInfoLabel}>實收金額</Text><Text style={s.successInfoValue}>{fmt(completedOrder.received)}</Text></View>
          <View style={s.successInfoRow}><Text style={s.successInfoLabel}>找零</Text><Text style={s.successInfoValue}>{fmt(completedOrder.change)}</Text></View>
        </View>}
        <Text style={s.successNote}>訂單已保存於本機。已啟用的出單機會自動分單派送；失敗任務可至工作台「打印機管理」手動補印。</Text>
        <FeedbackPressable onPress={()=>setCompletedOrder(null)} style={[s.primaryBtn,{width:"100%"}]}><Text style={s.primaryText}>完成</Text></FeedbackPressable>
      </View>
        {printerSnackbar ? <View pointerEvents="none" style={{ position: "absolute", left: 12, right: 12, bottom: 12, borderRadius: 10, backgroundColor: "#292724", paddingHorizontal: 14, paddingVertical: 11, elevation: 20 }}><Text style={{ color: "white", fontSize: 12, fontWeight: "700", textAlign: "center" }}>{printerSnackbar}</Text></View> : null}
      </View>
    </Modal>
    {printerSnackbar && !completedOrder ? <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, { justifyContent: "flex-end", alignItems: "center", padding: 14, zIndex: 300, elevation: 30 }]}><View style={{ maxWidth: 760, borderRadius: 10, backgroundColor: "#292724", paddingHorizontal: 14, paddingVertical: 11 }}><Text accessibilityLiveRegion="polite" style={{ color: "white", fontSize: 12, fontWeight: "700", textAlign: "center" }}>{printerSnackbar}</Text></View></View> : null}
    {invoiceBalanceToast ? <View pointerEvents="none" style={{position:"absolute",top:74,left:12,right:12,zIndex:350,elevation:30,alignItems:"center"}}><View style={{maxWidth:760,borderRadius:10,backgroundColor:"#B42318",paddingHorizontal:14,paddingVertical:11}}><Text accessibilityLiveRegion="polite" style={{color:"white",fontSize:13,fontWeight:"900",textAlign:"center"}}>{invoiceBalanceToast}</Text></View></View> : null}
    <EInvoiceReminderModal visible={Boolean(invoiceReminderCause)} provider={invoiceReminderProvider} cause={invoiceReminderCause ?? "renewal"} remainingCount={invoiceRemainingCount} onOpenBackend={openInvoiceBackend} onDismissToday={dismissInvoiceReminderToday} onCompleted={completeInvoiceReminderTask}/>
    <Modal visible={panel === "handover"} animationType="fade" transparent onRequestClose={() => show(null)}>
      <View style={s.scrim}>
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={s.modalFrame}>
          <View style={[s.modalCard, s.wideModal]}>
            <ModalHeader title="交接班營收" subtitle="日／月／年報表 · Excel Email" onClose={() => show(null)} />
            <ScrollView style={[s.modalScroll, { maxHeight: "82%" }]}>
              <HandoverReport
                handoverRecords={data.handoverRecords ?? []}
                printerProfiles={data.printerProfiles ?? []}
                merchantProfile={data.merchantProfile}
                currentEmployeeName={currentEmployee?.name}
                categories={data.categories ?? []}
                products={data.products ?? []}
                employees={data.employees ?? []}
                attendanceRecords={data.attendanceRecords ?? []}
                einvoiceAuthorized={invoiceAuthorized}
                einvoiceSettings={data.einvoiceSettings ?? createDefaultElectronicInvoiceSettings()}
                handoverBackupMode={data.handoverBackupMode ?? "usb-only"}
                openingCashAmount={data.shiftOpeningCash ?? 0}
                onSaveOpeningCash={async (amount) => {
                  const actor = currentEmployee;
                  if (!actor) throw new Error("目前登入狀態已失效，請重新登入後再操作。");
                  assertPermission(actor.role, "staff:manage");
                  if (!Number.isSafeInteger(Math.round(amount)) || amount < 0 || amount > 1_000_000_000) throw new Error("開班備用金必須是 0 至 1,000,000,000 的有效金額。");
                  const current = dataRef.current;
                  if (!current) throw new Error("本機資料庫尚未就緒。");
                  const updated = appendAuditEvent({ ...current, shiftOpeningCash: Math.round(amount) }, createAuditEvent(actor, "settings.change", `設定開班備用金 $${Math.round(amount)}`, { targetType: "shift-opening-cash", before: String(current.shiftOpeningCash ?? 0), after: String(Math.round(amount)), result: "success" }));
                  await saveLocalState(updated);
                  commitData(updated);
                }}
                onHandoverBackupModeChange={saveHandoverBackupMode}
                onRecordHandover={(record) => requireOwnerApproval("交接班結算", () => persistHandoverRecord(record))}
                onPruneHandoverHistory={async () => {
                  const current = dataRef.current;
                  if (!current) return;
                  const handoverRecords = pruneRecentHandoverRecords(current.handoverRecords ?? []);
                  if (handoverRecords.length === (current.handoverRecords ?? []).length) return;
                  const updated = { ...current, handoverRecords };
                  await saveLocalState(updated);
                  commitData(updated);
                }}
                onHandoverBackup={handleHandoverBackup}
                emailGroups={data.emailGroups ?? ["", ""]}
                onEmailGroupsChange={(emailGroups) => patchData((state) => ({ ...state, emailGroups }))}
                onUsbBackup={handleUsbBackup}
                usbBackupBusy={backupBusy}
                usbBackupNotice={backupNotice}
                onHandoverComplete={handleHandoverComplete}
              />
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  </View>;
}
function PaymentMethodGrid({payMethod,setPayMethod,fontScale=1,large=false}:{payMethod:string;setPayMethod:(method:string)=>void;fontScale?:number;large?:boolean}){
  const rows=[["現金","LINE Pay"],["街口支付","全支付"]];
  return <View style={[s.payMethodGrid,large&&{gap:9}]}>{rows.map((row,index)=><View key={`pay-method-row-${index}`} style={[s.payMethodRow,large&&{gap:9}]}>{row.map(method=><FeedbackPressable key={method} accessibilityRole="button" accessibilityState={{selected:payMethod===method}} onPress={()=>setPayMethod(method)} style={[s.payMethodButton,large&&{minHeight:64,borderRadius:10},payMethod===method&&s.payMethodButtonActive]}><Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={[s.payMethodText,{fontSize:Math.round((large?24:13)*fontScale)},large&&{fontWeight:"900"},payMethod===method&&s.payMethodTextActive]}>{method}</Text></FeedbackPressable>)}</View>)}</View>;
}
function ProductDisplayControls({preferences,onChange}:{preferences:NonNullable<PosState["productDisplay"]>;onChange:(patch:Partial<NonNullable<PosState["productDisplay"]>>)=>void}){
  const fontSizes=[
    {value:"small",label:"小",preview:12},
    {value:"medium",label:"中",preview:16},
    {value:"large",label:"大",preview:20},
    {value:"extraLarge",label:"特大",preview:24},
    {value:"xxLarge",label:"超大",preview:28},
  ] as const;
  return <View style={s.displaySettingsPanel}>
    <View style={s.displaySettingsPanelHeader}><Text style={s.displaySettingsTitle}>商品顯示</Text><Text style={s.displaySettingsDescription}>設定商品圖片與字級，僅影響商品卡的呈現。</Text></View>
    <View style={s.displaySettingsBlock}><Text style={s.displaySettingsTitle}>商品圖片</Text><View style={s.displayChoiceRow}>{([{value:true,label:"顯示圖片"},{value:false,label:"隱藏圖片"}] as const).map(option=>{const selected=preferences.showImages===option.value;return <FeedbackPressable key={option.label} accessibilityRole="button" accessibilityState={{selected}} onPress={()=>onChange({showImages:option.value})} style={[s.displayChoice,selected&&s.displayChoiceSelected]}><Text style={[s.displayChoiceText,selected&&s.displayChoiceTextSelected]}>{option.label}</Text></FeedbackPressable>;})}</View></View>
    <View style={s.displaySettingsBlock}><Text style={s.displaySettingsTitle}>商品字級</Text><View style={s.displayFontChoiceRow}>{fontSizes.map(option=>{const selected=preferences.fontSize===option.value;return <FeedbackPressable key={option.value} accessibilityRole="button" accessibilityLabel={`${option.label}字級`} accessibilityState={{selected}} onPress={()=>onChange({fontSize:option.value})} style={[s.displayChoice,s.displayFontChoice,selected&&s.displayChoiceSelected]}><Text style={[s.displayChoiceText,selected&&s.displayChoiceTextSelected]}>{option.label}</Text><Text style={[s.displayFontPreview,{fontSize:option.preview,color:selected?C.orangeDark:C.muted}]}>Aa</Text></FeedbackPressable>;})}</View></View>
    <Text style={s.displaySettingsNote}>可調整五級字體；設定會保存在本機，關閉並重新開啟 App 後仍會保留。</Text>
  </View>;
}
function ScreenDisplayControls({density,orientation,cashierFontSize,onChange,orientationNotice}:{density:NonNullable<PosState["screenDisplay"]>["density"];orientation:ScreenOrientationPreference;cashierFontSize:NonNullable<PosState["screenDisplay"]>["cashierFontSize"];onChange:(patch:Partial<NonNullable<PosState["screenDisplay"]>>)=>void;orientationNotice:string}){
  const options=[{value:"compact",label:"較精簡",detail:"較多商品可同時顯示"},{value:"standard",label:"標準",detail:"平板與手機通用"},{value:"comfortable",label:"較寬鬆",detail:"字級及觸控間距較大"}] as const;
  const orientationOptions=[{value:"landscape",label:"橫向"},{value:"portrait",label:"直向"}] as const;
  return <View style={s.displaySettingsPanel}><View style={s.displaySettingsPanelHeader}><Text style={s.displaySettingsTitle}>畫面方向</Text><Text style={s.displaySettingsDescription}>選擇收銀工作台使用橫向或直向排列。</Text></View><View style={s.displayChoiceRow}>{orientationOptions.map(option=>{const selected=orientation===option.value;return <FeedbackPressable key={option.value} accessibilityRole="button" accessibilityState={{selected}} onPress={()=>onChange({orientation:option.value})} style={[s.displayChoice,{minHeight:56},selected&&s.displayChoiceSelected]}><Text style={[s.displayChoiceText,selected&&s.displayChoiceTextSelected]}>{option.label}</Text></FeedbackPressable>;})}</View>{!!orientationNotice&&<Text style={[s.sectionCaption,{color:C.orangeDark}]}>{orientationNotice}</Text>}<Text style={s.displaySettingsNote}>選擇後會立即套用並保存在本機；原生 App 會鎖定方向，Web 預覽則依瀏覽器視窗顯示。</Text><View style={[s.displaySettingsBlock,{marginTop:14}]}><Text style={s.displaySettingsTitle}>收銀畫面密度</Text><Text style={s.displaySettingsDescription}>依裝置尺寸調整收銀區、商品卡、字級及間距。</Text><View style={s.displayChoiceRow}>{options.map(option=>{const selected=density===option.value;return <FeedbackPressable key={option.value} accessibilityRole="button" accessibilityState={{selected}} onPress={()=>onChange({density:option.value})} style={[s.displayChoice,{minHeight:82},selected&&s.displayChoiceSelected]}><Text style={[s.displayChoiceText,selected&&s.displayChoiceTextSelected]}>{option.label}</Text><Text style={[s.displaySettingsDescription,{textAlign:"center",marginTop:5}]}>{option.detail}</Text></FeedbackPressable>;})}</View><Text style={s.displaySettingsNote}>舊資料缺少密度設定時預設使用標準尺寸。</Text></View><View style={[s.displaySettingsBlock,{marginTop:14}]}><Text style={s.displaySettingsTitle}>收銀畫面字級</Text><Text style={s.displaySettingsDescription}>調整收銀金額、明細與數字鍵文字；商品卡字級另行設定。</Text><View style={s.displayFontChoiceRow}>{([{value:"small",label:"小",preview:12},{value:"medium",label:"中",preview:16},{value:"large",label:"大",preview:20},{value:"extraLarge",label:"特大",preview:24},{value:"xxLarge",label:"超大",preview:28}] as const).map(option=>{const selected=cashierFontSize===option.value;return <FeedbackPressable key={option.value} accessibilityRole="button" accessibilityLabel={`收銀${option.label}字級`} accessibilityState={{selected}} onPress={()=>onChange({cashierFontSize:option.value})} style={[s.displayChoice,s.displayFontChoice,selected&&s.displayChoiceSelected]}><Text style={[s.displayChoiceText,selected&&s.displayChoiceTextSelected]}>{option.label}</Text><Text style={[s.displayFontPreview,{fontSize:option.preview,color:selected?C.orangeDark:C.muted}]}>Aa</Text></FeedbackPressable>;})}</View></View></View>;
}
function ModalHeader({title,subtitle,onClose,largeScreen=false}:{title:string;subtitle:string;onClose:()=>void;largeScreen?:boolean}){return <View style={[s.modalHeader,largeScreen&&{minHeight:82,paddingHorizontal:26}]}><View style={{flex:1}}><Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72} style={[s.modalTitle,largeScreen&&{fontSize:24}]}>{title}</Text>{!!subtitle&&<Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72} style={[s.sectionCaption,largeScreen&&{fontSize:15}]}>{subtitle}</Text>}</View><FeedbackPressable onPress={onClose} style={s.closeBtn}><Text style={{fontSize:20}}>×</Text></FeedbackPressable></View>}
function Summary({label,value,color,emphasized=false,fontScale=1,large=false}:{label:string;value:number;color:string;emphasized?:boolean;fontScale?:number;large?:boolean}){return <View style={[s.summaryItem,emphasized&&s.summaryItemEmphasized,large&&{minHeight:112,padding:16,borderRadius:12,borderWidth:0,backgroundColor:label==="找零"?"#E65B3D":label.startsWith("實收")?"#4C8790":"#214D78",justifyContent:"center"}]}><Text style={[s.summaryLabel,emphasized&&s.summaryLabelEmphasized,{fontSize:Math.round((emphasized?13:12)*fontScale)},large&&{fontSize:18,color:"white"}]}>{label}</Text><Text style={[s.summaryValue,emphasized&&s.summaryValueEmphasized,{color,fontSize:Math.round((emphasized?29:22)*fontScale)},large&&{fontSize:38,color:"white",marginTop:5}]}>{money(value)}</Text></View>}
function Field({label,value,onChange,placeholder,keyboardType}:{label:string;value:string;onChange:(v:string)=>void;placeholder:string;keyboardType?:any}){const Input=keyboardType==="numeric"||keyboardType==="number-pad"||keyboardType==="decimal-pad"||keyboardType==="phone-pad"?AppNumericInput:TextInput;return <View style={s.field}><Text style={s.fieldLabel}>{label}</Text><Input value={value} onChangeText={onChange} placeholder={placeholder} keyboardType={keyboardType} mode={keyboardType==="phone-pad"?"phone":keyboardType==="decimal-pad"?"decimal":"integer"} style={s.input}/></View>}
function ManageRow({name,detail,onEdit,onDelete,active,onToggle,variablePrice,onToggleVariablePrice,selectable=false,selected=false,onSelect,onRowPress,arrangementSelected=false}:{name:string;detail:string;onEdit:()=>void;onDelete?:()=>void;active?:boolean;onToggle?:(active:boolean)=>void;variablePrice?:boolean;onToggleVariablePrice?:(enabled:boolean)=>void;selectable?:boolean;selected?:boolean;onSelect?:()=>void;onRowPress?:()=>void;arrangementSelected?:boolean}){
  return <View style={[s.manageRow,(selected||arrangementSelected)&&{borderColor:C.orange,backgroundColor:C.pale}]}>
    {selectable&&<FeedbackPressable accessibilityRole="checkbox" accessibilityLabel={`選取${name}`} accessibilityState={{checked:selected}} onPress={onSelect} style={s.manageCheckbox}><Text style={[s.manageCheckboxMark,selected&&{color:"white",fontWeight:"900",backgroundColor:C.orange,borderColor:C.orange}]}>{selected?"✓":""}</Text></FeedbackPressable>}
    {onRowPress?<FeedbackPressable accessibilityRole="button" accessibilityState={{selected:arrangementSelected}} onPress={onRowPress} style={{flex:1,alignItems:"flex-start"}}><Text style={s.manageName}>{name}</Text><Text style={s.sectionCaption}>{detail}</Text></FeedbackPressable>:<View style={{flex:1}}><Text style={s.manageName}>{name}</Text><Text style={s.sectionCaption}>{detail}</Text></View>}
    {onToggle&&typeof active==="boolean"&&<View style={{minWidth:82,alignItems:"center"}}><Text style={{fontSize:10,fontWeight:"800",color:active?C.green:C.muted}}>{active?"販售中":"已售完"}</Text><Switch value={active} onValueChange={onToggle} trackColor={{false:"#D1CCC5",true:C.orange}} thumbColor="#FFFFFF" accessibilityRole="switch" accessibilityLabel={`${name}販售狀態`} accessibilityHint="關閉後從收銀點餐格與顧客 QR 菜單隱藏" /></View>}
    {onToggleVariablePrice&&typeof variablePrice==="boolean"&&<View style={{minWidth:66,alignItems:"center"}}><Text style={{fontSize:10,fontWeight:"800",color:variablePrice?C.orangeDark:C.muted}}>{variablePrice?"時價":"定價"}</Text><Switch value={variablePrice} onValueChange={onToggleVariablePrice} trackColor={{false:"#D1CCC5",true:C.orange}} thumbColor="#FFFFFF" accessibilityRole="switch" accessibilityLabel={`${name}時價`} /></View>}
    <FeedbackPressable onPress={onEdit} style={s.miniAction}><Text style={s.miniActionText}>編輯</Text></FeedbackPressable>
    {onDelete&&<FeedbackPressable accessibilityRole="button" accessibilityLabel={`刪除${name}`} onPress={onDelete} style={[s.miniAction,{backgroundColor:"#FFF0EE",borderColor:"#E4A49A"}]}><Text style={[s.miniActionText,{color:"#A12E25"}]}>刪除</Text></FeedbackPressable>}
  </View>;
}
const s=StyleSheet.create({
  incomingOrderAlert:{height:48,minHeight:48,alignSelf:"center",minWidth:156,marginLeft:4,paddingHorizontal:10,paddingVertical:5,borderRadius:10,borderWidth:2,flexDirection:"row",alignItems:"center",justifyContent:"center",gap:8},incomingOrderAlertActive:{backgroundColor:"#B42318",borderColor:"#FFD166"},incomingOrderAlertGreen:{backgroundColor:"#17834A",borderColor:"#BCE8CD"},incomingOrderAlertIdle:{backgroundColor:"#5B514B",borderColor:"#AFA49C"},incomingOrderLamp:{width:15,height:15,borderRadius:8,backgroundColor:"#AFA49C",borderWidth:1,borderColor:"white"},incomingOrderLampActive:{backgroundColor:"#FFD166",borderColor:"white"},incomingOrderAlertTitle:{color:"white",fontSize:13,fontWeight:"900"},incomingOrderAlertText:{color:"white",fontSize:11,fontWeight:"900"},
  pendingQrPill:{alignSelf:"center",marginLeft:"auto",marginRight:8,paddingHorizontal:11,paddingVertical:9,borderRadius:16,backgroundColor:"#FFF3E8",borderWidth:1,borderColor:"#FFD3BD"},pendingQrText:{color:"#963B17",fontWeight:"900",fontSize:12},
  headerActionProminent:{alignSelf:"center",minWidth:154,height:48,paddingHorizontal:14,borderRadius:13,borderWidth:1,borderColor:"#FFFFFF",borderLeftWidth:0,backgroundColor:"#FFFDF9",flexDirection:"row",alignItems:"center",justifyContent:"center",gap:8,marginLeft:6,shadowColor:"#81300F",shadowOffset:{width:0,height:3},shadowOpacity:0.18,shadowRadius:4,elevation:3},headerActionActive:{backgroundColor:"#FFE1D1",borderColor:"#FFD3BD"},headerActionIcon:{color:C.orange,fontSize:20,fontWeight:"900"},headerActionChevron:{color:C.orangeDark,fontSize:14,fontWeight:"900"},
  quickPriceBanner:{minHeight:66,flexDirection:"row",alignItems:"center",flexWrap:"wrap",gap:8,paddingVertical:8,paddingHorizontal:12,backgroundColor:"#FFF4EC",borderBottomWidth:1,borderColor:"#F0D2BF"},quickPriceBannerTitle:{fontSize:14,fontWeight:"900",color:C.orangeDark},quickPriceBannerText:{fontSize:11,fontWeight:"700",color:C.ink},quickPriceError:{fontSize:11,color:C.orangeDark,marginTop:2},quickPriceCancel:{paddingVertical:9,paddingHorizontal:12,borderRadius:9,backgroundColor:"white",borderWidth:1,borderColor:C.line},quickPriceCancelText:{fontSize:12,fontWeight:"800",color:C.ink},quickPriceCommit:{paddingVertical:10,paddingHorizontal:13,borderRadius:9,backgroundColor:C.orange},quickPriceCommitText:{fontSize:12,fontWeight:"900",color:"white"},priceEditorFrame:{width:"100%",alignItems:"center"},quickPriceDialog:{width:"92%",maxWidth:440,padding:22,gap:10},quickPriceInput:{width:"100%",height:54,paddingHorizontal:14,borderWidth:1,borderColor:C.line,borderRadius:12,backgroundColor:"#FFFEFC",fontSize:22,fontWeight:"900",color:C.ink},
  bulkDeleteDialog:{width:"92%",maxWidth:440,padding:22,gap:10},bulkDeleteActions:{flexDirection:"row",justifyContent:"flex-end",alignItems:"center",gap:10,marginTop:12},catalogBack:{alignSelf:"flex-start",marginHorizontal:18,marginTop:10,marginBottom:2,paddingVertical:8,paddingHorizontal:12,borderRadius:10,backgroundColor:"#FFF4EC",borderWidth:1,borderColor:"#F3D8C8"},catalogBackText:{color:C.orangeDark,fontWeight:"900",fontSize:14},catalogMenu:{gap:10,paddingBottom:14},catalogMenuItem:{minHeight:76,padding:15,borderRadius:14,borderWidth:1,borderColor:C.line,backgroundColor:"#FFFEFC",flexDirection:"row",alignItems:"center",gap:12},catalogMenuTitle:{color:C.ink,fontWeight:"900",fontSize:17,marginBottom:4},managementToolbar:{flexDirection:"row",alignItems:"center",gap:8,marginBottom:10,padding:9,borderRadius:12,backgroundColor:"#FFF8F2",borderWidth:1,borderColor:"#F0DFD2"},managementSelectAll:{paddingVertical:9,paddingHorizontal:13,borderRadius:9,backgroundColor:"#FFF",borderWidth:1,borderColor:"#E9C7B4"},managementSelectText:{color:C.orangeDark,fontWeight:"800",fontSize:13},managementCount:{flex:1,textAlign:"center",color:C.muted,fontSize:12,fontWeight:"700"},managementDelete:{paddingVertical:9,paddingHorizontal:12,borderRadius:9,backgroundColor:"#FCECE5"},managementDeleteText:{color:C.orangeDark,fontWeight:"900",fontSize:12},manageCheckbox:{width:30,height:36,alignItems:"center",justifyContent:"center",marginRight:7},manageCheckboxMark:{width:22,height:22,overflow:"hidden",borderWidth:1.5,borderColor:C.line,borderRadius:6,backgroundColor:"#FFF",textAlign:"center",textAlignVertical:"center",fontSize:14,fontWeight:"900",color:"#FFF"},
  root:{flex:1,backgroundColor:C.cream},loading:{flex:1,backgroundColor:C.cream,alignItems:"center",justifyContent:"center",gap:12},error:{color:C.orangeDark},
  header:{height:66,backgroundColor:C.orange,flexDirection:"row",alignItems:"center",justifyContent:"space-between",paddingHorizontal:14},headerLarge:{height:82,paddingHorizontal:12,gap:6},headerRemote:{minHeight:48,height:48,alignSelf:"center",flexDirection:"row",alignItems:"center",justifyContent:"center",gap:8,paddingHorizontal:8,borderRadius:11,backgroundColor:"rgba(255,255,255,.16)",borderWidth:1,borderColor:"rgba(255,255,255,.5)"},headerRemoteLamp:{width:13,height:13,borderRadius:7,borderWidth:1,borderColor:"white"},headerRemoteText:{color:"white",fontSize:12,fontWeight:"900",flexShrink:1,textAlign:"center"},headerClock:{minWidth:140,height:48,alignSelf:"center",alignItems:"flex-end",justifyContent:"center",marginLeft:6,paddingRight:16},brand:{width:180,flexDirection:"row",alignItems:"center",gap:10},logoImage:{width:40,height:40,borderRadius:12},brandTitle:{fontSize:17,fontWeight:"900",color:"white"},brandSub:{fontSize:10,color:"#FFE2D2",marginTop:2},categoryBar:{height:58,backgroundColor:C.orange,borderRadius:10,overflow:"hidden",marginBottom:8},categoryScroller:{flex:1},catTab:{minWidth:150,paddingHorizontal:20,justifyContent:"center",alignItems:"center",borderLeftWidth:StyleSheet.hairlineWidth,borderLeftColor:"rgba(255,255,255,.17)"},catActive:{backgroundColor:"rgba(255,255,255,.17)"},catText:{color:"#FFE9DD",fontSize:18,fontWeight:"800",textAlign:"center"},catTextActive:{color:"white"},headerAction:{minWidth:104,height:48,alignSelf:"center",alignItems:"center",justifyContent:"center",borderLeftWidth:1,borderLeftColor:"rgba(255,255,255,.25)"},headerActionText:{color:"white",fontWeight:"800",fontSize:14},
  adminSide:{width:154,flexGrow:0,flexShrink:0,maxWidth:154,backgroundColor:"#FFF9F4",paddingHorizontal:10,paddingVertical:10,borderRightWidth:1,borderColor:C.line},adminTitle:{fontSize:14,fontWeight:"900",color:C.ink,marginBottom:10,paddingHorizontal:4},adminItem:{backgroundColor:"white",borderWidth:1,borderColor:C.line,paddingVertical:11,paddingHorizontal:9,borderRadius:9,overflow:"hidden",position:"relative",flexDirection:"row",gap:7,alignItems:"center",justifyContent:"space-between",marginBottom:7},adminLockedOverlay:{position:"absolute",left:0,right:0,top:0,bottom:0,backgroundColor:"rgba(0,0,0,0.4)",alignItems:"flex-end",justifyContent:"center",paddingHorizontal:9},adminLockedText:{color:"#FFFFFF",fontSize:10,fontWeight:"900"},adminLabel:{color:C.ink,fontWeight:"700",fontSize:12},adminArrow:{fontSize:15,color:C.orange},localOnly:{color:C.green,fontWeight:"700",fontSize:10,marginTop:8},body:{flex:1,flexDirection:"row",minHeight:0},
  cartPanel:{backgroundColor:"#FBFAF8",borderRightWidth:1,borderColor:C.line,padding:14,minHeight:0},cartHead:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",paddingBottom:12,borderBottomWidth:1,borderColor:C.line},cartTitle:{fontSize:18,fontWeight:"800",color:C.ink},sectionCaption:{fontSize:11,color:C.muted,marginTop:3},modeSwitch:{flexDirection:"row",borderRadius:9,backgroundColor:"#ECE9E4",padding:3},modeBtn:{paddingVertical:6,paddingHorizontal:10,borderRadius:7},modeSelected:{backgroundColor:"white",borderWidth:1,borderColor:C.orange},modeText:{fontSize:15,color:C.muted,fontWeight:"800"},modeTextSelected:{color:C.orangeDark},tableBar:{flexDirection:"row",alignItems:"center",gap:7,paddingVertical:9,borderBottomWidth:1,borderColor:C.line},tableLabel:{fontSize:11,fontWeight:"700",color:C.muted},tableChip:{borderRadius:8,borderWidth:1,borderColor:C.line,paddingHorizontal:10,paddingVertical:6,marginRight:6,backgroundColor:"white"},tableSelected:{borderColor:C.orange,backgroundColor:C.pale},tableText:{fontSize:11,color:C.muted,fontWeight:"700"},tableTextSelected:{color:C.orangeDark},cartList:{flex:1,minHeight:0},cartRow:{borderBottomWidth:1,borderColor:C.line,paddingVertical:5},cartItem:{flexDirection:"row",alignItems:"center",gap:8,minWidth:0},cartName:{fontSize:12,fontWeight:"800",color:C.ink,flexShrink:1,width:"100%"},cartMods:{fontSize:10,color:C.muted,marginTop:2,flexShrink:1},cartPrice:{fontSize:12,fontWeight:"800",color:C.orangeDark},qtyActions:{flexDirection:"row",alignItems:"center",justifyContent:"flex-end",gap:10,marginTop:5},qtyCircle:{width:25,height:25,borderRadius:13,borderWidth:1,borderColor:C.line,backgroundColor:"white",alignItems:"center",justifyContent:"center"},qtyGlyph:{fontSize:15,color:C.orangeDark,fontWeight:"800"},qty:{fontSize:12,fontWeight:"800",color:C.ink},empty:{flex:1,alignItems:"center",justifyContent:"center",padding:24,gap:7},emptyTitle:{fontSize:14,fontWeight:"800",color:C.ink},phoneRow:{paddingVertical:5,borderTopWidth:1,borderColor:C.line,gap:5},pickupRow:{paddingVertical:9,borderTopWidth:1,borderColor:C.line,flexDirection:"row",justifyContent:"space-between",alignItems:"center"},pickupValue:{color:C.orangeDark,fontWeight:"800",fontSize:12},pickupInput:{minWidth:90,paddingVertical:4,paddingHorizontal:8,borderRadius:7,borderWidth:1,borderColor:C.line,backgroundColor:"white",textAlign:"right",fontSize:12,color:C.orangeDark,fontWeight:"800"},totalArea:{paddingVertical:8,flexDirection:"row",justifyContent:"space-between",alignItems:"center"},total:{fontSize:24,fontWeight:"900",color:C.ink},checkoutButton:{height:54,backgroundColor:"#E56E68",borderRadius:14,alignItems:"center",justifyContent:"center",marginTop:5},
  productsPanel:{flex:1,paddingHorizontal:16,paddingTop:14,paddingBottom:8,minWidth:0},portraitOrderControls:{gap:5,marginBottom:4},portraitModeSwitch:{flexDirection:"row",gap:8},portraitModeButton:{flex:1,minHeight:46,alignItems:"center",justifyContent:"center",borderWidth:1,borderColor:C.line,borderRadius:8,backgroundColor:"#ECE9E4"},portraitTableBar:{flexDirection:"row",alignItems:"center",gap:6,minHeight:34},portraitPhoneRow:{flexDirection:"row",alignItems:"center",gap:8,minHeight:40},portraitCheckoutBar:{minHeight:58,marginTop:4,paddingHorizontal:10,paddingVertical:6,borderRadius:11,borderWidth:1,borderColor:"#E8D9CA",backgroundColor:"#FFFDF9",flexDirection:"row",alignItems:"center",gap:10},portraitCheckoutCount:{fontSize:11,fontWeight:"700",color:C.muted},portraitCheckoutTotal:{fontSize:18,fontWeight:"900",color:C.orangeDark,marginTop:1},portraitCheckoutButton:{minHeight:42,paddingHorizontal:14,alignItems:"center",justifyContent:"center",borderRadius:9,backgroundColor:C.orange},portraitCheckoutButtonText:{color:"white",fontSize:14,fontWeight:"900"},sectionTop:{height:48,flexDirection:"row",alignItems:"center",justifyContent:"space-between",marginBottom:10},sectionTitle:{fontSize:18,fontWeight:"900",color:C.ink},addProduct:{backgroundColor:C.orange,borderRadius:10,paddingVertical:9,paddingHorizontal:13},gridWrap:{flex:1,minHeight:0},grid:{paddingBottom:4},productCard:{padding:4,flexDirection:"column",alignItems:"stretch",position:"relative",gap:2,borderWidth:1,borderColor:"#E2D8CD",borderRadius:10,backgroundColor:"#FFFEFC",shadowColor:"#5D4534",shadowOffset:{width:0,height:1},shadowOpacity:0.1,shadowRadius:2,elevation:1},productCardWithPhoto:{flexDirection:"row",alignItems:"stretch"},productQtyBadge:{position:"absolute",top:4,right:4,minWidth:23,height:23,paddingHorizontal:4,borderRadius:12,alignItems:"center",justifyContent:"center",backgroundColor:C.orange,borderWidth:1,borderColor:"white",zIndex:3},productQtyBadgeText:{color:"white",fontSize:10,fontWeight:"900"},productPhoto:{width:"100%",height:"56%",borderTopLeftRadius:8,borderTopRightRadius:8,overflow:"hidden"},productPhotoSide:{width:"36%",height:"100%",borderTopLeftRadius:8,borderBottomLeftRadius:8,borderTopRightRadius:0,flexShrink:0},foodIconLarge:{flex:1,alignItems:"center",justifyContent:"center"},productImage:{width:"100%",height:"100%",resizeMode:"cover"},productInfo:{flex:1,width:"100%",backgroundColor:"white",paddingHorizontal:9,paddingVertical:6,borderBottomLeftRadius:8,borderBottomRightRadius:8,justifyContent:"space-between",minHeight:0},productInfoWithPhoto:{width:0,flex:1,paddingHorizontal:6,paddingVertical:4,borderBottomLeftRadius:0,borderTopRightRadius:8,borderBottomRightRadius:8,justifyContent:"space-between",gap:2},productInfoTight:{paddingHorizontal:3,paddingVertical:1},productInfoNoImage:{alignItems:"center",justifyContent:"center",gap:5,paddingHorizontal:8,borderRadius:8},productName:{fontSize:12,fontWeight:"900",color:C.ink,minWidth:0,flexShrink:1},productNameTight:{fontSize:9,lineHeight:11},productFoot:{width:"100%",flexDirection:"row",alignItems:"center",justifyContent:"space-between",marginTop:2},productPrice:{fontSize:14,color:C.orangeDark,fontWeight:"900"},productPriceTight:{fontSize:9,lineHeight:10},quickAdd:{fontSize:17,color:C.orange,fontWeight:"900"},quickAddTight:{fontSize:10,lineHeight:10},
  scrim:{flex:1,backgroundColor:"rgba(33,29,25,.48)",justifyContent:"center",alignItems:"center",padding:12},modalFrame:{width:780,maxWidth:"100%",maxHeight:"94%"},scrimFullScreen:{padding:0},checkoutFramePhone:{width:"100%",height:"100%",maxWidth:"100%",maxHeight:"100%"},checkoutFrameTablet:{height:"92%"},checkoutCardPhone:{flex:1,width:"100%",height:"100%",maxHeight:"100%",borderRadius:0},modalCard:{backgroundColor:"#FFFDF9",borderRadius:18,overflow:"hidden",maxHeight:"100%"},wideModal:{width:"100%",maxWidth:1100},successCard:{width:"100%",maxWidth:440,padding:24,alignItems:"center",gap:13},successMark:{width:62,height:62,borderRadius:31,backgroundColor:"#E7F2E8",alignItems:"center",justifyContent:"center"},successMarkText:{color:C.green,fontSize:34,fontWeight:"900"},successTitle:{fontSize:24,fontWeight:"900",color:C.ink},successThanks:{fontSize:15,lineHeight:22,color:C.muted,textAlign:"center"},successInfo:{width:"100%",borderRadius:12,backgroundColor:C.cream,padding:14,gap:9},successInfoRow:{flexDirection:"row",justifyContent:"space-between",gap:8},successInfoLabel:{fontSize:13,color:C.muted},successInfoValue:{fontSize:14,fontWeight:"900",color:C.ink},successNote:{fontSize:11,color:C.muted,textAlign:"center"},modalHeader:{minHeight:68,flexDirection:"row",alignItems:"center",paddingHorizontal:18,borderBottomWidth:1,borderColor:C.line},modalTitle:{fontSize:19,fontWeight:"900",color:C.ink},closeBtn:{width:38,height:38,borderRadius:19,backgroundColor:C.gray,alignItems:"center",justifyContent:"center"},modalScroll:{maxHeight:450,paddingHorizontal:18},modalBottom:{padding:16,borderTopWidth:1,borderColor:C.line,flexDirection:"row",alignItems:"center",justifyContent:"space-between"},priceLarge:{fontSize:24,fontWeight:"900",color:C.orangeDark},primaryBtn:{backgroundColor:C.orange,borderRadius:11,minHeight:46,minWidth:140,paddingHorizontal:18,alignItems:"center",justifyContent:"center"},primaryText:{color:"white",fontSize:15,fontWeight:"900"},
	  groupBlock:{paddingVertical:9,borderBottomWidth:1,borderColor:C.line},groupHeader:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",marginBottom:6},groupName:{fontSize:14,fontWeight:"900",color:C.ink},groupRule:{fontSize:10,color:C.muted},optionGrid:{flexDirection:"row",flexWrap:"wrap",gap:6},optionCard:{borderWidth:1,borderColor:C.line,borderRadius:8,backgroundColor:"white",paddingHorizontal:4,paddingVertical:4,justifyContent:"center"},optionSelected:{borderWidth:2,borderColor:C.orange,backgroundColor:C.pale},optionLimitReached:{backgroundColor:"#F2F2F2",borderColor:"#D9D9D9",opacity:0.56},optionSelect:{minHeight:36,flexDirection:"column",alignItems:"center",justifyContent:"center",gap:1},optionCheckRow:{width:"100%",height:15,alignItems:"flex-start",paddingLeft:1},checkMark:{width:14,height:14,borderRadius:7,borderWidth:1,borderColor:C.line,alignItems:"center",justifyContent:"center"},checkSelected:{borderColor:C.orange,backgroundColor:C.orange},optionName:{fontSize:10,lineHeight:12,fontWeight:"700",color:C.ink,width:"100%",textAlign:"center"},optionNameSelected:{color:C.orangeDark},optionPrice:{fontSize:9,lineHeight:11,color:C.muted},optionQty:{flexDirection:"row",alignItems:"center",justifyContent:"center",gap:8,paddingTop:4},smallQty:{width:22,height:22,borderRadius:7,backgroundColor:"white",borderWidth:1,borderColor:C.line,alignItems:"center",justifyContent:"center"},
	  payHeader:{height:64,flexDirection:"row",alignItems:"center",gap:13,paddingHorizontal:16,borderBottomWidth:1,borderColor:C.line},payHeaderPhone:{gap:4,paddingHorizontal:6},receiptAutoControl:{flexDirection:"row",alignItems:"center",justifyContent:"center",gap:5,minHeight:40,paddingHorizontal:9,borderWidth:1,borderColor:C.line,borderRadius:10,backgroundColor:"#FFFEFC"},receiptAutoLabel:{color:C.ink,fontSize:11,fontWeight:"800"},backBtn:{width:34,height:38,alignItems:"center",justifyContent:"center"},backBtnPhone:{width:24},pickupPillButton:{borderWidth:1,borderColor:C.line,paddingHorizontal:14,paddingVertical:10,borderRadius:9,backgroundColor:"#FFFEFC",alignItems:"center",justifyContent:"center"},pickupPill:{borderWidth:1,borderColor:C.line,paddingHorizontal:14,paddingVertical:10,color:C.ink,fontWeight:"800",fontSize:16},ordersPill:{backgroundColor:C.pale,paddingHorizontal:12,paddingVertical:9,borderRadius:20},ordersPillText:{color:C.orangeDark,fontWeight:"800",fontSize:12},
	  paymentBody:{flex:1,minHeight:0,flexDirection:"row"},payLeft:{width:"29%",backgroundColor:"#F2F0EC",padding:14,borderRightWidth:1,borderColor:C.line},payCartHead:{flexDirection:"row",justifyContent:"space-between",alignItems:"center",paddingBottom:10,borderBottomWidth:1,borderColor:C.line},payLine:{flexDirection:"row",alignItems:"center",paddingVertical:6,borderBottomWidth:1,borderColor:"#E5E2DD",gap:5},noteInput:{height:37,borderTopWidth:1,borderBottomWidth:1,borderColor:C.line,marginVertical:8,paddingHorizontal:7,fontSize:11},payTotalLeft:{flexDirection:"row",alignItems:"center",justifyContent:"space-between"},payRight:{flex:1,padding:14,minWidth:0},summaryRow:{flexDirection:"row",borderBottomWidth:1,borderColor:C.line,paddingBottom:8},summaryItem:{flex:1,paddingHorizontal:8,borderRightWidth:1,borderColor:C.line},summaryItemEmphasized:{flex:1.35},summaryLabel:{fontSize:12,color:C.muted},summaryLabelEmphasized:{fontSize:13,fontWeight:"800"},summaryValue:{fontSize:22,fontWeight:"900",marginTop:3},summaryValueEmphasized:{fontSize:29,marginTop:4},
	  paymentBodyPhone:{flexDirection:"column",minHeight:0},payLeftPhone:{width:"100%",height:"22%",minHeight:118,maxHeight:190,flex:0,padding:8,borderRightWidth:0,borderBottomWidth:1},payRightPhone:{flex:1,padding:8,minHeight:0},keyAndConfirmPhone:{flex:1,minHeight:0,flexDirection:"row",alignItems:"stretch",gap:6},keypadAreaPhone:{flex:1.55,minWidth:0,minHeight:0,width:undefined,alignSelf:"stretch",gap:4},cashShortcutRowPhone:{height:30},keypadPhone:{flex:1,minHeight:0,height:undefined,gap:4},keyRowPhone:{flex:1,minHeight:30,height:undefined},keyPhone:{flex:1,minHeight:30,height:undefined,maxHeight:undefined},confirmColumnPhone:{flex:1,minWidth:0,minHeight:0,flexDirection:"column",alignItems:"stretch",gap:4},amountInfoPhone:{width:"100%",flex:0,minHeight:45,padding:5},confirmBtnPhone:{width:"100%",minHeight:48,flex:1},
	  payRightShort:{padding:7},summaryRowShort:{paddingBottom:3},keyAndConfirmShort:{gap:7},keypadAreaShort:{flex:1,height:180,gap:4,alignSelf:"center"},cashShortcutRowShort:{height:28},keypadShort:{height:148,gap:4},keyRowShort:{height:34},keyShort:{height:34,minHeight:34,maxHeight:34},confirmColumnShort:{gap:4},amountInfoShort:{minHeight:62,padding:8},
	  displaySettingsPanel:{padding:14,marginBottom:12,borderWidth:1,borderColor:C.line,borderRadius:10,backgroundColor:"#FBFAF8",gap:12},displaySettingsPanelHeader:{gap:3},displaySettingsBlock:{gap:7,paddingBottom:14,borderBottomWidth:1,borderColor:C.line},displaySettingsTitle:{fontSize:14,fontWeight:"900",color:C.ink},displaySettingsDescription:{fontSize:12,color:C.muted},displayChoiceRow:{flexDirection:"row",gap:10},displayChoice:{flex:1,minHeight:48,borderWidth:1,borderColor:C.line,borderRadius:10,backgroundColor:"white",alignItems:"center",justifyContent:"center",padding:8},displayChoiceSelected:{borderColor:C.orange,backgroundColor:C.pale},displayChoiceText:{fontSize:13,color:C.muted,fontWeight:"800"},displayChoiceTextSelected:{color:C.orangeDark},displayFontChoiceRow:{flexDirection:"row",flexWrap:"wrap",gap:7},displayFontChoice:{flex:1,minWidth:56,minHeight:68},displayFontPreview:{fontWeight:"900"},displaySettingsNote:{fontSize:11,color:C.muted,lineHeight:17},
	  discountInvoiceRow:{flexDirection:"row",alignItems:"stretch",gap:6,minHeight:86},discountToggle:{flex:1,minWidth:0,minHeight:68,paddingHorizontal:8,paddingVertical:6,flexDirection:"row",alignItems:"center",justifyContent:"center",gap:8,borderRadius:9,borderWidth:1,borderColor:"#E5D8C8",backgroundColor:"#FFF4EC"},discountToggleText:{color:C.orangeDark,fontSize:12,fontWeight:"900"},discountPanel:{padding:8,gap:6},discountChoices:{flexDirection:"row",alignItems:"stretch",gap:6},discountModalBackdrop:{flex:1,backgroundColor:"rgba(33,29,25,.58)",alignItems:"center",justifyContent:"center",padding:16},discountModalCard:{width:"100%",maxWidth:520,borderRadius:16,borderWidth:1,borderColor:C.line,backgroundColor:"#FFFDF9",padding:16,gap:14},discountModalHeader:{flexDirection:"row",alignItems:"center",justifyContent:"space-between"},discountModalTitle:{fontSize:18,fontWeight:"900",color:C.ink},discountModalChoices:{flexDirection:"row",gap:8},discountModalChoice:{flex:1,minWidth:0,minHeight:48,paddingHorizontal:8,borderRadius:9,borderWidth:1,borderColor:"#E5D8C8",backgroundColor:"#FFF0E8",alignItems:"center",justifyContent:"center"},discountModalInput:{minHeight:48,borderWidth:1,borderColor:C.line,borderRadius:9,paddingHorizontal:12,color:C.ink,fontSize:16,backgroundColor:"white"},discountModalActions:{flexDirection:"row",gap:8},discountChoice:{flex:1,minWidth:0,minHeight:36,paddingHorizontal:6,borderRadius:8,borderWidth:1,borderColor:"#E5D8C8",backgroundColor:"#FFF0E8",alignItems:"center",justifyContent:"center"},discountChoiceActive:{backgroundColor:C.orange,borderColor:C.orange},discountChoiceText:{color:C.orangeDark,fontSize:12,fontWeight:"900"},discountChoiceTextActive:{color:"white"},discountAmountInput:{flex:1,minWidth:96,minHeight:36,borderWidth:1,borderColor:C.line,borderRadius:8,paddingHorizontal:8,color:C.ink,fontSize:12,backgroundColor:"white"},discountSummary:{flexDirection:"row",justifyContent:"space-between",gap:8},discountOriginal:{flex:1,color:C.muted,fontSize:10},discountPayable:{color:C.orangeDark,fontSize:11,fontWeight:"900"},payMethodGrid:{width:"100%",gap:5},payMethodRow:{flexDirection:"row",gap:5},payMethodButton:{flex:1,minWidth:0,minHeight:36,paddingHorizontal:5,borderRadius:8,borderWidth:1,borderColor:C.line,backgroundColor:"white",alignItems:"center",justifyContent:"center"},payMethodButtonActive:{backgroundColor:C.orange,borderColor:C.orange},payMethodText:{color:C.muted,fontWeight:"800",textAlign:"center"},payMethodTextActive:{color:"white"},
  keyAndConfirm:{flex:1,flexDirection:"row",gap:12,minHeight:0},keypadArea:{flex:1.4,minWidth:0,gap:5,height:232,maxHeight:"100%",alignSelf:"center",justifyContent:"center"},cashShortcutRow:{height:36,flexDirection:"row",gap:6},cashShortcut:{flex:1,borderRadius:7,borderWidth:1,borderColor:"#E5D8C8",backgroundColor:"#FBF7F1",alignItems:"center",justifyContent:"center"},cashShortcutEmphasis:{borderColor:"#EEC3AE",backgroundColor:"#FFF0E8"},cashShortcutText:{fontSize:12,color:"#51463D",fontWeight:"800"},cashShortcutTextEmphasis:{color:C.orangeDark},keypad:{height:188,gap:4},keyRow:{height:44,flexDirection:"row",gap:4},key:{flex:1,height:44,minHeight:44,maxHeight:44,backgroundColor:"rgba(255,252,247,0.88)",alignItems:"center",justifyContent:"center",borderRadius:9,borderWidth:1,borderColor:"rgba(232,218,200,0.78)",shadowColor:"#2D241B",shadowOffset:{width:0,height:1},shadowOpacity:0.08,shadowRadius:2,elevation:1},keyUtility:{backgroundColor:"#F3EADF"},keyText:{fontSize:16,color:"#51463D",fontWeight:"800"},keyUtilityText:{fontSize:13,color:C.muted},confirmColumn:{flex:2.6,minWidth:0,justifyContent:"space-between",gap:6},checkoutAmountAction:{width:"100%",minHeight:94,backgroundColor:"#D8463E",borderWidth:0,borderRadius:12,paddingHorizontal:14,paddingVertical:9,flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:10,shadowColor:"#8A1F1B",shadowOffset:{width:0,height:2},shadowOpacity:0.18,shadowRadius:4,elevation:3},checkoutAmountDetails:{flex:1,minWidth:0,justifyContent:"center"},checkoutAmountConfirm:{minWidth:84,minHeight:62,paddingHorizontal:12,borderRadius:9,backgroundColor:"rgba(255,255,255,0.18)",alignItems:"center",justifyContent:"center",borderWidth:1,borderColor:"rgba(255,255,255,0.3)"},checkoutAmountConfirmTitle:{fontSize:19,color:"white",fontWeight:"900"},checkoutAmountConfirmSub:{fontSize:14,color:"white",fontWeight:"800",marginTop:2},checkoutAmountDisabled:{backgroundColor:"#A3A3A3",opacity:0.9},checkoutAmountPressed:{backgroundColor:"#2F9258",borderColor:"#BDE8CB",borderWidth:2,transform:[{scale:0.99}]},amountInfo:{width:"100%",flex:0,minHeight:54,backgroundColor:"#FFFDF9",borderWidth:1,borderColor:"#E8D9CA",borderRadius:10,paddingHorizontal:10,paddingVertical:6,justifyContent:"center",shadowColor:"#8A5A35",shadowOffset:{width:0,height:2},shadowOpacity:0.09,shadowRadius:4,elevation:2},amountInput:{fontSize:31,fontWeight:"900",color:C.orangeDark,marginTop:7},changeInfo:{fontSize:13,fontWeight:"900",marginTop:6},confirmBtn:{flex:1,backgroundColor:"#484848",alignItems:"center",justifyContent:"center",borderRadius:8},confirmDisabled:{backgroundColor:"#858585"},confirmTitle:{fontSize:18,color:"white",fontWeight:"900"},confirmSub:{fontSize:12,color:"#E5E5E5",marginTop:5},
  addRow:{padding:13,backgroundColor:C.pale,borderRadius:10,marginVertical:8,alignItems:"center"},addRowText:{color:C.orangeDark,fontWeight:"900",fontSize:14},manageRow:{minHeight:58,flexDirection:"row",alignItems:"center",gap:7,paddingHorizontal:8,paddingVertical:8,marginVertical:4,borderWidth:1,borderColor:C.line,borderRadius:11,backgroundColor:"white"},manageName:{fontSize:14,fontWeight:"800",color:C.ink},miniAction:{paddingHorizontal:11,paddingVertical:7,borderRadius:8,backgroundColor:"#F0EFED"},miniActionText:{fontSize:11,fontWeight:"800",color:C.ink},orderCard:{padding:12,borderBottomWidth:1,borderColor:C.line},orderHeader:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",marginBottom:6},orderNum:{fontWeight:"900",color:C.ink,fontSize:13},orderDetail:{fontSize:11,color:C.muted,marginVertical:2},orderTotal:{fontWeight:"900",color:C.orangeDark,fontSize:15},
  backupSection:{paddingVertical:16,gap:10},backupHeading:{fontSize:17,fontWeight:"900",color:C.ink},backupDescription:{fontSize:13,color:C.muted,lineHeight:20},backupAction:{alignSelf:"flex-start",minWidth:190},backupNotice:{fontSize:12,color:C.green,fontWeight:"700",lineHeight:18},backupWarning:{fontSize:11,color:C.orangeDark,lineHeight:18,marginTop:8},formScroll:{paddingHorizontal:18,paddingVertical:10,maxHeight:440},field:{marginBottom:12},fieldLabel:{fontSize:12,fontWeight:"800",color:C.ink,marginBottom:6},input:{height:42,borderWidth:1,borderColor:C.line,borderRadius:9,backgroundColor:"white",paddingHorizontal:11,fontSize:13,color:C.ink},multiline:{height:115,textAlignVertical:"top",paddingTop:10},formChips:{flexDirection:"row",flexWrap:"wrap",marginBottom:12,marginTop:5},secondaryBtn:{minHeight:40,backgroundColor:"#F0EFED",borderRadius:9,paddingHorizontal:13,alignItems:"center",justifyContent:"center",marginVertical:6},secondaryText:{fontSize:12,color:C.ink,fontWeight:"800"},formFooter:{flexDirection:"row",justifyContent:"flex-end",gap:8,borderTopWidth:1,borderColor:C.line,padding:14},
  cashKeypadAreaLarge:{flex:2.1,height:322},cashKeypadAreaShortLarge:{flex:2.1,height:250},cashKeypadAreaPhone:{minHeight:226},
  cashKeypadLarge:{height:276},cashKeypadShortLarge:{height:216},cashKeypadPhone:{flex:1,minHeight:0},
  cashKeyRowLarge:{height:66},cashKeyRowShortLarge:{height:51},cashKeyRowPhone:{minHeight:45},
  cashKeyLarge:{height:66,minHeight:66,maxHeight:66},cashKeyShortLarge:{height:51,minHeight:51,maxHeight:51},cashKeyPhone:{minHeight:45},
  payLineLarge:{paddingVertical:11,gap:8},payCartNameLarge:{fontSize:22,lineHeight:29,fontWeight:"900"},payCartModsLarge:{fontSize:14,lineHeight:18,marginTop:4},payCartPriceLarge:{fontSize:22,fontWeight:"900"},
  cashKeypadAreaLargeAligned:{height:"100%",alignSelf:"stretch",justifyContent:"flex-start"},cashKeypadLargeExpanded:{flex:1,height:undefined},cashKeyRowLargeExpanded:{flex:1,height:undefined},cashKeyLargeExpanded:{flex:1,height:"100%",minHeight:0,maxHeight:"100%"},
  confirmColumnNarrow:{flex:1.9,minWidth:0},amountInfoNarrow:{paddingHorizontal:9},

  cartActionRow:{flexDirection:"row",gap:6,marginVertical:8},portraitCartActions:{flexDirection:"row",gap:6,marginTop:4,marginBottom:4},
  cartActionButton:{flex:1,minWidth:0,minHeight:38,paddingHorizontal:5,borderRadius:8,alignItems:"center",justifyContent:"center",borderWidth:1},
  cartHoldButton:{backgroundColor:"#FFF0E8",borderColor:"#F3D0BE"},cartHeldButton:{backgroundColor:"#F4F0E9",borderColor:C.line},cartClearButton:{backgroundColor:"#FFF7F4",borderColor:"#E9C7B4"},
  cartActionText:{fontSize:10,fontWeight:"900",color:C.ink},cartHoldText:{color:C.orangeDark},cartClearText:{color:C.orangeDark},cartActionDisabled:{opacity:0.42},
});
