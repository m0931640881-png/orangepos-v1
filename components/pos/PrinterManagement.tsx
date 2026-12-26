import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import { useEffect, useState } from "react";
import { AdaptiveText as Text, AdaptiveTextInput as TextInput } from "@/components/pos/AdaptiveTypography";
import { Alert, Modal, Platform, ScrollView, Switch, View } from "react-native";
import type {
  Category,
  DeliverySmartRoutingRule,
  DeliverySmartRoutingSettings,
  EscPosFontSize,
  EscPosFontWeight,
  MerchantProfile,
  PrinterBatchJob,
  PrinterConnection,
  PrinterLineVisibility,
  PrinterLineFontSizes,
  PrinterLineFontWeights,
  ReceiptColumnOffsetSet,
  PrinterProfile,
  TsplFontScale,
} from "@/lib/pos/types";
import { createDefaultPrinterLineFontSizes, createDefaultPrinterLineFontWeights, createDefaultPrinterLineVisibility, createDefaultReceiptColumnOffsets, createDefaultDeliverySmartRoutingSettings, getReceiptColumnPositionBounds, normalizeDeliverySmartRoutingSettings } from "@/lib/pos/types";
import {
  getPrinterRole,
  getPrinterRoleSettings,
  type PrinterRole,
} from "@/lib/pos/printer-role";
import { getPrinterProfileValidationError } from "@/lib/pos/printer-profile-validation";
import {
  getPrinterHealthPresentation,
  type PrinterHealthResult,
  type PrinterHealthTone,
} from "@/lib/pos/printer-health-status";
import {
  createEInvoiceTestSampleJob,
  resolvePrinterProfileEndpoint,
  resolveTemporaryDelegateTarget,
} from "@/lib/pos/printer-routing";
import {
  getPairedBluetoothDevices,
  printPrinterBatch,
  requestUsbPermission,
  scanUsbDevices,
  type PrinterDevice,
} from "@/modules/orangepos-printer/src";
import {
  exportPrinterProfiles,
  importPrinterProfiles,
} from "@/lib/pos/printer-profile-files";
import { formatPrinterJob } from "@/lib/pos/printer-formatter";
import { PrinterLayoutPreview } from "./PrinterLayoutPreview";
import { AppNumericInput } from "@/components/pos/AppNumericInput";

