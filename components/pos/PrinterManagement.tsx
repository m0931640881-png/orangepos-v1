import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import type {
  Category,
  KitchenPrinterRoute,
  LabelSize,
  PrinterDevice,
  PrinterProtocol,
  PrinterFontSize,
  PrinterLayout,
  PrinterPaperWidth,
  PrinterSettings,
  PrintAlignment,
  Product,
} from "@/lib/pos/types";
import { createEmptySerialPrinterSettings } from "@/lib/pos/types";
import { DEFAULT_NETWORK_PRINTER_PORT, isValidIpv4Address, isValidPrinterPort, PRINTER_MODEL_PRESETS, validateNetworkPrinterAddress } from "@/lib/pos/printer-catalog";
import { removePrinterDevice } from "@/lib/pos/printer-settings";
import { discoverBluetoothPrinters, type DiscoveredBluetoothDevice } from "@/lib/pos/printer-discovery";
import { connectBlePrinter, disconnectBlePrinter, isBlePrinterConnected, scanBlePrinters, subscribeBlePrinterDisconnected, type BlePrinterCharacteristic, type DiscoveredBlePrinter } from "@/lib/pos/printer-ble";
import { testPrinterNetworkConnection } from "@/lib/pos/printer-connectivity";
import { testPrinterDevice, type PrinterTestKind } from "@/lib/pos/printer-jobs";
import { getPrinterErrorMessage, showPrinterErrorAlert } from "@/lib/pos/printer-error-alert";
import { buildEscposSimulationPreview } from "@/lib/pos/printer-escpos";
import { isXprinterOfficialSdkBrand } from "@/lib/pos/printer-xprinter-sdk-routing";
import { discoverUsbPrinters, requestUsbPrinterPermission, type DiscoveredUsbDevice } from "@/lib/pos/printer-usb";
import { hasUsbPrinterSelectionChanged } from "@/lib/pos/usb-printer-selection";
import { SerialPrinterSettingsEditor } from "@/components/pos/SerialPrinterSettings";

const C = { orange: "#F15A24", orangeDark: "#CE4B1D", cream: "#F6F2EB", paper: "#FFFFFF", ink: "#292724", muted: "#8A8580", line: "#E2DED7", pale: "#FFF0E8", green: "#3B8D65", red: "#A9472A" };
const makeId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

type Tab = "receipt" | "kitchen" | "label";
type Props = {
  settings: PrinterSettings;
  businessName?: string;
  categories: Category[];
  products: Product[];
  onChange: (settings: PrinterSettings) => void;
  onSaveSettings: (settings: PrinterSettings) => Promise<void>;
  onProductLabelChange: (productId: string, enabled: boolean) => void;
  onOpenElectronicInvoice: () => void;
};

export function PrinterManagement({ settings, businessName = "橘點 POS", categories, products, onChange, onSaveSettings, onProductLabelChange, onOpenElectronicInvoice }: Props) {
  const [tab, setTab] = useState<Tab>("receipt");
  const [savingSettings, setSavingSettings] = useState(false);
  const [saveNotice, setSaveNotice] = useState("");
  const confirmSaveSettings = async () => {
    setSavingSettings(true);
    setSaveNotice("");
    try {
      await onSaveSettings(settings);
      setSaveNotice("打印機設定已保存於本機；這不代表設備已連線或成功列印。");
    } catch (error) {
      setSaveNotice(error instanceof Error ? `保存失敗：${error.message}` : "打印機設定保存失敗，請稍後重試。");
    } finally {
      setSavingSettings(false);
    }
  };
  const updateDevice = (deviceId: string, patch: Partial<PrinterDevice>) => onChange({
    ...settings,
    devices: settings.devices.map((device) => device.id === deviceId ? { ...device, ...patch } : device),
  });
  const removeDevice = (deviceId: string) => onChange(removePrinterDevice(settings, deviceId));
  const createDevice = (name: string): PrinterDevice => ({ id: makeId("printer"), name, brand: "", model: "", paperWidth: "80", connection: "unset", protocol: "unknown", address: "", port: null });
  const updateKitchenRoutes = (routes: KitchenPrinterRoute[]) => onChange({ ...settings, kitchen: { ...settings.kitchen, routes } });
  const updateReceiptLayout = (patch: Partial<PrinterLayout>) => onChange({ ...settings, receipt: { ...settings.receipt, layout: { ...settings.receipt.layout, ...patch } } });
  const updateKitchenLayout = (patch: Partial<PrinterLayout>) => onChange({ ...settings, kitchen: { ...settings.kitchen, layout: { ...settings.kitchen.layout, ...patch } } });
  const updateLabelLayout = (patch: Partial<PrinterLayout>) => onChange({ ...settings, label: { ...settings.label, layout: { ...settings.label.layout, ...patch } } });
  const addKitchenPrinter = () => {
    const device = createDevice(`廚房機 ${settings.kitchen.routes.length + 1}`);
    onChange({ ...settings, devices: [...settings.devices, device], kitchen: { ...settings.kitchen, routes: [...settings.kitchen.routes, { id: makeId("route"), deviceId: device.id, categoryIds: [], productIds: [] }] } });
  };
  const updateRoute = (routeId: string, patch: Partial<KitchenPrinterRoute>) => updateKitchenRoutes(settings.kitchen.routes.map((route) => route.id === routeId ? { ...route, ...patch } : route));
  const addDeviceForModule = (module: Tab) => {
    const device = createDevice(module === "label" ? "標籤機" : "收據機");
    onChange({ ...settings, devices: [...settings.devices, device], ...(module === "label" ? { label: { ...settings.label, deviceId: device.id } } : { receipt: { ...settings.receipt, deviceId: device.id } }) });
  };
  const selectedReceiptDevice = settings.devices.find((device) => device.id === settings.receipt.deviceId) ?? null;
  const selectedLabelDevice = settings.devices.find((device) => device.id === settings.label.deviceId) ?? null;

  return <View style={s.root}>
    <View style={s.warning}>
      <Text style={s.warningTitle}>列印傳輸與實際出紙請分開確認</Text>
      <Text style={s.warningText}>已接入 Epson ePOS、ESC/POS／TSPL 原始資料及芯烨／Xprinter 官方 Android SDK 傳輸；SDK 連接埠支援 USB、網路、Bluetooth Classic 與串口，BLE 仍走既有 GATT。BLE／USB 需要 Android 原生自訂建置。連線或傳送成功不代表印表機已正確解讀或實際出紙，請以設備驗收確認。</Text>
    </View>
    <View style={s.tabs}>{([
      ["receipt", "小票／電子發票"], ["kitchen", "廚房分區"], ["label", "標籤打印"],
    ] as const).map(([key, label]) => <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: tab === key }} onPress={() => setTab(key)} style={[s.tab, tab === key && s.tabActive]}>
      <Text style={[s.tabText, tab === key && s.tabTextActive]}>{label}</Text>
    </Pressable>)}</View>

    {tab === "receipt" && <View style={s.section}>
      <SectionTitle title="小票機設定" description="設定收據／電子發票輸出方式與對應印表機。" />
      <ChoiceRow label="輸出內容" value={settings.receipt.outputMode} options={[
        { value: "receipt", label: "打印收據" }, { value: "invoice", label: "打印電子發票" }, { value: "both", label: "兩者都打印" },
      ]} onChange={(outputMode) => onChange({ ...settings, receipt: { ...settings.receipt, outputMode } })} />
      <View style={s.controlBlock}>
        <Text style={s.fieldLabel}>收據／發票印表機</Text>
        <Pressable accessibilityRole="button" style={s.addSmallButton} onPress={() => addDeviceForModule("receipt")}>
          <Text style={s.addSmallText}>＋ 新增打印機</Text>
        </Pressable>
        <Text style={s.helpText}>新增後會直接設為收據／發票印表機。</Text>
      </View>
      {selectedReceiptDevice && <DeviceEditor key={selectedReceiptDevice.id} device={selectedReceiptDevice} businessName={businessName} printerLayout={settings.receipt.layout} testKind="receipt" onChange={(patch) => updateDevice(selectedReceiptDevice.id, patch)} onDelete={() => removeDevice(selectedReceiptDevice.id)} onConfirmSave={confirmSaveSettings} savingSettings={savingSettings} saveNotice={saveNotice} showPaperWidth />}
      <LayoutControls value={settings.receipt.layout} onChange={updateReceiptLayout} />
      <ReceiptPreview layout={settings.receipt.layout} paperWidth={selectedReceiptDevice?.paperWidth ?? "80"} />
      {(settings.receipt.outputMode === "invoice" || settings.receipt.outputMode === "both") && <View style={s.invoiceCard}>
        <Text style={s.cardTitle}>電子發票尚未啟用</Text>
        <Text style={s.helpText}>目前未串接服務商 API 或原生列印傳輸；此輸出選項僅記錄偏好，不會開立或傳送電子發票。服務商、商家開票資料、測試／正式環境及串口參數請至工作台「電子發票」區管理。</Text>
        <Pressable accessibilityRole="button" onPress={onOpenElectronicInvoice} style={s.addSmallButton}><Text style={s.addSmallText}>前往電子發票設定</Text></Pressable>
      </View>}
    </View>}

    {tab === "kitchen" && <View style={s.section}>
      <SectionTitle title="廚房機設定" description="可新增多台廚房機，依分類或指定商品分流。" />
      {settings.kitchen.routes.map((route, index) => {
        const device = settings.devices.find((candidate) => candidate.id === route.deviceId);
        return <View key={route.id} style={s.routeCard}>
          <View style={s.rowBetween}><Text style={s.cardTitle}>廚房機 {index + 1}</Text><Pressable onPress={() => updateKitchenRoutes(settings.kitchen.routes.filter((item) => item.id !== route.id))} style={s.removeButton}><Text style={s.removeText}>移除此路由</Text></Pressable></View>
          {device && <DeviceEditor key={device.id} device={device} businessName={businessName} printerLayout={settings.kitchen.layout} testKind="kitchen" onChange={(patch) => updateDevice(device.id, patch)} onDelete={() => removeDevice(device.id)} onConfirmSave={confirmSaveSettings} savingSettings={savingSettings} saveNotice={saveNotice} showPaperWidth />}
          <Text style={s.fieldLabel}>依分類分流（選取分類後，該分類商品會送到此機）</Text>
          <View style={s.chips}>{categories.map((category) => <ToggleChip key={category.id} label={category.name} selected={route.categoryIds.includes(category.id)} onPress={() => updateRoute(route.id, { categoryIds: toggleId(route.categoryIds, category.id) })} />)}</View>
          <Text style={s.fieldLabel}>額外指定商品</Text>
          <View style={s.chips}>{products.map((product) => <ToggleChip key={product.id} label={product.name} selected={route.productIds.includes(product.id)} onPress={() => updateRoute(route.id, { productIds: toggleId(route.productIds, product.id) })} />)}</View>
          {!route.categoryIds.length && !route.productIds.length && <Text style={s.helpText}>目前未指定分類或商品，此路由不會收到品項。</Text>}
        </View>;
      })}
      <Pressable style={s.addButton} onPress={addKitchenPrinter}><Text style={s.addButtonText}>＋ 新增廚房機</Text></Pressable>
      <LayoutControls value={settings.kitchen.layout} onChange={updateKitchenLayout} />
      <KitchenPreview layout={settings.kitchen.layout} />
    </View>}

    {tab === "label" && <View style={s.section}>
      <SectionTitle title="標籤機設定" description="使用標籤機輸出商品貼紙，不會把小票機預覽當成標籤。" />
      <ChoiceRow label="貼紙尺寸" value={settings.label.size} options={[
        { value: "35x25", label: "35 × 25 mm" }, { value: "40x30", label: "40 × 30 mm" },
      ]} onChange={(size) => onChange({ ...settings, label: { ...settings.label, size: size as LabelSize } })} />
      <View style={s.controlBlock}>
        <Text style={s.fieldLabel}>標籤印表機</Text>
        <Pressable accessibilityRole="button" style={s.addSmallButton} onPress={() => addDeviceForModule("label")}>
          <Text style={s.addSmallText}>＋ 新增打印機</Text>
        </Pressable>
        <Text style={s.helpText}>新增後會直接設為標籤機。</Text>
      </View>
      {selectedLabelDevice && <DeviceEditor key={selectedLabelDevice.id} device={selectedLabelDevice} businessName={businessName} printerLayout={settings.label.layout} testKind="label" labelSize={settings.label.size} onChange={(patch) => updateDevice(selectedLabelDevice.id, patch)} onDelete={() => removeDevice(selectedLabelDevice.id)} onConfirmSave={confirmSaveSettings} savingSettings={savingSettings} saveNotice={saveNotice} />}
      <LayoutControls value={settings.label.layout} onChange={updateLabelLayout} previewOnly />
      <LabelPreview layout={settings.label.layout} size={settings.label.size} />
      <View style={s.productListHeader}><Text style={s.cardTitle}>商品是否打印標籤</Text><Text style={s.helpText}>逐項開啟；預設不打印。</Text></View>
      {products.map((product) => <Pressable key={product.id} accessibilityRole="checkbox" accessibilityState={{ checked: Boolean(product.printLabel) }} onPress={() => onProductLabelChange(product.id, !product.printLabel)} style={s.productToggle}>
        <View style={{ flex: 1 }}><Text style={s.productName}>{product.name}</Text><Text style={s.helpText}>{categories.find((category) => category.id === product.categoryId)?.name ?? "未分類"}</Text></View>
        <Text style={[s.switchBadge, product.printLabel && s.switchBadgeOn]}>{product.printLabel ? "出標籤" : "不出標籤"}</Text>
      </Pressable>)}
    </View>}

    <Text style={s.localNote}>打印設定與商品標籤開關會保存於本機並納入 Excel 活頁簿備份。電子發票服務憑證不寫入備份檔。</Text>
  </View>;
}

