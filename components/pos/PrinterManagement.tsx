import { useState } from "react";
import {
  Alert,
  Platform,
  Pressable,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import type { TextInputProps } from "react-native";
import type {
  Category,
  EscPosFontSize,
  EscPosFontWeight,
  MerchantProfile,
  PendingPrinterJob,
  PrinterBatchJob,
  PrinterConnection,
  PrinterOrderSource,
  PrinterProfile,
  TsplFontScale,
} from "@/lib/pos/types";
import {
  getPrinterRole,
  getPrinterRoleSettings,
  type PrinterRole,
} from "@/lib/pos/printer-role";
import {
  getPrinterHealthPresentation,
  type PrinterHealthResult,
  type PrinterHealthTone,
} from "@/lib/pos/printer-health-status";
import {
  checkTcpPrinter,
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
import { formatPrinterJob, formatPrinterJobBytes } from "@/lib/pos/printer-formatter";
import { bytesToBase64 } from "@/lib/pos/big5-codec";
import { createPrinterSandboxJob, PrinterLayoutPreview } from "./PrinterLayoutPreview";

type Props = {
  profiles: PrinterProfile[];
  categories: Category[];
  merchantProfile?: MerchantProfile;
  pendingJobs: PendingPrinterJob[];
  onSave: (profiles: PrinterProfile[]) => Promise<void>;
  onRetry: (id: string) => Promise<void>;
};
const C = {
  ink: "#292724",
  muted: "#8A8580",
  line: "#E2DED7",
  orange: "#F15A24",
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
const WEIGHT_LABELS: Record<EscPosFontWeight, string> = {
  bold: "粗體",
  regular: "細體",
};
const PRINTER_ROLE_LABELS: Record<PrinterRole, string> = {
  receipt: "收據機",
  kitchen: "廚房機",
  label: "標籤機",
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
      style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}
    >
      <View
        style={{
          width: 10,
          height: 10,
          borderRadius: 5,
          backgroundColor: color,
        }}
      />
      <Text style={{ color, fontWeight: "900", fontSize: 10 }}>
        {status.label}
      </Text>
      {status.detail ? (
        <Text style={{ color: C.muted, fontSize: 10 }}>{status.detail}</Text>
      ) : null}
    </View>
  );
}
const initial = (): PrinterProfile => ({
  id: uid(),
  name: "",
  enabled: true,
  printFullOrder: false,
  categoryIds: [],
  mode: "escpos",
  connection: "usb",
  paperWidth: 80,
  receiptTitleSize: "doubleWidthHeight",
  receiptItemSize: "standard",
  receiptTitleWeight: "bold",
  receiptItemWeight: "bold",
  receiptLeftMarginSpaces: 0,
  receiptTopFeedLines: 0,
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

export function PrinterManagement({
  profiles,
  categories,
  merchantProfile,
  pendingJobs,
  onSave,
  onRetry,
}: Props) {
  const [draft, setDraft] = useState<PrinterProfile | null>(null);
  const [layoutExpanded, setLayoutExpanded] = useState(true);
  const [busy, setBusy] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [health, setHealth] = useState<Record<string, PrinterHealthResult>>({});
  const [healthRunning, setHealthRunning] = useState(false);
  const [delegatePickerId, setDelegatePickerId] = useState<string | null>(null);
  const [sandboxSource, setSandboxSource] = useState<PrinterOrderSource>("現場點餐");
  const [sandboxTitleScale, setSandboxTitleScale] = useState<TsplFontScale>("2x2");
  const [sandboxItemScale, setSandboxItemScale] = useState<TsplFontScale>("1x");
  const [devices, setDevices] = useState<PrinterDevice[]>([]);
  const [numericText, setNumericText] = useState<Record<string, string>>({});
  const patch = (p: Partial<PrinterProfile>) =>
    setDraft((d) => (d ? { ...d, ...p } : d));
  const fail = (e: unknown) =>
    setNotice(e instanceof Error ? e.message : String(e));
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
      if (draft.connection === "usb") await requestUsbPermission(device.id);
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
    const targets = profiles.filter(
      (profile) =>
        profile.enabled !== false && profile.connection === "network",
    );
    if (!targets.length) {
      setNotice(
        "目前沒有已啟用的網路出單機可做 TCP 檢測；USB／藍牙不適用 TCP。 ",
      );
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
    const results = await Promise.all(
      targets.map(async (profile) => {
        try {
          if (!profile.host?.trim())
            return [
              profile.id,
              { success: false, elapsedMs: 0, error: "未設定 IP" },
            ] as const;
          const result = await checkTcpPrinter(
            profile.host.trim(),
            profile.port ?? 9100,
          );
          return [profile.id, result] as const;
        } catch (error) {
          return [
            profile.id,
            {
              success: false,
              elapsedMs: 0,
              error: error instanceof Error ? error.message : String(error),
            },
          ] as const;
        }
      }),
    );
    setHealth(Object.fromEntries(results));
    setHealthRunning(false);
    const passed = results.filter(([, result]) => result.success).length;
    setNotice(
      `TCP 檢查完成：${passed}/${targets.length} 台連線埠可連。此結果只代表 TCP 握手成功，不代表有紙或實際出紙；USB／藍牙未以 TCP 檢查。`,
    );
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
      if (Platform.OS !== "android")
        throw new Error(
          "原生測試列印僅支援 Android 自訂 build；Expo Go／Web 無法連接設備。",
        );
      if (profile.connection === "network") {
        if (!profile.host?.trim()) throw new Error("尚未設定印表機 IP 位址。");
      } else if (profile.connection === "bluetooth-spp") {
        if (!profile.bluetoothAddress)
          throw new Error("尚未選擇已配對的藍牙設備，請先編輯設定並列出設備。");
      } else {
        if (!profile.usbDeviceId)
          throw new Error(
            "尚未選擇 USB 設備並授予權限，請先編輯設定並掃描設備。",
          );
      }
      setBusy(true);
      const result = (
        await printPrinterBatch([createTestJob(profile, merchantProfile)])
      )[0];
      if (!result?.success)
        throw new Error(
          result?.error ?? "測試列印傳輸失敗，沒有收到原生模組結果。",
        );
      Alert.alert(
        "測試列印資料已送出",
        `已傳送 ${result.bytesWritten ?? 0} bytes。\n\n資料寫入傳輸通道不代表印表機已實際出紙，請檢查紙張與版面。`,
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
  const saveDraft = async () => {
    if (!draft || !draft.name.trim()) {
      setNotice("請輸入出單機名稱。");
      return;
    }
    if (draft.connection === "network" && !draft.host?.trim()) {
      setNotice("請輸入印表機區網 IP 位址。");
      return;
    }
    if (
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
        name: draft.name.trim(),
        enabled: draft.enabled !== false,
        printFullOrder: draft.printFullOrder === true,
        categoryIds: draft.printFullOrder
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
    const linkedPendingCount = pendingJobs.filter((job) => job.request.profile.id === item.id).length;
    const run = async () => {
      setBusy(true);
      try {
        await onSave(profiles.filter((x) => x.id !== item.id));
        setNotice(`已刪除「${item.name}」，並清除 ${linkedPendingCount} 筆該設備待補印任務。`);
      } catch (e) {
        fail(e);
      } finally {
        setBusy(false);
      }
    };
    if (Platform.OS === "web") {
      if (window.confirm(`確定刪除「${item.name}」？\n同時清除該設備 ${linkedPendingCount} 筆待補印任務；其他設備記錄保留。`)) void run();
    } else
      Alert.alert("刪除出單機", `確定刪除「${item.name}」？\n同時清除該設備 ${linkedPendingCount} 筆待補印任務；其他設備記錄保留。`, [
        { text: "取消", style: "cancel" },
        { text: "刪除", style: "destructive", onPress: () => void run() },
      ]);
  };
  const retryJob = async (id: string) => {
    setRetryingId(id);
    setNotice("");
    try {
      await onRetry(id);
    } catch (error) {
      fail(error);
    } finally {
      setRetryingId(null);
    }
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
    <Pressable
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
    </Pressable>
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
      <TextInput
        value={value}
        onChangeText={onChangeText}
        keyboardType={
          signed
            ? ("numbers-and-punctuation" as TextInputProps["keyboardType"])
            : numeric
              ? "numeric"
              : "default"
        }
        style={{
          minHeight: 40,
          borderWidth: 1,
          borderColor: C.line,
          borderRadius: 8,
          backgroundColor: "white",
          paddingHorizontal: 9,
          color: C.ink,
        }}
      />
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
          <Pressable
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
          </Pressable>
        ))}
      </View>
    </View>
  );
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
          <Pressable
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
          </Pressable>
        ))}
      </View>
    ) : null;
  const toggleCategory = (id: string) =>
    patch({
      categoryIds: (draft?.categoryIds ?? []).includes(id)
        ? (draft?.categoryIds ?? []).filter((item) => item !== id)
        : [...(draft?.categoryIds ?? []), id],
    });
  const sandboxBase: PrinterProfile = {
    ...(profiles.find((profile) => profile.mode === "escpos") ?? initial()),
    id: "sandbox-preview",
    name: "沙盒預覽",
    mode: "escpos",
    paperWidth: 80,
    connection: "network",
    receiptTitleSize: SCALE_TO_ESC_POS[sandboxTitleScale],
    receiptItemSize: SCALE_TO_ESC_POS[sandboxItemScale],
    receiptTitleWeight: "bold",
    receiptItemWeight: "bold",
    receiptLeftMarginSpaces: 0,
    receiptTopFeedLines: 0,
  };
  const sendSandboxRawBytes = (profile: PrinterProfile) => {
    try {
      if (typeof window === "undefined" || !(window as any).AndroidPrintBridge?.printRawBytes) {
        throw new Error("目前預覽環境未提供 window.AndroidPrintBridge.printRawBytes(base64)；此介面供 Android bridge 注入。");
      }
      const job = createPrinterSandboxJob(profile, merchantProfile, sandboxSource);
      const bytes = formatPrinterJobBytes(job, new Date("2026-11-27T12:30:00.000Z"));
      (window as any).AndroidPrintBridge.printRawBytes(bytesToBase64(bytes));
      setNotice(`已透過 AndroidPrintBridge 傳送 ${bytes.length} 個 Big5 原始位元組。`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (typeof window !== "undefined") window.alert(message);
      else setNotice(message);
    }
  };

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
            "一鍵檢測全部出單機狀態",
            () => void runHealthCheck(),
            true,
            busy || healthRunning,
          )}
          {btn("匯出設定檔", () => void exportProfiles(), false, busy)}
          {btn("匯入設定檔", () => void importProfiles(), false, busy)}
          {btn(
            "＋ 新增",
            () => {
              setNotice("");
              setDevices([]);
              setNumericText({});
              setDraft(initial());
            },
            true,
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
            ["receipt", "kitchen", "label"] as const,
            PRINTER_ROLE_LABELS,
            (role: PrinterRole) => patch(getPrinterRoleSettings(role)),
          )}
          {draft.mode === "escpos" &&
            option(
              "紙寬",
              String(draft.paperWidth ?? 80),
              ["58", "80"] as const,
              { "58": "58 mm", "80": "80 mm" },
              (v) => patch({ paperWidth: Number(v) as 58 | 80 }),
            )}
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
          {!draft.printFullOrder && (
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
                      <Pressable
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
                      </Pressable>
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
            <Pressable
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
            </Pressable>
            {layoutExpanded && (
              <View style={{ gap: 10 }}>
                <PrinterLayoutPreview
                  profile={draft}
                  merchantProfile={merchantProfile}
                />
                {draft.mode === "escpos" ? (
                  <>
                    {option(
                      "標題字級",
                      ESC_POS_TO_SCALE[
                        draft.receiptTitleSize ?? "doubleWidthHeight"
                      ],
                      ["1x", "1x2", "2x2"] as const,
                      SCALE_LABELS,
                      (value) =>
                        patch({ receiptTitleSize: SCALE_TO_ESC_POS[value] }),
                    )}
                    {option(
                      "標題字型",
                      draft.receiptTitleWeight ?? "bold",
                      ["bold", "regular"] as const,
                      WEIGHT_LABELS,
                      (value) => patch({ receiptTitleWeight: value }),
                    )}
                    {option(
                      "品項字級",
                      ESC_POS_TO_SCALE[draft.receiptItemSize ?? "standard"],
                      ["1x", "1x2", "2x2"] as const,
                      SCALE_LABELS,
                      (value) =>
                        patch({ receiptItemSize: SCALE_TO_ESC_POS[value] }),
                    )}
                    {option(
                      "品項字型",
                      draft.receiptItemWeight ?? "bold",
                      ["bold", "regular"] as const,
                      WEIGHT_LABELS,
                      (value) => patch({ receiptItemWeight: value }),
                    )}
                    <View
                      style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}
                    >
                      {numericField(
                        "左邊距空白（0–6 格）",
                        "receiptLeftMarginSpaces",
                        draft.receiptLeftMarginSpaces ?? 0,
                        (value) => patch({ receiptLeftMarginSpaces: value }),
                      )}
                      {numericField(
                        "上方進紙（0–5 行）",
                        "receiptTopFeedLines",
                        draft.receiptTopFeedLines ?? 0,
                        (value) => patch({ receiptTopFeedLines: value }),
                      )}
                    </View>
                  </>
                ) : (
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
                )}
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
      <View style={{ gap: 10, padding: 12, borderRadius: 10, borderWidth: 1, borderColor: C.line, backgroundColor: "#FFFEFC" }}>
        <Text style={{ color: C.ink, fontSize: 13, fontWeight: "900" }}>雙聯 ESC/POS 沙盒預覽（實際 Big5 bytes）</Text>
        <Text style={{ color: C.muted, fontSize: 10 }}>左側櫃檯收據、右側廚房／吧台；即時解析 formatter 產生的 Big5 Uint8Array。使用四個長客製項目驗證精簡與折行。</Text>
        {option("訂單來源", sandboxSource, ["桌邊掃碼", "線上點餐", "現場點餐"] as const, { "桌邊掃碼": "桌邊掃碼", "線上點餐": "線上點餐", "現場點餐": "現場點餐" }, setSandboxSource)}
        {option("標題字級", sandboxTitleScale, ["1x", "1x2", "2x2"] as const, SCALE_LABELS, setSandboxTitleScale)}
        {option("品項字級", sandboxItemScale, ["1x", "1x2", "2x2"] as const, SCALE_LABELS, setSandboxItemScale)}
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10, justifyContent: "center" }}>
          {([
            { title: "櫃檯收據單", profile: { ...sandboxBase, printFullOrder: true } },
            { title: "廚房／吧台製作單", profile: { ...sandboxBase, printFullOrder: false } },
          ] as const).map(({ title, profile }) => (
            <View key={title} style={{ flex: 1, minWidth: 270, maxWidth: 410, gap: 7, padding: 9, borderWidth: 1, borderColor: C.line, borderRadius: 9, backgroundColor: "#F8F6F2" }}>
              <Text style={{ color: C.ink, fontWeight: "900", fontSize: 11 }}>{title}</Text>
              <PrinterLayoutPreview profile={profile} merchantProfile={merchantProfile} sourceLabel={sandboxSource} />
              {btn("傳送此聯原始 Big5 bytes", () => sendSandboxRawBytes(profile), false)}
            </View>
          ))}
        </View>
      </View>
      <View
        style={{
          gap: 7,
          padding: 12,
          borderRadius: 10,
          borderWidth: 1,
          borderColor: C.line,
          backgroundColor: "#FFFEFC",
        }}
      >
        <Text style={{ color: C.ink, fontSize: 13, fontWeight: "900" }}>
          未出單補印列表 · {pendingJobs.length} 筆
        </Text>
        {pendingJobs.length === 0 ? (
          <Text style={{ color: C.muted, fontSize: 10 }}>
            目前沒有待補印任務。
          </Text>
        ) : (
          pendingJobs.map((job) => (
            <View
              key={job.id}
              style={{
                gap: 5,
                borderTopWidth: 1,
                borderTopColor: C.line,
                paddingTop: 8,
              }}
            >
              <Text style={{ color: C.ink, fontWeight: "800", fontSize: 11 }}>
                {job.request.profile.name}　·　訂單 {job.request.order.number}
              </Text>
              <Text style={{ color: C.muted, fontSize: 10 }}>
                {job.request.lines
                  .map((line) => `${line.name} ×${line.quantity}`)
                  .join("、")}
              </Text>
              <Text style={{ color: C.orange, fontSize: 10 }}>
                失敗原因：{job.lastError ?? "尚未送出完成；可手動重印。"}
                　·　已嘗試 {job.attempts} 次
              </Text>
              {btn(
                retryingId === job.id ? "正在重印…" : "手動重印此設備",
                () => void retryJob(job.id),
                true,
                retryingId !== null,
              )}
            </View>
          ))
        )}
      </View>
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
    </View>
  );
}