type Props = {
  profiles: PrinterProfile[];
  categories: Category[];
  merchantProfile?: MerchantProfile;
  onSave: (profiles: PrinterProfile[]) => Promise<void>;
  pickupTicketAutoPrint?: boolean;
  pickupTicketPrinterId?: string;
  skipDineInPickupTicket?: boolean;
  skipDineInProductLabels?: boolean;
  autoOpenCashDrawer?: boolean;
  heldOrderReceiptOnly?: boolean;
  kitchenCutMode?: "whole-order" | "one-item-one-cut";
  deliverySmartRouting?: DeliverySmartRoutingSettings;
  onSaveDeliverySmartRouting: (settings: DeliverySmartRoutingSettings) => Promise<void>;
  onSaveHeldOrderReceiptOnly: (enabled: boolean) => Promise<void>;
  onSaveKitchenCutMode: (mode: "whole-order" | "one-item-one-cut") => Promise<void>;
  onSaveAutoOpenCashDrawer: (enabled: boolean) => Promise<void>;
  onSaveDineInPrintSettings: (skipPickupTicket: boolean, skipProductLabels: boolean) => Promise<void>;
  onSavePickupTicketSettings: (enabled: boolean, printerId: string) => Promise<void>;
  einvoiceAuthorized?: boolean;
  onRequestEInvoiceAuthorization?: () => void;
};
const C = {
  ink: "#292724",
  muted: "#8A8580",
  line: "#E2DED7",
  orange: "#F15A24",
  orangeDark: "#CE4B1D",
  pale: "#FFF0E8",
  green: "#3B8D65",
};
const uid = () =>
  `printer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const ESC_POS_TO_SCALE: Record<EscPosFontSize, TsplFontScale> = {
  standard: "1x",
  doubleHeight: "1x2",
  doubleWidthHeight: "2x2",
};
const SCALE_TO_ESC_POS: Record<TsplFontScale, EscPosFontSize> = {
  "1x": "standard",
  "1x2": "doubleHeight",
  "2x2": "doubleWidthHeight",
};
const SCALE_LABELS: Record<TsplFontScale, string> = {
  "1x": "小字",
  "1x2": "中字",
  "2x2": "大字",
};
const PRINTER_ROLE_LABELS: Record<PrinterRole, string> = {
  receipt: "收據機",
  kitchen: "廚房機",
  label: "標籤機",
  einvoice: "電子發票機",
};
const HEALTH_TONE_COLORS: Record<PrinterHealthTone, string> = {
  healthy: C.green,
  disconnected: "#C33",
  checking: C.orange,
  unknown: C.muted,
};
function PrinterHealthIndicator({
  connection,
  result,
}: {
  connection: PrinterConnection;
  result?: PrinterHealthResult;
}) {
  const status = getPrinterHealthPresentation(connection, result);
  const color = HEALTH_TONE_COLORS[status.tone];
  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={status.accessibilityLabel}
      style={{
        minHeight: 40,
        alignSelf: "flex-start",
        flexDirection: "row",
        alignItems: "center",
        flexWrap: "wrap",
        gap: 8,
        paddingHorizontal: 9,
        paddingVertical: 5,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: C.line,
        backgroundColor:
          status.tone === "healthy"
            ? "#F0F8F2"
            : status.tone === "disconnected"
              ? "#FFF1F0"
              : status.tone === "checking"
                ? "#FFF7EE"
                : "#F5F3F0",
      }}
    >
      <View
        style={{
          width: 20,
          height: 20,
          borderRadius: 10,
          backgroundColor: color,
          borderWidth: 2,
          borderColor: "#FFFFFF",
          shadowColor: color,
          shadowOpacity: 0.4,
          shadowRadius: 3,
          elevation: 3,
        }}
      />
      <Text style={{ color, fontWeight: "900", fontSize: 13 }}>
        {status.label}
      </Text>
      {status.detail ? (
        <Text style={{ color: C.muted, fontSize: 11 }}>{status.detail}</Text>
      ) : null}
    </View>
  );
}
const initial = (): PrinterProfile => ({
  id: uid(),
  name: "",
  enabled: true,
  printFullOrder: false,
  printHandoverReport: false,
  showCategoryPrefix: false,
  categoryIds: [],
  mode: "escpos",
  connection: "usb",
  paperWidth: 80,
  fontMode: "traditional-big5",
  receiptTitleSize: "doubleWidthHeight",
  receiptItemSize: "doubleHeight",
  receiptTitleWeight: "bold",
  receiptItemWeight: "bold",
  receiptLeftMarginSpaces: 0,
  receiptTopFeedLines: 0,
  lineSpacingDots: 34,
  lineVisibility: createDefaultPrinterLineVisibility(),
  lineFontSizes: createDefaultPrinterLineFontSizes(),
  lineFontWeights: createDefaultPrinterLineFontWeights(),
  receiptColumnOffsets: createDefaultReceiptColumnOffsets(80),
  receiptColumnOffsetsVersion: 2,
  labelWidthMm: 35,
  labelHeightMm: 25,
  labelGapMm: 2,
  labelXOffsetMm: 0,
  labelYOffsetMm: 0,
  labelStoreNameScale: "1x",
  labelPickupScale: "2x2",
  labelProductScale: "1x2",
  labelChoicesScale: "1x",
  labelFooterScale: "1x",
  port: 9100,
});

function createTestJob(
  profile: PrinterProfile,
  merchantProfile?: MerchantProfile,
): PrinterBatchJob {
  if (getPrinterRole(profile) === "einvoice") {
    throw new Error("電子發票機僅能在服務商回傳完整真實證明資料後列印，不提供示意發票測試工作。");
  }
  const createdAt = new Date().toISOString();
  return {
    id: `printer-test:${profile.id}:${Date.now()}`,
    profile,
    order: {
      id: "printer-test-order",
      number: "A-102",
      createdAt,
      mode: "內用",
      tableName: "A03",
      pickupNumber: "07",
      phoneNumber: "0912345678",
      note: "少冰，甜度微糖",
      received: 200,
      change: 50,
      subtotal: 150,
      totalAmount: 150,
      storeName: merchantProfile?.businessName?.trim() || "橘點小館",
      storePhone: merchantProfile?.phone?.trim() || "02-12345678",
      storeAddress: merchantProfile?.address?.trim() || "台北市中正區",
    },
    lines: [
      {
        id: "printer-test-line",
        productId: "printer-test-product",
        name: "珍珠奶茶",
        unitPrice: 65,
        quantity: 2,
        choices: [
          {
            groupId: "sweetness",
            groupName: "甜度",
            optionId: "less-sugar",
            optionName: "微糖",
            unitPrice: 0,
            quantity: 1,
          },
          {
            groupId: "topping",
            groupName: "加料",
            optionId: "pearl",
            optionName: "珍珠",
            unitPrice: 10,
            quantity: 1,
          },
        ],
      },
    ],
    printFullOrder: profile.printFullOrder === true,
  };
}

function createPickupTicketTestJob(
  profile: PrinterProfile,
  merchantProfile?: MerchantProfile,
): PrinterBatchJob {
  return {
    ...createTestJob(profile, merchantProfile),
    id: `pickup-ticket-test:${profile.id}:${Date.now()}`,
    ticketType: "pickup-ticket",
  };
}

export function PrinterManagement({
  profiles,
  categories,
  merchantProfile,
  onSave,
  pickupTicketAutoPrint,
  pickupTicketPrinterId,
  skipDineInPickupTicket: skipDineInPickupTicketProp,
  skipDineInProductLabels: skipDineInProductLabelsProp,
  autoOpenCashDrawer: autoOpenCashDrawerProp,
  heldOrderReceiptOnly,
  kitchenCutMode: kitchenCutModeProp,
  deliverySmartRouting: deliverySmartRoutingProp,
  onSaveDeliverySmartRouting,
  onSaveHeldOrderReceiptOnly,
  onSaveKitchenCutMode,
  onSaveAutoOpenCashDrawer,
  onSaveDineInPrintSettings,
  onSavePickupTicketSettings,
  einvoiceAuthorized = false,
  onRequestEInvoiceAuthorization,
}: Props) {
  const [draft, setDraft] = useState<PrinterProfile | null>(null);
  const [layoutExpanded, setLayoutExpanded] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [health, setHealth] = useState<Record<string, PrinterHealthResult>>({});
  const [healthRunning, setHealthRunning] = useState(false);
  const [delegatePickerId, setDelegatePickerId] = useState<string | null>(null);
  const [devices, setDevices] = useState<PrinterDevice[]>([]);
  const [numericText, setNumericText] = useState<Record<string, string>>({});
  const [pickupTicketEnabled, setPickupTicketEnabled] = useState(pickupTicketAutoPrint !== false);
  const [pickupTicketProfileId, setPickupTicketProfileId] = useState(pickupTicketPrinterId ?? "");
  const [dineInNoTicketEnabled, setDineInNoTicketEnabled] = useState(skipDineInPickupTicketProp === true);
  const [dineInNoLabelsEnabled, setDineInNoLabelsEnabled] = useState(skipDineInProductLabelsProp === true);
  const [autoOpenCashDrawerEnabled, setAutoOpenCashDrawerEnabled] = useState(autoOpenCashDrawerProp !== false);
  const [kitchenCutMode, setKitchenCutMode] = useState<"whole-order" | "one-item-one-cut">(kitchenCutModeProp === "one-item-one-cut" ? "one-item-one-cut" : "whole-order");
  const [deliveryRoutingOpen, setDeliveryRoutingOpen] = useState(false);
  const [deliveryKeywordsExpanded, setDeliveryKeywordsExpanded] = useState(false);
  const [deliveryRouting, setDeliveryRouting] = useState<DeliverySmartRoutingSettings>(() => normalizeDeliverySmartRoutingSettings(deliverySmartRoutingProp ?? createDefaultDeliverySmartRoutingSettings()));
  const [columnPreset, setColumnPreset] = useState<EscPosFontSize>("standard");
  useEffect(() => {
    setPickupTicketEnabled(pickupTicketAutoPrint !== false);
  }, [pickupTicketAutoPrint]);
  useEffect(() => {
    setPickupTicketProfileId(pickupTicketPrinterId ?? "");
  }, [pickupTicketPrinterId]);
  useEffect(() => {
    setDineInNoTicketEnabled(skipDineInPickupTicketProp === true);
  }, [skipDineInPickupTicketProp]);
  useEffect(() => {
    setDineInNoLabelsEnabled(skipDineInProductLabelsProp === true);
  }, [skipDineInProductLabelsProp]);
  useEffect(() => { setAutoOpenCashDrawerEnabled(autoOpenCashDrawerProp !== false); }, [autoOpenCashDrawerProp]);
  useEffect(() => { setKitchenCutMode(kitchenCutModeProp === "one-item-one-cut" ? "one-item-one-cut" : "whole-order"); }, [kitchenCutModeProp]);
  useEffect(() => { setDeliveryRouting(normalizeDeliverySmartRoutingSettings(deliverySmartRoutingProp)); }, [deliverySmartRoutingProp]);
  const enabledEscPosProfiles = profiles.filter(
    (profile) => profile.enabled !== false && profile.mode === "escpos" && getPrinterRole(profile) !== "einvoice",
  );
  const draftDelegateTarget = draft
    ? resolveTemporaryDelegateTarget(draft, profiles)
    : undefined;
  const eligibleDraftDelegateTargets = draft
    ? profiles.filter(
        (profile) =>
          profile.id !== draft.id &&
          profile.enabled !== false &&
          profile.mode === draft.mode &&
          (getPrinterRole(draft) === "einvoice" ? getPrinterRole(profile) === "einvoice" : getPrinterRole(profile) !== "einvoice"),
      )
    : [];
  const selectedPickupTicketProfile = enabledEscPosProfiles.find(
    (profile) => profile.id === pickupTicketProfileId,
  );
  const isLabelDraft = draft
    ? draft.mode === "tspl" && getPrinterRole(draft) === "label"
    : false;
  const isEInvoiceDraft = draft ? getPrinterRole(draft) === "einvoice" : false;
  const patch = (p: Partial<PrinterProfile>) =>
    setDraft((d) => {
      if (!d) return d;
      const next = { ...d, ...p };
      if (p.paperWidth !== undefined && p.paperWidth !== d.paperWidth) {
        const width = p.paperWidth;
        const positions = d.receiptColumnOffsets ?? createDefaultReceiptColumnOffsets(width);
        next.receiptColumnOffsets = Object.fromEntries((Object.keys(positions) as EscPosFontSize[]).map((size) => [size,
          Object.fromEntries((Object.keys(positions[size]) as (keyof ReceiptColumnOffsetSet)[]).map((key) => {
            const bounds = getReceiptColumnPositionBounds(size, key, width);
            return [key, Math.max(bounds.min, Math.min(bounds.max, positions[size][key]))];
          })),
        ])) as PrinterProfile["receiptColumnOffsets"];
        next.receiptColumnOffsetsVersion = 2;
      }
      return next;
    });
  const updateLineVisibility = <Section extends keyof PrinterLineVisibility,>(
    section: Section,
    key: keyof PrinterLineVisibility[Section],
    enabled: boolean,
  ) => {
    const current = draft?.lineVisibility ?? createDefaultPrinterLineVisibility();
    patch({ lineVisibility: { ...current, [section]: { ...current[section], [key]: enabled } } });
  };
  const updateLineFontSize = <Section extends keyof PrinterLineFontSizes,>(
    section: Section,
    key: keyof PrinterLineFontSizes[Section],
    size: EscPosFontSize,
  ) => {
    const current = draft?.lineFontSizes ?? createDefaultPrinterLineFontSizes();
    patch({ lineFontSizes: { ...current, [section]: { ...current[section], [key]: size } } });
  };
  const updateLineFontWeight = <Section extends keyof PrinterLineFontWeights,>(
    section: Section,
    key: keyof PrinterLineFontWeights[Section],
    weight: EscPosFontWeight,
  ) => {
    const current = draft?.lineFontWeights ?? createDefaultPrinterLineFontWeights(
      draft?.receiptTitleWeight ?? "bold",
      draft?.receiptItemWeight ?? "bold",
    );
    patch({
      lineFontWeights: { ...current, [section]: { ...current[section], [key]: weight } },
      ...(key === "storeName" || key === "printerName" ? { receiptTitleWeight: weight } : {}),
      ...(key === "items" ? { receiptItemWeight: weight } : {}),
    });
  };
  const updateReceiptColumnOffset = (key: keyof ReceiptColumnOffsetSet, value: number) => {
    const all = draft?.receiptColumnOffsets ?? createDefaultReceiptColumnOffsets(draft?.paperWidth === 58 ? 58 : 80);
    const bounds = getReceiptColumnPositionBounds(columnPreset, key, draft?.paperWidth === 58 ? 58 : 80);
    patch({ receiptColumnOffsets: { ...all, [columnPreset]: { ...all[columnPreset], [key]: Math.max(bounds.min, Math.min(bounds.max, value)) } }, receiptColumnOffsetsVersion: 2 });
  };
  const resetReceiptColumnOffsets = () => {
    const all = draft?.receiptColumnOffsets ?? createDefaultReceiptColumnOffsets(draft?.paperWidth === 58 ? 58 : 80);
    patch({ receiptColumnOffsets: { ...all, [columnPreset]: createDefaultReceiptColumnOffsets(draft?.paperWidth === 58 ? 58 : 80)[columnPreset] }, receiptColumnOffsetsVersion: 2 });
  };
  const fail = (e: unknown) => {
    setNotice(e instanceof Error ? e.message : String(e));
  };
  const saveDineInPrintSettings = async (skipPickupTicket: boolean, skipProductLabels: boolean) => {
    setBusy(true);
    setNotice("");
    try {
      await onSaveDineInPrintSettings(skipPickupTicket, skipProductLabels);
      setDineInNoTicketEnabled(skipPickupTicket);
      setDineInNoLabelsEnabled(skipProductLabels);
      setNotice("內用免印設定已保存於本機。");
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  };
  const saveAutoOpenCashDrawer = async (enabled: boolean) => {
    setBusy(true); setNotice("");
    try { await onSaveAutoOpenCashDrawer(enabled); setAutoOpenCashDrawerEnabled(enabled); setNotice(`收現金結帳自動彈開錢箱已${enabled ? "開啟" : "關閉"}。`); }
    catch (error) { fail(error); }
    finally { setBusy(false); }
  };
  const saveKitchenCutMode = async (mode: "whole-order" | "one-item-one-cut") => {
    setBusy(true); setNotice("");
    try { await onSaveKitchenCutMode(mode); setKitchenCutMode(mode); setNotice("廚房單本機後備裁切模式已保存；若總部模板明確指定，列印時以總部設定為準。"); }
    catch (error) { fail(error); }
    finally { setBusy(false); }
  };
  const updateDeliveryRule = (id: string, patchValue: Partial<DeliverySmartRoutingRule>) => {
    setDeliveryRouting((current) => ({ ...current, rules: current.rules.map((rule) => rule.id === id ? { ...rule, ...patchValue } : rule) }));
  };
  const togglePrinterBinding = (rule: DeliverySmartRoutingRule, field: "kitchenPrinterIds" | "labelPrinterIds", printerId: string) => {
    const currentIds = rule[field];
    updateDeliveryRule(rule.id, { [field]: currentIds.includes(printerId) ? currentIds.filter((id) => id !== printerId) : [...currentIds, printerId] });
  };
  const saveDeliveryRouting = async () => {
    setBusy(true);
    setNotice("");
    try {
      const normalized = normalizeDeliverySmartRoutingSettings(deliveryRouting);
      await onSaveDeliverySmartRouting(normalized);
      setDeliveryRouting(normalized);
      setDeliveryRoutingOpen(false);
      setNotice("外送智慧字尾分類、套餐拆解與印表機綁定已保存於本機。");
    } catch (error) { fail(error); }
    finally { setBusy(false); }
  };
  const savePickupTicketSettings = async (enabled: boolean, printerId: string) => {
    setBusy(true);
    setNotice("");
    try {
      await onSavePickupTicketSettings(enabled, printerId);
      setPickupTicketEnabled(enabled);
      setPickupTicketProfileId(printerId);
      setNotice("叫號單設定已保存。");
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  };
  const runScan = async (kind: "bluetooth" | "usb") => {
    setBusy(true);
    setNotice("");
    setDevices([]);
    try {
      if (Platform.OS !== "android")
        throw new Error("藍牙與 USB 掃描僅支援 Android。");
      const result =
        kind === "bluetooth"
          ? await getPairedBluetoothDevices()
          : await scanUsbDevices();
      setDevices(result.devices);
      setNotice(
        result.devices.length
          ? `找到 ${result.devices.length} 台${kind === "usb" ? " USB" : "已配對藍牙"}設備，點選設備以選用。`
          : kind === "usb"
            ? "未偵測到 USB 設備，請確認 USB Host OTG 連接。"
            : "沒有已配對設備；請先在 Android 系統藍牙設定完成配對。",
      );
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  const chooseDevice = async (device: PrinterDevice) => {
    if (!draft) return;
    setBusy(true);
    setNotice("");
    try {
      if (draft.connection === "usb" && !(await requestUsbPermission(device.id))) throw new Error("尚未取得 USB 權限；請在 Android 系統提示中允許存取後再選擇設備。");
      patch(
        draft.connection === "usb"
          ? {
              usbDeviceId: device.id,
              usbDeviceName: device.name,
              usbVendorId: device.vendorId,
              usbProductId: device.productId,
            }
          : {
              bluetoothName: device.name,
              bluetoothAddress: device.address ?? device.id,
            },
      );
      setDevices([]);
      setNotice(
        `已選擇「${device.name}」${draft.connection === "usb" ? "，USB 權限已授予" : "（系統已配對）"}。請保存設定。`,
      );
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  const runHealthCheck = async () => {
    if (Platform.OS !== "android") {
      setNotice("被動設備檢查需要包含原生出單模組的 Android 自訂建置；Expo Go／Web 無法列舉設備。");
      return;
    }
    const allProfiles = draft
      ? [...profiles.filter((profile) => profile.id !== draft.id), draft]
      : profiles;
    const targets = allProfiles.filter((profile) => profile.enabled !== false);
    if (!targets.length) {
      setHealth({});
      setNotice("目前沒有已啟用的出單機可檢查；請先新增並啟用設備。");
      return;
    }
    setHealthRunning(true);
    setNotice("");
    setHealth(
      Object.fromEntries(
        targets.map((profile) => [
          profile.id,
          { success: false, elapsedMs: 0, error: "檢查中" },
        ]),
      ),
    );
    try {
      const needsBluetooth = targets.some((profile) => profile.connection === "bluetooth-spp");
      const needsUsb = targets.some((profile) => profile.connection === "usb");
      const [bluetooth, usb] = await Promise.all([
        needsBluetooth ? getPairedBluetoothDevices() : Promise.resolve({ devices: [], bluetoothEnabled: false }),
        needsUsb ? scanUsbDevices() : Promise.resolve({ devices: [] }),
      ]);
      const results = targets.map((profile) => {
        let result: PrinterHealthResult;
        if (profile.connection === "network") {
          const port = profile.port ?? 9100;
          result = profile.host?.trim() && Number.isInteger(port) && port >= 1 && port <= 65535
            ? { success: true, elapsedMs: 0 }
            : { success: false, elapsedMs: 0, error: "IP 位址或 TCP Port 設定無效；不會連線探測" };
        } else if (profile.connection === "usb") {
          const device = usb.devices.find((item) => item.id === profile.usbDeviceId);
          result = !profile.usbDeviceId
            ? { success: false, elapsedMs: 0, error: "尚未選擇 USB 設備" }
            : !device
              ? { success: false, elapsedMs: 0, error: "USB 設備目前未列舉" }
              : device.hasPermission
                ? { success: true, elapsedMs: 0 }
                : { success: false, elapsedMs: 0, error: "USB 權限尚未授予" };
        } else {
          const address = profile.bluetoothAddress?.trim().replace(/-/g, ":").toUpperCase();
          const paired = bluetooth.devices.some(
            (device) => device.address?.trim().replace(/-/g, ":").toUpperCase() === address,
          );
          result = !address
            ? { success: false, elapsedMs: 0, error: "尚未選擇藍牙設備" }
            : !bluetooth.bluetoothEnabled
              ? { success: false, elapsedMs: 0, error: "Android 藍牙已關閉" }
              : paired
                ? { success: true, elapsedMs: 0 }
                : { success: false, elapsedMs: 0, error: "藍牙設備未在 Android 配對清單中" };
        }
        return [profile.id, result] as const;
      });
      setHealth(Object.fromEntries(results));
      const passed = results.filter(([, result]) => result.success).length;
      setNotice(
        `被動設備檢查完成：${passed}/${targets.length} 台設定可用。只讀設定、藍牙開啟／配對清單及 USB 列舉／權限；未建立 TCP、USB 或 Bluetooth SPP 列印連線，實際連線僅於送印時進行。`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setHealth(Object.fromEntries(targets.map((profile) => [
        profile.id,
        { success: false, elapsedMs: 0, error: message },
      ])));
      setNotice(`被動設備檢查未完成：${message}`);
    } finally {
      setHealthRunning(false);
    }
  };
  const saveDelegate = async (source: PrinterProfile, targetId?: string) => {
    setBusy(true);
    try {
      await onSave(
        profiles.map((item) =>
          item.id === source.id
            ? { ...item, temporaryDelegateToId: targetId }
            : item,
        ),
      );
      setNotice(
        targetId
          ? `「${source.name}」已臨時轉派；修復後選「不轉派」即可恢復。`
          : `「${source.name}」已恢復原始出單機。`,
      );
      setDelegatePickerId(null);
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  };
  const runTestPrint = async (profile: PrinterProfile) => {
    try {
      if (getPrinterRole(profile) === "einvoice" && !einvoiceAuthorized) {
        const message = "測試電子發票機需要先開通電子發票二次授權。";
        setNotice(message);
        onRequestEInvoiceAuthorization?.();
        return;
      }
      const isEInvoicePrinter = getPrinterRole(profile) === "einvoice";
      if (Platform.OS !== "android")
        throw new Error(
          "原生測試列印僅支援 Android 自訂 build；Expo Go／Web 無法連接設備。",
        );
      const routedProfile = resolvePrinterProfileEndpoint(profile, profiles);
      if (routedProfile.connection === "network") {
        if (!routedProfile.host?.trim()) throw new Error("尚未設定印表機 IP 位址。");
        const port = routedProfile.port ?? 9100;
        if (!Number.isInteger(port) || port < 1 || port > 65535)
          throw new Error("TCP Port 必須介於 1–65535。");
      } else if (routedProfile.connection === "bluetooth-spp") {
        if (!routedProfile.bluetoothAddress)
          throw new Error("尚未選擇已配對的藍牙設備，請先編輯設定並列出設備。");
      } else {
        if (!routedProfile.usbDeviceId)
          throw new Error(
            "尚未選擇 USB 設備並授予權限，請先編輯設定並掃描設備。",
          );
      }
      setBusy(true);
      const job = isEInvoicePrinter
        ? createEInvoiceTestSampleJob(routedProfile)
        : createTestJob(routedProfile, merchantProfile);
      const result = (
        await printPrinterBatch([job])
      )[0];
      if (!result?.success)
        throw new Error(
          result?.error ?? "測試列印傳輸失敗，沒有收到原生模組結果。",
        );
      Alert.alert(
        isEInvoicePrinter ? "電子發票排版測試樣張已送出" : "測試列印資料已送出",
        `${isEInvoicePrinter ? "樣張內容為測試資料，並非正式發票。\n" : ""}已傳送 ${result.bytesWritten ?? 0} bytes。\n\n資料寫入傳輸通道不代表印表機已實際出紙，請檢查紙張與版面。`,
      );
    } catch (e) {
      const fullError = e instanceof Error ? e.toString() : String(e);
      if (Platform.OS === "web") window.alert(fullError);
      else
        Alert.alert("測試列印失敗", fullError, [
          { text: "確定", style: "default" },
        ]);
    } finally {
      setBusy(false);
    }
  };
  const runPickupTicketTestPrint = async () => {
    const profile = selectedPickupTicketProfile;
    if (!profile) {
      setNotice("請先選擇一台已啟用的 ESC/POS 出單機，再測試列印叫號單。");
      return;
    }
    try {
      if (Platform.OS !== "android")
        throw new Error("原生測試列印僅支援 Android 自訂 build；Expo Go／Web 無法連接設備。");
      const routedProfile = resolvePrinterProfileEndpoint(profile, profiles);
      if (routedProfile.connection === "network") {
        if (!routedProfile.host?.trim()) throw new Error("所選出單機尚未設定 IP 位址。");
        const port = routedProfile.port ?? 9100;
        if (!Number.isInteger(port) || port < 1 || port > 65535)
          throw new Error("TCP Port 必須介於 1–65535。");
      } else if (routedProfile.connection === "bluetooth-spp") {
        if (!routedProfile.bluetoothAddress)
          throw new Error("所選出單機尚未選擇已配對的藍牙設備。");
      } else if (!routedProfile.usbDeviceId) {
        throw new Error("所選出單機尚未選擇 USB 設備並授予權限。");
      }
      setBusy(true);
      const job = createPickupTicketTestJob(routedProfile, merchantProfile);
      const result = (await printPrinterBatch([job]))[0];
      if (!result?.success)
        throw new Error(result?.error ?? "叫號單測試列印傳輸失敗，沒有收到原生模組結果。");
      Alert.alert(
        "叫號單測試資料已送出",
        `已傳送 ${result.bytesWritten ?? 0} bytes。資料寫入傳輸通道不代表印表機已實際出紙，請檢查紙張與版面。`,
      );
    } catch (error) {
      const fullError = error instanceof Error ? error.toString() : String(error);
      if (Platform.OS === "web") window.alert(fullError);
      else Alert.alert("叫號單測試列印失敗", fullError, [{ text: "確定", style: "default" }]);
    } finally {
      setBusy(false);
    }
  };
  const saveDraft = async () => {
    if (!draft) return;
    if (getPrinterRole(draft) === "einvoice" && !einvoiceAuthorized) {
      const message = "新增或編輯電子發票機需要先開通電子發票二次授權。";
      setNotice(message);
      if (Platform.OS === "web") window.alert(message); else Alert.alert("需要電子發票授權", message);
      onRequestEInvoiceAuthorization?.();
      return;
    }
    const validationError = getPrinterProfileValidationError(
      draft,
      pickupTicketPrinterId,
      Boolean(draftDelegateTarget),
    );
    if (validationError) {
      setNotice(validationError);
      if (Platform.OS === "web" && typeof window !== "undefined") window.alert(validationError);
      else Alert.alert("欄位未完成", validationError);
      return;
    }
    if (
      !draftDelegateTarget &&
      draft.connection === "network" &&
      (!Number.isInteger(draft.port ?? 9100) ||
        (draft.port ?? 9100) < 1 ||
        (draft.port ?? 9100) > 65535)
    ) {
      setNotice("TCP Port 必須介於 1–65535。");
      return;
    }
    if (
      draft.mode === "escpos" &&
      (![
        draft.receiptLeftMarginSpaces ?? 0,
        draft.receiptTopFeedLines ?? 0,
      ].every(Number.isInteger) ||
        (draft.receiptLeftMarginSpaces ?? 0) < 0 ||
        (draft.receiptLeftMarginSpaces ?? 0) > 6 ||
        (draft.receiptTopFeedLines ?? 0) < 0 ||
        (draft.receiptTopFeedLines ?? 0) > 5)
    ) {
      setNotice("ESC/POS 左邊距限 0–6 格，上方進紙限 0–5 行。");
      return;
    }
    if (
      draft.mode === "escpos" &&
      (!Number.isInteger(draft.lineSpacingDots ?? 34) || (draft.lineSpacingDots ?? 34) < 24 || (draft.lineSpacingDots ?? 34) > 60)
    ) {
      setNotice("ESC/POS 行距必須是 24–60 點的整數；預設為 34 點。");
      return;
    }
    if (
      draft.mode === "tspl" &&
      (![
        draft.labelWidthMm ?? 35,
        draft.labelHeightMm ?? 25,
        draft.labelGapMm ?? 2,
        draft.labelXOffsetMm ?? 0,
        draft.labelYOffsetMm ?? 0,
      ].every(Number.isInteger) ||
        (draft.labelWidthMm ?? 35) < 1 ||
        (draft.labelWidthMm ?? 35) > 250 ||
        (draft.labelHeightMm ?? 25) < 1 ||
        (draft.labelHeightMm ?? 25) > 500 ||
        (draft.labelGapMm ?? 2) < 0 ||
        (draft.labelGapMm ?? 2) > 50 ||
        (draft.labelXOffsetMm ?? 0) < -2 ||
        (draft.labelXOffsetMm ?? 0) > 5 ||
        (draft.labelYOffsetMm ?? 0) < -2 ||
        (draft.labelYOffsetMm ?? 0) > 5)
    ) {
      setNotice("TSPL 尺寸／間距數值無效；X、Y 位移限 -2 至 +5 mm。");
      return;
    }
    if (
      Object.entries(numericText).some(
        ([key, value]) =>
          key.startsWith(`${draft.id}:`) &&
          !(key === `${draft.id}:lineSpacingDots` && draft.mode === "tspl") &&
          (!value.trim() ||
            value === "-" ||
            value === "+" ||
            !Number.isFinite(Number(value))),
      )
    ) {
      setNotice("請完成目前正在編輯的數值欄位，再保存設定。");
      return;
    }
    if (draft.mode === "tspl") {
      try {
        formatPrinterJob(createTestJob(draft, merchantProfile));
      } catch (error) {
        setNotice(error instanceof Error ? error.message : String(error));
        return;
      }
    }
    setBusy(true);
    try {
      const item: PrinterProfile = {
        ...draft,
        temporaryDelegateToId: draftDelegateTarget?.id,
        name: draft.name.trim(),
        enabled: draft.enabled !== false,
        printFullOrder: getPrinterRole(draft) === "label" ? false : draft.printFullOrder === true,
        printHandoverReport: draft.printHandoverReport === true,
        categoryIds: getPrinterRole(draft) !== "label" && draft.printFullOrder
          ? []
          : [...new Set(draft.categoryIds ?? [])],
        ...(draft.mode === "escpos"
          ? {
              paperWidth: draft.paperWidth ?? 80,
              receiptTitleSize: draft.receiptTitleSize ?? "doubleWidthHeight",
              receiptItemSize: draft.receiptItemSize ?? "standard",
              receiptTitleWeight: draft.receiptTitleWeight ?? "bold",
              receiptItemWeight: draft.receiptItemWeight ?? "bold",
              receiptLeftMarginSpaces: draft.receiptLeftMarginSpaces ?? 0,
              receiptTopFeedLines: draft.receiptTopFeedLines ?? 0,
              lineSpacingDots: draft.lineSpacingDots ?? 34,
              lineVisibility: draft.lineVisibility ?? createDefaultPrinterLineVisibility(),
              lineFontSizes: draft.lineFontSizes ?? createDefaultPrinterLineFontSizes(),
              lineFontWeights: draft.lineFontWeights ?? createDefaultPrinterLineFontWeights(draft.receiptTitleWeight ?? "bold", draft.receiptItemWeight ?? "bold"),
              receiptColumnOffsets: draft.receiptColumnOffsets ?? createDefaultReceiptColumnOffsets(draft.paperWidth ?? 80),
              receiptColumnOffsetsVersion: 2,
            }
          : {
              labelWidthMm: draft.labelWidthMm ?? 35,
              labelHeightMm: draft.labelHeightMm ?? 25,
              labelGapMm: draft.labelGapMm ?? 2,
              labelXOffsetMm: draft.labelXOffsetMm ?? 0,
              labelYOffsetMm: draft.labelYOffsetMm ?? 0,
              labelStoreNameScale: draft.labelStoreNameScale ?? "1x",
              labelPickupScale: draft.labelPickupScale ?? "2x2",
              labelProductScale: draft.labelProductScale ?? "1x2",
              labelChoicesScale: draft.labelChoicesScale ?? "1x",
              labelFooterScale: draft.labelFooterScale ?? "1x",
              lineSpacingDots: undefined,
            }),
        ...(draft.connection === "network" ? { port: draft.port ?? 9100 } : {}),
      };
      await onSave(
        profiles.some((x) => x.id === item.id)
          ? profiles.map((x) => (x.id === item.id ? item : x))
          : [...profiles, item],
      );
      setDraft(null);
      setDevices([]);
      setNumericText({});
      setNotice(
        "出單機設定已保存於本機資料庫。實際傳輸需使用含原生模組的 Android build。",
      );
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  const remove = (item: PrinterProfile) => {
    const run = async () => {
      setBusy(true);
      try {
        await onSave(profiles.filter((x) => x.id !== item.id));
        setNotice(`已刪除「${item.name}」。`);
      } catch (e) {
        fail(e);
      } finally {
        setBusy(false);
      }
    };
    if (Platform.OS === "web") {
      if (window.confirm(`確定刪除「${item.name}」？`)) void run();
    } else
      Alert.alert("刪除出單機", `確定刪除「${item.name}」？`, [
        { text: "取消", style: "cancel" },
        { text: "刪除", style: "destructive", onPress: () => void run() },
      ]);
  };
  const exportProfiles = async () => {
    setBusy(true);
    setNotice("");
    try {
      setNotice(await exportPrinterProfiles(profiles, categories));
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  };
  const importProfiles = async () => {
    setBusy(true);
    setNotice("");
    try {
      const imported = await importPrinterProfiles(categories);
      if (!imported) return;
      if (!einvoiceAuthorized && imported.some((profile) => getPrinterRole(profile) === "einvoice")) {
        throw new Error("設定檔含電子發票機；請先開通電子發票二次授權後再匯入。");
      }
      const apply = async () => {
        try {
          await onSave(imported);
          setNotice(
            `已匯入 ${imported.length} 台出單機設定。現有出單機設定已由檔案內容取代。`,
          );
        } catch (error) {
          fail(error);
        } finally {
          setBusy(false);
        }
      };
      if (Platform.OS === "web") {
        if (
          window.confirm(
            `即將以設定檔中的 ${imported.length} 台出單機取代目前 ${profiles.length} 台設定。確定繼續？`,
          )
        )
          await apply();
        else setBusy(false);
      } else {
        Alert.alert(
          "匯入出單機設定",
          `將以檔案中的 ${imported.length} 台設定取代目前 ${profiles.length} 台出單機。`,
          [
            { text: "取消", style: "cancel", onPress: () => setBusy(false) },
            {
              text: "匯入並取代",
              style: "destructive",
              onPress: () => void apply(),
            },
          ],
        );
      }
    } catch (error) {
      fail(error);
      setBusy(false);
    }
  };
  const btn = (
    label: string,
    onPress: () => void,
    primary = false,
    disabled = false,
  ) => (
    <FeedbackPressable
      disabled={busy || disabled}
      onPress={onPress}
      style={{
        minHeight: 40,
        paddingHorizontal: 12,
        borderRadius: 9,
        backgroundColor: primary ? C.orange : "white",
        borderWidth: primary ? 0 : 1,
        borderColor: C.line,
        justifyContent: "center",
        alignItems: "center",
        opacity: busy || disabled ? 0.55 : 1,
      }}
    >
      <Text
        style={{
          color: primary ? "white" : C.ink,
          fontWeight: "800",
          fontSize: 11,
        }}
      >
        {label}
      </Text>
    </FeedbackPressable>
  );
  const field = (
    label: string,
    value: string,
    onChangeText: (v: string) => void,
    numeric = false,
    signed = false,
  ) => (
    <View style={{ flex: 1, minWidth: 100, gap: 4 }}>
      <Text style={{ color: C.ink, fontSize: 10, fontWeight: "800" }}>
        {label}
      </Text>
      {numeric || signed ? <AppNumericInput
        value={value}
        onChangeText={onChangeText}
        mode={signed ? "signed" : "integer"}
        keyboardType={signed ? "numbers-and-punctuation" : "numeric"}
        style={{
          minHeight: 40,
          borderWidth: 1,
          borderColor: C.line,
          borderRadius: 8,
          backgroundColor: "white",
          paddingHorizontal: 9,
          color: C.ink,
        }}
      /> : <TextInput
        value={value}
        onChangeText={onChangeText}
        style={{
          minHeight: 40,
          borderWidth: 1,
          borderColor: C.line,
          borderRadius: 8,
          backgroundColor: "white",
          paddingHorizontal: 9,
          color: C.ink,
        }}
      />}
    </View>
  );
  const numericField = (
    label: string,
    key: keyof PrinterProfile,
    value: number,
    onChange: (next: number) => void,
    signed = false,
  ) => {
    const inputKey = `${draft?.id ?? "new"}:${String(key)}`;
    return field(
      label,
      numericText[inputKey] ?? String(value),
      (text) => {
        setNumericText((current) => ({ ...current, [inputKey]: text }));
        if (!text.trim() || text === "-" || text === "+") return;
        const next = Number(text);
        if (Number.isFinite(next)) onChange(next);
      },
      true,
      signed,
    );
  };
  const option = <T extends string>(
    title: string,
    selected: T,
    options: readonly T[],
    labels: Record<T, string>,
    choose: (v: T) => void,
  ) => (
    <View style={{ gap: 6 }}>
      <Text style={{ color: C.ink, fontSize: 10, fontWeight: "800" }}>
        {title}
      </Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        {options.map((v) => (
          <FeedbackPressable
            key={v}
            onPress={() => choose(v)}
            style={{
              borderWidth: 1,
              borderColor: v === selected ? C.orange : C.line,
              borderRadius: 8,
              paddingHorizontal: 10,
              paddingVertical: 8,
              backgroundColor: v === selected ? C.pale : "white",
            }}
          >
            <Text
              style={{
                color: v === selected ? C.orange : C.ink,
                fontSize: 10,
                fontWeight: "800",
              }}
            >
              {labels[v]}
            </Text>
          </FeedbackPressable>
        ))}
      </View>
    </View>
  );
  const lineSwitch = <Section extends keyof PrinterLineVisibility,>(
    section: Section,
    key: keyof PrinterLineVisibility[Section],
    label: string,
  ) => (
    <View key={`${section}-${String(key)}`} style={{ width: "48%", minWidth: 145, flexGrow: 1, minHeight: 42, borderWidth: 1, borderColor: C.line, borderRadius: 8, paddingHorizontal: 8, flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: "white" }}>
      <Text style={{ flex: 1, color: C.ink, fontSize: 10, fontWeight: "700" }}>{label}</Text>
      <Switch
        value={(draft?.lineVisibility?.[section]?.[key] ?? true) as boolean}
        onValueChange={(enabled) => updateLineVisibility(section, key, enabled)}
        trackColor={{ false: C.line, true: "#F7B69E" }}
        thumbColor={draft?.lineVisibility?.[section]?.[key] === false ? "#F4F3F1" : C.orange}
      />
    </View>
  );
  const lineFontSize = <Section extends keyof PrinterLineFontSizes,>(
    section: Section,
    key: keyof PrinterLineFontSizes[Section],
    label: string,
  ) => {
    const current = draft?.lineFontSizes ?? createDefaultPrinterLineFontSizes();
    const selected = current[section][key] as EscPosFontSize;
    const scale = ESC_POS_TO_SCALE[selected];
    const currentWeights = draft?.lineFontWeights ?? createDefaultPrinterLineFontWeights(
      draft?.receiptTitleWeight ?? "bold",
      draft?.receiptItemWeight ?? "bold",
    );
    const selectedWeight = currentWeights[section][key as keyof typeof currentWeights[typeof section]];
    return (
      <View key={`font-${section}-${String(key)}`} style={{ width: "100%", borderWidth: 1, borderColor: C.line, borderRadius: 8, paddingHorizontal: 9, paddingVertical: 7, gap: 6, backgroundColor: "white" }}>
        <View style={{ minHeight: 38, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <Text style={{ flex: 1, color: C.ink, fontSize: 10, fontWeight: "700" }}>{label}</Text>
          <View style={{ flexDirection: "row", gap: 4 }}>
            {(["1x", "1x2", "2x2"] as const).map((size) => (
              <FeedbackPressable
                key={size}
                accessibilityRole="radio"
                accessibilityState={{ selected: scale === size }}
                accessibilityLabel={`${label}${SCALE_LABELS[size]}`}
                onPress={() => updateLineFontSize(section, key, SCALE_TO_ESC_POS[size])}
                style={{ minWidth: 43, minHeight: 40, justifyContent: "center", alignItems: "center", paddingHorizontal: 6, borderRadius: 7, borderWidth: 1, borderColor: scale === size ? C.orange : C.line, backgroundColor: scale === size ? C.pale : "white" }}
              >
                <Text style={{ color: scale === size ? C.orange : C.ink, fontSize: 9, fontWeight: "800" }}>{SCALE_LABELS[size]}</Text>
              </FeedbackPressable>
            ))}
          </View>
        </View>
        <View style={{ minHeight: 34, flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 6 }}>
          <Text style={{ color: C.muted, fontSize: 9, fontWeight: "700" }}>字型粗細</Text>
          {(["bold", "regular"] as const).map((weight) => (
            <FeedbackPressable
              key={weight}
              accessibilityRole="radio"
              accessibilityState={{ selected: selectedWeight === weight }}
              accessibilityLabel={`${label}${weight === "bold" ? "粗體" : "細體"}`}
              onPress={() => updateLineFontWeight(section, key as keyof PrinterLineFontWeights[typeof section], weight)}
              style={{ minWidth: 54, minHeight: 32, justifyContent: "center", alignItems: "center", paddingHorizontal: 8, borderRadius: 7, borderWidth: 1, borderColor: selectedWeight === weight ? C.orange : C.line, backgroundColor: selectedWeight === weight ? C.pale : "white" }}
            >
              <Text style={{ color: selectedWeight === weight ? C.orange : C.ink, fontSize: 9, fontWeight: weight === "bold" ? "900" : "500" }}>{weight === "bold" ? "粗體" : "細體"}</Text>
            </FeedbackPressable>
          ))}
        </View>
      </View>
    );
  };
  const transportPicker =
    draft &&
    (draft.connection === "usb" || draft.connection === "bluetooth-spp") ? (
      <View style={{ gap: 7 }}>
        <View style={{ flexDirection: "row", gap: 8 }}>
          {btn(
            draft.connection === "usb" ? "掃描 USB 設備" : "列出已配對藍牙設備",
            () =>
              void runScan(draft.connection === "usb" ? "usb" : "bluetooth"),
            true,
          )}
        </View>
        {devices.map((device) => (
          <FeedbackPressable
            key={device.id}
            onPress={() => void chooseDevice(device)}
            style={{
              borderWidth: 1,
              borderColor: C.line,
              borderRadius: 8,
              padding: 10,
              backgroundColor: "white",
            }}
          >
            <Text style={{ color: C.ink, fontWeight: "800", fontSize: 11 }}>
              {device.name}
            </Text>
            <Text style={{ color: C.muted, fontSize: 9 }}>
              {draft.connection === "usb"
                ? `${device.id} · VID ${device.vendorId} / PID ${device.productId}`
                : device.address}
            </Text>
          </FeedbackPressable>
        ))}
      </View>
    ) : null;
  const toggleCategory = (id: string) =>
    patch({
      categoryIds: (draft?.categoryIds ?? []).includes(id)
        ? (draft?.categoryIds ?? []).filter((item) => item !== id)
        : [...(draft?.categoryIds ?? []), id],
    });

  return (
    <View
      className="w-full max-w-full overflow-x-hidden px-3 box-border"
      style={{
        gap: 10,
        paddingBottom: 20,
        width: "100%",
        maxWidth: "100%",
        overflow: "hidden",
      }}
    >
      <View
        style={{
          width: "100%",
          maxWidth: "100%",
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          flexWrap: "wrap",
        }}
      >
        <View style={{ flex: 1, minWidth: 170 }}>
          <Text style={{ color: C.ink, fontSize: 14, fontWeight: "900" }}>
            出單機管理 · {profiles.length} 台
          </Text>
          <Text style={{ color: C.muted, fontSize: 10, marginTop: 3 }}>
            收據機／廚房機自動使用 ESC/POS，標籤機自動使用 TSPL；設定儲存於本機 SQLite。
          </Text>
        </View>
        <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
          {btn(
            healthRunning ? "正在被動檢查…" : "被動檢查設定／配對（不連線）",
            () => void runHealthCheck(),
            true,
            busy || healthRunning,
          )}
          {btn("匯出設定檔", () => void exportProfiles(), false, busy)}
          {btn("匯入設定檔", () => void importProfiles(), false, busy)}
        </View>
      </View>
      <FeedbackPressable
        accessibilityRole="button"
        accessibilityLabel="新增打印機"
        disabled={busy}
        onPress={() => {
          setNotice("");
          setDevices([]);
          setNumericText({});
          setDraft(initial());
        }}
        style={{
          minHeight: 46,
          width: "100%",
          alignSelf: "stretch",
          borderRadius: 9,
          backgroundColor: C.orange,
          justifyContent: "center",
          alignItems: "center",
          opacity: busy ? 0.55 : 1,
      }}
      >
        <Text style={{ color: "white", fontWeight: "900", fontSize: 14 }}>＋ 新增</Text>
      </FeedbackPressable>
      <View
        style={{
          padding: 12,
          borderRadius: 10,
          borderWidth: 1,
          borderColor: C.line,
          backgroundColor: "#FFFEFC",
          gap: 9,
        }}
      >
        <View style={{ padding: 10, borderRadius: 8, backgroundColor: "#F8F6F2", gap: 6 }}>
          <Text style={{ color: C.ink, fontSize: 11, fontWeight: "900" }}>廚房單裁切模式（本機後備）</Text>
          <Text style={{ color: C.muted, fontSize: 10 }}>總部 print_templates.json 明確設定 kitchen.cutMode 時優先使用總部設定。</Text>
          <View style={{ flexDirection: "row", gap: 6 }}>
            {([{ value: "whole-order", label: "整單一切" }, { value: "one-item-one-cut", label: "一品一切" }] as const).map((option) => {
              const selected = kitchenCutMode === option.value;
              return <FeedbackPressable key={option.value} accessibilityRole="radio" accessibilityState={{ selected }} onPress={() => void saveKitchenCutMode(option.value)} disabled={busy} style={{ flex: 1, minHeight: 40, alignItems: "center", justifyContent: "center", borderRadius: 8, borderWidth: 1, borderColor: selected ? C.orange : C.line, backgroundColor: selected ? C.pale : "white", opacity: busy ? 0.55 : 1 }}><Text style={{ color: selected ? C.orange : C.ink, fontSize: 11, fontWeight: "900" }}>{option.label}</Text></FeedbackPressable>;
            })}
          </View>
        </View>
        <FeedbackPressable accessibilityRole="button" onPress={() => { setDeliveryKeywordsExpanded(false); setDeliveryRoutingOpen(true); }} style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 12, borderRadius: 9, borderWidth: 1, borderColor: "#EFC4B2", backgroundColor: C.pale }}>
          <Text style={{ color: C.orangeDark, fontSize: 12, fontWeight: "900" }}>🍳 外送智慧字尾分單與標籤設定</Text>
        </FeedbackPressable>
        <View>
          <Text style={{ color: C.ink, fontSize: 12, fontWeight: "900" }}>
            叫號單（取餐號碼單）
          </Text>
          <Text style={{ color: C.muted, fontSize: 10, marginTop: 3 }}>
            結帳時自動列印取餐號碼單；僅可指定已啟用的 ESC/POS 出單機。
          </Text>
        </View>
        <View style={{ minHeight: 42, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <Text style={{ flex: 1, color: C.ink, fontSize: 11, fontWeight: "800" }}>收現金結帳時自動彈開錢箱</Text>
          <Switch accessibilityRole="switch" accessibilityLabel="收現金結帳時自動彈開錢箱" value={autoOpenCashDrawerEnabled} disabled={busy} onValueChange={(enabled) => void saveAutoOpenCashDrawer(enabled)} trackColor={{ false: C.line, true: "#F7B69E" }} thumbColor={autoOpenCashDrawerEnabled ? C.orange : "#F4F3F1"} />
        </View>
        <View
          style={{
            minHeight: 42,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
          }}
        >
          <Text style={{ flex: 1, color: C.ink, fontSize: 11, fontWeight: "800" }}>
            結帳時自動列印叫號單
          </Text>
          <Switch
            value={pickupTicketEnabled}
            disabled={busy}
            onValueChange={(enabled) => void savePickupTicketSettings(enabled, pickupTicketProfileId)}
            trackColor={{ false: C.line, true: "#F7B69E" }}
            thumbColor={pickupTicketEnabled ? C.orange : "#F4F3F1"}
          />
        </View>
        <View style={{ minHeight: 42, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <Text style={{ flex: 1, color: C.ink, fontSize: 11, fontWeight: "800" }}>掛單取單收銀時僅列印收據（不印叫號單與廚房單）</Text>
          <Switch accessibilityRole="switch" accessibilityLabel="掛單取單收銀時僅列印收據（不印叫號單與廚房單）" value={heldOrderReceiptOnly !== false} disabled={busy} onValueChange={(enabled) => void onSaveHeldOrderReceiptOnly(enabled)} trackColor={{ false: C.line, true: "#F7B69E" }} thumbColor={heldOrderReceiptOnly !== false ? C.orange : "#F4F3F1"} />
        </View>
        <View style={{ minHeight: 42, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <Text style={{ flex: 1, color: C.ink, fontSize: 11, fontWeight: "800" }}>內用不出牌號（內用免印叫號單）</Text>
          <Switch
            accessibilityRole="switch"
            accessibilityLabel="內用不出牌號，內用免印叫號單"
            value={dineInNoTicketEnabled}
            disabled={busy}
            onValueChange={(enabled) => void saveDineInPrintSettings(enabled, dineInNoLabelsEnabled)}
            trackColor={{ false: C.line, true: "#F7B69E" }}
            thumbColor={dineInNoTicketEnabled ? C.orange : "#F4F3F1"}
          />
        </View>
        <Text style={{ color: C.ink, fontSize: 10, fontWeight: "800" }}>
          叫號單印表機
        </Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          {enabledEscPosProfiles.map((profile) => {
            const selected = profile.id === pickupTicketProfileId;
            return (
              <FeedbackPressable
                key={profile.id}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                onPress={() => void savePickupTicketSettings(pickupTicketEnabled, profile.id)}
                disabled={busy}
                style={{
                  minHeight: 40,
                  justifyContent: "center",
                  paddingHorizontal: 10,
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: selected ? C.orange : C.line,
                  backgroundColor: selected ? C.pale : "white",
                  opacity: busy ? 0.55 : 1,
                }}
              >
                <Text style={{ color: selected ? C.orange : C.ink, fontSize: 10, fontWeight: "800" }}>
                  {profile.name} · {profile.paperWidth ?? 80} mm
                </Text>
              </FeedbackPressable>
            );
          })}
          {!enabledEscPosProfiles.length ? (
            <Text style={{ color: C.muted, fontSize: 10 }}>
              尚無已啟用的 ESC/POS 出單機；請先新增並啟用設備。
            </Text>
          ) : null}
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          {btn(
            "測試列印叫號單",
            () => void runPickupTicketTestPrint(),
            true,
            !selectedPickupTicketProfile,
          )}
        </View>
      </View>
      {!draft &&
        profiles.map((p) => (
          <View
            key={p.id}
            style={{
              padding: 12,
              borderRadius: 10,
              borderWidth: 1,
              borderColor: C.line,
              backgroundColor: "#FFFEFC",
              gap: 6,
            }}
          >
            <Text style={{ color: C.ink, fontWeight: "900" }}>
              {p.name} · {PRINTER_ROLE_LABELS[getPrinterRole(p)]} ·{" "}
              {p.mode === "escpos"
                ? `ESC/POS ${p.paperWidth ?? 80} mm`
                : `TSPL ${p.labelWidthMm ?? 40} × ${p.labelHeightMm ?? 30} mm / 間距 ${p.labelGapMm ?? 2} mm`}
              　·　{p.enabled === false ? "停用" : "啟用"}
            </Text>
            {p.mode === "escpos" && p.lineSpacingDots !== undefined ? (
              <Text style={{ color: C.muted, fontSize: 10 }}>ESC/POS 自訂行距：{p.lineSpacingDots} 點</Text>
            ) : null}
            <PrinterHealthIndicator
              connection={p.connection}
              result={health[p.id]}
            />
            <Text style={{ color: C.muted, fontSize: 10 }}>
              {p.connection === "network"
                ? `${p.host ?? "未設定 IP"}:${p.port ?? 9100}`
                : p.connection === "usb"
                  ? (p.usbDeviceName ?? "USB Host 未選設備")
                  : `Bluetooth Classic SPP · ${p.bluetoothName ?? "未選擇配對設備"}`}
            </Text>
            <Text style={{ color: C.muted, fontSize: 10 }}>
              {p.printFullOrder
                ? "列印完整結帳總單（所有品項與金額）"
                : `分類：${
                    (p.categoryIds ?? [])
                      .map(
                        (id) =>
                          categories.find((category) => category.id === id)
                            ?.name,
                      )
                      .filter(Boolean)
                      .join("、") || "尚未指定（不會接收品項）"
                  }`}
            </Text>
            <View style={{ gap: 5, paddingTop: 2 }}>
              <Text style={{ color: C.ink, fontSize: 10, fontWeight: "800" }}>
                臨時轉派給：
                {p.temporaryDelegateToId
                  ? (profiles.find(
                      (item) => item.id === p.temporaryDelegateToId,
                    )?.name ?? "目標不存在（目前按原機派送）")
                  : "不轉派"}
              </Text>
              <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
                {btn(
                  delegatePickerId === p.id ? "收起轉派選項" : "選擇代印機",
                  () =>
                    setDelegatePickerId(
                      delegatePickerId === p.id ? null : p.id,
                    ),
                  false,
                  busy,
                )}
                {p.temporaryDelegateToId
                  ? btn("不轉派", () => void saveDelegate(p), false, busy)
                  : null}
              </View>
              {delegatePickerId === p.id ? (
                <View
                  style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}
                >
                  {profiles
                    .filter(
                      (target) =>
                        target.id !== p.id &&
                        target.enabled !== false &&
                        target.mode === p.mode,
                    )
                    .map((target) =>
                      btn(
                        `${target.name} · ${target.connection === "network" ? `${target.host ?? "未設 IP"}:${target.port ?? 9100}` : target.connection === "usb" ? "USB" : "藍牙"}`,
                        () => void saveDelegate(p, target.id),
                        false,
                        busy,
                      ),
                    )}
                  {!profiles.some(
                    (target) =>
                      target.id !== p.id &&
                      target.enabled !== false &&
                      target.mode === p.mode,
                  ) ? (
                    <Text style={{ color: C.muted, fontSize: 10 }}>
                      沒有其他已啟用且同列印模式的設備可代印。
                    </Text>
                  ) : null}
                </View>
              ) : null}
            </View>
            <View style={{ flexDirection: "row", gap: 8 }}>
              {btn("測試列印", () => void runTestPrint(p), true)}
              {btn("編輯", () => {
                setNotice("");
                setNumericText({});
                setDraft({
                  ...p,
                  enabled: p.enabled !== false,
                  categoryIds: [...(p.categoryIds ?? [])],
                });
              })}
              {btn("刪除", () => remove(p))}
            </View>
          </View>
        ))}
      {!profiles.length && !draft && (
        <Text
          style={{
            padding: 14,
            color: C.muted,
            borderWidth: 1,
            borderColor: C.line,
            borderRadius: 10,
          }}
        >
          尚無出單機，點選「新增」建立設定。
        </Text>
      )}
      {draft && (
        <View
          style={{
            width: "100%",
            maxWidth: "100%",
            minWidth: 0,
            padding: 12,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: C.line,
            gap: 10,
            backgroundColor: "#FFFEFC",
            overflow: "hidden",
          }}
        >
          <Text style={{ color: C.ink, fontSize: 13, fontWeight: "900" }}>
            {profiles.some((p) => p.id === draft.id)
              ? "編輯出單機"
              : "新增出單機"}
          </Text>
          <View
            style={{
              borderBottomWidth: 1,
              borderBottomColor: C.line,
              paddingBottom: 7,
            }}
          >
            <Text style={{ color: C.ink, fontSize: 12, fontWeight: "900" }}>
              打印機設定
            </Text>
            <Text style={{ color: C.muted, fontSize: 9, marginTop: 2 }}>
              設定設備名稱、用途、分類路由與連線方式。
            </Text>
          </View>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              paddingVertical: 2,
            }}
          >
            <View style={{ flex: 1 }}>
              <Text style={{ color: C.ink, fontSize: 11, fontWeight: "800" }}>
                啟用這台出單機
              </Text>
              <Text style={{ color: C.muted, fontSize: 9 }}>
                停用後結帳時不會派送列印任務。
              </Text>
            </View>
            <Switch
              value={draft.enabled !== false}
              onValueChange={(enabled) => patch({ enabled })}
              trackColor={{ false: C.line, true: "#F7B69E" }}
              thumbColor={draft.enabled === false ? "#F4F3F1" : C.orange}
            />
          </View>
          {field("出單機名稱", draft.name, (name) => patch({ name }))}
          {option(
            "出單機類型",
            getPrinterRole(draft),
            ["receipt", "kitchen", "label", "einvoice"] as const,
            PRINTER_ROLE_LABELS,
            (role: PrinterRole) => {
              if (role === "einvoice" && !einvoiceAuthorized) {
                const message = "電子發票機需要先開通電子發票二次授權。";
                setNotice(message);
                onRequestEInvoiceAuthorization?.();
                return;
              }
              patch(getPrinterRoleSettings(role));
            },
          )}
          {isLabelDraft ? (
            <View style={{ padding: 12, borderRadius: 10, borderWidth: 1, borderColor: C.line, backgroundColor: "#FFFEFC", gap: 9 }}>
              <View>
                <Text style={{ color: C.ink, fontSize: 12, fontWeight: "900" }}>標籤機（商品貼紙）</Text>
                <Text style={{ color: C.muted, fontSize: 10, marginTop: 3 }}>只影響結帳自動派送的 TSPL 商品標籤；補印功能不受影響。</Text>
              </View>
              <View style={{ minHeight: 42, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <Text style={{ flex: 1, color: C.ink, fontSize: 11, fontWeight: "800" }}>內用不出貼紙（內用免印標籤貼紙）</Text>
                <Switch
                  accessibilityRole="switch"
                  accessibilityLabel="內用不出貼紙，內用免印標籤貼紙"
                  value={dineInNoLabelsEnabled}
                  disabled={busy}
                  onValueChange={(enabled) => void saveDineInPrintSettings(dineInNoTicketEnabled, enabled)}
                  trackColor={{ false: C.line, true: "#F7B69E" }}
                  thumbColor={dineInNoLabelsEnabled ? C.orange : "#F4F3F1"}
                />
              </View>
            </View>
          ) : null}
          {isEInvoiceDraft ? (
            <View style={{ padding: 12, borderRadius: 10, borderWidth: 1, borderColor: C.line, backgroundColor: "#FFFEFC", gap: 5 }}>
              <Text style={{ color: C.ink, fontSize: 12, fontWeight: "900" }}>專用電子發票證明聯</Text>
              <Text style={{ color: C.muted, fontSize: 10 }}>只接收已開立的發票資料，不參與一般收據、廚房單或商品貼紙分單。預設紙寬為 58 mm。</Text>
            </View>
          ) : null}
          {draft.mode === "escpos" && getPrinterRole(draft) === "receipt" && <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, paddingVertical: 2 }}><View style={{ flex: 1 }}><Text style={{ color: C.ink, fontSize: 11, fontWeight: "800" }}>打印交接班／日結算報表</Text><Text style={{ color: C.muted, fontSize: 9 }}>勾選後，此啟用中的 ESC/POS 收據機可供報表使用。</Text></View><Switch value={draft.printHandoverReport === true} onValueChange={(printHandoverReport) => patch({ printHandoverReport })} trackColor={{ false: C.line, true: "#F7B69E" }} thumbColor={draft.printHandoverReport ? C.orange : "#F4F3F1"} /></View>}
          {draft.mode === "escpos" && getPrinterRole(draft) === "receipt" && <View style={{ gap: 6, padding: 8, borderWidth: 1, borderColor: C.line, borderRadius: 8, backgroundColor: "#FFFDFC" }}><Text style={{ color: C.ink, fontSize: 10, fontWeight: "800" }}>報表字級</Text><View style={{ flexDirection: "row", gap: 6 }}>{([{ value: "standard", label: "小字" }, { value: "doubleHeight", label: "中字" }] as const).map((option) => <FeedbackPressable key={option.value} accessibilityRole="radio" accessibilityState={{ selected: (draft.handoverReportFontSize ?? "standard") === option.value }} onPress={() => patch({ handoverReportFontSize: option.value })} style={{ flex: 1, minHeight: 34, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: (draft.handoverReportFontSize ?? "standard") === option.value ? C.orange : C.line, borderRadius: 7, backgroundColor: (draft.handoverReportFontSize ?? "standard") === option.value ? C.pale : "white" }}><Text style={{ color: (draft.handoverReportFontSize ?? "standard") === option.value ? C.orangeDark : C.ink, fontSize: 9, fontWeight: "800" }}>{option.label}</Text></FeedbackPressable>)}</View><Text style={{ color: C.muted, fontSize: 9 }}>中字採純雙高，不改變字格寬度與日期／數據對齊。</Text></View>}
          {draft.mode === "escpos" &&
            option(
              "紙寬",
              String(draft.paperWidth ?? 80),
              ["58", "80"] as const,
              { "58": "58 mm", "80": "80 mm" },
              (v) => patch({ paperWidth: Number(v) as 58 | 80 }),
            )}
          {!isLabelDraft && !isEInvoiceDraft ? (
            <>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  paddingVertical: 2,
                }}
              >
                <View style={{ flex: 1 }}>
                  <Text style={{ color: C.ink, fontSize: 11, fontWeight: "800" }}>
                    列印完整結帳總單（含所有品項與金額）
                  </Text>
                  <Text style={{ color: C.muted, fontSize: 9 }}>
                    開啟時忽略分類篩選，列印整筆訂單。
                  </Text>
                </View>
                <Switch
                  value={draft.printFullOrder === true}
                  onValueChange={(printFullOrder) =>
                    patch({
                      printFullOrder,
                      ...(printFullOrder ? { categoryIds: [] } : {}),
                    })
                  }
                  trackColor={{ false: C.line, true: "#F7B69E" }}
                  thumbColor={draft.printFullOrder ? C.orange : "#F4F3F1"}
                />
              </View>
              {draft.mode === "escpos" && getPrinterRole(draft) === "receipt" ? (
                <View style={{ minHeight: 42, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, paddingVertical: 2 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: C.ink, fontSize: 11, fontWeight: "800" }}>收據品名顯示分類前綴（例如 [鍋物]）</Text>
                    <Text style={{ color: C.muted, fontSize: 9 }}>啟用後在品名之前列印商品分類；分類資料缺漏時不加前綴。</Text>
                  </View>
                  <Switch
                    accessibilityRole="switch"
                    accessibilityLabel="收據品名顯示分類前綴（例如 [鍋物]）"
                    value={draft.showCategoryPrefix === true}
                    onValueChange={(showCategoryPrefix) => patch({ showCategoryPrefix })}
                    trackColor={{ false: C.line, true: "#F7B69E" }}
                    thumbColor={draft.showCategoryPrefix === true ? C.orange : "#F4F3F1"}
                  />
                </View>
              ) : null}
              {([ ["printOnHold", "掛單時自動列印單據"], ["printOnReversal", "反結帳時自動列印單據"] ] as const).map(([key, label]) => (
                <View key={key} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, paddingVertical: 2 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: C.ink, fontSize: 11, fontWeight: "800" }}>{label}</Text>
                    <Text style={{ color: C.muted, fontSize: 9 }}>只保存在此分店本機，不會同步至總店。</Text>
                  </View>
                  <Switch value={draft[key] === true} onValueChange={(value) => patch({ [key]: value })} trackColor={{ false: C.line, true: "#F7B69E" }} thumbColor={draft[key] ? C.orange : "#F4F3F1"} />
                </View>
              ))}
            </>
          ) : null}
          {!isEInvoiceDraft && (!draft.printFullOrder || isLabelDraft) && (
            <View style={{ gap: 7 }}>
              <Text style={{ color: C.ink, fontSize: 10, fontWeight: "800" }}>
                指定列印的餐點分類（多選）
              </Text>
              {categories.length ? (
                <View
                  style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}
                >
                  {categories.map((category) => {
                    const selected = (draft.categoryIds ?? []).includes(
                      category.id,
                    );
                    return (
                      <FeedbackPressable
                        key={category.id}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: selected }}
                        onPress={() => toggleCategory(category.id)}
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 6,
                          borderWidth: 1,
                          borderColor: selected ? C.orange : C.line,
                          borderRadius: 8,
                          paddingHorizontal: 9,
                          paddingVertical: 7,
                          backgroundColor: selected ? C.pale : "white",
                        }}
                      >
                        <Text
                          style={{
                            color: selected ? C.orange : C.muted,
                            fontWeight: "900",
                          }}
                        >
                          {selected ? "✓" : "□"}
                        </Text>
                        <Text
                          style={{
                            color: selected ? C.orange : C.ink,
                            fontSize: 10,
                            fontWeight: "800",
                          }}
                        >
                          {category.name}
                        </Text>
                      </FeedbackPressable>
                    );
                  })}
                </View>
              ) : (
                <Text style={{ color: C.muted, fontSize: 10 }}>
                  尚未建立餐點分類；目前沒有可指定列印的分類。
                </Text>
              )}
            </View>
          )}
          {!isLabelDraft && !isEInvoiceDraft ? (
            <View style={{ gap: 6 }}>
              <Text style={{ color: C.ink, fontSize: 10, fontWeight: "800" }}>
                臨時代印設備
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {[{ id: "", name: "不轉派" }, ...eligibleDraftDelegateTargets.map((target) => ({ id: target.id, name: target.name }))].map((target) => {
                  const selected = target.id
                    ? draftDelegateTarget?.id === target.id
                    : !draftDelegateTarget;
                  return (
                    <FeedbackPressable
                      key={target.id || "no-delegate"}
                      accessibilityRole="radio"
                      accessibilityState={{ selected }}
                      onPress={() => patch({ temporaryDelegateToId: target.id || undefined })}
                      style={{
                        minHeight: 38,
                        justifyContent: "center",
                        paddingHorizontal: 10,
                        borderRadius: 8,
                        borderWidth: 1,
                        borderColor: selected ? C.orange : C.line,
                        backgroundColor: selected ? C.pale : "white",
                      }}
                    >
                      <Text style={{ color: selected ? C.orange : C.ink, fontSize: 10, fontWeight: "800" }}>
                        {target.name}
                      </Text>
                    </FeedbackPressable>
                  );
                })}
              </View>
              {draftDelegateTarget ? (
                <Text style={{ color: C.green, fontSize: 10, fontWeight: "700" }}>
                  已設定由【{draftDelegateTarget.name}】代印，將直接使用該設備的連線設定，無需重複選擇藍牙或 USB
                </Text>
              ) : null}
            </View>
          ) : null}
          {!draftDelegateTarget ? (
            <>
              {option(
                "連線方式",
                draft.connection,
                ["network", "bluetooth-spp", "usb"] as const,
                {
                  network: "網口 TCP/IP",
                  "bluetooth-spp": "藍牙已配對設備",
                  usb: "USB Host",
                },
                (connection: PrinterConnection) => {
                  patch({ connection });
                  setDevices([]);
                },
              )}
              {draft.connection === "network" ? (
                <View
                  style={{
                    width: "100%",
                    flexDirection: "row",
                    flexWrap: "wrap",
                    gap: 8,
                  }}
                >
                  {field("印表機區網 IP", draft.host ?? "", (host) =>
                    patch({ host }),
                  )}
                  {field(
                    "Port（預設 9100）",
                    String(draft.port ?? 9100),
                    (v) => patch({ port: Number(v) || 9100 }),
                    true,
                  )}
                </View>
              ) : (
                transportPicker
              )}
              <PrinterHealthIndicator
                connection={draft.connection}
                result={health[draft.id]}
              />
              <Text style={{ color: C.muted, fontSize: 9 }}>
                一鍵檢查會包含目前啟用的設備與這筆編輯中的設定；檢查不會送出列印資料。
              </Text>
            </>
          ) : null}
          <View
            style={{
              borderWidth: 1,
              borderColor: C.line,
              borderRadius: 10,
              padding: 10,
              gap: 9,
              backgroundColor: "#FFFDFC",
            }}
          >
            <FeedbackPressable
              accessibilityRole="button"
              accessibilityState={{ expanded: layoutExpanded }}
              onPress={() => setLayoutExpanded((value) => !value)}
              style={{
                minHeight: 40,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <View>
                <Text style={{ color: C.ink, fontSize: 12, fontWeight: "900" }}>
                  打印版模設定
                </Text>
                <Text style={{ color: C.muted, fontSize: 9 }}>
                  版型預覽、字級、邊距與座標調整
                </Text>
              </View>
              <Text
                style={{ color: C.orange, fontWeight: "900", fontSize: 14 }}
              >
                {layoutExpanded ? "收合 −" : "展開 +"}
              </Text>
            </FeedbackPressable>
            {layoutExpanded && (
              <View style={{ gap: 10 }}>
                {isEInvoiceDraft ? (
                  <View style={{ padding: 12, borderRadius: 9, borderWidth: 1, borderColor: C.line, backgroundColor: "white" }}>
                    <Text style={{ color: C.ink, fontSize: 11, fontWeight: "900" }}>電子發票證明聯送印規則</Text>
                    <Text style={{ color: C.muted, fontSize: 9, marginTop: 5 }}>「測試列印」會印出醒目標示的版面樣張，只供裝機測試，不是正式發票。正式證明聯僅在服務商確認開立後列印，並使用實際發票號碼、隨機碼及依財政部規格組成的條碼與左右雙 QR。</Text>
                  </View>
                ) : (
                  <PrinterLayoutPreview profile={draft} merchantProfile={merchantProfile} />
                )}
                {draft.mode === "escpos" && !isEInvoiceDraft ? (
                  <View style={{ gap: 6, padding: 9, borderWidth: 1, borderColor: C.line, borderRadius: 9, backgroundColor: "#FFFDFC" }}>
                    <Text style={{ color: C.ink, fontSize: 11, fontWeight: "900" }}>
                      {getPrinterRole(draft) === "receipt" ? "收據單逐行列印開關" : "廚房／吧台單逐行列印開關"}
                    </Text>
                    <Text style={{ color: C.muted, fontSize: 9 }}>
                      關閉後預覽與實際送出的 ESC/POS bytes 都會略過該列。
                    </Text>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                      {getPrinterRole(draft) === "receipt" ? (
                        <>
                          {lineSwitch("receipt", "storeName", "店名")}
                          {lineSwitch("receipt", "orderContext", "內用／外帶／牌號")}
                          {lineSwitch("receipt", "source", "訂單來源")}
                          {lineSwitch("receipt", "time", "時間")}
                          {lineSwitch("receipt", "phone", "電話單電話")}
                          {lineSwitch("receipt", "divider", "虛線分隔")}
                          {lineSwitch("receipt", "header", "商品／數量／小計表頭")}
                          {lineSwitch("receipt", "items", "品項與數量／小計")}
                          {lineSwitch("receipt", "choices", "客製／加料行")}
                          {lineSwitch("receipt", "amountSummary", "應收／總數")}
                          {lineSwitch("receipt", "paymentSummary", "實收／找零")}
                          {lineSwitch("receipt", "note", "整單備註")}
                        </>
                      ) : (
                        <>
                          {lineSwitch("kitchen", "printerName", "出單機名稱")}
                          {lineSwitch("kitchen", "source", "訂單來源")}
                          {lineSwitch("kitchen", "orderContext", "內用／桌號／牌號")}
                          {lineSwitch("kitchen", "time", "時間")}
                          {lineSwitch("kitchen", "phone", "電話單電話")}
                          {lineSwitch("kitchen", "divider", "虛線分隔")}
                          {lineSwitch("kitchen", "items", "品項與數量")}
                          {lineSwitch("kitchen", "choices", "客製／加料行")}
                          {lineSwitch("kitchen", "note", "整單備註")}
                        </>
                      )}
                    </View>
                  </View>
                ) : null}
                {draft.mode === "escpos" && !isEInvoiceDraft ? (
                  <View style={{ gap: 6, padding: 9, borderWidth: 1, borderColor: C.line, borderRadius: 9, backgroundColor: "#FFFDFC" }}>
                    <Text style={{ color: C.ink, fontSize: 11, fontWeight: "900" }}>
                      {getPrinterRole(draft) === "receipt" ? "收據每列字級" : "廚房／吧台每列字級"}
                    </Text>
                    <Text style={{ color: C.muted, fontSize: 9 }}>
                      小／中／大與粗體／細體皆可逐列選擇；字重由 ESC/POS ESC E 指令列印，預覽直接解析相同 bytes。
                    </Text>
                    <View style={{ gap: 5 }}>
                      {getPrinterRole(draft) === "receipt" ? (
                        <>
                          {lineFontSize("receipt", "storeName", "店名標題")}
                          {lineFontSize("receipt", "orderContext", "用餐資訊")}
                          {lineFontSize("receipt", "source", "訂單來源")}
                          {lineFontSize("receipt", "time", "時間")}
                          {lineFontSize("receipt", "phone", "電話")}
                          {lineFontSize("receipt", "divider", "分隔線")}
                          {lineFontSize("receipt", "header", "表頭")}
                          {lineFontSize("receipt", "items", "品項／數量／小計")}
                          {lineFontSize("receipt", "choices", "客製行（獨立字級）")}
                          {lineFontSize("receipt", "amountSummary", "應收／總數")}
                          {lineFontSize("receipt", "paymentSummary", "實收／找零")}
                          {lineFontSize("receipt", "note", "備註")}
                        </>
                      ) : (
                        <>
                          {lineFontSize("kitchen", "printerName", "出單機標題")}
                          {lineFontSize("kitchen", "source", "訂單來源")}
                          {lineFontSize("kitchen", "orderContext", "用餐資訊")}
                          {lineFontSize("kitchen", "time", "時間")}
                          {lineFontSize("kitchen", "phone", "電話")}
                          {lineFontSize("kitchen", "divider", "分隔線")}
                          {lineFontSize("kitchen", "items", "品項與數量")}
                          {lineFontSize("kitchen", "choices", "客製行（獨立字級）")}
                          {lineFontSize("kitchen", "note", "備註")}
                        </>
                      )}
                    </View>
                    {draft.mode === "escpos" ? (
                      <View style={{ gap: 8, padding: 9, borderWidth: 1, borderColor: C.line, borderRadius: 9, backgroundColor: "#FFFDFC" }}>
                        <Text style={{ color: C.ink, fontSize: 11, fontWeight: "900" }}>表頭「商品名稱／數量／小計」左右位置</Text>
                        <Text style={{ color: C.muted, fontSize: 9 }}>從紙張左側第 0 格起算；品名、數量、小計同列並與表頭座標一致，長品名會省略以保留欄位；客製化固定由品名座標 +2 格起印。小字／中字／大字分別記憶，收據與廚房單共用。</Text>
                        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                          {([
                            ["standard", "小字"],
                            ["doubleHeight", "中字"],
                            ["doubleWidthHeight", "大字"],
                          ] as const).map(([size, label]) => (
                            <FeedbackPressable key={size} accessibilityRole="radio" accessibilityState={{ selected: columnPreset === size }} onPress={() => setColumnPreset(size)} style={{ minWidth: 52, minHeight: 36, alignItems: "center", justifyContent: "center", paddingHorizontal: 10, borderRadius: 7, borderWidth: 1, borderColor: columnPreset === size ? C.orange : C.line, backgroundColor: columnPreset === size ? C.pale : "white" }}>
                              <Text style={{ color: columnPreset === size ? C.orange : C.ink, fontSize: 9, fontWeight: "800" }}>{label}</Text>
                            </FeedbackPressable>
                          ))}
                        </View>
                        {([
                          ["itemName", "表頭「商品名稱」左右位置"],
                          ["quantity", "表頭「數量」左右位置"],
                          ["subtotal", "表頭「小計」左右位置"],
                        ] as const).map(([key, label]) => {
                          const offsets = draft.receiptColumnOffsets ?? createDefaultReceiptColumnOffsets(draft.paperWidth ?? 80);
                          const value = offsets[columnPreset][key];
                          const bounds = getReceiptColumnPositionBounds(columnPreset, key, draft.paperWidth === 58 ? 58 : 80);
                          return (
                            <View key={key} style={{ minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6, paddingHorizontal: 7, borderWidth: 1, borderColor: C.line, borderRadius: 8, backgroundColor: "white" }}>
                              <Text style={{ flex: 1, color: C.ink, fontSize: 9, fontWeight: "700" }}>{label}</Text>
                              <FeedbackPressable accessibilityRole="button" accessibilityLabel={`${label}往左一格`} disabled={value <= bounds.min} onPress={() => updateReceiptColumnOffset(key, value - 1)} style={{ width: 34, height: 34, alignItems: "center", justifyContent: "center", borderRadius: 7, borderWidth: 1, borderColor: C.line, opacity: value <= bounds.min ? 0.45 : 1 }}><Text style={{ color: C.ink, fontSize: 16, fontWeight: "900" }}>−</Text></FeedbackPressable>
                              <Text style={{ minWidth: 70, textAlign: "center", color: C.orange, fontSize: 9, fontWeight: "900" }}>{key === "subtotal" ? `右緣第 ${value} 格` : `第 ${value} 格`}</Text>
                              <FeedbackPressable accessibilityRole="button" accessibilityLabel={`${label}往右一格`} disabled={value >= bounds.max} onPress={() => updateReceiptColumnOffset(key, value + 1)} style={{ width: 34, height: 34, alignItems: "center", justifyContent: "center", borderRadius: 7, borderWidth: 1, borderColor: C.line, opacity: value >= bounds.max ? 0.45 : 1 }}><Text style={{ color: C.ink, fontSize: 16, fontWeight: "900" }}>＋</Text></FeedbackPressable>
                            </View>
                          );
                        })}
                        <FeedbackPressable accessibilityRole="button" onPress={resetReceiptColumnOffsets} style={{ minHeight: 38, alignItems: "center", justifyContent: "center", borderRadius: 8, backgroundColor: "#F4F2EF" }}><Text style={{ color: C.ink, fontSize: 10, fontWeight: "800" }}>恢復預設（僅重設目前字級）</Text></FeedbackPressable>
                      </View>
                    ) : null}
                    <View style={{ gap: 7, padding: 9, borderWidth: 1, borderColor: C.line, borderRadius: 9, backgroundColor: "#FFFDFC" }}>
                      <Text style={{ color: C.ink, fontSize: 11, fontWeight: "900" }}>ESC/POS 行高／行距調整</Text>
                      <Text style={{ color: C.muted, fontSize: 9 }}>
                        每行直接送出 ESC 3 n；可設定 24–60 dots，預設 34 dots，不會因字級再次乘倍。
                      </Text>
                      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end", gap: 7 }}>
                        <View style={{ flexGrow: 1, flexBasis: 150 }}>
                          {numericField("行距（dots，24–60）", "lineSpacingDots", draft.lineSpacingDots ?? 34, (value) => patch({ lineSpacingDots: value }))}
                        </View>
                        {btn("− 2 點", () => {
                          const value = Math.max(24, Math.min(60, (draft.lineSpacingDots ?? 34) - 2));
                          patch({ lineSpacingDots: value });
                          setNumericText((current) => ({ ...current, [`${draft.id}:lineSpacingDots`]: String(value) }));
                        })}
                        {btn("＋ 2 點", () => {
                          const value = Math.max(24, Math.min(60, (draft.lineSpacingDots ?? 34) + 2));
                          patch({ lineSpacingDots: value });
                          setNumericText((current) => ({ ...current, [`${draft.id}:lineSpacingDots`]: String(value) }));
                        })}
                      </View>
                      <Text style={{ color: C.orange, fontSize: 9, fontWeight: "800" }}>
                        {`目前：${draft.lineSpacingDots ?? 34} dots；預覽與實際出單使用相同 ESC 3 n 數值`}
                      </Text>
                    </View>
                  </View>
                ) : null}
                {draft.mode === "tspl" ? (
                  <>
                    <View
                      style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}
                    >
                      {numericField(
                        "貼紙寬度 mm",
                        "labelWidthMm",
                        draft.labelWidthMm ?? 35,
                        (value) => patch({ labelWidthMm: value }),
                      )}
                      {numericField(
                        "貼紙高度 mm",
                        "labelHeightMm",
                        draft.labelHeightMm ?? 25,
                        (value) => patch({ labelHeightMm: value }),
                      )}
                      {numericField(
                        "間距 mm",
                        "labelGapMm",
                        draft.labelGapMm ?? 2,
                        (value) => patch({ labelGapMm: value }),
                      )}
                      {numericField(
                        "水平 X 偏移（-2～+5 mm）",
                        "labelXOffsetMm",
                        draft.labelXOffsetMm ?? 0,
                        (value) => patch({ labelXOffsetMm: value }),
                        true,
                      )}
                      {numericField(
                        "垂直 Y 偏移（-2～+5 mm）",
                        "labelYOffsetMm",
                        draft.labelYOffsetMm ?? 0,
                        (value) => patch({ labelYOffsetMm: value }),
                        true,
                      )}
                    </View>
                    {option(
                      "店名字級",
                      draft.labelStoreNameScale ?? "1x",
                      ["1x", "1x2", "2x2"] as const,
                      { "1x": "1x", "1x2": "1x2", "2x2": "2x2" },
                      (value) => patch({ labelStoreNameScale: value }),
                    )}
                    {option(
                      "牌號字級",
                      draft.labelPickupScale ?? "1x2",
                      ["1x", "1x2", "2x2"] as const,
                      { "1x": "1x", "1x2": "1x2", "2x2": "2x2" },
                      (value) => patch({ labelPickupScale: value }),
                    )}
                    {option(
                      "品項字級",
                      draft.labelProductScale ?? "1x2",
                      ["1x", "1x2", "2x2"] as const,
                      { "1x": "1x", "1x2": "1x2", "2x2": "2x2" },
                      (value) => patch({ labelProductScale: value }),
                    )}
                    {option(
                      "客製內容字級",
                      draft.labelChoicesScale ?? "1x",
                      ["1x", "1x2", "2x2"] as const,
                      { "1x": "1x", "1x2": "1x2", "2x2": "2x2" },
                      (value) => patch({ labelChoicesScale: value }),
                    )}
                    {option(
                      "底部資訊字級",
                      draft.labelFooterScale ?? "1x",
                      ["1x", "1x2", "2x2"] as const,
                      { "1x": "1x", "1x2": "1x2", "2x2": "2x2" },
                      (value) => patch({ labelFooterScale: value }),
                    )}
                  </>
                ) : null}
              </View>
            )}
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {btn("取消", () => {
              setDraft(null);
              setDevices([]);
              setNumericText({});
            })}
            {btn(busy ? "處理中…" : "確認並保存", () => void saveDraft(), true)}
          </View>
        </View>
      )}
      {!!notice && (
        <Text
          accessibilityLiveRegion="polite"
          style={{
            color: C.ink,
            backgroundColor: C.pale,
            padding: 10,
            borderRadius: 8,
            fontSize: 10,
          }}
        >
          {notice}
        </Text>
      )}
      {Platform.OS !== "android" && (
        <Text style={{ color: C.muted, fontSize: 10 }}>
          原生列印設備掃描與傳輸僅支援 Android；其他平台可管理設定。
        </Text>
      )}
      <Modal visible={deliveryRoutingOpen} animationType="fade" transparent onRequestClose={() => setDeliveryRoutingOpen(false)}>
        <View style={{ flex: 1, backgroundColor: "rgba(33,29,25,.55)", justifyContent: "center", alignItems: "center", padding: 14 }}>
          <View style={{ width: "100%", maxWidth: 720, maxHeight: "94%", borderRadius: 16, backgroundColor: "#FFFDF9", overflow: "hidden", borderWidth: 1, borderColor: C.line }}>
            <View style={{ minHeight: 54, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderBottomWidth: 1, borderColor: C.line }}>
              <Text style={{ color: C.ink, fontSize: 17, fontWeight: "900" }}>外送智慧字尾分單與標籤設定</Text>
              <FeedbackPressable accessibilityRole="button" accessibilityLabel="關閉外送智慧設定" onPress={() => setDeliveryRoutingOpen(false)} style={{ width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: "#F3F0EC" }}><Text style={{ color: C.ink, fontSize: 20 }}>×</Text></FeedbackPressable>
            </View>
            <ScrollView style={{ paddingHorizontal: 14 }} contentContainerStyle={{ paddingVertical: 12, gap: 10 }}>
              <View style={{ minHeight: 50, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, padding: 10, borderRadius: 9, backgroundColor: "#FFF3E9" }}>
                <Text style={{ flex: 1, color: C.ink, fontSize: 12, fontWeight: "900" }}>標籤機與廚房單自動拆解套餐組合</Text>
                <Switch accessibilityRole="switch" accessibilityLabel="套餐自動拆解" value={deliveryRouting.autoSplitBundles} onValueChange={(autoSplitBundles) => setDeliveryRouting((current) => ({ ...current, autoSplitBundles }))} trackColor={{ false: C.line, true: "#F7B69E" }} thumbColor={deliveryRouting.autoSplitBundles ? C.orange : "#F4F3F1"} />
              </View>
              <Text style={{ color: C.muted, fontSize: 10, lineHeight: 15 }}>本機菜單精準同名商品優先使用原有分類／綁定；未建商品才依字尾分類。套餐口味文字不會當成品項拆單。</Text>
              {deliveryRouting.rules.map((rule) => (
                <View key={rule.id} style={{ padding: 10, gap: 7, borderWidth: 1, borderColor: C.line, borderRadius: 10, backgroundColor: "#FFFEFC" }}>
                  <View style={{ minHeight: 36, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <Text style={{ flex: 1, color: C.ink, fontSize: 13, fontWeight: "900" }}>{rule.name}</Text>
                    <Text style={{ color: C.muted, fontSize: 10 }}>啟用</Text>
                    <Switch accessibilityRole="switch" accessibilityLabel={`啟用分類 ${rule.name}`} value={rule.enabled} onValueChange={(enabled) => updateDeliveryRule(rule.id, { enabled })} trackColor={{ false: C.line, true: "#F7B69E" }} thumbColor={rule.enabled ? C.orange : "#F4F3F1"} />
                  </View>
                  <FeedbackPressable accessibilityRole="button" onPress={() => setDeliveryKeywordsExpanded((expanded) => !expanded)} style={{ minHeight: 34, justifyContent: "center", paddingHorizontal: 8, borderRadius: 7, backgroundColor: "#F8F6F2" }}>
                    <Text style={{ color: C.orangeDark, fontSize: 10, fontWeight: "800" }}>{deliveryKeywordsExpanded ? "收合關鍵字" : "展開微調關鍵字"}</Text>
                  </FeedbackPressable>
                  {deliveryKeywordsExpanded ? <>
                    <Text style={{ color: C.muted, fontSize: 10 }}>正向字尾（以頓號、逗號或換行分隔；最長字尾優先）</Text>
                    <TextInput value={rule.suffixes.join("、")} onChangeText={(text) => updateDeliveryRule(rule.id, { suffixes: text.split(/[,，、\n\r]+/).map((term) => term.trim()).filter(Boolean) })} multiline placeholder="例如：牛肉湯、湯、鍋" style={{ minHeight: 48, padding: 8, borderWidth: 1, borderColor: C.line, borderRadius: 7, color: C.ink, backgroundColor: "white", fontSize: 12, textAlignVertical: "top" }} />
                    <Text style={{ color: C.muted, fontSize: 10 }}>負向排除字尾（例如：-湯、-鍋）</Text>
                    <TextInput value={rule.excludeSuffixes.map((term) => `-${term.replace(/^-/, "")}`).join("、")} onChangeText={(text) => updateDeliveryRule(rule.id, { excludeSuffixes: text.split(/[,，、\n\r]+/).map((term) => term.trim().replace(/^-/, "")).filter(Boolean) })} multiline placeholder="例如：-湯、-鍋" style={{ minHeight: 42, padding: 8, borderWidth: 1, borderColor: C.line, borderRadius: 7, color: C.ink, backgroundColor: "white", fontSize: 12, textAlignVertical: "top" }} />
                  </> : null}
                  <Text style={{ color: C.ink, fontSize: 10, fontWeight: "800" }}>廚房出單機</Text>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                    {profiles.filter((profile) => profile.enabled !== false && getPrinterRole(profile) === "kitchen").map((printer) => {
                      const selected = rule.kitchenPrinterIds.includes(printer.id);
                      return <FeedbackPressable key={printer.id} accessibilityRole="checkbox" accessibilityState={{ checked: selected }} onPress={() => togglePrinterBinding(rule, "kitchenPrinterIds", printer.id)} style={{ minHeight: 34, justifyContent: "center", paddingHorizontal: 8, borderRadius: 7, borderWidth: 1, borderColor: selected ? C.orange : C.line, backgroundColor: selected ? C.pale : "white" }}><Text style={{ color: selected ? C.orangeDark : C.ink, fontSize: 10, fontWeight: "800" }}>{selected ? "✓ " : ""}{printer.name}</Text></FeedbackPressable>;
                    })}
                    {!profiles.some((profile) => profile.enabled !== false && getPrinterRole(profile) === "kitchen") ? <Text style={{ color: C.muted, fontSize: 10 }}>尚無啟用的廚房出單機。</Text> : null}
                  </View>
                  <View style={{ minHeight: 38, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <Text style={{ flex: 1, color: C.ink, fontSize: 10, fontWeight: "800" }}>出標籤貼紙</Text>
                    <Switch accessibilityRole="switch" accessibilityLabel={`${rule.name}出標籤貼紙`} value={rule.printLabel} onValueChange={(printLabel) => updateDeliveryRule(rule.id, { printLabel })} trackColor={{ false: C.line, true: "#F7B69E" }} thumbColor={rule.printLabel ? C.orange : "#F4F3F1"} />
                  </View>
                  {rule.printLabel ? <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                    {profiles.filter((profile) => profile.enabled !== false && getPrinterRole(profile) === "label").map((printer) => {
                      const selected = rule.labelPrinterIds.includes(printer.id);
                      return <FeedbackPressable key={printer.id} accessibilityRole="checkbox" accessibilityState={{ checked: selected }} onPress={() => togglePrinterBinding(rule, "labelPrinterIds", printer.id)} style={{ minHeight: 34, justifyContent: "center", paddingHorizontal: 8, borderRadius: 7, borderWidth: 1, borderColor: selected ? C.orange : C.line, backgroundColor: selected ? C.pale : "white" }}><Text style={{ color: selected ? C.orangeDark : C.ink, fontSize: 10, fontWeight: "800" }}>{selected ? "✓ " : ""}{printer.name}</Text></FeedbackPressable>;
                    })}
                    {!profiles.some((profile) => profile.enabled !== false && getPrinterRole(profile) === "label") ? <Text style={{ color: C.muted, fontSize: 10 }}>尚無啟用的標籤機。</Text> : null}
                  </View> : null}
                </View>
              ))}
            </ScrollView>
            <View style={{ padding: 12, borderTopWidth: 1, borderColor: C.line, flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
              <FeedbackPressable accessibilityRole="button" onPress={() => setDeliveryRoutingOpen(false)} style={{ minHeight: 42, minWidth: 92, alignItems: "center", justifyContent: "center", borderRadius: 8, backgroundColor: "#F2EFEB" }}><Text style={{ color: C.ink, fontSize: 12, fontWeight: "800" }}>取消</Text></FeedbackPressable>
              <FeedbackPressable accessibilityRole="button" disabled={busy} onPress={() => void saveDeliveryRouting()} style={{ minHeight: 42, minWidth: 118, alignItems: "center", justifyContent: "center", borderRadius: 8, backgroundColor: C.orange, opacity: busy ? 0.55 : 1 }}><Text style={{ color: "white", fontSize: 12, fontWeight: "900" }}>{busy ? "保存中…" : "保存設定"}</Text></FeedbackPressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