function SectionTitle({ title, description }: { title: string; description: string }) {
  return <View style={s.sectionHeading}><Text style={s.sectionTitle}>{title}</Text><Text style={s.helpText}>{description}</Text></View>;
}

function ChoiceRow<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void }) {
  return <View style={s.controlBlock}><Text style={s.fieldLabel}>{label}</Text><View style={s.choiceRow}>{options.map((option) => <Pressable key={option.value} accessibilityRole="button" accessibilityState={{ selected: value === option.value }} onPress={() => onChange(option.value)} style={[s.choice, value === option.value && s.choiceSelected]}><Text style={[s.choiceText, value === option.value && s.choiceTextSelected]}>{option.label}</Text></Pressable>)}</View></View>;
}

function DeviceEditor({ device, businessName, printerLayout, testKind, labelSize, onChange, onDelete, onConfirmSave, savingSettings, saveNotice, showPaperWidth = false }: { device: PrinterDevice; businessName: string; printerLayout: PrinterLayout; testKind: PrinterTestKind; labelSize?: LabelSize; onChange: (patch: Partial<PrinterDevice>) => void; onDelete: () => void; onConfirmSave: () => Promise<void>; savingSettings: boolean; saveNotice: string; showPaperWidth?: boolean }) {
  const [modelsOpen, setModelsOpen] = useState(false);
  const [portOpen, setPortOpen] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanNotice, setScanNotice] = useState("");
  const [foundDevices, setFoundDevices] = useState<DiscoveredBluetoothDevice[]>([]);
  const [bleDevices, setBleDevices] = useState<DiscoveredBlePrinter[]>([]);
  const [bleCharacteristics, setBleCharacteristics] = useState<BlePrinterCharacteristic[]>([]);
  const [bleScanning, setBleScanning] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<"idle" | "connecting" | "connected" | "failed">("idle");
  const [connectionNotice, setConnectionNotice] = useState("");
  const [testingConnection, setTestingConnection] = useState(false);
  const [usbDevices, setUsbDevices] = useState<DiscoveredUsbDevice[]>([]);
  const [usbScanning, setUsbScanning] = useState(false);
  const [testingPrint, setTestingPrint] = useState(false);
  const [testPrintNotice, setTestPrintNotice] = useState("");
  const [simulationPreview, setSimulationPreview] = useState("");
  const defaultNetworkPort = device.protocol === "epos" ? 80 : DEFAULT_NETWORK_PRINTER_PORT;
  const networkPort = device.port ?? defaultNetworkPort;
  const networkError = validateNetworkPrinterAddress(device.address, networkPort);
  const canRunTestPrint = testKind === "label"
    ? device.protocol === "tspl"
    : device.protocol === "escpos" || (device.protocol === "epos" && device.connection === "network" && /epson/i.test(`${device.brand} ${device.model}`));
  const testPrintButtonLabel = testKind === "receipt" ? "實機測試列印｜收據測試單" : testKind === "kitchen" ? "實機測試列印｜廚房單" : "實機測試列印｜商品標籤";
  const currentDeviceRef = useRef(device);
  const onChangeRef = useRef(onChange);
  currentDeviceRef.current = device;
  onChangeRef.current = onChange;

  useEffect(() => {
    if (Platform.OS !== "android" || device.connection !== "usb") return;
    let disposed = false;
    let scanningNow = false;
    const permissionRequested = new Set<string>();
    const configuredCandidates = new Set<string>();
    const detectUsbPrinter = async () => {
      if (scanningNow) return;
      scanningNow = true;
      try {
        const devices = await discoverUsbPrinters();
        if (disposed) return;
        setUsbDevices((currentDevices) => JSON.stringify(currentDevices) === JSON.stringify(devices) ? currentDevices : devices);
        if (!devices.length) {
          permissionRequested.clear();
          configuredCandidates.clear();
          setScanNotice("USB 模式已啟用；插入印表機後會自動偵測。");
          return;
        }
        const current = currentDeviceRef.current;
        const matches = devices.filter((candidate) =>
          candidate.deviceName === current.usbDeviceName ||
          (candidate.vendorId === current.usbVendorId && candidate.productId === current.usbProductId &&
            (!current.usbSerialNumber || candidate.serialNumber === current.usbSerialNumber)),
        );
        const candidate = matches.length === 1 ? matches[0] : devices.length === 1 ? devices[0] : null;
        if (!candidate) {
          setScanNotice(`偵測到 ${devices.length} 個 USB 候選裝置；為避免連錯設備，請手動選取印表機。`);
          return;
        }
        if (!configuredCandidates.has(candidate.deviceName)) {
          configuredCandidates.add(candidate.deviceName);
          if (hasUsbPrinterSelectionChanged(current, candidate)) {
            onChangeRef.current({
              connection: "usb", usbDeviceName: candidate.deviceName, usbVendorId: candidate.vendorId,
              usbProductId: candidate.productId, usbSerialNumber: candidate.serialNumber,
              brand: candidate.manufacturerName || current.brand, model: candidate.productName || current.model,
            });
          }
        }
        if (permissionRequested.has(candidate.deviceName)) return;
        permissionRequested.add(candidate.deviceName);
        setScanNotice(`${candidate.productName || candidate.deviceName} 已自動偵測；正在請求 Android USB 授權。`);
        const granted = await requestUsbPrinterPermission(candidate.deviceName);
        if (disposed) return;
        if (granted) {
          setScanNotice("USB 已授權並準備傳送資料；請確認列印指令集後測試實際出紙。");
        } else {
          setConnectionStatus("failed");
          const message = "Android 未授予 USB 裝置權限；請允許系統授權視窗後重新插拔或重新搜尋。";
          setConnectionNotice(message);
          setScanNotice(message);
          showPrinterErrorAlert("USB 授權失敗", message);
        }
      } catch (error) {
        if (!disposed) setScanNotice(getPrinterErrorMessage(error, "USB 自動偵測失敗；請確認 OTG 連線與 Android USB Host 支援。"));
      } finally {
        scanningNow = false;
      }
    };
    void detectUsbPrinter();
    const timer = setInterval(() => void detectUsbPrinter(), 1500);
    return () => { disposed = true; clearInterval(timer); };
  }, [device.connection]);

  useEffect(() => {
    if (device.connection !== "bluetooth-ble" || !device.address) return;
    const subscription = subscribeBlePrinterDisconnected(device.address, () => {
      setConnectionStatus("failed");
      setConnectionNotice("BLE 連線已中斷，請重新連線。");
    });
    void isBlePrinterConnected(device.address).then((connected) => {
      if (connected) {
        setConnectionStatus("connected");
        setConnectionNotice("仍需確認已選取可寫入 GATT 特徵值。");
      }
    });
    return () => subscription.remove();
  }, [device.address, device.connection]);

  const confirmDelete = () => {
    const message = `確定刪除「${device.name || device.model || "印表機"}」？刪除後會解除小票／標籤指派並移除綁定此設備的廚房分流路由。`;
    if (Platform.OS === "web") {
      if (typeof window !== "undefined" && window.confirm(message)) onDelete();
      return;
    }
    Alert.alert("刪除打印機", message, [
      { text: "取消", style: "cancel" },
      { text: "刪除", style: "destructive", onPress: onDelete },
    ]);
  };

  const searchBluetooth = async () => {
    setScanning(true);
    setScanNotice("");
    setFoundDevices([]);
    try {
      const devices = await discoverBluetoothPrinters();
      setFoundDevices(devices);
      setScanNotice(devices.length ? `搜尋完成：找到 ${devices.length} 個附近藍牙裝置。` : "搜尋完成，沒有找到附近裝置。請確認印表機已開機並處於可搜尋狀態。");
    } catch (error) {
      const message = getPrinterErrorMessage(error, "請確認權限及裝置狀態。");
      setScanNotice(message);
      showPrinterErrorAlert("藍牙搜尋失敗", message);
    } finally {
      setScanning(false);
    }
  };

  const searchBleBluetooth = async () => {
    setBleScanning(true);
    setBleDevices([]);
    setConnectionNotice("正在搜尋附近 BLE 裝置…");
    try {
      const devices = await scanBlePrinters();
      setBleDevices(devices);
      setConnectionStatus("idle");
      setConnectionNotice(devices.length ? `搜尋完成：找到 ${devices.length} 個 BLE 裝置。請選取印表機並連線。` : "搜尋完成，沒有找到 BLE 裝置；確認印表機已開機並正在廣播。");
    } catch (error) {
      setConnectionStatus("failed");
      const message = getPrinterErrorMessage(error, "請確認權限、藍牙及設備狀態。");
      setConnectionNotice(message);
      showPrinterErrorAlert("BLE 搜尋失敗", message);
    } finally {
      setBleScanning(false);
    }
  };

  const connectBle = async () => {
    setConnectionStatus("connecting");
    setConnectionNotice("正在連線並探索可寫入的 BLE 特徵值…");
    try {
      const characteristics = await connectBlePrinter(device.address);
      setBleCharacteristics(characteristics);
      setConnectionStatus("connected");
      setConnectionNotice(characteristics.length
        ? `找到 ${characteristics.length} 個可寫入特徵值；請依印表機手冊選擇正確 UUID。`
        : "未找到可寫入特徵值；此機型可能使用專用服務或不支援以 BLE 傳送列印資料。");
    } catch (error) {
      setConnectionStatus("failed");
      const message = getPrinterErrorMessage(error, "請確認距離、電源及型號支援。");
      setConnectionNotice(message);
      showPrinterErrorAlert("BLE 連線失敗", message);
    }
  };

  const disconnectBle = async () => {
    setConnectionStatus("connecting");
    setConnectionNotice("正在中斷 BLE 連線…");
    try {
      await disconnectBlePrinter(device.address);
      setConnectionStatus("idle");
      setConnectionNotice("BLE 已中斷連線。");
    } catch (error) {
      setConnectionStatus("failed");
      const message = getPrinterErrorMessage(error, "無法中斷 BLE 連線。");
      setConnectionNotice(message);
      showPrinterErrorAlert("BLE 中斷連線失敗", message);
    }
  };

  const testNetworkConnection = async () => {
    setTestingConnection(true);
    setConnectionStatus("connecting");
    setConnectionNotice("正在連線至印表機 IP…");
    try {
      setConnectionNotice(await testPrinterNetworkConnection(device));
      setConnectionStatus("connected");
    } catch (error) {
      setConnectionStatus("failed");
      const message = getPrinterErrorMessage(error, "請確認印表機 IP、TCP 埠及區網連線。");
      setConnectionNotice(message);
      showPrinterErrorAlert("IP 連線失敗", message);
    } finally {
      setTestingConnection(false);
    }
  };

  const searchUsb = async () => {
    setUsbScanning(true);
    setScanNotice("");
    setUsbDevices([]);
    try {
      const devices = await discoverUsbPrinters();
      setUsbDevices(devices);
      setScanNotice(devices.length ? `USB Host 搜尋到 ${devices.length} 個候選裝置；請人工確認型號與 Bulk OUT，尚未確認為印表機。` : "沒有列舉到 USB 候選裝置；請確認 CK-710 OTG 線、印表機電源及 USB Host 模式。");
    } catch (error) {
      const message = getPrinterErrorMessage(error, "請使用含 USB Host 原生模組的 Android 自訂建置。");
      setScanNotice(message);
      showPrinterErrorAlert("USB 搜尋失敗", message);
    } finally {
      setUsbScanning(false);
    }
  };

  const runTestPrint = async () => {
    setTestingPrint(true);
    setTestPrintNotice("");
    setConnectionStatus("connecting");
    setConnectionNotice(`正在連線並傳送${testKind === "receipt" ? "收據" : testKind === "kitchen" ? "廚房單" : "商品標籤"}測試資料…`);
    try {
      const notice = await testPrinterDevice(device, { kind: testKind, businessName, layout: printerLayout, labelSize });
      setTestPrintNotice(notice);
      setConnectionStatus("connected");
      setConnectionNotice("測試資料已交給傳輸介面；請確認實際出紙，傳輸成功不代表已驗證紙面內容。");
    } catch (error) {
      const message = getPrinterErrorMessage(error, "未能傳送測試列印資料。請確認設備連線、指令集及印表機狀態。");
      setTestPrintNotice(message);
      setConnectionStatus("failed");
      setConnectionNotice(message);
      showPrinterErrorAlert("測試列印失敗", message);
    } finally {
      setTestingPrint(false);
    }
  };

  return <View style={s.deviceCard}>
    <View style={s.deviceHeading}><View style={{ flex: 1 }}><Text style={s.cardTitle}>{device.name || device.model || "印表機設備"}</Text><Text style={s.helpText}>設定僅存本機；目前未驗證連線或出紙。</Text></View><View style={s.deviceActions}><Text style={s.deviceBadge}>{device.connection === "unset" ? "未設定" : "設定中"}</Text><Pressable accessibilityRole="button" onPress={confirmDelete} style={s.deleteButton}><Text style={s.deleteText}>刪除打印機</Text></Pressable></View></View>
    <View style={s.referenceField}>
      <Text style={s.fieldLabel}>名稱</Text>
      <TextInput value={device.name} onChangeText={(name) => onChange({ name })} placeholder="打印機" style={s.referenceInput} />
    </View>

    <View style={s.controlBlock}>
      <Text style={s.fieldLabel}>印表機品牌與機型</Text>
      <Pressable accessibilityRole="button" accessibilityHint="展開後可上下滑動選擇機型" accessibilityState={{ expanded: modelsOpen }} onPress={() => setModelsOpen((open) => !open)} style={s.modelPickerButton}>
        <Text style={[s.modelPickerText, !device.model && s.modelPickerPlaceholder]}>{device.brand || device.model ? `${device.brand} ${device.model}`.trim() : "選擇機型（清單可上下滑動）"}</Text>
        <Text style={s.modelPickerArrow}>{modelsOpen ? "⌃" : "⌄"}</Text>
      </Pressable>
      {modelsOpen && <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" style={s.modelList}>
        {PRINTER_MODEL_PRESETS.map((preset) => <Pressable key={preset.id} accessibilityRole="button" accessibilityState={{ selected: Boolean(preset.brand || preset.model) && device.brand === preset.brand && device.model === preset.model }} onPress={() => {
          const nextConnection = preset.connection ?? device.connection;
          const currentDefaultPort = device.protocol === "epos" ? 80 : DEFAULT_NETWORK_PRINTER_PORT;
          const nextDefaultPort = preset.protocol === "epos" ? 80 : DEFAULT_NETWORK_PRINTER_PORT;
          onChange({ brand: preset.brand, model: preset.model, protocol: preset.protocol, ...(preset.connection ? { connection: preset.connection } : {}), ...(nextConnection === "network" && (!device.port || device.port === currentDefaultPort) ? { port: nextDefaultPort } : {}) });
          setModelsOpen(false);
        }} style={s.modelOption}>
          <Text style={s.modelOptionTitle}>{preset.label}</Text>
          <Text style={s.helpText}>{preset.protocol === "escpos" ? "選取後標記為 ESC/POS；仍需實機核對" : preset.protocol === "epos" ? "支援 ePOS 網路測試列印；仍需設定 IP 並用實機核對" : "需填寫／核對完整型號及命令集"}</Text>
        </Pressable>)}
      </ScrollView>}
      <View style={s.twoFields}><TextInput value={device.brand} onChangeText={(brand) => onChange({ brand })} placeholder="品牌（可手動輸入）" style={[s.input, { flex: 1 }]} /><TextInput value={device.model} onChangeText={(model) => onChange({ model })} placeholder="完整型號（可手動輸入）" style={[s.input, { flex: 1 }]} /></View>
      <Text style={s.helpText}>清單只是快速填寫；完整型號、介面及功能支援仍須依原廠資料確認。</Text>
    </View>

    <InlineSelect label="介面" value={device.connection} options={[
      { value: "unset", label: "請選擇" }, { value: "network", label: "區網 IP" }, { value: "bluetooth", label: "藍牙 Classic" }, { value: "bluetooth-ble", label: "藍牙 BLE" }, { value: "usb", label: "USB" }, { value: "serial", label: "RS-232 串口" },
    ]} onChange={(connection) => {
      if (device.connection === "bluetooth-ble" && connection !== "bluetooth-ble") void disconnectBlePrinter(device.address);
      if (connection !== device.connection) { setConnectionStatus("idle"); setConnectionNotice(""); }
      setFoundDevices([]); setScanNotice(""); setBleDevices([]); setBleCharacteristics([]);
      onChange({ connection, ...(connection === "network" ? { port: device.port ?? (device.protocol === "epos" ? 80 : DEFAULT_NETWORK_PRINTER_PORT) } : {}), ...(connection === "bluetooth-ble" && device.connection !== "bluetooth-ble" ? { address: "", bleServiceUuid: undefined, bleCharacteristicUuid: undefined } : {}), ...(connection === "serial" ? { serialSettings: device.serialSettings ?? createEmptySerialPrinterSettings() } : {}) });
    }} />

    {device.connection === "network" && <View style={s.connectionPanel}>
      <View style={s.referenceField}>
        <Text style={s.fieldLabel}>打印機的 IP 位址</Text>
        <TextInput value={device.address} onChangeText={(address) => onChange({ address })} placeholder="例如 192.168.1.50" autoCapitalize="none" keyboardType="decimal-pad" style={s.referenceInput} />
      </View>
      {(!isValidIpv4Address(device.address) || !isValidPrinterPort(networkPort)) && <Text accessibilityRole="alert" style={s.validationError}>{networkError}</Text>}
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: portOpen }} onPress={() => setPortOpen((open) => !open)} style={s.advancedLink}><Text style={s.advancedLinkText}>網路服務埠（目前：{networkPort}） {portOpen ? "−" : "+"}</Text></Pressable>
      {portOpen && <TextInput value={String(networkPort)} onChangeText={(value) => onChange({ port: value ? Number(value) : null })} placeholder={String(defaultNetworkPort)} keyboardType="numeric" style={s.input} />}
      <Text style={s.helpText}>{device.protocol === "epos" ? "Epson ePOS-Print 使用 HTTP 服務，預設埠 80；請確認印表機已啟用 ePOS-Print。" : "ESC/POS Raw 常見 TCP 埠 9100；需依實際印表機設定為準。"}</Text>
      <Pressable accessibilityRole="button" accessibilityState={{ disabled: testingConnection || Boolean(networkError) }} disabled={testingConnection || Boolean(networkError)} onPress={() => void testNetworkConnection()} style={[s.connectionTestButton, (testingConnection || Boolean(networkError)) && s.disabled]}>{testingConnection ? <ActivityIndicator size="small" color={C.orangeDark} /> : <Text style={s.connectionTestText}>測試 IP 連線</Text>}</Pressable>
      {!!connectionNotice && <Text accessibilityLiveRegion="polite" style={[s.connectionStatusText, connectionStatus === "connected" && s.connectionStatusConnected, connectionStatus === "failed" && s.connectionStatusFailed, connectionStatus === "connecting" && s.connectionStatusConnecting]}>{connectionStatus === "connecting" ? "連線中：" : connectionStatus === "connected" ? "已連線：" : connectionStatus === "failed" ? "連線失敗：" : ""}{connectionNotice}</Text>}
      {canRunTestPrint && <Pressable accessibilityRole="button" disabled={testingPrint || Boolean(networkError)} onPress={() => void runTestPrint()} style={[s.testPrintButton, (testingPrint || Boolean(networkError)) && s.disabled]}>{testingPrint ? <ActivityIndicator size="small" color={C.paper} /> : <Text style={s.testPrintButtonText}>{testPrintButtonLabel}</Text>}</Pressable>}
      {!canRunTestPrint && <Text style={s.validationError}>{testKind === "label" ? "標籤實測列印需選擇 TSPL 指令集。" : "收據／廚房單實測列印需選擇 ESC/POS，或符合品牌條件的 Epson ePOS 網路模式。"}</Text>}
      {!!testPrintNotice && <Text accessibilityLiveRegion="polite" style={s.printNotice}>{testPrintNotice}</Text>}
      <Text style={s.helpText}>此測試會將示範資料傳送至實機並可能實際出紙，不會建立正式訂單。</Text>
    </View>}

    {device.connection === "bluetooth" && <View style={s.connectionPanel}>
      <Text style={s.fieldLabel}>藍牙打印機</Text>
      <View style={s.bluetoothSearchRow}>
        <TextInput value={device.address} onChangeText={(address) => onChange({ address })} placeholder="搜尋選取或輸入 MAC／設備位址" autoCapitalize="none" style={[s.referenceInput, { flex: 1 }]} />
        <Pressable accessibilityRole="button" disabled={scanning || Platform.OS !== "android"} onPress={() => void searchBluetooth()} style={[s.scanButton, (scanning || Platform.OS !== "android") && s.scanButtonDisabled]}>
          {scanning ? <ActivityIndicator size="small" color={C.paper} /> : <Text style={s.scanButtonText}>搜尋</Text>}
        </Pressable>
      </View>
      {Platform.OS !== "android" && <Text style={s.validationError}>{Platform.OS === "web" ? "Web Preview 無法掃描；請以含藍牙原生模組的 Android 自訂建置使用。" : "目前藍牙 Classic 搜尋僅支援 Android；iOS 不提供此搜尋功能。"}</Text>}
      {!!scanNotice && <Text accessibilityLiveRegion="polite" style={s.helpText}>{scanNotice}</Text>}
      {foundDevices.map((found) => <Pressable key={found.address} onPress={() => { onChange({ connection: "bluetooth", address: found.address, name: found.name === "未命名藍牙裝置" ? device.name : found.name }); setScanNotice(`已選取 ${found.name}；位址已填入，尚未連線驗證。`); }} style={s.foundDevice}>
        <View style={{ flex: 1 }}><Text style={s.foundDeviceName}>{found.name}</Text><Text style={s.helpText}>{found.address}</Text></View><Text style={s.foundDeviceAction}>選取</Text>
      </Pressable>)}
      <Text style={s.helpText}>清單只列本次 Bluetooth Classic 搜尋發現的裝置，需人工確認是否為出單機；BLE-only 機型不會由此搜尋器列出。</Text>
      {canRunTestPrint && <Pressable accessibilityRole="button" disabled={testingPrint} onPress={() => void runTestPrint()} style={[s.testPrintButton, testingPrint && s.disabled]}>{testingPrint ? <ActivityIndicator size="small" color={C.paper} /> : <Text style={s.testPrintButtonText}>{testPrintButtonLabel}</Text>}</Pressable>}
      {!canRunTestPrint && <Text style={s.validationError}>{testKind === "label" ? "標籤實測列印需選擇 TSPL 指令集。" : "收據／廚房單實測列印需選擇 ESC/POS 指令集。"}</Text>}
      {!!testPrintNotice && <Text accessibilityLiveRegion="polite" style={s.printNotice}>{testPrintNotice}</Text>}
      {!!connectionNotice && <Text accessibilityLiveRegion="polite" style={[s.connectionStatusText, connectionStatus === "connected" && s.connectionStatusConnected, connectionStatus === "failed" && s.connectionStatusFailed, connectionStatus === "connecting" && s.connectionStatusConnecting]}>{connectionStatus === "connecting" ? "連線中：" : connectionStatus === "connected" ? "已連線：" : connectionStatus === "failed" ? "連線失敗：" : ""}{connectionNotice}</Text>}
    </View>}

    {device.connection === "bluetooth-ble" && <View style={s.connectionPanel}>
      <Text style={s.fieldLabel}>附近 BLE 印表機</Text>
      <Text style={s.helpText}>掃描約 8 秒；Android 7–11 會要求位置權限作為 BLE 掃描必要條件，Android 12 以上會要求附近裝置權限。</Text>
      <Pressable accessibilityRole="button" disabled={bleScanning || Platform.OS !== "android"} onPress={() => void searchBleBluetooth()} style={[s.scanButton, (bleScanning || Platform.OS !== "android") && s.scanButtonDisabled]}>{bleScanning ? <ActivityIndicator size="small" color={C.paper} /> : <Text style={s.scanButtonText}>搜尋附近 BLE 裝置</Text>}</Pressable>
      {Platform.OS !== "android" && <Text style={s.validationError}>BLE 印表機搜尋與連線目前僅支援 Android 原生自訂建置；Expo Go／Web 預覽無法存取原生 BLE。</Text>}
      {bleDevices.map((found) => <Pressable key={found.address} accessibilityRole="button" onPress={() => {
        onChange({ connection: "bluetooth-ble", address: found.address, name: found.name === "未命名 BLE 裝置" ? device.name : found.name, bleServiceUuid: undefined, bleCharacteristicUuid: undefined });
        setBleCharacteristics([]);
        setConnectionStatus("idle");
        setConnectionNotice(`${found.name} 已選取；尚未連線。`);
      }} style={s.foundDevice}>
        <View style={{ flex: 1 }}><Text style={s.foundDeviceName}>{found.name}</Text><Text style={s.helpText}>{found.address}{found.rssi === null ? "" : ` · RSSI ${found.rssi} dBm`}</Text></View><Text style={s.foundDeviceAction}>選取</Text>
      </Pressable>)}
      <TextInput value={device.address} onChangeText={(address) => { onChange({ address, bleServiceUuid: undefined, bleCharacteristicUuid: undefined }); setBleCharacteristics([]); setConnectionStatus("idle"); }} placeholder="選取附近設備，或輸入 BLE 裝置 ID" autoCapitalize="none" style={s.referenceInput} />
      <Pressable accessibilityRole="button" disabled={!device.address || connectionStatus === "connecting"} onPress={() => void connectBle()} style={[s.connectionTestButton, (!device.address || connectionStatus === "connecting") && s.disabled]}>{connectionStatus === "connecting" ? <ActivityIndicator size="small" color={C.orangeDark} /> : <Text style={s.connectionTestText}>連線並讀取可寫入 UUID</Text>}</Pressable>
      {!!device.address && connectionStatus === "connected" && <Pressable accessibilityRole="button" onPress={() => void disconnectBle()} style={s.disconnectButton}><Text style={s.disconnectButtonText}>中斷 BLE 連線</Text></Pressable>}
      {!!connectionNotice && <Text accessibilityLiveRegion="polite" style={[s.connectionStatusText, connectionStatus === "connected" && s.connectionStatusConnected, connectionStatus === "failed" && s.connectionStatusFailed, connectionStatus === "connecting" && s.connectionStatusConnecting]}>{connectionStatus === "connecting" ? "連線中：" : connectionStatus === "connected" ? "已連線：" : connectionStatus === "failed" ? "連線失敗：" : ""}{connectionNotice}</Text>}
      {bleCharacteristics.map((characteristic) => {
        const selected = device.bleServiceUuid?.toLowerCase() === characteristic.serviceUuid.toLowerCase() && device.bleCharacteristicUuid?.toLowerCase() === characteristic.characteristicUuid.toLowerCase();
        return <Pressable key={`${characteristic.serviceUuid}:${characteristic.characteristicUuid}`} accessibilityRole="radio" accessibilityState={{ selected }} onPress={() => onChange({ bleServiceUuid: characteristic.serviceUuid, bleCharacteristicUuid: characteristic.characteristicUuid })} style={[s.foundDevice, selected && s.characteristicSelected]}>
          <View style={{ flex: 1 }}><Text style={s.foundDeviceName}>{characteristic.serviceUuid}</Text><Text style={s.helpText}>{characteristic.characteristicUuid} · {characteristic.withResponse ? "有回應寫入" : "無回應寫入"}</Text></View><Text style={s.foundDeviceAction}>{selected ? "已選取" : "選此 UUID"}</Text>
        </Pressable>;
      })}
      {bleCharacteristics.length > 0 && !device.bleCharacteristicUuid && <Text style={s.helpText}>BLE 標準不保證印表機共用相同 GATT UUID；請依原廠手冊指定列印寫入特徵值。錯選 UUID 可能無法列印。</Text>}
      {!!device.bleCharacteristicUuid && canRunTestPrint && <Pressable accessibilityRole="button" disabled={testingPrint} onPress={() => void runTestPrint()} style={[s.testPrintButton, testingPrint && s.disabled]}>{testingPrint ? <ActivityIndicator size="small" color={C.paper} /> : <Text style={s.testPrintButtonText}>{testPrintButtonLabel}</Text>}</Pressable>}
      {!!testPrintNotice && <Text accessibilityLiveRegion="polite" style={s.printNotice}>{testPrintNotice}</Text>}
      <Text style={s.helpText}>ESC/POS 保留 Big5 bytes；TSPL 標籤保留 GB18030 bytes，BLE 分包只切割位元組、不改變內容。能否印出正確繁體中文，仍取決於印表機支援的編碼、韌體及 GATT 寫入規格。</Text>
    </View>}

    {device.connection === "usb" && <View style={s.connectionPanel}>
      <Text style={s.fieldLabel}>USB 印表機候選</Text>
      <Pressable accessibilityRole="button" disabled={usbScanning || Platform.OS !== "android"} onPress={() => void searchUsb()} style={[s.scanButton, (usbScanning || Platform.OS !== "android") && s.scanButtonDisabled]}>{usbScanning ? <ActivityIndicator size="small" color={C.paper} /> : <Text style={s.scanButtonText}>搜尋 USB Host 裝置</Text>}</Pressable>
      {!!scanNotice && <Text accessibilityLiveRegion="polite" style={s.helpText}>{scanNotice}</Text>}
      {usbDevices.map((found) => <Pressable key={found.deviceName} onPress={() => { onChange({ connection: "usb", usbDeviceName: found.deviceName, usbVendorId: found.vendorId, usbProductId: found.productId, usbSerialNumber: found.serialNumber, brand: found.manufacturerName || device.brand, model: found.productName || device.model }); setScanNotice(`${found.productName || found.deviceName} 已保存為候選；權限會在傳送資料時由 Android 詢問。候選不代表已確認出紙。`); }} style={s.foundDevice}>
        <View style={{ flex: 1 }}><Text style={s.foundDeviceName}>{found.manufacturerName} {found.productName || "USB 裝置"}</Text><Text style={s.helpText}>VID:PID {found.vendorId.toString(16).padStart(4, "0")}:{found.productId.toString(16).padStart(4, "0")} · {found.bulkOutEndpoints.length} Bulk OUT · {found.printerClass ? "Printer class" : "Vendor class 候選"}</Text></View><Text style={s.foundDeviceAction}>選取</Text>
      </Pressable>)}
      <Text style={s.helpText}>USB 授權、候選列舉、資料傳送及實際出紙是不同狀態。成功寫入 bytes 不代表印表機已正確解讀或出紙。</Text>
      {canRunTestPrint && <Pressable accessibilityRole="button" disabled={testingPrint} onPress={() => void runTestPrint()} style={[s.testPrintButton, testingPrint && s.disabled]}>{testingPrint ? <ActivityIndicator size="small" color={C.paper} /> : <Text style={s.testPrintButtonText}>{testPrintButtonLabel}</Text>}</Pressable>}
      {!canRunTestPrint && <Text style={s.validationError}>{testKind === "label" ? "標籤實測列印需選擇 TSPL 指令集。" : "收據／廚房單實測列印需選擇 ESC/POS 指令集。"}</Text>}
      {!!testPrintNotice && <Text accessibilityLiveRegion="polite" style={s.printNotice}>{testPrintNotice}</Text>}
      {!!connectionNotice && <Text accessibilityLiveRegion="polite" style={[s.connectionStatusText, connectionStatus === "connected" && s.connectionStatusConnected, connectionStatus === "failed" && s.connectionStatusFailed, connectionStatus === "connecting" && s.connectionStatusConnecting]}>{connectionStatus === "connecting" ? "連線中：" : connectionStatus === "connected" ? "已連線：" : connectionStatus === "failed" ? "連線失敗：" : ""}{connectionNotice}</Text>}
      <Text style={s.helpText}>此測試會將示範資料傳送至實機並可能實際出紙，不會建立正式訂單。</Text>
    </View>}

    {device.connection === "serial" && <View style={s.connectionPanel}>
      <SerialPrinterSettingsEditor value={device.serialSettings ?? createEmptySerialPrinterSettings()} onChange={(serialSettings) => onChange({ serialSettings })} />
      <Text style={s.helpText}>{isXprinterOfficialSdkBrand(device) ? "Android 芯烨／Xprinter 已接入官方 SDK 串口傳輸，只使用串口名稱與波特率；資料位元、同位元、停止位元及流量控制欄位不會由 SDK 設定。仍須依實機手冊確認參數並測試。" : "目前只保存串口參數；尚未加入此品牌的串口驅動或硬體傳輸，不能據此判定連線成功。"}</Text>
    </View>}

    {showPaperWidth && <InlineSelect label="紙張寬度" value={device.paperWidth} options={[
      { value: "58", label: "58 毫米" }, { value: "80", label: "80 毫米" },
    ]} onChange={(paperWidth) => onChange({ paperWidth: paperWidth as PrinterPaperWidth })} />}

    <View style={s.protocolPanel}>
      <ChoiceRow label="列印指令集" value={device.protocol} options={[
        { value: "unknown", label: "未確認" }, { value: "epos", label: "Epson ePOS-Print（網路）" }, { value: "escpos", label: "ESC/POS" }, { value: "tspl", label: "TSPL 標籤" }, { value: "vendor", label: "廠商專屬" },
      ]} onChange={(protocol) => onChange({ protocol: protocol as PrinterProtocol, ...(protocol === "epos" && device.connection === "network" && (!device.port || device.port === DEFAULT_NETWORK_PRINTER_PORT) ? { port: 80 } : {}) })} />
      {device.protocol === "escpos" && <View style={s.controlBlock}>
        <Text style={s.fieldLabel}>ESC t n 單位元字元表索引（選填）</Text>
        <TextInput value={device.escposCodePage === undefined ? "" : String(device.escposCodePage)} onChangeText={(value) => {
          if (!value.trim()) { onChange({ escposCodePage: undefined }); return; }
          if (/^\d{1,3}$/.test(value) && Number(value) <= 255) onChange({ escposCodePage: Number(value) });
        }} keyboardType="numeric" maxLength={3} placeholder="依印表機手冊，例如 0–255" style={s.referenceInput} />
        <Text style={s.helpText}>繁體文字以 Big5 bytes 傳送。ESC t n 用於選擇單位元字元表，不是通用 Big5 多位元模式開關；索引與支援範圍依廠牌／機型而異。只填設備手冊指定的索引；留空時不送此命令。另須確認印表機韌體／設定支援 Big5，僅轉碼不保證所有機型都能正確解讀。</Text>
      </View>}
      {device.protocol === "escpos" && <>
        <Pressable accessibilityRole="button" onPress={() => setSimulationPreview(buildEscposSimulationPreview(new Date(), businessName, printerLayout, device.paperWidth, device.escposCodePage))} style={s.simulationButton}>
          <Text style={s.testPrintButtonText}>測試出單（模擬）</Text>
        </Pressable>
        {!!simulationPreview && <View style={s.simulationCard}>
          <Text style={s.cardTitle}>ESC/POS 收據文字預覽（未傳送至印表機）</Text>
          <Text style={s.helpText}>內容由 Big5 ESC/POS bytes 解碼；模擬資料不會連線、列印或建立正式訂單。</Text>
          <Text selectable style={s.simulationText}>{simulationPreview}</Text>
        </View>}
      </>}
      <Text style={s.helpText}>{device.protocol === "epos" ? "Epson ePOS-Print 已接入網路傳輸；需確認完整 TM-m30 型號、網路及 IP。" : device.protocol === "escpos" ? `${Platform.OS === "android" && isXprinterOfficialSdkBrand(device) ? "Android 芯烨／Xprinter 會經官方 SDK 傳送原始 bytes；USB、網路、Bluetooth Classic 與串口可用，BLE 仍走 GATT。" : "ESC/POS Raw 已接入 USB／Android Bluetooth Classic SPP／私有網路 TCP。"}連線及資料傳送成功不代表印表機正確解讀或實際出紙。` : device.protocol === "tspl" ? `${Platform.OS === "android" && isXprinterOfficialSdkBrand(device) ? "Android 芯烨／Xprinter 會經官方 SDK 傳送 TSPL 原始 bytes。" : "TSPL 標籤已接入 USB／Bluetooth Classic／私有網路 TCP。"}指令集與實機仍須確認並校正。` : "未確認命令集前不猜測相容性；XP-200B 預設保持未確認。"}</Text>
    </View>
    <Pressable accessibilityRole="button" disabled={savingSettings} onPress={() => void onConfirmSave()} style={[s.saveSettingsButton, savingSettings && s.disabled]}><Text style={s.saveSettingsText}>{savingSettings ? "保存中…" : "確認並保存設定"}</Text></Pressable>
    {!!saveNotice && <Text accessibilityLiveRegion="polite" style={s.saveNotice}>{saveNotice}</Text>}
    <Text style={s.deviceStatus}>設定已保存；尚未實際連線或列印驗證。</Text>
  </View>;
}

