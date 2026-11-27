import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, AppState, FlatList, Image, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StatusBar, StyleSheet, Switch, Text, TextInput, View, useWindowDimensions } from "react-native";
import * as ImagePicker from "expo-image-picker";
import * as Notifications from "expo-notifications";
import * as ScreenOrientation from "expo-screen-orientation";
import { File, Paths } from "expo-file-system";
import { mergeProductSpreadsheet } from "@/lib/pos/product-catalog-spreadsheet";
import { filterModifierProductsByCategory, syncModifierGroupProducts, toggleModifierCategorySelection, UNASSIGNED_PRODUCT_CATEGORY_ID } from "@/lib/pos/modifier-products";
import { exportProductWorkbook, selectProductWorkbook } from "@/lib/pos/product-catalog-files";
import { cartTotal, lineTotal, money } from "@/lib/pos/types";
import { applyCashKeypadInput } from "@/lib/pos/payment-input";
import { findOpenAttendanceRecord, generateEmployeeCardNumber } from "@/lib/pos/attendance";
import type { AttendanceRecord, CartLine, Category, CashDrawerOperation, Choice, DiningMode, MerchantProfile, ModifierGroup, Order, PosState, PrinterDevice, Product, ScreenOrientationPreference } from "@/lib/pos/types";
import { createDefaultMerchantProfile, createDefaultProductDisplayPreferences, createDefaultPrinterSettings, createDefaultScreenDisplayPreferences } from "@/lib/pos/types";
import { getPosLayoutMetrics } from "@/lib/pos/screen-layout";
import { initLocalDatabase, saveLocalState } from "@/lib/pos/database";
import { restorePosBackup, savePosBackupToLocalFolder, selectPosBackup } from "@/lib/pos/backup-files";
import { emailPosBackup } from "@/lib/pos/backup-email";
import { SalesDocuments } from "@/components/pos/SalesDocuments";
import { HandoverReport } from "@/components/pos/HandoverReport";
import { AccountManagement } from "@/components/pos/AccountManagement";
import { PrinterManagement } from "@/components/pos/PrinterManagement";
import { printConfiguredOrder, sendCashDrawerPulse, summarizePrinterJobs } from "@/lib/pos/printer-jobs";
import { getPrinterErrorMessage, showPrinterErrorAlert } from "@/lib/pos/printer-error-alert";
import { notifyNewQrOrder, prepareQrOrderAlertChannel } from "@/lib/pos/qr-order-alert";
import { FeatureAuthorizationModal } from "@/components/pos/FeatureAuthorizationModal";
import { EInvoiceSettings } from "@/components/pos/EInvoiceSettings";
import { EmployeeAccessGate } from "@/components/pos/EmployeeAccessGate";
import { EmployeeAttendancePanel } from "@/components/pos/EmployeeAttendancePanel";
import { getFeatureAuthorizationForPanel, type FeatureAuthorizationId } from "@/lib/pos/feature-authorization";
import { hasLocalFeatureActivation } from "@/lib/pos/feature-license";
import { QrOrders } from "@/components/pos/QrOrders";
import { getOpenQrOrders, getOrderStatus, returnOrderLine, transitionSettledOrder } from "@/lib/pos/orders";
import { acceptQrOrderInState, prepareQrOrder, QrOrderValidationError, settleQrOrderInState, type PreparedQrOrder } from "@/lib/pos/qr-order";
import { getLanIPv4, isLanOrderServerSupported } from "@/lib/pos/lan-order-server";
import { isLanOrderBackgroundTaskActive, startLanOrderBackgroundService } from "@/lib/pos/lan-order-background";
import { LAN_ORDER_PORT, type LanOrderServerHandle } from "@/lib/pos/lan-order-server.types";
import { getSalesDocumentOrders } from "@/lib/pos/sales-documents-query";
import { QrOrderingPanel, type QrOrderingStatus } from "@/components/pos/QrOrderingPanel";

const C = { orange: "#F15A24", orangeDark: "#CE4B1D", cream: "#F6F2EB", paper: "#FFFFFF", ink: "#292724", muted: "#8A8580", line: "#E2DED7", pale: "#FFF0E8", green: "#3B8D65", gray: "#F0EFED", dark: "#292929" };
const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const fmt = (n: number) => money(n);
const sameChoices = (a: Choice[], b: Choice[]) => JSON.stringify([...a].sort((x,y)=>`${x.groupId}${x.optionId}`.localeCompare(`${y.groupId}${y.optionId}`))) === JSON.stringify([...b].sort((x,y)=>`${x.groupId}${x.optionId}`.localeCompare(`${y.groupId}${y.optionId}`)));