function LayoutControls({ value, onChange, previewOnly = false }: { value: PrinterLayout; onChange: (patch: Partial<PrinterLayout>) => void; previewOnly?: boolean }) {
  return <View style={s.layoutCard}>
    <Text style={s.cardTitle}>字級與打印位置</Text>
    <ChoiceRow label="整體字級" value={value.fontSize} options={fontOptions} onChange={(fontSize) => onChange({ fontSize: fontSize as PrinterFontSize })} />
    <ChoiceRow label="商品字級" value={value.productFontSize} options={fontOptions} onChange={(productFontSize) => onChange({ productFontSize: productFontSize as PrinterFontSize })} />
    <ChoiceRow label="客製內容字級" value={value.customizationFontSize} options={fontOptions} onChange={(customizationFontSize) => onChange({ customizationFontSize: customizationFontSize as PrinterFontSize })} />
    <ChoiceRow label="文字對齊位置" value={value.alignment} options={alignmentOptions} onChange={(alignment) => onChange({ alignment: alignment as PrintAlignment })} />
    <Text style={s.helpText}>{previewOnly ? "標籤字級設定只會改變下方版型示意；商品標籤資料傳輸已接通 TSPL；本預覽仍非實機出紙結果。" : "ePOS 會套用紙寬自動換行、整體／商品／客製字級及文字對齊。水平與垂直毫米偏移尚未接入 Epson 傳輸，因此不提供無效調整。"}</Text>
  </View>;
}

function previewFontSize(size: PrinterFontSize, base: number): number {
  const scale = size === "small" ? 0.8 : size === "large" ? 1.6 : 1;
  return Math.round(base * scale);
}

function ReceiptPreview({ layout, paperWidth }: { layout: PrinterLayout; paperWidth: PrinterPaperWidth }) {
  return <View style={s.previewCard}>
    <Text style={s.cardTitle}>收據版型示意預覽</Text>
    <Text style={s.helpText}>調整上方字級後即時更新；範例內容不會送到印表機。</Text>
    <View style={[s.previewPaper, paperWidth === "58" && s.narrowPreviewPaper]}>
      <View style={s.previewCentered}>
        <Text style={[s.previewShopName, { fontSize: previewFontSize(layout.fontSize, 17) }]}>橘點 POS</Text>
        <Text style={[s.previewBodyText, { fontSize: previewFontSize(layout.fontSize, 12) }]}>內用　桌號 A03</Text>
      </View>
      <Text style={[s.previewBodyText, { fontSize: previewFontSize(layout.fontSize, 10) }]}>時間：2026-11-27 12:30:00</Text>
      <View style={s.previewDivider} />
      <View style={s.previewColumns}>
        <Text style={[s.previewColumnText, { flex: 1, fontSize: previewFontSize(layout.productFontSize, 10) }]}>商品名稱</Text>
        <Text style={[s.previewColumnText, { width: 38, textAlign: "center", fontSize: previewFontSize(layout.productFontSize, 10) }]}>數量</Text>
        <Text style={[s.previewColumnText, { width: 52, textAlign: "right", fontSize: previewFontSize(layout.productFontSize, 10) }]}>小計</Text>
      </View>
      <View style={s.previewDivider} />
      <View style={s.previewColumns}>
        <Text style={[s.previewProductName, { flex: 1, fontSize: previewFontSize(layout.productFontSize, 13) }]}>招牌牛肉麵</Text>
        <Text style={[s.previewProductName, { width: 38, textAlign: "center", fontSize: previewFontSize(layout.productFontSize, 13) }]}>1</Text>
        <Text style={[s.previewProductName, { width: 52, textAlign: "right", fontSize: previewFontSize(layout.productFontSize, 13) }]}>220</Text>
      </View>
      <Text style={[s.previewModifier, { fontSize: previewFontSize(layout.customizationFontSize, 11) }]}>　加牛肉（+$40）</Text>
      <View style={s.previewDivider} />
      <View style={s.previewColumns}>
        <Text style={[s.previewProductName, { flex: 1, fontSize: previewFontSize(layout.productFontSize, 13) }]}>奶茶</Text>
        <Text style={[s.previewProductName, { width: 38, textAlign: "center", fontSize: previewFontSize(layout.productFontSize, 13) }]}>2</Text>
        <Text style={[s.previewProductName, { width: 52, textAlign: "right", fontSize: previewFontSize(layout.productFontSize, 13) }]}>90</Text>
      </View>
      <View style={s.previewDivider} />
      <View style={s.previewSummaryRow}>
        <Text style={[s.previewTotal, s.previewSummaryLeft, { fontSize: previewFontSize(layout.fontSize, 12) }]}>應收：310</Text>
        <Text style={[s.previewTotal, s.previewSummaryRight, { fontSize: previewFontSize(layout.fontSize, 12) }]}>總數：3</Text>
      </View>
      <View style={s.previewSummaryRow}>
        <Text style={[s.previewTotal, s.previewSummaryLeft, { fontSize: previewFontSize(layout.fontSize, 12) }]}>實收：500</Text>
        <Text style={[s.previewTotal, s.previewSummaryRight, { fontSize: previewFontSize(layout.fontSize, 12) }]}>找零：190</Text>
      </View>
      <Text style={[s.previewBodyText, { fontSize: previewFontSize(layout.fontSize, 10) }]}>備註：牛肉麵湯分開</Text>
    </View>
    <Text style={s.previewDisclaimer}>版型示意；實際字型、換行及出紙仍須以 Epson 實機確認。</Text>
  </View>;
}