type Panel = "modifier" | "checkout" | "display" | "products" | "categories" | "modifiers" | "tables" | "orders" | "qr-orders" | "account" | "staff" | "handover" | "printers" | "einvoice" | "qr" | "product-form" | "category-form" | "group-form" | "table-form" | null;
export default function HomeScreen() {
  const { width, height } = useWindowDimensions();
  const compact = width < 900;
  const narrowPhone = width < 520;
  const [data, setData] = useState<PosState | null>(null);
  const [orientationNotice, setOrientationNotice] = useState("");
  const [loadError, setLoadError] = useState("");
  const [categoryId, setCategoryId] = useState("all");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [mode, setMode] = useState<DiningMode>("外帶" as DiningMode);
  const [table, setTable] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [note, setNote] = useState("");
  const [adminOpen, setAdminOpen] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  const [featureAuthorization, setFeatureAuthorization] = useState<FeatureAuthorizationId | null>(null);
  const [featureActivationStatus, setFeatureActivationStatus] = useState<Partial<Record<FeatureAuthorizationId, boolean>>>({});
  const pendingFeaturePanelRef = useRef<Panel>(null);
  const panelRequestIdRef = useRef(0);
  const [productTarget, setProductTarget] = useState<Product | null>(null);
  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  const [draftChoices, setDraftChoices] = useState<Choice[]>([]);
  const [formId, setFormId] = useState<string | null>(null);
  const [formImageUri, setFormImageUri] = useState<string | undefined>(undefined);
  const [formName, setFormName] = useState("");
  const [formPrice, setFormPrice] = useState("");
  const [formSubtitle, setFormSubtitle] = useState("");
  const [formCategory, setFormCategory] = useState("");
  const [formGroupIds, setFormGroupIds] = useState<string[]>([]);
  const [formProductIds, setFormProductIds] = useState<string[]>([]);
  const [formProductCategoryId, setFormProductCategoryId] = useState("");
  const [formRequired, setFormRequired] = useState(true);
  const [formMulti, setFormMulti] = useState(false);
  const [formOptionText, setFormOptionText] = useState("");
  const [received, setReceived] = useState("");
  const [receivedManual, setReceivedManual] = useState(false);
  const receivedRef = useRef("");
  const receivedManualRef = useRef(false);
  const [payments, setPayments] = useState<{method:string;amount:number}[]>([]);
  const [payMethod, setPayMethod] = useState("現金");
  const [busy, setBusy] = useState(false);
  const [cashDrawerBusy, setCashDrawerBusy] = useState(false);
  const [completedOrder, setCompletedOrder] = useState<Order | null>(null);
  const [printNotice, setPrintNotice] = useState("");
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupNotice, setBackupNotice] = useState("");
  const [catalogBusy, setCatalogBusy] = useState(false);
  const [catalogNotice, setCatalogNotice] = useState("");
  const [loggedInEmployeeId, setLoggedInEmployeeId] = useState<string | null>(null);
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
  const dataRef = useRef(data);
  const cartRef = useRef(cart);
  const loadedQrOrderIdRef = useRef(loadedQrOrderId);
  dataRef.current = data;
  cartRef.current = cart;
  loadedQrOrderIdRef.current = loadedQrOrderId;
  loggedInEmployeeIdRef.current = loggedInEmployeeId;
  const commitData = useCallback((next: PosState) => { dataRef.current = next; setData(next); }, []);

  useEffect(() => {
    let active = true;
    initLocalDatabase().then((initial) => {
      if (!active) return;
      commitData(initial);
      const activeOrder = initial.activeQrOrderId ? initial.orders.find((order) => order.id === initial.activeQrOrderId) : undefined;
      if (activeOrder && getOrderStatus(activeOrder) === "已接單") {
        setCart(activeOrder.lines.map((line) => ({ ...line, choices: [...line.choices] })));
        setMode(activeOrder.mode);
        setTable(activeOrder.tableName ?? "");
        setNote(activeOrder.note);
        setLoadedQrOrderId(activeOrder.id);
      }
    }).catch((e) => { if (active) setLoadError(String(e)); });
    return () => { active = false; };
  }, [commitData]);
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
      if (nextState !== "active") return;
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
  const openQrOrders = useMemo(() => getOpenQrOrders(data?.orders ?? []), [data?.orders]);
  const pendingQrOrderCount = useMemo(() => openQrOrders.filter((order) => getOrderStatus(order) === "待接單").length, [openQrOrders]);
  const serialText = String((data?.orders.filter(order => order.mode === mode).length ?? 0) + 1).padStart(3, "0");
  const orderNumber = `${mode === "內用" ? "D" : mode === "外帶" ? "T" : "P"}${serialText}`;
  const visibleProducts = useMemo(() => (data?.products ?? []).filter(p => p.active && (categoryId === "all" || p.categoryId === categoryId)), [data, categoryId]);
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
  const addEmployee = async (name: string): Promise<{ id: string; employeeNumber: string }> => {
    if (!data) throw new Error("本機資料庫尚未就緒。");
    if (!name.trim()) throw new Error("請填寫員工姓名。");
    const employeeNumber = generateEmployeeCardNumber(data.employees ?? []);
    const employee = { id: uid(), name: name.trim(), employeeNumber, active: true };
    const updated: PosState = { ...data, employees: [...(data.employees ?? []), employee], attendanceRecords: data.attendanceRecords ?? [] };
    await saveLocalState(updated);
    commitData(updated);
    return { id: employee.id, employeeNumber: employee.employeeNumber };
  };
  const setEmployeeActive = async (employeeId: string, active: boolean) => {
    if (!data) throw new Error("本機資料庫尚未就緒。");
    const employee = (data.employees ?? []).find((item) => item.id === employeeId);
    if (!employee) throw new Error("找不到該員工。");
    if (!active && findOpenAttendanceRecord(data.attendanceRecords ?? [], employeeId)) throw new Error("此員工尚未下班，請先完成下班打卡。");
    const updated: PosState = { ...data, employees: (data.employees ?? []).map((item) => item.id === employeeId ? { ...item, active } : item) };
    await saveLocalState(updated);
    commitData(updated);
  };
  const clockInEmployee = async (employeeId: string) => {
    if (!data) throw new Error("本機資料庫尚未就緒。");
    if (!(data.employees ?? []).some((employee) => employee.id === employeeId)) throw new Error("找不到所選員工，請重新選擇。");
    const records = data.attendanceRecords ?? [];
    if (findOpenAttendanceRecord(records, employeeId)) throw new Error("此員工已有未完成的上班打卡，請先下班打卡。");
    const record: AttendanceRecord = { id: uid(), employeeId, clockIn: new Date().toISOString() };
    const updated: PosState = { ...data, attendanceRecords: [...records, record] };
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
  const updateProductDisplay = (patch: Partial<NonNullable<PosState["productDisplay"]>>) => patchData(current => ({ ...current, productDisplay: { ...createDefaultProductDisplayPreferences(), ...current.productDisplay, ...patch } }));
  const updateScreenDisplay = (patch: Partial<NonNullable<PosState["screenDisplay"]>>) => patchData(current => ({ ...current, screenDisplay: { ...createDefaultScreenDisplayPreferences(), ...current.screenDisplay, ...patch } }));
  const show = (p: Panel) => {
    const requestId = ++panelRequestIdRef.current;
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
    const persistOrder = async () => {
      const current = dataRef.current;
      if (!current) throw new Error("POS 本機菜單尚未就緒，請稍後再送單。");
      let prepared: PreparedQrOrder;
      try {
        prepared = prepareQrOrder(current, payload, uid);
      } catch (error) {
        throw new QrOrderValidationError(error instanceof Error ? error.message : "送單內容未通過本機菜單驗證。");
      }
      if (prepared.duplicate) return prepared.order;
      const order = prepared.order;
      const updated: PosState = { ...current, orders: [order, ...current.orders] };
      await saveLocalState(updated);
      dataRef.current = updated;
      commitData(updated);
      void notifyNewQrOrder(order).catch((error) => console.warn("掃碼新訂單聲音提醒未能播放：", error));
      return order;
    };
    const queued = qrSubmitQueueRef.current.then(persistOrder, persistOrder);
    qrSubmitQueueRef.current = queued.then(() => undefined, () => undefined);
    return queued;
  }, []);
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
      const server = await startLanOrderBackgroundService({ getState: () => dataRef.current, submitOrder: submitQrOrder }, LAN_ORDER_PORT);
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
  }, [submitQrOrder]);

  useEffect(() => () => {
    const activeServer = lanServerRef.current;
    lanServerRef.current = null;
    if (activeServer) void activeServer.close().catch(() => undefined);
  }, []);
  useEffect(() => {
    if (!loggedInEmployeeId && lanServerRef.current) void stopLanService("stopped");
  }, [loggedInEmployeeId, stopLanService]);
  const groupById = (id: string) => data?.groups.find(g => g.id === id);
  const missingRequired = Boolean(productTarget && productTarget.groupIds.some((id) => {
    const group = groupById(id);
    return group?.required && !draftChoices.some((choice) => choice.groupId === id);
  }));

  const quickAdd = (p: Product) => {
    const choices: Choice[] = [];
    for (const gid of p.groupIds) {
      const group = groupById(gid);
      if (group?.required && group.options[0]) choices.push({groupId:gid, groupName:group.name, optionId:group.options[0].id, optionName:group.options[0].name, unitPrice:group.options[0].price, quantity:1});
    }
    addLine(p, choices);
  };
  const addLine = (p: Product, choices: Choice[]) => {
    const existing = cart.find(l => l.productId === p.id && sameChoices(l.choices, choices));
    if (existing) setCart(c => c.map(l => l.id === existing.id ? {...l, quantity:l.quantity+1} : l));
    else setCart(c => [...c, {id:uid(), productId:p.id, name:p.name, unitPrice:p.price, quantity:1, choices}]);
  };
  const openProduct = (p: Product, line?: CartLine) => {
    setProductTarget(p); setEditingLineId(line?.id ?? null); setDraftChoices(line ? [...line.choices] : []); show("modifier");
  };
  const toggleChoice = (group: ModifierGroup, optionId: string) => {
    const option = group.options.find(o => o.id === optionId); if (!option) return;
    setDraftChoices(prev => {
      const exists = prev.some(c => c.groupId===group.id && c.optionId===option.id);
      if (group.multi) return exists ? prev.filter(c=>!(c.groupId===group.id&&c.optionId===option.id)) : [...prev,{groupId:group.id,groupName:group.name,optionId:option.id,optionName:option.name,unitPrice:option.price,quantity:1}];
      return [...prev.filter(c=>c.groupId!==group.id),{groupId:group.id,groupName:group.name,optionId:option.id,optionName:option.name,unitPrice:option.price,quantity:1}];
    });
  };
  const bumpChoice = (groupId: string, optionId: string, delta: number) => setDraftChoices(prev=>prev.map(c=>c.groupId===groupId&&c.optionId===optionId?{...c,quantity:Math.max(1,c.quantity+delta)}:c));
  const confirmModifiers = () => {
    if (!productTarget || !data) return;
    const missing = productTarget.groupIds.map(groupById).find(g => g?.required && !draftChoices.some(c=>c.groupId===g.id));
    if (missing) return;
    if (editingLineId) {
      const original = cart.find(l=>l.id===editingLineId);
      if (!original) return;
      const changed = {...original, choices:draftChoices};
      const duplicate = cart.find(l=>l.id!==editingLineId&&l.productId===changed.productId&&sameChoices(l.choices,changed.choices));
      setCart(prev=>duplicate?prev.filter(l=>l.id!==editingLineId).map(l=>l.id===duplicate.id?{...l,quantity:l.quantity+original.quantity}:l):prev.map(l=>l.id===editingLineId?changed:l));
    } else addLine(productTarget,draftChoices);
    setPanel(null); setProductTarget(null);
  };
  const changeQty = (lineId: string, delta: number) => setCart(c=>c.map(l=>l.id===lineId?{...l,quantity:l.quantity+delta}:l).filter(l=>l.quantity>0));
  const startCheckout = () => { if (!cart.length || (mode === "電話" && !phoneNumber.trim())) return; receivedRef.current="";receivedManualRef.current=false;setReceived("");setReceivedManual(false);setPayments([]);setPayMethod("現金");show("checkout"); };
  const paymentTotal = payments.reduce((sum,p)=>sum+p.amount,0);
  const cashReceived = receivedManual ? (Number(received) || 0) : Math.max(0,total-paymentTotal);
  const paid = paymentTotal+cashReceived;
  const change = Math.max(0,paid-total);
  const saveDrawerOperation = async (trigger: CashDrawerOperation["trigger"], device: PrinterDevice | undefined, orderId: string | undefined, outcome: Awaited<ReturnType<typeof sendCashDrawerPulse>>) => {
    const current = dataRef.current;
    if (!current) return 0;
    const operation: CashDrawerOperation = { id: uid(), recordedAt: new Date().toISOString(), trigger, deviceId: device?.id, orderId, result: outcome.result, message: outcome.message };
    const next: PosState = { ...current, cashDrawerCommandCount: (current.cashDrawerCommandCount ?? 0) + (outcome.result === "sent" ? 1 : 0), cashDrawerOperations: [operation, ...(current.cashDrawerOperations ?? [])].slice(0, 500) };
    await saveLocalState(next);
    commitData(next);
    return next.cashDrawerCommandCount ?? 0;
  };
  const manuallyOpenCashDrawer = async () => {
    if (cashDrawerBusy) return;
    setCashDrawerBusy(true);
    try {
      const current = dataRef.current;
      const settings = current?.printerSettings ?? createDefaultPrinterSettings();
      const device = settings.devices.find((item) => item.id === settings.receipt.deviceId);
      const outcome = await sendCashDrawerPulse(device);
      const count = await saveDrawerOperation("manual", device, undefined, outcome);
      const message = `${outcome.message}\n累積已傳送：${count} 次`;
      if (Platform.OS === "web") window.alert(message); else Alert.alert(outcome.result === "sent" ? "開箱指令已傳送" : "未能開箱", message);
    } catch (error) {
      const message = `操作紀錄保存失敗：${error instanceof Error ? error.message : "未知錯誤"}`;
      if (Platform.OS === "web") window.alert(message); else Alert.alert("錢箱操作", message);
    } finally { setCashDrawerBusy(false); }
  };
  const toggleReceiptAutoPrint = (enabled: boolean) => patchData((state) => ({ ...state, printerSettings: { ...(state.printerSettings ?? createDefaultPrinterSettings()), receipt: { ...(state.printerSettings ?? createDefaultPrinterSettings()).receipt, autoPrintEnabled: enabled } } }));
  const keypad = (v:string) => {
    const next = applyCashKeypadInput(receivedRef.current, receivedManualRef.current, v);
    receivedRef.current = next.value;
    receivedManualRef.current = next.manual;
    setReceived(next.value);
    setReceivedManual(next.manual);
  };
  const completePayment = async () => {
    if (!data || !cart.length || paid<total || (mode === "電話" && !phoneNumber.trim())) return;
    const createdAt = new Date().toISOString();
    const current = dataRef.current;
    if (!current) return;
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
        updatedData = settled.state;
      } catch (error) {
        Alert.alert("掃碼訂單狀態已變更", error instanceof Error ? error.message : "本次未完成付款。");
        return;
      }
    } else {
      order = {id:uid(),number:orderNumber,createdAt,mode,tableName:mode==="內用"?table||undefined:undefined,pickupNumber:serialText,phoneNumber:mode==="電話"?phoneNumber.trim():undefined,lines:cart.map(l=>({...l,choices:[...l.choices]})),subtotal:total,payments:[...payments,...(cashReceived? [{method:payMethod,amount:cashReceived}]:[])],received:paid,change,note,status:"已結帳",statusHistory:[{status:"已結帳",changedAt:createdAt}],source:"pos"};
      updatedData = { ...current, orders: [order, ...current.orders] };
    }
    setBusy(true);
    try {
      await saveLocalState(updatedData);
      dataRef.current = updatedData;
      commitData(updatedData);
      setCart([]);
      setLoadedQrOrderId(null);
      loadedQrOrderIdRef.current = null;
      setPhoneNumber("");
      setNote("");
      setPanel(null);
      setPrintNotice("訂單已保存；正在傳送列印工作…");
      setCompletedOrder(order);
      void printConfiguredOrder(order, updatedData.printerSettings ?? createDefaultPrinterSettings(), current.products, current.categories, current.merchantProfile?.businessName ?? "橘點 POS", async (device, outcome) => { try { await saveDrawerOperation("after_receipt", device, order.id, outcome); } catch (error) { setPrintNotice(`開箱指令已傳送，但本機操作紀錄保存失敗：${error instanceof Error ? error.message : "未知錯誤"}`); } }, { phone: current.merchantProfile?.phone ?? "", address: current.merchantProfile?.address ?? "" })
        .then((results) => {
          setPrintNotice(summarizePrinterJobs(results));
          const failures = results.filter((result) => !result.success);
          if (failures.length) {
            const details = failures.map((result) => `${result.label}：${result.message}`).join("\n\n");
            showPrinterErrorAlert("訂單列印失敗", `訂單已保存，但以下列印工作未完成：\n\n${details}`);
          }
        })
        .catch((error) => {
          const message = getPrinterErrorMessage(error, "未知錯誤");
          setPrintNotice(`訂單已保存，但列印傳送失敗：${message}`);
          showPrinterErrorAlert("訂單列印失敗", `訂單已保存，但列印傳送失敗：\n${message}`);
        });
    } finally { setBusy(false); }
  };

  const acceptQrOrder = async (orderId: string) => {
    const current = dataRef.current;
    if (!current) throw new Error("本機資料庫尚未就緒。");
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
    setReceived("");
    setReceivedManual(false);
    setLoadedQrOrderId(orderId);
    loadedQrOrderIdRef.current = orderId;
    show(null);
  };

  const updateOrderStatus = async (orderId: string) => {
    const current = dataRef.current;
    if (!current) throw new Error("本機資料庫尚未就緒。");
    const currentOrder = current.orders.find((order) => order.id === orderId);
    if (!currentOrder) throw new Error("找不到這筆本機單據。");
    const changedOrder = transitionSettledOrder(currentOrder);
    const updatedData: PosState = { ...current, orders: current.orders.map((order) => order.id === orderId ? changedOrder : order) };
    await saveLocalState(updatedData);
    commitData(updatedData);
  };

  const updateOrderItemReturn = async (orderId: string, lineId: string) => {
    const current = dataRef.current;
    if (!current) throw new Error("本機資料庫尚未就緒。");
    const currentOrder = current.orders.find((order) => order.id === orderId);
    if (!currentOrder) throw new Error("找不到這筆本機單據。");
    const changedOrder = returnOrderLine(currentOrder, lineId);
    const updatedData: PosState = { ...current, orders: current.orders.map((order) => order.id === orderId ? changedOrder : order) };
    await saveLocalState(updatedData);
    commitData(updatedData);
  };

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
    setFormSubtitle(item?.subtitle ?? "");
    setFormCategory(item?.categoryId ?? categories[0]?.id ?? "");
    setFormGroupIds(item?.groupIds ?? []);
    setFormProductIds(selectedProductIds);
    setFormProductCategoryId(kind === "group-form" ? defaultAssignmentCategoryId : "");
    setFormRequired(item?.required ?? true);
    setFormMulti(item?.multi ?? false);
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
    if(panel==="product-form") { const item:Product={id:formId??uid(),name,subtitle:formSubtitle.trim(),price:Math.max(0,Number(formPrice)||0),categoryId:formCategory,groupIds:formGroupIds,active:formId?(data.products.find(p=>p.id===formId)?.active??true):true,imageUri:formImageUri};patchData(s=>({...s,products:formId?s.products.map(p=>p.id===formId?item:p):[...s.products,item]}));show("products"); }
    if(panel==="category-form") {const item:Category={id:formId??uid(),name,color:["#F5B341","#F7CD79","#C6DED0","#E9C9AF"][data.categories.length%4],sort:formId?(data.categories.find(c=>c.id===formId)?.sort??0):data.categories.length};patchData(s=>({...s,categories:formId?s.categories.map(c=>c.id===formId?item:c):[...s.categories,item]}));show("categories");}
    if(panel==="group-form") { const id=formId??uid();const options=formOptionText.split("\n").filter(Boolean).map(line=>{const [n,p="0"]=line.split(":");return{id:uid(),name:n.trim(),price:Number(p)||0}});const item:ModifierGroup={id,name,required:formRequired,multi:formMulti,options};patchData(s=>({...s,groups:formId?s.groups.map(g=>g.id===formId?item:g):[...s.groups,item],products:syncModifierGroupProducts(s.products,id,formProductIds)}));show("modifiers");}
    if(panel==="table-form"){patchData(s=>({...s,tables:formId?s.tables.map(t=>t===formId?name:t):[...s.tables,name]}));show("tables");}
  };
  const removeItem=(kind:Panel,id:string)=>{if(!data)return;if(kind==="products")patchData(s=>({...s,products:s.products.filter(p=>p.id!==id)}));if(kind==="categories")patchData(s=>({...s,categories:s.categories.filter(c=>c.id!==id),products:s.products.map(p=>p.categoryId===id?{...p,categoryId:""}:p)}));if(kind==="modifiers")patchData(s=>({...s,groups:s.groups.filter(g=>g.id!==id),products:s.products.map(p=>({...p,groupIds:p.groupIds.filter(g=>g!==id)}))}));if(kind==="tables")patchData(s=>({...s,tables:s.tables.filter(t=>t!==id)}));};

  const Header=()=> <View style={[s.header,narrowPhone&&{height:openQrOrders.length>0?92:66,paddingHorizontal:4}]}><View style={[s.brand,narrowPhone&&{width:width<360?96:110,gap:5}]}><Image source={require("@/assets/images/icon.png")} style={[s.logoImage,narrowPhone&&{width:32,height:32}]}/><View><Text style={[s.brandTitle,narrowPhone&&{fontSize:14}]}>橘點 POS</Text>{!narrowPhone&&<Text style={s.brandSub}>離線收銀台 · 本機資料</Text>}</View></View>{openQrOrders.length>0&&<Pressable accessibilityRole="button" accessibilityLabel={`${openQrOrders.length} 筆未收款掃碼訂單`} onPress={()=>show("qr-orders")} style={[s.pendingQrPill,narrowPhone&&{position:"absolute",left:width<360?98:112,top:2,alignSelf:"auto",marginLeft:0,marginRight:0,paddingHorizontal:6,paddingVertical:2}]}><Text style={s.pendingQrText}>掃碼訂單　{openQrOrders.length}</Text></Pressable>}<Pressable accessibilityRole="button" accessibilityLabel="員工打卡" onPress={()=>show("staff")} style={[s.staffHeaderAction,narrowPhone&&{minWidth:width<360?44:50,height:38,paddingHorizontal:4,marginLeft:2}]}><Text style={[s.staffHeaderText,narrowPhone&&{fontSize:11}]}>{narrowPhone?"打卡":"員工打卡"}</Text></Pressable><Pressable accessibilityRole="button" accessibilityLabel={adminOpen?"收合工作台管理選單":"開啟工作台管理選單"} style={[s.headerAction,s.headerActionProminent,adminOpen&&s.headerActionActive,narrowPhone&&{minWidth:width<360?78:90,height:38,paddingHorizontal:4,gap:3,marginLeft:2}]} onPress={()=>setAdminOpen(v=>!v)}><Text style={[s.headerActionIcon,narrowPhone&&{fontSize:14}]}>☷</Text><Text style={[s.headerActionText,{color:C.orangeDark,fontSize:narrowPhone?12:16}]} >工作台</Text><Text style={[s.headerActionChevron,narrowPhone&&{fontSize:11}]}>{adminOpen?"⌃":"⌄"}</Text></Pressable><Pressable accessibilityRole="button" accessibilityLabel="手動打開錢箱" disabled={cashDrawerBusy} onPress={()=>void manuallyOpenCashDrawer()} style={[s.cashDrawerHeaderButton,narrowPhone&&{minWidth:width<360?74:86,height:38,paddingHorizontal:4,marginLeft:2}]}><Text style={[s.cashDrawerButtonText,narrowPhone&&{fontSize:11}]}>{cashDrawerBusy?"傳送中…":narrowPhone?"錢箱":"打開錢箱"}</Text><Text style={[s.cashDrawerCountText,narrowPhone&&{fontSize:8}]}>{narrowPhone?`${data?.cashDrawerCommandCount??0} 次`:`已傳送 ${data?.cashDrawerCommandCount??0} 次`}</Text></Pressable></View>;
  const CategoryBar=()=> <View style={[s.categoryBar,{height:Math.round(44*densityScale)}]}><ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.categoryScroller}><Pressable onPress={()=>setCategoryId("all")} style={[s.catTab,{minWidth:Math.round(83*densityScale),paddingHorizontal:Math.round(15*densityScale)},categoryId==="all"&&s.catActive]}><Text style={[s.catText,categoryId==="all"&&s.catTextActive]}>{"全部"}</Text></Pressable>{data?.categories.map(c=><Pressable key={c.id} onPress={()=>setCategoryId(c.id)} style={[s.catTab,{minWidth:Math.round(83*densityScale),paddingHorizontal:Math.round(15*densityScale)},categoryId===c.id&&s.catActive]}><Text style={[s.catText,categoryId===c.id&&s.catTextActive]}>{c.name}</Text></Pressable>)}</ScrollView></View>;
  const HeaderProducts=()=> <View style={[s.sectionTop,{height:Math.round(48*densityScale),marginBottom:Math.round(10*densityScale)}]}><View style={{flex:1,minWidth:0}}><Text style={s.sectionTitle}>選擇商品</Text><Text style={s.sectionCaption}>{visibleProducts.length} 項商品 · 輕點圖片客製，點商品名稱快速加入</Text></View>{adminOpen&&<Pressable onPress={()=>{setFormId(null);setFormImageUri(undefined);setFormName("");setFormPrice("");setFormSubtitle("");setFormCategory(data?.categories[0]?.id??"");setFormGroupIds([]);show("product-form")}} style={s.addProduct}><Text style={{color:"white",fontSize:18}}>＋ 新增商品</Text></Pressable>}</View>;
  const CartRow=({line}:{line:CartLine})=><View style={s.cartRow}><Pressable onPress={()=>{const p=data?.products.find(x=>x.id===line.productId);if(p)openProduct(p,line)}} style={s.cartItem}><View style={{flex:1}}><Text style={s.cartName}>{line.name} × {line.quantity}</Text><Text numberOfLines={1} style={s.cartMods}>{line.choices.map(c=>`${c.optionName}${c.quantity>1?` ×${c.quantity}`:""}`).join("、")||"無客製"}</Text></View><Text style={s.cartPrice}>{fmt(lineTotal(line))}</Text></Pressable><View style={s.qtyActions}><Pressable onPress={()=>changeQty(line.id,-1)} style={s.qtyCircle}><Text style={s.qtyGlyph}>−</Text></Pressable><Text style={s.qty}>{line.quantity}</Text><Pressable onPress={()=>changeQty(line.id,1)} style={s.qtyCircle}><Text style={s.qtyGlyph}>＋</Text></Pressable></View></View>;

  if(loadError)return <View style={s.loading}><Text style={s.error}>本機資料庫啟動失敗：{loadError}</Text></View>;
  if(!data)return <View style={s.loading}><Text style={{color:C.orange,fontSize:20,fontWeight:"800"}}>橘點 POS</Text><Text style={{color:C.muted}}>正在開啟本機資料庫…</Text></View>;
  const currentEmployee = data.employees?.find((employee) => employee.id === loggedInEmployeeId);
  if (!loggedInEmployeeId || !currentEmployee) return <EmployeeAccessGate employees={data.employees ?? []} attendanceRecords={data.attendanceRecords ?? []} notice={accessNotice} onLogin={(employeeId) => { setLoggedInEmployeeId(employeeId); setAccessNotice(""); }} onCreateFirstEmployee={addEmployee} />;
  const displayPreferences = data.productDisplay ?? createDefaultProductDisplayPreferences();
  const screenDisplay = data.screenDisplay ?? createDefaultScreenDisplayPreferences();
  const layoutMetrics = getPosLayoutMetrics(screenDisplay.density, screenDisplay.orientation);
  const densityScale = layoutMetrics.densityScale;
  const portraitStacked = layoutMetrics.isPortraitLayout;
  const headerHeight = narrowPhone && openQrOrders.length > 0 ? 92 : 66;
  const portraitCartHeight = Math.round(Math.max(0, height - headerHeight) * layoutMetrics.portraitCartHeightRatio);
  const cardWidth = `${100/4}%` as any;
  const fontScale = (displayPreferences.fontSize === "small" ? 0.88 : displayPreferences.fontSize === "large" ? 1.2 : 1) * densityScale;
  const baseTargetRows = displayPreferences.fontSize === "large" ? (height < 520 ? 5 : 6) : 7;
  const targetRows = Math.max(4, baseTargetRows + layoutMetrics.productRowAdjustment);
  const productGridHeight = portraitStacked ? height - headerHeight - portraitCartHeight - 130 : height - 178 - (adminOpen ? 48 : 0);
  const cardHeight = Math.max(24, Math.floor(Math.max(0, productGridHeight) / targetRows));
  const productNameFontSize = Math.round((height < 520 ? 9 : 12) * fontScale);
  const productPriceFontSize = Math.round((height < 520 ? 9 : 14) * fontScale);
  const productSubtitleFontSize = Math.round(10 * fontScale);
  const quickAddFontSize = Math.round((height < 520 ? 10 : 17) * fontScale);
  const updatePayment = () => {if(!cashReceived)return;setPayments(p=>[...p,{method:payMethod,amount:cashReceived}]);receivedRef.current="";receivedManualRef.current=false;setReceived("");setReceivedManual(false);setPayMethod("現金");};
  const confirmBackupRestore = () => {
    const message = "還原備份會取代目前裝置上的商品、設定、商家基本資料與訂單。建議先備份目前資料。是否繼續？";
    if (Platform.OS === "web") return Promise.resolve(window.confirm(message));
    return new Promise<boolean>((resolve) => Alert.alert("確認還原備份", message, [
      { text: "取消", style: "cancel", onPress: () => { resolve(false); } },
      { text: "取代並還原", style: "destructive", onPress: () => { resolve(true); } },
    ], { cancelable: true, onDismiss: () => { resolve(false); } }));
  };
  const handleBackupAndEmail = async (recipients: string[], profile: MerchantProfile) => {
    if (!data || backupBusy) return;
    setBackupBusy(true); setBackupNotice("");
    let localStateSaved = false;
    const backupState: PosState = { ...data, merchantProfile: profile };
    try {
      await saveLocalState(backupState);
      localStateSaved = true;
      commitData(backupState);
      const localPath = await savePosBackupToLocalFolder(backupState);
      const emailNotice = await emailPosBackup(backupState, recipients);
      setBackupNotice(`Excel 備份已保存：${localPath}。${emailNotice}`);
    } catch (error) {
      const detail = error instanceof Error ? error.message : "未知錯誤";
      setBackupNotice(localStateSaved ? `商家資料已保存於本機，但還原檔或郵件流程未完成：${detail}` : `本機資料保存失敗，還原檔未建立：${detail}`);
    }
    finally { setBackupBusy(false); }
  };
  const handleSaveLocalBackup = async (profile: MerchantProfile) => {
    if (!data || backupBusy) return;
    setBackupBusy(true); setBackupNotice("");
    let stateSaved = false;
    const backupState: PosState = { ...data, merchantProfile: profile };
    try {
      await saveLocalState(backupState);
      stateSaved = true;
      commitData(backupState);
      const destination = await savePosBackupToLocalFolder(backupState);
      setBackupNotice(`一鍵備份完成：${destination}`);
    } catch (error) {
      const detail = error instanceof Error ? error.message : "未知錯誤";
      setBackupNotice(stateSaved ? `商家資料已保存於本機，但 Excel 備份未完成：${detail}` : `本機資料保存失敗，Excel 備份未建立：${detail}`);
    } finally { setBackupBusy(false); }
  };
  const handleImportBackup = async () => {
    if (backupBusy) return;
    setBackupBusy(true); setBackupNotice("");
    try {
      const backup = await selectPosBackup();
      if (!backup) return;
      if (!(await confirmBackupRestore())) return;
      const restored = restorePosBackup(backup);
      await saveLocalState(restored);
      commitData(restored); setCart([]); setTable(""); setPhoneNumber(""); setNote(""); setCategoryId("all");
      setBackupNotice("還原完成；本機商家資料、商品、設定、訂單與圖片已更新。");
    } catch (error) { setBackupNotice(error instanceof Error ? error.message : "還原失敗，本機資料未變更。"); }
    finally { setBackupBusy(false); }
  };
  const handleProductExcelExport = async () => {
    if (!data || catalogBusy) return;
    setCatalogBusy(true); setCatalogNotice("");
    try { setCatalogNotice(await exportProductWorkbook(data.products, data.categories)); }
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
      const selected = await selectProductWorkbook();
      if (!selected || !(await confirmProductExcelImport(selected.fileName, selected.rows.length))) return;
      const imported = mergeProductSpreadsheet(data, selected.rows, uid);
      await saveLocalState(imported.state);
      commitData(imported.state);
      setCatalogNotice(`匯入完成：新增 ${imported.createdCount} 項、更新 ${imported.updatedCount} 項；未列於 Excel 的商品保留不變。`);
    } catch (error) {
      setCatalogNotice(`商品 Excel 匯入失敗，本機商品未套用：${error instanceof Error ? error.message : "未知錯誤"}`);
    } finally { setCatalogBusy(false); }
  };
  return <View style={s.root}><StatusBar hidden/>{Header()}<FeatureAuthorizationModal feature={featureAuthorization} onCancel={cancelFeatureAuthorization} onAuthorized={handleFeatureAuthorized}/>
    <View style={[s.body,portraitStacked&&{flexDirection:"column"}]}>
      {adminOpen && <ScrollView style={[s.adminSide,portraitStacked&&{position:"absolute",left:0,top:0,bottom:0,width:Math.min(230,width*0.72),maxWidth:Math.min(230,width*0.72),zIndex:20,elevation:10,borderRightWidth:1}]} showsVerticalScrollIndicator>
        <Text style={s.adminTitle}>工作台</Text>
        {[ ["畫面大小", "display"], ["商品管理", "products"], ["分類管理", "categories"], ["客製管理", "modifiers"], ["桌號管理", "tables"], ["掃碼訂單", "qr-orders"], ["銷售單據", "orders"], ["同 Wi‑Fi 掃碼點餐", "qr"], ["交接班營收", "handover"], ["打印機管理", "printers"], ["電子發票", "einvoice"], ["帳號管理", "account"] ].map(([label, key]) => {
          const feature = getFeatureAuthorizationForPanel(key);
          const locked = Boolean(feature && featureActivationStatus[feature] !== true);
          const displayLabel = key === "qr-orders" && openQrOrders.length > 0 ? `掃碼訂單 · ${openQrOrders.length}` : label;
          return <Pressable key={key} accessibilityRole="button" accessibilityLabel={locked ? `${displayLabel}，尚未授權` : displayLabel} onPress={() => show(key as Panel)} style={s.adminItem}>
            <Text style={s.adminLabel}>{displayLabel}</Text>
            <Text style={s.adminArrow}>›</Text>
            {locked && <View pointerEvents="none" style={s.adminLockedOverlay}><Text style={s.adminLockedText}>需授權</Text></View>}
          </Pressable>;
        })}
        <Text style={s.localOnly}>● 資料僅存本機</Text>
      </ScrollView>}
      <View style={[s.cartPanel,portraitStacked?{width:"100%",height:portraitCartHeight,padding:Math.max(8,Math.round(14*densityScale)),borderRightWidth:0,borderBottomWidth:1}:{width:`${(compact?(adminOpen?27:31):(adminOpen?23:26))+layoutMetrics.landscapeCartWidthAdjustment}%`,padding:Math.round(14*densityScale)}]}><View style={s.cartHead}><View><Text style={s.cartTitle}>目前點餐</Text><Text style={s.sectionCaption}>{cart.reduce((n,l)=>n+l.quantity,0)} 項商品{loadedQrOrderId?" · 掃碼待結帳":""}</Text></View><View style={s.modeSwitch}>{(["內用","外帶","電話"] as DiningMode[]).map(m=><Pressable key={m} onPress={()=>{setMode(m);if(m!=="內用")setTable("");if(m!=="電話")setPhoneNumber("")}} style={[s.modeBtn,mode===m&&s.modeSelected]}><Text style={[s.modeText,mode===m&&s.modeTextSelected]}>{m}</Text></Pressable>)}</View></View>
      {mode==="內用"&&<View style={s.tableBar}><Text style={s.tableLabel}>桌號</Text><ScrollView horizontal showsHorizontalScrollIndicator={false}>{data.tables.map(t=><Pressable key={t} onPress={()=>setTable(table===t?"":t)} style={[s.tableChip,table===t&&s.tableSelected]}><Text style={[s.tableText,table===t&&s.tableTextSelected]}>{t}</Text></Pressable>)}<Pressable onPress={()=>setTable("")} style={[s.tableChip,!table&&s.tableSelected]}><Text style={[s.tableText,!table&&s.tableTextSelected]}>不指定</Text></Pressable></ScrollView></View>}
      <View style={s.cartList}>{cart.length?cart.map(line=><View key={line.id}>{CartRow({line})}</View>):<View style={s.empty}><Text style={s.emptyTitle}>購物車是空的</Text><Text style={s.sectionCaption}>從右側選擇商品開始點餐</Text></View>}</View>
      {mode==="電話"&&<View style={s.phoneRow}><Text style={s.sectionCaption}>訂購電話</Text><TextInput value={phoneNumber} onChangeText={setPhoneNumber} placeholder="必填，請輸入電話" keyboardType="phone-pad" style={s.pickupInput}/></View>}<View style={s.pickupRow}><Text style={s.sectionCaption}>牌號 · {mode}</Text><Text style={s.pickupValue}>{serialText}</Text></View>
      <View style={s.totalArea}><Text style={s.sectionCaption}>應收金額</Text><Text style={s.total}>{fmt(total)}</Text></View><Pressable onPress={startCheckout} disabled={!cart.length||(mode==="電話"&&!phoneNumber.trim())} style={[s.checkoutButton,{height:Math.max(44,Math.round(54*densityScale))},(!cart.length||(mode==="電話"&&!phoneNumber.trim()))&&{opacity:.5}]}><Text style={{color:"white",fontSize:18,fontWeight:"800"}}>{mode==="電話"&&!phoneNumber.trim()?"請輸入電話":"▣　前往收銀"}</Text></Pressable>
      </View>
      <View style={[s.productsPanel,portraitStacked&&{paddingHorizontal:Math.max(6,Math.round(10*densityScale)),paddingTop:Math.round(8*densityScale)}]}>{CategoryBar()}{HeaderProducts()}<View style={s.gridWrap}><FlatList data={visibleProducts} key={compact?"compact":"wide"} numColumns={4} keyExtractor={i=>i.id} showsVerticalScrollIndicator contentContainerStyle={s.grid} renderItem={({item})=><View style={[s.productCard,{width:cardWidth,height:cardHeight}]}>{displayPreferences.showImages&&<Pressable style={s.productPhoto} onPress={()=>openProduct(item)}><View style={[s.foodIconLarge,{backgroundColor:data.categories.find(c=>c.id===item.categoryId)?.color??"#FFE8A8"}]}>{item.imageUri?<Image source={{uri:item.imageUri}} style={s.productImage}/>:<Text style={{fontSize:height<520?14:compact?18:22}}>🍲</Text>}</View></Pressable>}<Pressable style={[s.productInfo,{paddingHorizontal:Math.max(3,Math.round(9*densityScale)),paddingVertical:Math.max(1,Math.round(6*densityScale))},!displayPreferences.showImages&&s.productInfoNoImage,height<520&&s.productInfoTight]} onPress={()=>quickAdd(item)}><Text numberOfLines={1} style={[s.productName,height<520&&s.productNameTight,{fontSize:productNameFontSize,lineHeight:productNameFontSize+2}]}>{item.name}</Text>{height>=520&&<Text numberOfLines={1} style={[s.productSub,{fontSize:productSubtitleFontSize}]}>{item.subtitle||data.categories.find(c=>c.id===item.categoryId)?.name}</Text>}<View style={s.productFoot}><Text style={[s.productPrice,height<520&&s.productPriceTight,{fontSize:productPriceFontSize,lineHeight:productPriceFontSize+1}]}>{fmt(item.price)}</Text><Text style={[s.quickAdd,height<520&&s.quickAddTight,{fontSize:quickAddFontSize,lineHeight:quickAddFontSize+2}]}>＋</Text></View></Pressable></View>}/></View><View style={s.gridFooter}><Text style={s.sectionCaption}>商品清單　·　可於此區獨立滑動</Text></View></View></View>
    <Modal visible={!!panel&&panel!=="handover"&&panel!=="printers"} animationType="fade" transparent onRequestClose={()=>show(null)}><View style={s.scrim}><KeyboardAvoidingView behavior={Platform.OS==="ios"?"padding":undefined} style={[s.modalFrame,panel==="checkout"&&{height:"94%"}]}><View style={[s.modalCard,(panel==="checkout"||panel==="modifier"||panel==="orders"||panel==="qr-orders"||panel==="einvoice")&&s.wideModal,panel==="checkout"&&{flex:1}]}>
      {panel==="modifier"&&productTarget&&<><ModalHeader title="商品客製" subtitle={productTarget.name} onClose={()=>show(null)}/><ScrollView style={s.modalScroll}>{productTarget.groupIds.map(gid=>{const g=groupById(gid);if(!g)return null;return <View key={g.id} style={s.groupBlock}><View style={s.groupHeader}><Text style={s.groupName}>{g.name}</Text><Text style={s.groupRule}>{g.required?"必選":"可不選"}　·　{g.multi?"可複選":"單選"}</Text></View><View style={s.optionGrid}>{g.options.map(o=>{const selected=draftChoices.some(c=>c.groupId===g.id&&c.optionId===o.id);const chosen=draftChoices.find(c=>c.groupId===g.id&&c.optionId===o.id);return <View key={o.id} style={[s.optionCard,selected&&s.optionSelected]}><Pressable onPress={()=>toggleChoice(g,o.id)} style={s.optionSelect}><View style={[s.checkMark,selected&&s.checkSelected]}><Text style={{fontSize:11,color:"white"}}>{selected?"✓":""}</Text></View><Text style={[s.optionName,selected&&s.optionNameSelected]}>{o.name}</Text><Text style={[s.optionPrice,selected&&s.optionNameSelected]}>{o.price?`+${fmt(o.price)}`:"原價"}</Text></Pressable>{selected&&g.multi&&<View style={s.optionQty}><Pressable onPress={()=>bumpChoice(g.id,o.id,-1)} style={s.smallQty}><Text>−</Text></Pressable><Text style={{fontWeight:"700"}}>{chosen?.quantity??1} 份</Text><Pressable onPress={()=>bumpChoice(g.id,o.id,1)} style={s.smallQty}><Text>＋</Text></Pressable></View>}</View>})}</View></View>})}</ScrollView><View style={s.modalBottom}><View><Text style={s.sectionCaption}>本項單價（含客製）</Text><Text style={s.priceLarge}>{fmt((productTarget.price+draftChoices.reduce((a,c)=>a+c.unitPrice*c.quantity,0))*(cart.find(l=>l.id===editingLineId)?.quantity??1))}</Text></View><Pressable onPress={confirmModifiers} disabled={missingRequired} style={[s.primaryBtn,missingRequired&&{opacity:.45}]}><Text style={s.primaryText}>{missingRequired?"請選必選項":editingLineId?"確認修改":"加入購物車"}</Text></Pressable></View></>}
      {panel==="checkout"&&<><View style={s.payHeader}><Pressable onPress={()=>show(null)} style={s.backBtn}><Text style={{fontSize:22}}>‹</Text></Pressable><View style={{flex:1}}><Text style={s.modalTitle}>收款</Text><Text style={s.sectionCaption}>{mode==="電話"?`電話訂單 · ${phoneNumber}`:`現場收銀 · ${mode}`}</Text></View><Text style={s.pickupPill}>牌號　{mode} {serialText}</Text><Pressable onPress={()=>show("orders")} style={s.printPill}><Text style={s.printPillText}>▤　訂單</Text></Pressable></View><View style={s.paymentBody}><View style={s.payLeft}><View style={s.payCartHead}><Text style={s.cartTitle}>購物車明細</Text><Text style={s.sectionCaption}>{mode}{table?` · ${table} 桌`:""}{mode==="電話"?` · ${phoneNumber}`:""}</Text></View><ScrollView style={{flex:1}}>{cart.map(l=><View key={l.id} style={s.payLine}><View style={{flex:1}}><Text style={s.cartName}>{l.name} × {l.quantity}</Text><Text style={s.cartMods}>{l.choices.map(c=>`${c.optionName}${c.quantity>1?` ×${c.quantity}`:""}`).join("、")}</Text></View><Text style={s.cartPrice}>{fmt(lineTotal(l))}</Text></View>)}</ScrollView><TextInput value={note} onChangeText={setNote} placeholder="整單備註（可留空）" placeholderTextColor={C.muted} style={s.noteInput}/><View style={s.payTotalLeft}><Text style={s.cartTitle}>應收</Text><Text style={s.priceLarge}>{fmt(total)}</Text></View></View><View style={s.payRight}><View style={s.summaryRow}><Summary label="應收" value={total} color={C.ink}/><Summary label={`實收：${payments.map(p=>p.method).join("＋")||payMethod}`} value={paid} color={C.orange}/><Summary label="找零" value={change} color={C.muted}/></View><View style={s.paymentModes}><View style={{flexDirection:"row",gap:8}}><Pressable onPress={()=>setPayMethod("組合支付")} style={[s.paymentType,payMethod==="組合支付"&&s.payTypeActive]}><Text style={[s.paymentTypeText,payMethod==="組合支付"&&{color:"white"}]}>組合支付</Text></Pressable><Pressable onPress={()=>setPayMethod("現金")} style={[s.paymentType,payMethod==="現金"&&s.payTypeActive]}><Text style={[s.paymentTypeText,payMethod==="現金"&&{color:"white"}]}>現金</Text></Pressable></View>{payments.length>0&&<Text style={s.paidBreakdown}>{payments.map(p=>`${p.method} ${fmt(p.amount)}`).join("　/　")}</Text>}</View><View style={s.receiptToggleRow}><View style={{flex:1}}><Text style={s.receiptToggleTitle}>收據自動列印</Text><Text style={s.sectionCaption}>完成收款後依此設定列印收據</Text></View><Switch accessibilityRole="switch" accessibilityLabel="收據自動列印" accessibilityHint="此設定套用至後續訂單並保存在本機" value={(data.printerSettings??createDefaultPrinterSettings()).receipt.autoPrintEnabled} onValueChange={toggleReceiptAutoPrint} trackColor={{false:"#D1CCC5",true:C.orange}} thumbColor="white"/></View><View style={s.keyAndConfirm}><View style={s.keypadArea}><View style={s.cashShortcutRow}><Pressable onPress={()=>{const value=String(Math.max(0,total-paymentTotal));receivedRef.current=value;receivedManualRef.current=true;setReceived(value);setReceivedManual(true);}} style={s.cashShortcut}><Text style={s.cashShortcutText}>剛好收款</Text></Pressable><Pressable onPress={()=>{receivedRef.current="1000";receivedManualRef.current=true;setReceived("1000");setReceivedManual(true);}} style={[s.cashShortcut,s.cashShortcutEmphasis]}><Text style={[s.cashShortcutText,s.cashShortcutTextEmphasis]}>收 NT$1,000</Text></Pressable></View><View style={s.keypad}>{["1","2","3","4","5","6","7","8","9","清除","0","⌫"].map(k=><Pressable key={k} onPress={()=>keypad(k)} style={s.key}><Text style={s.keyText}>{k}</Text></Pressable>)}</View></View><View style={s.confirmColumn}><View style={s.amountInfo}><Text style={s.sectionCaption}>{payMethod==="組合支付"?"本次收款金額":"現金實收"}</Text><Text style={s.amountInput}>{fmt(cashReceived)}</Text><Text style={[s.changeInfo,{color:change>0?C.green:C.muted}]}>{change>0?`找零 ${fmt(change)}`:`尚差 ${fmt(Math.max(0,total-paid))}`}</Text></View>{payMethod==="組合支付"&&paid<total&&<Pressable onPress={updatePayment} disabled={!cashReceived} style={[s.addPayBtn,!cashReceived&&{opacity:.45}]}><Text style={{color:C.orangeDark,fontWeight:"800"}}>＋ 加入付款</Text></Pressable>}<Pressable onPress={completePayment} disabled={paid<total||busy} style={[s.confirmBtn,(paid<total||busy)&&s.confirmDisabled]}><Text style={s.confirmTitle}>{busy?"保存中…":payMethod==="組合支付"&&payments.length?"完成收款":"確定"}</Text><Text style={s.confirmSub}>{paid<total?"收款不足":"收款"}</Text></Pressable></View></View></View></View></>}
      {["display","products","categories","modifiers","tables","orders","qr-orders","account","staff","qr","einvoice"].includes(panel??"")&&<><ModalHeader title={({display:"畫面大小",products:"商品管理",categories:"分類管理",modifiers:"客製管理",tables:"桌號管理",orders:"銷售單據","qr-orders":"掃碼訂單",account:"帳號管理",staff:"員工打卡",qr:"掃碼點餐",einvoice:"電子發票設定"} as any)[panel!]} subtitle={panel==="display"?"套用較精簡、標準或較寬鬆尺寸到整個收銀畫面":panel==="orders"?`${getSalesDocumentOrders(data.orders).length} 筆本機單據`:panel==="qr-orders"?`${openQrOrders.length} 筆 QR 未收款訂單`:panel==="account"?"本機商家資料、備份與還原":panel==="einvoice"?"服務商、開票資料及串口參數只保存於本機":panel==="staff"?"員工名冊、打卡時間與工時皆存於本機":panel==="qr"?"Android 平板本機服務 · 僅同 Wi‑Fi":"管理資料儲存在此裝置"} onClose={()=>show(null)}/><ScrollView style={s.modalScroll}>{panel==="display"&&<ScreenDisplayControls density={screenDisplay.density} orientation={screenDisplay.orientation} orientationNotice={orientationNotice} onChange={updateScreenDisplay}/ >}{panel==="qr"&&<QrOrderingPanel supported={isLanOrderServerSupported} status={lanStatus} ipAddress={lanIpAddress} error={lanError} tables={data.tables} pendingCount={pendingQrOrderCount} onRefreshIp={()=>{void refreshLanIp().catch(()=>undefined);}} onStart={()=>{void startLanService();}} onStop={()=>{void stopLanService();}}/>}{panel==="qr-orders"&&<QrOrders orders={openQrOrders} onAccept={acceptQrOrder}/ >}{panel==="staff"&&<EmployeeAttendancePanel employees={data.employees??[]} attendanceRecords={data.attendanceRecords??[]} currentEmployeeId={loggedInEmployeeId} emailGroups={data.emailGroups??["",""]} onAddEmployee={(name)=>addEmployee(name)} onDeleteEmployee={(employeeId)=>setEmployeeActive(employeeId,false)} onRestoreEmployee={(employeeId)=>setEmployeeActive(employeeId,true)} onClockIn={clockInEmployee} onClockOut={clockOutEmployee}/ >}{panel==="products"&&<><ProductDisplayControls preferences={displayPreferences} onChange={updateProductDisplay}/><View style={{flexDirection:"row",gap:8}}><Pressable disabled={catalogBusy} style={[s.secondaryBtn,{flex:1,opacity:catalogBusy?0.55:1}]} onPress={()=>void handleProductExcelExport()}><Text style={s.secondaryText}>{catalogBusy?"處理中…":"匯出商品 Excel"}</Text></Pressable><Pressable disabled={catalogBusy} style={[s.secondaryBtn,{flex:1,opacity:catalogBusy?0.55:1}]} onPress={()=>void handleProductExcelImport()}><Text style={s.secondaryText}>匯入商品 Excel</Text></Pressable></View>{!!catalogNotice&&<Text accessibilityLiveRegion="polite" style={[s.sectionCaption,{color:C.orangeDark}]}>{catalogNotice}</Text>}<Pressable style={s.addRow} onPress={()=>openForm("product-form")}><Text style={s.addRowText}>＋ 新增商品</Text></Pressable>{data.products.map(p=><ManageRow key={p.id} name={p.name} detail={`${fmt(p.price)} · ${data.categories.find(c=>c.id===p.categoryId)?.name??"未分類"}`} active={p.active} onToggle={(active)=>patchData(s=>({...s,products:s.products.map(item=>item.id===p.id?{...item,active}:item)}))} onEdit={()=>openForm("product-form",p)} onDelete={()=>removeItem("products",p.id)}/>)}</>}{panel==="categories"&&<><Pressable style={s.addRow} onPress={()=>openForm("category-form")}><Text style={s.addRowText}>＋ 新增分類</Text></Pressable>{data.categories.map(c=><ManageRow key={c.id} name={c.name} detail="商品分類" onEdit={()=>openForm("category-form",c)} onDelete={()=>removeItem("categories",c.id)}/>)}</>}{panel==="modifiers"&&<><Pressable style={s.addRow} onPress={()=>openForm("group-form")}><Text style={s.addRowText}>＋ 新增客製群組</Text></Pressable>{data.groups.map(g=><ManageRow key={g.id} name={g.name} detail={`${g.required?"必選":"非必選"} · ${g.multi?"多選":"單選"} · ${g.options.length} 個選項`} onEdit={()=>openForm("group-form",g)} onDelete={()=>removeItem("modifiers",g.id)}/>)}</>}{panel==="tables"&&<><Pressable style={s.addRow} onPress={()=>openForm("table-form")}><Text style={s.addRowText}>＋ 新增桌號</Text></Pressable>{data.tables.map(t=><ManageRow key={t} name={t} detail="內用桌號" onEdit={()=>openForm("table-form",{id:t,name:t})} onDelete={()=>removeItem("tables",t)}/>)}</>}{panel==="orders"&&<SalesDocuments orders={data.orders} emailGroups={data.emailGroups??["",""]} onStatusChange={updateOrderStatus} onItemReturn={updateOrderItemReturn}/>  }{panel==="einvoice"&&<EInvoiceSettings settings={data.printerSettings??createDefaultPrinterSettings()} merchantProfile={data.merchantProfile??createDefaultMerchantProfile()} onSettingsChange={(printerSettings)=>patchData(state=>({...state,printerSettings}))} onSaveMerchant={async(profile)=>{const updated:PosState={...data,merchantProfile:profile};await saveLocalState(updated);commitData(updated);}} onOpenPrinterManagement={()=>show("printers")}/>}{panel==="account"&&<AccountManagement merchantProfile={data.merchantProfile} emailGroups={data.emailGroups??["",""]} busy={backupBusy} notice={backupNotice} onSaveMerchant={async(profile)=>{const updated:PosState={...data,merchantProfile:profile};await saveLocalState(updated);commitData(updated);}} onBackupAndEmail={handleBackupAndEmail} onSaveLocalBackup={handleSaveLocalBackup} onImportBackup={handleImportBackup}/>}</ScrollView></>}
      {["product-form","category-form","group-form","table-form"].includes(panel??"")&&<>
        <ModalHeader title={formId?"編輯資料":"新增資料"} subtitle="內容儲存在本機 SQLite" onClose={()=>show(panel==="product-form"?"products":panel==="category-form"?"categories":panel==="group-form"?"modifiers":"tables")}/>
        <ScrollView style={s.formScroll}>
          <Field label="名稱" value={formName} onChange={setFormName} placeholder="請輸入名稱"/>
          {panel==="product-form"&&<>
            <Field label="商品價格（NT$）" value={formPrice} onChange={setFormPrice} placeholder="0" keyboardType="numeric"/>
            <Field label="副標／說明" value={formSubtitle} onChange={setFormSubtitle} placeholder="選填"/>
            <Text style={s.fieldLabel}>分類</Text>
            <View style={s.formChips}>{data.categories.map(c=><Pressable key={c.id} onPress={()=>setFormCategory(c.id)} style={[s.tableChip,formCategory===c.id&&s.tableSelected]}><Text style={[s.tableText,formCategory===c.id&&s.tableTextSelected]}>{c.name}</Text></Pressable>)}</View>
            <Text style={s.fieldLabel}>套用客製群組</Text>
            <View style={s.formChips}>{data.groups.map(g=><Pressable key={g.id} onPress={()=>setFormGroupIds(ids=>ids.includes(g.id)?ids.filter(i=>i!==g.id):[...ids,g.id])} style={[s.tableChip,formGroupIds.includes(g.id)&&s.tableSelected]}><Text style={[s.tableText,formGroupIds.includes(g.id)&&s.tableTextSelected]}>{g.name}</Text></Pressable>)}</View>
            <Pressable style={s.secondaryBtn} onPress={()=>void pickImage()}><Text style={s.secondaryText}>{formImageUri?"▧　商品圖片已選取":"▧　載入／更換商品圖片"}</Text></Pressable>
          </>}
          {panel==="group-form"&&<>
            <Text style={s.fieldLabel}>選項（每行一個，格式：名稱:加價）</Text>
            <TextInput multiline value={formOptionText} onChangeText={setFormOptionText} placeholder={'不辣:0\n加起司:20'} style={[s.input,s.multiline]}/>
            <View style={s.formChips}>
              <Pressable onPress={()=>setFormRequired(v=>!v)} style={[s.tableChip,formRequired&&s.tableSelected]}><Text style={[s.tableText,formRequired&&s.tableTextSelected]}>{formRequired?"必選":"非必選"}</Text></Pressable>
              <Pressable onPress={()=>setFormMulti(v=>!v)} style={[s.tableChip,formMulti&&s.tableSelected]}><Text style={[s.tableText,formMulti&&s.tableTextSelected]}>{formMulti?"多選":"單選"}</Text></Pressable>
            </View>
            <Text style={s.fieldLabel}>套用商品</Text>
            <Text style={s.sectionCaption}>選取要使用「{formName || "此客製群組"}」的商品；請先選分類，再勾選商品。</Text>
            <Text style={[s.sectionCaption,{color:C.orangeDark,fontWeight:"800",marginBottom:5}]}>{formProductIds.length} 項已選擇</Text>
            <View style={s.formChips}>{modifierAssignmentCategories.map(category=>{
              const categoryProductCount=filterModifierProductsByCategory(data.products,category.id,modifierCategoryIds).length;
              const active=formProductCategoryId===category.id;
              return <Pressable key={category.id} accessibilityRole="button" accessibilityState={{selected:active}} onPress={()=>setFormProductCategoryId(category.id)} style={[s.tableChip,active&&s.tableSelected]}>
                <Text style={[s.tableText,active&&s.tableTextSelected]}>{category.name} · {categoryProductCount}</Text>
              </Pressable>;
            })}</View>
            {modifierAssignmentCategories.length===0?<Text style={s.sectionCaption}>尚未建立商品，請先新增商品後再套用。</Text>:!formProductCategoryId?<Text style={s.sectionCaption}>請先選擇分類以載入商品。</Text>:<>
              <View style={{flexDirection:"row",alignItems:"center",justifyContent:"space-between",marginBottom:6}}>
                <Text style={s.sectionCaption}>{modifierAssignmentCategories.find(category=>category.id===formProductCategoryId)?.name}商品</Text>
                <Pressable accessibilityRole="button" accessibilityLabel={modifierAssignmentAllSelected?"取消全選目前分類商品":"全選目前分類商品"} disabled={!modifierAssignmentProducts.length} onPress={()=>setFormProductIds(ids=>toggleModifierCategorySelection(ids,modifierAssignmentProducts))} style={[s.secondaryBtn,{paddingVertical:6,paddingHorizontal:12},!modifierAssignmentProducts.length&&{opacity:0.5}]}>
                  <Text style={s.secondaryText}>{modifierAssignmentAllSelected?"取消全選":"全選"}</Text>
                </Pressable>
              </View>
              {modifierAssignmentProducts.length===0?<Text style={s.sectionCaption}>{data.products.length===0?"尚未建立商品，請先新增商品後再套用。":"此分類尚無商品。"}</Text>:modifierAssignmentProducts.map(product=>{
                const selected=formProductIds.includes(product.id);
                return <Pressable key={product.id} accessibilityRole="checkbox" accessibilityLabel={`套用客製化至 ${product.name}`} accessibilityState={{checked:selected}} onPress={()=>setFormProductIds(ids=>ids.includes(product.id)?ids.filter(id=>id!==product.id):[...ids,product.id])} style={[s.manageRow,{paddingHorizontal:8,borderRadius:9},selected&&{backgroundColor:C.pale,borderColor:C.orange}]}>
                  <View style={{width:20,height:20,borderRadius:6,borderWidth:1,borderColor:selected?C.orange:C.line,backgroundColor:selected?C.orange:"white",alignItems:"center",justifyContent:"center"}}><Text style={{color:"white",fontSize:13,fontWeight:"900"}}>{selected?"✓":""}</Text></View>
                  <View style={{flex:1}}><Text style={[s.manageName,selected&&{color:C.orangeDark}]}>{product.name}</Text><Text style={s.sectionCaption}>{fmt(product.price)}</Text></View>
                  <Text style={{fontSize:11,fontWeight:"800",color:selected?C.orangeDark:C.muted}}>{selected?"已套用":"選取"}</Text>
                </Pressable>;
              })}
            </>}
          </>}
        </ScrollView>
        <View style={s.formFooter}><Pressable onPress={()=>show(panel==="product-form"?"products":panel==="category-form"?"categories":panel==="group-form"?"modifiers":"tables")} style={s.secondaryBtn}><Text style={s.secondaryText}>取消</Text></Pressable><Pressable onPress={saveForm} style={s.primaryBtn}><Text style={s.primaryText}>儲存</Text></Pressable></View>
      </>}
      </View></KeyboardAvoidingView></View></Modal>
    <Modal visible={panel==="printers"} animationType="fade" transparent onRequestClose={()=>show(null)}><View style={s.scrim}><KeyboardAvoidingView behavior={Platform.OS==="ios"?"padding":undefined} style={s.modalFrame}><View style={[s.modalCard,s.wideModal]}><ModalHeader title="打印機管理" subtitle="設定保存在本機；未完成原生驅動前不會回報已列印" onClose={()=>show(null)}/><ScrollView style={[s.modalScroll,{maxHeight:"82%"}]}><PrinterManagement settings={data.printerSettings??createDefaultPrinterSettings()} businessName={data.merchantProfile?.businessName??"橘點 POS"} categories={data.categories} products={data.products} onChange={(printerSettings)=>patchData(state=>({...state,printerSettings}))} onSaveSettings={async(printerSettings)=>{const updated:PosState={...data,printerSettings};await saveLocalState(updated);commitData(updated);}} onProductLabelChange={(productId,enabled)=>patchData(state=>({...state,products:state.products.map(product=>product.id===productId?{...product,printLabel:enabled}:product)}))} onOpenElectronicInvoice={()=>show("einvoice")}/></ScrollView></View></KeyboardAvoidingView></View></Modal>
    <Modal visible={completedOrder!==null} animationType="fade" transparent onRequestClose={()=>setCompletedOrder(null)}><View style={s.scrim}><View style={[s.modalCard,s.successCard]}><View style={s.successMark}><Text style={s.successMarkText}>✓</Text></View><Text style={s.successTitle}>結帳完成</Text><Text style={s.successThanks}>感謝您的光臨，期待再次為您服務。</Text>{completedOrder&&<View style={s.successInfo}><View style={s.successInfoRow}><Text style={s.successInfoLabel}>訂單編號</Text><Text style={s.successInfoValue}>{completedOrder.number}</Text></View><View style={s.successInfoRow}><Text style={s.successInfoLabel}>應收金額</Text><Text style={s.successInfoValue}>{fmt(completedOrder.subtotal)}</Text></View><View style={s.successInfoRow}><Text style={s.successInfoLabel}>實收金額</Text><Text style={s.successInfoValue}>{fmt(completedOrder.received)}</Text></View><View style={s.successInfoRow}><Text style={s.successInfoLabel}>找零</Text><Text style={s.successInfoValue}>{fmt(completedOrder.change)}</Text></View></View>}<Text style={s.successNote}>訂單已保存於本機。{printNotice ? `\n${printNotice}` : ""}</Text><Pressable onPress={()=>setCompletedOrder(null)} style={[s.primaryBtn,{width:"100%"}]}><Text style={s.primaryText}>完成</Text></Pressable></View></View></Modal>
    <Modal visible={panel==="handover"} animationType="fade" transparent onRequestClose={()=>show(null)}><View style={s.scrim}><KeyboardAvoidingView behavior={Platform.OS==="ios"?"padding":undefined} style={s.modalFrame}><View style={[s.modalCard,s.wideModal]}><ModalHeader title="交接班營收" subtitle="日／月／年報表 · Excel Email" onClose={()=>show(null)}/><ScrollView style={[s.modalScroll,{maxHeight:"82%"}]}><HandoverReport orders={data.orders} handoverRecords={data.handoverRecords??[]} onRecordHandover={async(record)=>{const attendanceRecords=data.attendanceRecords??[];const open=findOpenAttendanceRecord(attendanceRecords);if(open&&open.employeeId!==loggedInEmployeeId)throw new Error("有其他員工尚未下班打卡，請先處理該員工的打卡。");const closedRecords=open?attendanceRecords.map(item=>item.id===open.id?{...item,clockOut:record.recordedAt}:item):attendanceRecords;const updated:PosState={...data,handoverRecords:[...(data.handoverRecords??[]),record],attendanceRecords:closedRecords};await saveLocalState(updated);commitData(updated);}} emailGroups={data.emailGroups??["",""]} onEmailGroupsChange={(emailGroups)=>patchData(state=>({...state,emailGroups}))} onHandoverComplete={()=>{setLoggedInEmployeeId(null);setAccessNotice("交接班完成，您已登出；請輸入下一位員工工號登入。");show(null);}}/></ScrollView></View></KeyboardAvoidingView></View></Modal>
  </View>;
}
function ProductDisplayControls({preferences,onChange}:{preferences:NonNullable<PosState["productDisplay"]>;onChange:(patch:Partial<NonNullable<PosState["productDisplay"]>>)=>void}){
  return <View style={s.displaySettingsPanel}><View style={s.displaySettingsPanelHeader}><Text style={s.displaySettingsTitle}>商品顯示</Text><Text style={s.displaySettingsDescription}>設定商品圖片與字級，僅影響商品卡的呈現。</Text></View><View style={s.displaySettingsBlock}><Text style={s.displaySettingsTitle}>商品圖片</Text><View style={s.displayChoiceRow}>{([{value:true,label:"顯示圖片"},{value:false,label:"隱藏圖片"}] as const).map(option=>{const selected=preferences.showImages===option.value;return <Pressable key={option.label} accessibilityRole="button" accessibilityState={{selected}} onPress={()=>onChange({showImages:option.value})} style={[s.displayChoice,selected&&s.displayChoiceSelected]}><Text style={[s.displayChoiceText,selected&&s.displayChoiceTextSelected]}>{option.label}</Text></Pressable>;})}</View></View><View style={s.displaySettingsBlock}><Text style={s.displaySettingsTitle}>商品字級</Text><View style={s.displayChoiceRow}>{(["small","medium","large"] as const).map(fontSize=>{const selected=preferences.fontSize===fontSize;const label=fontSize==="small"?"小":fontSize==="medium"?"中":"大";return <Pressable key={fontSize} accessibilityRole="button" accessibilityLabel={`${label}字級`} accessibilityState={{selected}} onPress={()=>onChange({fontSize})} style={[s.displayChoice,s.displayFontChoice,selected&&s.displayChoiceSelected]}><Text style={[s.displayChoiceText,selected&&s.displayChoiceTextSelected]}>{label}</Text><Text style={[s.displayFontPreview,{fontSize:fontSize==="small"?12:fontSize==="medium"?16:20,color:selected?C.orangeDark:C.muted}]}>Aa</Text></Pressable>;})}</View></View><Text style={s.displaySettingsNote}>設定會保存在本機，關閉並重新開啟 App 後仍會保留。</Text></View>;
}