function KitchenPreview({ layout }: { layout: PrinterLayout }) {
  return <View style={s.previewCard}>
    <Text style={s.cardTitle}>廚房單版型示意預覽</Text>
    <Text style={s.helpText}>調整上方字級後即時更新；示例不會送到廚房機。</Text>
    <View style={s.previewPaper}>
      <View style={s.previewCentered}>
        <Text style={[s.previewShopName, { fontSize: previewFontSize(layout.fontSize, 17) }]}>廚房機 1</Text>
        <Text style={[s.previewBodyText, { fontSize: previewFontSize(layout.fontSize, 13) }]}>單號：A-102</Text>
      </View>
      <Text style={[s.previewBodyText, { fontSize: previewFontSize(layout.fontSize, 12) }]}>內用／桌號 A03／牌號 07</Text>
      <Text style={[s.previewBodyText, { fontSize: previewFontSize(layout.fontSize, 10) }]}>2026-11-27 12:30</Text>
      <View style={s.previewDivider} />
      <Text style={[s.previewKitchenItem, { fontSize: previewFontSize(layout.productFontSize, 16) }]}>招牌牛肉麵　× 1</Text>
      <Text style={[s.previewModifier, { fontSize: previewFontSize(layout.customizationFontSize, 12) }]}>　加牛肉</Text>
      <Text style={[s.previewKitchenItem, { fontSize: previewFontSize(layout.productFontSize, 16) }]}>奶茶　× 2</Text>
      <Text style={[s.previewTotal, { fontSize: previewFontSize(layout.fontSize, 12) }]}>備註：牛肉麵湯分開</Text>
    </View>
    <Text style={s.previewDisclaimer}>廚房單示意不顯示金額；實際出紙仍須以 Epson 實機確認。</Text>
  </View>;
}

function LabelPreview({ layout, size }: { layout: PrinterLayout; size: LabelSize }) {
  const aspectRatio = size === "35x25" ? 1.4 : 4 / 3;
  return <View style={s.previewCard}>
    <Text style={s.cardTitle}>標籤版型示意預覽（{size === "35x25" ? "35 × 25" : "40 × 30"} mm）</Text>
    <Text style={s.helpText}>選擇不同貼紙尺寸會改變示意比例；字級選項會即時更新下方範例。</Text>
    <View style={s.labelRollPreview}>
      <View style={[s.labelStickerPreview, { aspectRatio }]}>
        <View style={s.labelPreviewTop}>
          <Text style={[s.labelShop, { fontSize: previewFontSize(layout.fontSize, 12) }]}>橘點茶舖</Text>
          <Text style={[s.labelOrder, { fontSize: previewFontSize(layout.fontSize, 14) }]}>牌號：07</Text>
        </View>
        <View style={s.labelPreviewProductRow}>
          <Text style={[s.labelProduct, { fontSize: previewFontSize(layout.productFontSize, 16) }]}>招牌奶茶</Text>
          <Text style={[s.labelPrice, { fontSize: previewFontSize(layout.productFontSize, 15) }]}>$75</Text>
        </View>
        <Text style={[s.labelMods, { fontSize: previewFontSize(layout.customizationFontSize, 12) }]}>少冰、半糖、珍珠</Text>
        <View style={s.labelPreviewFooter}>
          <View style={{ flex: 1 }}>
            <Text style={[s.labelFooterText, { fontSize: previewFontSize(layout.fontSize, 9) }]}>電話：09XX-XXX-XXX</Text>
            <Text style={[s.labelFooterText, { fontSize: previewFontSize(layout.fontSize, 9) }]}>地址：示意地址</Text>
          </View>
          <Text style={[s.labelCount, { fontSize: previewFontSize(layout.fontSize, 13) }]}>(1/2)</Text>
        </View>
      </View>
    </View>
    <Text style={s.previewDisclaimer}>版型示意・非實機出紙；TSPL 資料傳輸已接通；實際字級仍需標籤機測試。</Text>
  </View>;
}