function ScreenDisplayControls({density,orientation,onChange,orientationNotice}:{density:NonNullable<PosState["screenDisplay"]>["density"];orientation:ScreenOrientationPreference;onChange:(patch:Partial<NonNullable<PosState["screenDisplay"]>>)=>void;orientationNotice:string}){
  const options=[{value:"compact",label:"較精簡",detail:"較多商品可同時顯示"},{value:"standard",label:"標準",detail:"平板與手機通用"},{value:"comfortable",label:"較寬鬆",detail:"字級及觸控間距較大"}] as const;
  const orientationOptions=[{value:"landscape",label:"橫向"},{value:"portrait",label:"直向"}] as const;
  return <View style={s.displaySettingsPanel}><View style={s.displaySettingsPanelHeader}><Text style={s.displaySettingsTitle}>畫面方向</Text><Text style={s.displaySettingsDescription}>選擇收銀工作台使用橫向或直向排列。</Text></View><View style={s.displayChoiceRow}>{orientationOptions.map(option=>{const selected=orientation===option.value;return <Pressable key={option.value} accessibilityRole="button" accessibilityState={{selected}} onPress={()=>onChange({orientation:option.value})} style={[s.displayChoice,{minHeight:56},selected&&s.displayChoiceSelected]}><Text style={[s.displayChoiceText,selected&&s.displayChoiceTextSelected]}>{option.label}</Text></Pressable>;})}</View>{!!orientationNotice&&<Text style={[s.sectionCaption,{color:C.orangeDark}]}>{orientationNotice}</Text>}<Text style={s.displaySettingsNote}>選擇後會立即套用並保存在本機；原生 App 會鎖定方向，Web 預覽則依瀏覽器視窗顯示。</Text><View style={[s.displaySettingsBlock,{marginTop:14}]}><Text style={s.displaySettingsTitle}>收銀畫面密度</Text><Text style={s.displaySettingsDescription}>依裝置尺寸調整收銀區、商品卡、字級及間距。</Text><View style={s.displayChoiceRow}>{options.map(option=>{const selected=density===option.value;return <Pressable key={option.value} accessibilityRole="button" accessibilityState={{selected}} onPress={()=>onChange({density:option.value})} style={[s.displayChoice,{minHeight:82},selected&&s.displayChoiceSelected]}><Text style={[s.displayChoiceText,selected&&s.displayChoiceTextSelected]}>{option.label}</Text><Text style={[s.displaySettingsDescription,{textAlign:"center",marginTop:5}]}>{option.detail}</Text></Pressable>;})}</View><Text style={s.displaySettingsNote}>舊資料缺少密度設定時預設使用標準尺寸。</Text></View></View>;
}
function ModalHeader({title,subtitle,onClose}:{title:string;subtitle:string;onClose:()=>void}){return <View style={s.modalHeader}><View style={{flex:1}}><Text style={s.modalTitle}>{title}</Text>{!!subtitle&&<Text style={s.sectionCaption}>{subtitle}</Text>}</View><Pressable onPress={onClose} style={s.closeBtn}><Text style={{fontSize:20}}>×</Text></Pressable></View>}
function Summary({label,value,color}:{label:string;value:number;color:string}){return <View style={s.summaryItem}><Text style={s.summaryLabel}>{label}</Text><Text style={[s.summaryValue,{color}]}>{money(value)}</Text></View>}
function Field({label,value,onChange,placeholder,keyboardType}:{label:string;value:string;onChange:(v:string)=>void;placeholder:string;keyboardType?:any}){return <View style={s.field}><Text style={s.fieldLabel}>{label}</Text><TextInput value={value} onChangeText={onChange} placeholder={placeholder} keyboardType={keyboardType} style={s.input}/></View>}
function ManageRow({name,detail,onEdit,onDelete,active,onToggle}:{name:string;detail:string;onEdit:()=>void;onDelete:()=>void;active?:boolean;onToggle?:(active:boolean)=>void}){return <View style={s.manageRow}><View style={{flex:1}}><Text style={s.manageName}>{name}</Text><Text style={s.sectionCaption}>{detail}</Text></View>{onToggle&&typeof active==="boolean"&&<View style={{minWidth:82,alignItems:"center"}}><Text style={{fontSize:10,fontWeight:"800",color:active?C.green:C.muted}}>{active?"販售中":"已售完"}</Text><Switch value={active} onValueChange={onToggle} trackColor={{false:"#D1CCC5",true:C.orange}} thumbColor="#FFFFFF" accessibilityRole="switch" accessibilityLabel={`${name}販售狀態`} accessibilityHint="關閉後從收銀點餐格與顧客 QR 菜單隱藏" /></View>}<Pressable onPress={onEdit} style={s.miniAction}><Text style={s.miniActionText}>編輯</Text></Pressable><Pressable onPress={onDelete} style={[s.miniAction,{backgroundColor:"#FCECE5"}]}><Text style={[s.miniActionText,{color:C.orangeDark}]}>刪除</Text></Pressable></View>}
const s=StyleSheet.create({
  pendingQrPill:{alignSelf:"center",marginLeft:"auto",marginRight:8,paddingHorizontal:11,paddingVertical:9,borderRadius:16,backgroundColor:"#FFF3E8",borderWidth:1,borderColor:"#FFD3BD"},pendingQrText:{color:"#963B17",fontWeight:"900",fontSize:12},
  cashDrawerHeaderButton:{alignSelf:"center",minWidth:118,height:48,paddingHorizontal:9,borderRadius:11,backgroundColor:"#FFF8F2",borderWidth:1,borderColor:"#FFD3BD",alignItems:"center",justifyContent:"center",marginLeft:5},cashDrawerButtonText:{color:C.orangeDark,fontSize:12,fontWeight:"900"},cashDrawerCountText:{color:C.muted,fontSize:9,marginTop:2},receiptToggleRow:{minHeight:54,flexDirection:"row",alignItems:"center",gap:12,paddingHorizontal:14,paddingVertical:7,borderRadius:12,borderWidth:1,borderColor:C.line,backgroundColor:"#FFFDF9",marginTop:8},receiptToggleTitle:{fontSize:14,fontWeight:"900",color:C.ink},staffHeaderAction:{alignSelf:"center",minWidth:84,height:48,paddingHorizontal:10,borderRadius:12,backgroundColor:C.orange,alignItems:"center",justifyContent:"center",marginLeft:6},staffHeaderText:{color:"white",fontSize:13,fontWeight:"900"},headerActionProminent:{alignSelf:"center",minWidth:154,height:48,paddingHorizontal:14,borderRadius:13,borderWidth:1,borderColor:"#FFFFFF",borderLeftWidth:0,backgroundColor:"#FFFDF9",flexDirection:"row",alignItems:"center",justifyContent:"center",gap:8,marginLeft:6,shadowColor:"#81300F",shadowOffset:{width:0,height:3},shadowOpacity:0.18,shadowRadius:4,elevation:3},headerActionActive:{backgroundColor:"#FFE1D1",borderColor:"#FFD3BD"},headerActionIcon:{color:C.orange,fontSize:20,fontWeight:"900"},headerActionChevron:{color:C.orangeDark,fontSize:14,fontWeight:"900"},
  root:{flex:1,backgroundColor:C.cream},loading:{flex:1,backgroundColor:C.cream,alignItems:"center",justifyContent:"center",gap:12},error:{color:C.orangeDark},
  header:{height:66,backgroundColor:C.orange,flexDirection:"row",alignItems:"stretch",paddingHorizontal:14},brand:{width:180,flexDirection:"row",alignItems:"center",gap:10},logoImage:{width:40,height:40,borderRadius:12},brandTitle:{fontSize:17,fontWeight:"900",color:"white"},brandSub:{fontSize:10,color:"#FFE2D2",marginTop:2},categoryBar:{height:44,backgroundColor:C.orange,borderRadius:10,overflow:"hidden",marginBottom:8},categoryScroller:{flex:1},catTab:{minWidth:83,paddingHorizontal:15,justifyContent:"center",alignItems:"center",borderLeftWidth:StyleSheet.hairlineWidth,borderLeftColor:"rgba(255,255,255,.17)"},catActive:{backgroundColor:"rgba(255,255,255,.17)"},catText:{color:"#FFE9DD",fontSize:14,fontWeight:"700"},catTextActive:{color:"white"},headerAction:{minWidth:104,alignItems:"center",justifyContent:"center",borderLeftWidth:1,borderLeftColor:"rgba(255,255,255,.25)"},headerActionText:{color:"white",fontWeight:"800",fontSize:14},
  adminSide:{width:154,flexGrow:0,flexShrink:0,maxWidth:154,backgroundColor:"#FFF9F4",paddingHorizontal:10,paddingVertical:10,borderRightWidth:1,borderColor:C.line},adminTitle:{fontSize:14,fontWeight:"900",color:C.ink,marginBottom:10,paddingHorizontal:4},adminItem:{backgroundColor:"white",borderWidth:1,borderColor:C.line,paddingVertical:11,paddingHorizontal:9,borderRadius:9,overflow:"hidden",position:"relative",flexDirection:"row",gap:7,alignItems:"center",justifyContent:"space-between",marginBottom:7},adminLockedOverlay:{position:"absolute",left:0,right:0,top:0,bottom:0,backgroundColor:"rgba(0,0,0,0.4)",alignItems:"flex-end",justifyContent:"center",paddingHorizontal:9},adminLockedText:{color:"#FFFFFF",fontSize:10,fontWeight:"900"},adminLabel:{color:C.ink,fontWeight:"700",fontSize:12},adminArrow:{fontSize:15,color:C.orange},localOnly:{color:C.green,fontWeight:"700",fontSize:10,marginTop:8},body:{flex:1,flexDirection:"row",minHeight:0},
  cartPanel:{backgroundColor:"#FBFAF8",borderRightWidth:1,borderColor:C.line,padding:14,minHeight:0},cartHead:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",paddingBottom:12,borderBottomWidth:1,borderColor:C.line},cartTitle:{fontSize:18,fontWeight:"800",color:C.ink},sectionCaption:{fontSize:11,color:C.muted,marginTop:3},modeSwitch:{flexDirection:"row",borderRadius:9,backgroundColor:"#ECE9E4",padding:3},modeBtn:{paddingVertical:6,paddingHorizontal:10,borderRadius:7},modeSelected:{backgroundColor:"white",borderWidth:1,borderColor:C.orange},modeText:{fontSize:11,color:C.muted,fontWeight:"700"},modeTextSelected:{color:C.orangeDark},tableBar:{flexDirection:"row",alignItems:"center",gap:7,paddingVertical:9,borderBottomWidth:1,borderColor:C.line},tableLabel:{fontSize:11,fontWeight:"700",color:C.muted},tableChip:{borderRadius:8,borderWidth:1,borderColor:C.line,paddingHorizontal:10,paddingVertical:6,marginRight:6,backgroundColor:"white"},tableSelected:{borderColor:C.orange,backgroundColor:C.pale},tableText:{fontSize:11,color:C.muted,fontWeight:"700"},tableTextSelected:{color:C.orangeDark},cartList:{flex:1,minHeight:0},cartRow:{borderBottomWidth:1,borderColor:C.line,paddingVertical:9},cartItem:{flexDirection:"row",alignItems:"center",gap:8},cartName:{fontSize:12,fontWeight:"800",color:C.ink},cartMods:{fontSize:10,color:C.muted,marginTop:2},cartPrice:{fontSize:12,fontWeight:"800",color:C.orangeDark},qtyActions:{flexDirection:"row",alignItems:"center",justifyContent:"flex-end",gap:10,marginTop:5},qtyCircle:{width:25,height:25,borderRadius:13,borderWidth:1,borderColor:C.line,backgroundColor:"white",alignItems:"center",justifyContent:"center"},qtyGlyph:{fontSize:15,color:C.orangeDark,fontWeight:"800"},qty:{fontSize:12,fontWeight:"800",color:C.ink},empty:{flex:1,alignItems:"center",justifyContent:"center",padding:24,gap:7},emptyTitle:{fontSize:14,fontWeight:"800",color:C.ink},phoneRow:{paddingVertical:5,borderTopWidth:1,borderColor:C.line,gap:5},pickupRow:{paddingVertical:9,borderTopWidth:1,borderColor:C.line,flexDirection:"row",justifyContent:"space-between",alignItems:"center"},pickupValue:{color:C.orangeDark,fontWeight:"800",fontSize:12},pickupInput:{minWidth:90,paddingVertical:4,paddingHorizontal:8,borderRadius:7,borderWidth:1,borderColor:C.line,backgroundColor:"white",textAlign:"right",fontSize:12,color:C.orangeDark,fontWeight:"800"},totalArea:{paddingVertical:8,flexDirection:"row",justifyContent:"space-between",alignItems:"center"},total:{fontSize:24,fontWeight:"900",color:C.ink},checkoutButton:{height:54,backgroundColor:C.orange,borderRadius:14,alignItems:"center",justifyContent:"center",marginTop:5},
  productsPanel:{flex:1,paddingHorizontal:16,paddingTop:14,paddingBottom:8,minWidth:0},sectionTop:{height:48,flexDirection:"row",alignItems:"center",justifyContent:"space-between",marginBottom:10},sectionTitle:{fontSize:18,fontWeight:"900",color:C.ink},addProduct:{backgroundColor:C.orange,borderRadius:10,paddingVertical:9,paddingHorizontal:13},gridWrap:{flex:1,minHeight:0},grid:{paddingBottom:4},productCard:{padding:3,flexDirection:"row"},productPhoto:{width:"30%",height:"100%",borderTopLeftRadius:8,borderBottomLeftRadius:8,overflow:"hidden"},foodIconLarge:{flex:1,alignItems:"center",justifyContent:"center"},productImage:{width:"100%",height:"100%",resizeMode:"cover"},productInfo:{flex:1,backgroundColor:"white",paddingHorizontal:9,paddingVertical:6,borderTopRightRadius:8,borderBottomRightRadius:8,justifyContent:"space-between",minHeight:0},productInfoTight:{paddingHorizontal:3,paddingVertical:1},productName:{fontSize:12,fontWeight:"800",color:C.ink},productNameTight:{fontSize:9,lineHeight:11},productSub:{fontSize:10,color:C.muted,marginTop:1},productFoot:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",marginTop:0},productPrice:{fontSize:14,color:C.orangeDark,fontWeight:"900"},productPriceTight:{fontSize:9,lineHeight:10},quickAdd:{fontSize:17,color:C.orange,fontWeight:"900"},quickAddTight:{fontSize:10,lineHeight:10},gridFooter:{height:18,alignItems:"center"},
  scrim:{flex:1,backgroundColor:"rgba(33,29,25,.48)",justifyContent:"center",alignItems:"center",padding:12},modalFrame:{width:780,maxWidth:"100%",maxHeight:"94%"},modalCard:{backgroundColor:"#FFFDF9",borderRadius:18,overflow:"hidden",maxHeight:"100%"},wideModal:{width:"100%",maxWidth:1100},successCard:{width:"100%",maxWidth:440,padding:24,alignItems:"center",gap:13},successMark:{width:62,height:62,borderRadius:31,backgroundColor:"#E7F2E8",alignItems:"center",justifyContent:"center"},successMarkText:{color:C.green,fontSize:34,fontWeight:"900"},successTitle:{fontSize:24,fontWeight:"900",color:C.ink},successThanks:{fontSize:15,lineHeight:22,color:C.muted,textAlign:"center"},successInfo:{width:"100%",borderRadius:12,backgroundColor:C.cream,padding:14,gap:9},successInfoRow:{flexDirection:"row",justifyContent:"space-between",gap:8},successInfoLabel:{fontSize:13,color:C.muted},successInfoValue:{fontSize:14,fontWeight:"900",color:C.ink},successNote:{fontSize:11,color:C.muted,textAlign:"center"},modalHeader:{minHeight:68,flexDirection:"row",alignItems:"center",paddingHorizontal:18,borderBottomWidth:1,borderColor:C.line},modalTitle:{fontSize:19,fontWeight:"900",color:C.ink},closeBtn:{width:38,height:38,borderRadius:19,backgroundColor:C.gray,alignItems:"center",justifyContent:"center"},modalScroll:{maxHeight:450,paddingHorizontal:18},modalBottom:{padding:16,borderTopWidth:1,borderColor:C.line,flexDirection:"row",alignItems:"center",justifyContent:"space-between"},priceLarge:{fontSize:24,fontWeight:"900",color:C.orangeDark},primaryBtn:{backgroundColor:C.orange,borderRadius:11,minHeight:46,minWidth:140,paddingHorizontal:18,alignItems:"center",justifyContent:"center"},primaryText:{color:"white",fontSize:15,fontWeight:"900"},
	  groupBlock:{paddingVertical:15,borderBottomWidth:1,borderColor:C.line},groupHeader:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",marginBottom:10},groupName:{fontSize:15,fontWeight:"900",color:C.ink},groupRule:{fontSize:11,color:C.muted},optionGrid:{flexDirection:"row",flexWrap:"wrap",gap:8},optionCard:{width:"48%",borderWidth:1,borderColor:C.line,borderRadius:10,backgroundColor:"white",paddingHorizontal:10,paddingVertical:7},optionSelected:{borderWidth:2,borderColor:C.orange,backgroundColor:C.pale},optionSelect:{minHeight:29,flexDirection:"row",alignItems:"center",gap:7},checkMark:{width:17,height:17,borderRadius:9,borderWidth:1,borderColor:C.line,alignItems:"center",justifyContent:"center"},checkSelected:{borderColor:C.orange,backgroundColor:C.orange},optionName:{fontSize:12,fontWeight:"700",color:C.ink,flex:1},optionNameSelected:{color:C.orangeDark},optionPrice:{fontSize:10,color:C.muted},optionQty:{flexDirection:"row",alignItems:"center",justifyContent:"flex-end",gap:11,paddingTop:6},smallQty:{width:23,height:23,borderRadius:7,backgroundColor:"white",borderWidth:1,borderColor:C.line,alignItems:"center",justifyContent:"center"},
	  payHeader:{height:64,flexDirection:"row",alignItems:"center",gap:13,paddingHorizontal:16,borderBottomWidth:1,borderColor:C.line},backBtn:{width:34,height:38,alignItems:"center",justifyContent:"center"},pickupPill:{borderWidth:1,borderColor:C.line,paddingHorizontal:11,paddingVertical:8,color:C.ink,fontWeight:"800",fontSize:12},printPill:{backgroundColor:C.pale,paddingHorizontal:12,paddingVertical:9,borderRadius:20},printPillText:{color:C.orangeDark,fontWeight:"800",fontSize:12},
	  paymentBody:{flex:1,minHeight:0,flexDirection:"row"},payLeft:{width:"29%",backgroundColor:"#F2F0EC",padding:14,borderRightWidth:1,borderColor:C.line},payCartHead:{flexDirection:"row",justifyContent:"space-between",alignItems:"center",paddingBottom:10,borderBottomWidth:1,borderColor:C.line},payLine:{flexDirection:"row",alignItems:"center",paddingVertical:9,borderBottomWidth:1,borderColor:"#E5E2DD",gap:5},noteInput:{height:37,borderTopWidth:1,borderBottomWidth:1,borderColor:C.line,marginVertical:8,paddingHorizontal:7,fontSize:11},payTotalLeft:{flexDirection:"row",alignItems:"center",justifyContent:"space-between"},payRight:{flex:1,padding:14,minWidth:0},summaryRow:{flexDirection:"row",borderBottomWidth:1,borderColor:C.line,paddingBottom:12},summaryItem:{flex:1,paddingHorizontal:10,borderRightWidth:1,borderColor:C.line},summaryLabel:{fontSize:12,color:C.muted},summaryValue:{fontSize:23,fontWeight:"900",marginTop:3},paymentModes:{minHeight:50,flexDirection:"row",justifyContent:"space-between",alignItems:"center"},paymentType:{borderWidth:1,borderColor:C.line,paddingHorizontal:16,paddingVertical:9,backgroundColor:"white"},payTypeActive:{backgroundColor:C.orange,borderColor:C.orange},paymentTypeText:{fontSize:13,fontWeight:"800",color:C.muted},paidBreakdown:{fontSize:10,color:C.green,fontWeight:"700"},
	  productInfoNoImage:{borderTopLeftRadius:8,borderBottomLeftRadius:8,paddingHorizontal:10},
	  displaySettingsPanel:{padding:14,marginBottom:12,borderWidth:1,borderColor:C.line,borderRadius:10,backgroundColor:"#FBFAF8",gap:12},displaySettingsPanelHeader:{gap:3},displaySettingsBlock:{gap:7,paddingBottom:14,borderBottomWidth:1,borderColor:C.line},displaySettingsTitle:{fontSize:14,fontWeight:"900",color:C.ink},displaySettingsDescription:{fontSize:12,color:C.muted},displayChoiceRow:{flexDirection:"row",gap:10},displayChoice:{flex:1,minHeight:48,borderWidth:1,borderColor:C.line,borderRadius:10,backgroundColor:"white",alignItems:"center",justifyContent:"center",padding:8},displayChoiceSelected:{borderColor:C.orange,backgroundColor:C.pale},displayChoiceText:{fontSize:13,color:C.muted,fontWeight:"800"},displayChoiceTextSelected:{color:C.orangeDark},displayFontChoice:{minHeight:68},displayFontPreview:{fontWeight:"900"},displaySettingsNote:{fontSize:11,color:C.muted,lineHeight:17},
	  keyAndConfirm:{flex:1,flexDirection:"row",gap:9,minHeight:0,backgroundColor:C.cream,padding:8,borderRadius:12,borderWidth:1,borderColor:"#E8E0D6"},keypadArea:{flex:2.1,minWidth:0,gap:5},cashShortcutRow:{height:36,flexDirection:"row",gap:6},cashShortcut:{flex:1,borderRadius:7,borderWidth:1,borderColor:"#E5D8C8",backgroundColor:"#FBF7F1",alignItems:"center",justifyContent:"center"},cashShortcutEmphasis:{borderColor:"#EEC3AE",backgroundColor:"#FFF0E8"},cashShortcutText:{fontSize:12,color:"#51463D",fontWeight:"800"},cashShortcutTextEmphasis:{color:C.orangeDark},keypad:{flex:1,flexDirection:"row",flexWrap:"wrap",gap:3,alignContent:"stretch"},key:{width:"29%",height:"18%",minHeight:28,maxHeight:48,backgroundColor:"rgba(255,252,247,0.88)",alignItems:"center",justifyContent:"center",borderRadius:11,borderWidth:1,borderColor:"rgba(232,218,200,0.78)",shadowColor:"#2D241B",shadowOffset:{width:0,height:1},shadowOpacity:0.08,shadowRadius:2,elevation:1},keyText:{fontSize:17,color:"#51463D",fontWeight:"800"},confirmColumn:{flex:1.9,justifyContent:"space-between",gap:7},amountInfo:{flex:1.35,minHeight:92,backgroundColor:"#FFFDF9",borderWidth:1,borderColor:"#E8D9CA",borderRadius:12,padding:15,justifyContent:"center",shadowColor:"#8A5A35",shadowOffset:{width:0,height:2},shadowOpacity:0.09,shadowRadius:4,elevation:2},amountInput:{fontSize:27,fontWeight:"900",color:C.orangeDark,marginTop:8},changeInfo:{fontSize:13,fontWeight:"900",marginTop:6},addPayBtn:{backgroundColor:"#FFF0E8",minHeight:36,alignItems:"center",justifyContent:"center",borderRadius:8},confirmBtn:{flex:1,backgroundColor:"#484848",alignItems:"center",justifyContent:"center",borderRadius:8},confirmDisabled:{backgroundColor:"#858585"},confirmTitle:{fontSize:18,color:"white",fontWeight:"900"},confirmSub:{fontSize:12,color:"#E5E5E5",marginTop:5},
  addRow:{padding:13,backgroundColor:C.pale,borderRadius:10,marginVertical:8,alignItems:"center"},addRowText:{color:C.orangeDark,fontWeight:"900",fontSize:14},manageRow:{flexDirection:"row",alignItems:"center",gap:7,paddingVertical:11,borderBottomWidth:1,borderColor:C.line},manageName:{fontSize:14,fontWeight:"800",color:C.ink},miniAction:{paddingHorizontal:11,paddingVertical:7,borderRadius:8,backgroundColor:"#F0EFED"},miniActionText:{fontSize:11,fontWeight:"800",color:C.ink},orderCard:{padding:12,borderBottomWidth:1,borderColor:C.line},orderHeader:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",marginBottom:6},orderNum:{fontWeight:"900",color:C.ink,fontSize:13},orderDetail:{fontSize:11,color:C.muted,marginVertical:2},orderTotal:{fontWeight:"900",color:C.orangeDark,fontSize:15},
  backupSection:{paddingVertical:16,gap:10},backupHeading:{fontSize:17,fontWeight:"900",color:C.ink},backupDescription:{fontSize:13,color:C.muted,lineHeight:20},backupAction:{alignSelf:"flex-start",minWidth:190},backupNotice:{fontSize:12,color:C.green,fontWeight:"700",lineHeight:18},backupWarning:{fontSize:11,color:C.orangeDark,lineHeight:18,marginTop:8},formScroll:{paddingHorizontal:18,paddingVertical:10,maxHeight:440},field:{marginBottom:12},fieldLabel:{fontSize:12,fontWeight:"800",color:C.ink,marginBottom:6},input:{height:42,borderWidth:1,borderColor:C.line,borderRadius:9,backgroundColor:"white",paddingHorizontal:11,fontSize:13,color:C.ink},multiline:{height:115,textAlignVertical:"top",paddingTop:10},formChips:{flexDirection:"row",flexWrap:"wrap",marginBottom:12,marginTop:5},secondaryBtn:{minHeight:40,backgroundColor:"#F0EFED",borderRadius:9,paddingHorizontal:13,alignItems:"center",justifyContent:"center",marginVertical:6},secondaryText:{fontSize:12,color:C.ink,fontWeight:"800"},formFooter:{flexDirection:"row",justifyContent:"flex-end",gap:8,borderTopWidth:1,borderColor:C.line,padding:14}
});