function ToggleChip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress} style={[s.chip, selected && s.chipSelected]}><Text style={[s.chipText, selected && s.chipTextSelected]}>{label}</Text></Pressable>;
}
function InlineSelect<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void }) {
  const [open, setOpen] = useState(false);
  const selectedLabel = options.find((option) => option.value === value)?.label ?? "請選擇";
  return <View style={s.controlBlock}>
    <Text style={s.fieldLabel}>{label}</Text>
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen((expanded) => !expanded)} style={s.inlineSelectButton}>
      <Text style={s.inlineSelectText}>{selectedLabel}</Text><Text style={s.modelPickerArrow}>{open ? "⌃" : "⌄"}</Text>
    </Pressable>
    {open && <View style={s.inlineSelectList}>{options.map((option) => <Pressable key={option.value} accessibilityRole="button" accessibilityState={{ selected: option.value === value }} onPress={() => { onChange(option.value); setOpen(false); }} style={s.inlineSelectOption}>
      <Text style={[s.inlineSelectText, option.value === value && s.inlineSelectSelected]}>{option.label}</Text>
    </Pressable>)}</View>}
  </View>;
}
function toggleId(items: string[], id: string) { return items.includes(id) ? items.filter((item) => item !== id) : [...items, id]; }

const fontOptions: { value: PrinterFontSize; label: string }[] = [
  { value: "small", label: "小" }, { value: "medium", label: "中" }, { value: "large", label: "大" },
];
const alignmentOptions: { value: PrintAlignment; label: string }[] = [
  { value: "left", label: "靠左" }, { value: "center", label: "置中" }, { value: "right", label: "靠右" },
];

const s = StyleSheet.create({
  root: { gap: 12, paddingBottom: 14 },
  warning: { borderRadius: 12, borderWidth: 1, borderColor: "#EBC2B3", backgroundColor: "#FFF2EC", padding: 12, gap: 4 },
  warningTitle: { fontSize: 14, fontWeight: "900", color: C.red },
  warningText: { color: C.ink, fontSize: 12, lineHeight: 18 },
  tabs: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  tab: { borderRadius: 10, borderWidth: 1, borderColor: C.line, paddingHorizontal: 12, paddingVertical: 9, backgroundColor: C.paper },
  tabActive: { backgroundColor: C.orange, borderColor: C.orange },
  tabText: { color: C.ink, fontSize: 12, fontWeight: "800" },
  tabTextActive: { color: C.paper },
  section: { gap: 12 },
  sectionHeading: { gap: 3, paddingBottom: 7, borderBottomWidth: 1, borderBottomColor: C.line },
  sectionTitle: { color: C.ink, fontSize: 17, fontWeight: "900" },
  helpText: { color: C.muted, fontSize: 11, lineHeight: 16 },
  controlBlock: { gap: 6 },
  referenceField: { gap: 3 },
  referenceInput: { minHeight: 42, borderBottomWidth: 1, borderBottomColor: C.line, paddingHorizontal: 0, paddingVertical: 6, color: C.ink, fontSize: 15, backgroundColor: "transparent" },
  fieldLabel: { color: C.muted, fontSize: 12, fontWeight: "700" },
  choiceRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  choice: { borderRadius: 8, borderWidth: 1, borderColor: C.line, backgroundColor: C.paper, paddingHorizontal: 10, paddingVertical: 7 },
  choiceSelected: { borderColor: C.orange, backgroundColor: C.pale },
  choiceText: { color: C.muted, fontSize: 11, fontWeight: "700" },
  choiceTextSelected: { color: C.orangeDark },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: { borderRadius: 8, borderWidth: 1, borderColor: C.line, backgroundColor: C.paper, paddingHorizontal: 9, paddingVertical: 6 },
  chipSelected: { borderColor: C.orange, backgroundColor: C.pale },
  chipText: { color: C.muted, fontSize: 11, fontWeight: "700" },
  chipTextSelected: { color: C.orangeDark },
  addSmallButton: { borderRadius: 8, backgroundColor: "#F1EFEA", paddingHorizontal: 9, paddingVertical: 6 },
  addSmallText: { color: C.ink, fontSize: 11, fontWeight: "800" },
  deviceHeading: { flexDirection: "row", alignItems: "center", gap: 10 },
  deviceActions: { alignItems: "flex-end", gap: 5 },
  deviceBadge: { borderRadius: 12, backgroundColor: C.pale, color: C.orangeDark, paddingHorizontal: 9, paddingVertical: 5, fontSize: 10, fontWeight: "900" },
  deleteButton: { borderRadius: 7, borderWidth: 1, borderColor: "#EBC2B3", backgroundColor: "#FFF2EC", paddingHorizontal: 8, paddingVertical: 5 },
  deleteText: { color: C.red, fontSize: 10, fontWeight: "900" },
  modelPickerButton: { minHeight: 42, borderBottomWidth: 1, borderBottomColor: C.line, paddingHorizontal: 0, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  modelPickerText: { color: C.ink, fontSize: 15, fontWeight: "700" },
  modelPickerPlaceholder: { color: C.muted },
  modelPickerArrow: { color: C.orangeDark, fontSize: 16, fontWeight: "900" },
  modelList: { maxHeight: 260, borderWidth: 1, borderColor: C.line, borderRadius: 9, backgroundColor: C.paper },
  modelOption: { paddingHorizontal: 10, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line, gap: 2 },
  modelOptionTitle: { color: C.ink, fontSize: 12, fontWeight: "800" },
  inlineSelectButton: { minHeight: 42, borderBottomWidth: 1, borderBottomColor: C.line, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 0 },
  inlineSelectText: { color: C.ink, fontSize: 15, fontWeight: "700" },
  inlineSelectList: { borderWidth: 1, borderColor: C.line, borderRadius: 9, backgroundColor: C.paper, overflow: "hidden" },
  inlineSelectOption: { minHeight: 40, justifyContent: "center", paddingHorizontal: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  inlineSelectSelected: { color: C.orangeDark, fontWeight: "900" },
  connectionOptions: { flexDirection: "row", gap: 7 },
  connectionOption: { flex: 1, minHeight: 54, borderRadius: 9, borderWidth: 1, borderColor: C.line, backgroundColor: C.paper, paddingHorizontal: 8, paddingVertical: 7, alignItems: "center", justifyContent: "center" },
  connectionOptionSelected: { borderColor: C.orange, backgroundColor: C.pale },
  connectionOptionTitle: { color: C.ink, fontSize: 12, fontWeight: "900" },
  connectionOptionDetail: { color: C.muted, fontSize: 9, marginTop: 2 },
  connectionOptionTextSelected: { color: C.orangeDark },
  connectionPanel: { gap: 8, paddingTop: 2 },
  connectionTestButton: { minHeight: 40, borderRadius: 9, borderWidth: 1, borderColor: C.orange, backgroundColor: C.pale, alignItems: "center", justifyContent: "center", paddingHorizontal: 12 },
  connectionTestText: { color: C.orangeDark, fontSize: 12, fontWeight: "900", textAlign: "center" },
  connectionStatusText: { color: C.muted, fontSize: 11, lineHeight: 16, fontWeight: "700" },
  connectionStatusConnected: { color: C.green },
  connectionStatusFailed: { color: C.red },
  connectionStatusConnecting: { color: C.orangeDark },
  disconnectButton: { minHeight: 36, borderRadius: 8, borderWidth: 1, borderColor: C.line, backgroundColor: C.cream, alignItems: "center", justifyContent: "center", paddingHorizontal: 10 },
  disconnectButtonText: { color: C.ink, fontSize: 11, fontWeight: "800" },
  characteristicSelected: { borderColor: C.orange, backgroundColor: C.pale },
  advancedLink: { alignSelf: "flex-start", paddingVertical: 3 },
  advancedLinkText: { color: C.orangeDark, fontSize: 11, fontWeight: "800" },
  bluetoothSearchRow: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  usbUnavailable: { minHeight: 42, borderBottomWidth: 1, borderBottomColor: C.line, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  usbUnavailableText: { color: C.muted, fontSize: 15, fontWeight: "700" },
  validationError: { color: C.red, fontSize: 11, lineHeight: 16, fontWeight: "700" },
  scanButton: { minHeight: 40, borderRadius: 9, backgroundColor: C.orange, alignItems: "center", justifyContent: "center", paddingHorizontal: 12 },
  scanButtonDisabled: { opacity: 0.48 },
  scanButtonText: { color: C.paper, fontSize: 12, fontWeight: "900" },
  foundDevice: { flexDirection: "row", alignItems: "center", gap: 10, padding: 9, borderRadius: 8, borderWidth: 1, borderColor: C.line, backgroundColor: C.paper },
  foundDeviceName: { color: C.ink, fontSize: 12, fontWeight: "800" },
  foundDeviceAction: { color: C.orangeDark, fontSize: 11, fontWeight: "900" },
  protocolPanel: { borderRadius: 10, borderWidth: 1, borderColor: C.line, backgroundColor: C.cream, padding: 10, gap: 6 },
  deviceCard: { borderRadius: 11, borderWidth: 1, borderColor: C.line, backgroundColor: "#FFFEFC", padding: 13, gap: 11 },
  cardTitle: { color: C.ink, fontSize: 13, fontWeight: "900" },
  input: { minHeight: 38, borderRadius: 8, borderWidth: 1, borderColor: C.line, backgroundColor: C.paper, paddingHorizontal: 10, paddingVertical: 7, color: C.ink, fontSize: 12 },
  twoFields: { flexDirection: "row", gap: 7 },
  deviceStatus: { color: C.red, fontSize: 11, fontWeight: "800" },
  testPrintButton: { minHeight: 40, borderRadius: 9, backgroundColor: C.green, alignItems: "center", justifyContent: "center", paddingHorizontal: 12 },
  testPrintButtonText: { color: C.paper, fontSize: 12, fontWeight: "900", textAlign: "center" },
  simulationButton: { minHeight: 42, borderRadius: 9, borderWidth: 1, borderColor: C.green, backgroundColor: "#EDF6F0", alignItems: "center", justifyContent: "center", paddingHorizontal: 12 },
  simulationCard: { borderRadius: 10, borderWidth: 1, borderColor: C.line, backgroundColor: C.paper, padding: 10, gap: 6 },
  simulationText: { color: C.ink, fontFamily: "monospace", fontSize: 13, lineHeight: 21 },
  printNotice: { color: C.ink, fontSize: 11, lineHeight: 16 },
  saveSettingsButton: { minHeight: 40, borderRadius: 9, backgroundColor: C.orange, alignItems: "center", justifyContent: "center", paddingHorizontal: 12 },
  saveSettingsText: { color: C.paper, fontSize: 12, fontWeight: "900" },
  saveNotice: { color: C.green, fontSize: 11, fontWeight: "800", lineHeight: 16 },
  disabled: { opacity: 0.55 },
  layoutCard: { borderRadius: 11, borderWidth: 1, borderColor: C.line, backgroundColor: C.cream, padding: 11, gap: 10 },
  offsetRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  offsetButtons: { flexDirection: "row", gap: 6 },
  stepButton: { width: 32, height: 30, borderRadius: 7, backgroundColor: C.paper, borderWidth: 1, borderColor: C.line, alignItems: "center", justifyContent: "center" },
  stepText: { color: C.orangeDark, fontWeight: "900", fontSize: 16 },
  invoiceCard: { borderRadius: 11, borderWidth: 1, borderColor: "#EBC2B3", backgroundColor: "#FFF9F6", padding: 11, gap: 9 },
  routeCard: { borderRadius: 11, borderWidth: 1, borderColor: C.line, backgroundColor: C.paper, padding: 11, gap: 9 },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  removeButton: { borderRadius: 7, backgroundColor: "#FCECE5", paddingHorizontal: 9, paddingVertical: 6 },
  removeText: { color: C.orangeDark, fontSize: 10, fontWeight: "800" },
  addButton: { borderRadius: 9, backgroundColor: C.pale, paddingHorizontal: 12, paddingVertical: 10, alignItems: "center" },
  addButtonText: { color: C.orangeDark, fontWeight: "900", fontSize: 12 },
  productListHeader: { gap: 2, paddingTop: 6 },
  productToggle: { flexDirection: "row", alignItems: "center", gap: 9, borderBottomWidth: 1, borderBottomColor: C.line, paddingVertical: 8 },
  productName: { color: C.ink, fontSize: 12, fontWeight: "800" },
  switchBadge: { minWidth: 70, textAlign: "center", borderRadius: 9, borderWidth: 1, borderColor: C.line, backgroundColor: C.paper, paddingHorizontal: 8, paddingVertical: 6, color: C.muted, fontSize: 10, fontWeight: "800" },
  switchBadgeOn: { borderColor: C.orange, backgroundColor: C.pale, color: C.orangeDark },
  previewCard: { borderRadius: 11, borderWidth: 1, borderColor: C.line, backgroundColor: C.paper, padding: 11, gap: 8 },
  previewPaper: { width: "100%", maxWidth: 440, alignSelf: "center", borderRadius: 5, borderWidth: 1, borderColor: "#D8D3CB", backgroundColor: "#FFFEFA", padding: 12, gap: 5 },
  narrowPreviewPaper: { width: "84%" },
  previewCentered: { alignItems: "center", gap: 3, paddingBottom: 3 },
  previewShopName: { color: C.ink, fontWeight: "900", textAlign: "center" },
  previewBodyText: { color: C.ink, lineHeight: 18 },
  previewDivider: { borderBottomWidth: 1, borderStyle: "dashed", borderColor: "#C8C1B8", marginVertical: 3 },
  previewColumns: { flexDirection: "row", alignItems: "flex-start", gap: 4 },
  previewColumnText: { color: C.muted, fontWeight: "800" },
  previewProductName: { color: C.ink, fontWeight: "800" },
  previewModifier: { color: C.muted, paddingLeft: 3 },
  previewTotal: { color: C.ink, fontWeight: "800", lineHeight: 20 },
  previewSummaryRow: { flexDirection: "row", alignItems: "center" },
  previewSummaryLeft: { width: "54%" },
  previewSummaryRight: { flex: 1 },
  previewKitchenItem: { color: C.ink, fontWeight: "900", lineHeight: 24 },
  previewDisclaimer: { color: C.muted, fontSize: 10, lineHeight: 15 },
  labelRollPreview: { width: "100%", maxWidth: 440, alignSelf: "center", borderRadius: 10, backgroundColor: "#A9BDC0", padding: 9 },
  labelStickerPreview: { width: "100%", alignSelf: "center", borderRadius: 9, borderWidth: 1, borderColor: C.line, backgroundColor: C.paper, padding: 10, justifyContent: "space-between" },
  labelPreviewTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 4, paddingBottom: 5, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  labelShop: { color: C.ink, fontWeight: "800" },
  labelOrder: { color: C.ink, fontWeight: "900" },
  labelPreviewProductRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 6, paddingTop: 4 },
  labelProduct: { flex: 1, color: C.ink, fontWeight: "900" },
  labelPrice: { color: C.ink, fontWeight: "900" },
  labelMods: { color: C.ink, paddingTop: 2 },
  labelPreviewFooter: { flexDirection: "row", alignItems: "flex-end", gap: 6, borderTopWidth: 1, borderStyle: "dashed", borderColor: C.line, paddingTop: 5 },
  labelFooterText: { color: C.muted, lineHeight: 14 },
  labelCount: { color: C.ink, fontWeight: "900" },
  localNote: { color: C.muted, fontSize: 10, lineHeight: 15, paddingTop: 4 },
});
