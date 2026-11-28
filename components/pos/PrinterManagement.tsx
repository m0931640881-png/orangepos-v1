import { useState } from "react";
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  buildEscPosReceipt,
  buildTsplLabels,
} from "@/lib/pos/printer-commands";
import { ProductLabelTemplateEditor } from "@/components/pos/ProductLabelTemplateEditor";
import {
  nativePrinter,
  type BluetoothPrinterDevice,
  type PrinterSendResult,
  type UsbPrinterDevice,
} from "@/lib/pos/native-printer";
import type {
  PrinterConnection,
  PrinterProfile,
  PrinterPurpose,
  PrinterTextEncoding,
} from "@/lib/pos/types";
import { createDefaultProductLabelTemplate } from "@/lib/pos/types";

type Props = {
  profiles: PrinterProfile[];
  onSave: (profiles: PrinterProfile[]) => Promise<void>;
};

const C = {
  orange: "#F15A24",
  orangeDark: "#CE4B1D",
  ink: "#292724",
  muted: "#8A8580",
  line: "#E2DED7",
  pale: "#FFF0E8",
  green: "#3B8D65",
  paper: "#FFFEFC",
  warning: "#FFF8EF",
};
const MODEL_OPTIONS = [
  "Epson TM-m30",
  "Epson TM-T20II",
  "Epson TM-T88V",
  "Star TSP654II Bluetooth",
  "Star TSP143III LAN",
  "Star mPOP",
  "Star mC-Print3",
  "Sunmi",
  "PAX",
  "Posiflex 6900",
  "XPrinter XP-Q800",
  "GP-58130IIC",
  "GP-U80300I",
  "GP-L80250I",
  "芯烨／Xprinter",
  "佳博 GP-2120TU",
  "芯烨 XP-200B",
  "Other/Host",
];
const CUSTOM_MODEL_OPTION = "其他型號（自行輸入）";
const CONNECTIONS: { value: PrinterConnection; label: string }[] = [
  { value: "usb", label: "USB Host" },
  { value: "bluetooth-spp", label: "藍牙 Classic SPP" },
  { value: "network", label: "網路 TCP/IP" },
];
const PURPOSES: { value: PrinterPurpose; label: string }[] = [
  { value: "receipt", label: "小票機" },
  { value: "kitchen", label: "廚房機" },
  { value: "label", label: "標籤機" },
];
const ENCODINGS: PrinterTextEncoding[] = ["Big5", "GB18030", "UTF-8"];
const uid = () =>
  `printer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

function isPrivateIpv4(value: string): boolean {
  const parts = value.trim().split(".");
  if (parts.length !== 4 || parts.some((part) => !/^\d{1,3}$/.test(part)))
    return false;
  const octets = parts.map(Number);
  if (octets.some((part) => part < 0 || part > 255)) return false;
  return (
    octets[0] === 10 ||
    (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
    (octets[0] === 192 && octets[1] === 168)
  );
}

function purposeLabel(purpose: PrinterPurpose): string {
  return PURPOSES.find((item) => item.value === purpose)?.label ?? "小票機";
}

function connectionLabel(connection: PrinterConnection): string {
  return (
    CONNECTIONS.find((item) => item.value === connection)?.label ?? connection
  );
}

function summarizeEndpoint(profile: PrinterProfile): string {
  if (profile.connection === "network")
    return profile.host
      ? `${profile.host}:${profile.port ?? 9100}`
      : "尚未設定 IP／埠";
  if (profile.connection === "bluetooth-spp")
    return (
      profile.bluetoothName || profile.bluetoothAddress || "尚未選擇藍牙裝置"
    );
  return profile.usbDeviceName || "尚未選擇 USB 裝置";
}

export function PrinterManagement({ profiles, onSave }: Props) {
  const [draft, setDraft] = useState<PrinterProfile | null>(null);
  const [busy, setBusy] = useState(false);
  const [modelOptionsExpanded, setModelOptionsExpanded] = useState(false);
  const [usbDevices, setUsbDevices] = useState<UsbPrinterDevice[]>([]);
  const [bluetoothDevices, setBluetoothDevices] = useState<
    BluetoothPrinterDevice[]
  >([]);
  const [notice, setNotice] = useState("");
  const [noticeIsError, setNoticeIsError] = useState(false);

  const updateDraft = (patch: Partial<PrinterProfile>) =>
    setDraft((current) => (current ? { ...current, ...patch } : current));
  const showNotice = (message: string, isError = false) => {
    setNotice(message);
    setNoticeIsError(isError);
  };
  const beginAdd = () => {
    setNotice("");
    setModelOptionsExpanded(false);
    setUsbDevices([]);
    setBluetoothDevices([]);
    setDraft({
      id: uid(),
      name: "",
      model: MODEL_OPTIONS[0],
      purpose: "receipt",
      connection: "usb",
      port: 9100,
      paperWidth: 80,
      encoding: "Big5",
      labelSize: "35x25",
      labelTemplate: createDefaultProductLabelTemplate(),
    });
  };
  const beginEdit = (profile: PrinterProfile) => {
    setNotice("");
    setModelOptionsExpanded(false);
    setUsbDevices([]);
    setBluetoothDevices([]);
    setDraft({
      ...profile,
      port: profile.port ?? 9100,
      paperWidth: profile.paperWidth ?? 80,
      labelSize: profile.labelSize ?? "35x25",
      labelTemplate:
        profile.labelTemplate ?? createDefaultProductLabelTemplate(),
    });
  };

  const saveDraft = async () => {
    if (!draft) return;
    if (!draft.name.trim()) return showNotice("請輸入打印機名稱。", true);
    if (!draft.model.trim())
      return showNotice("請選擇或輸入打印機型號。", true);
    if (
      draft.connection === "network" &&
      draft.host?.trim() &&
      !isPrivateIpv4(draft.host)
    )
      return showNotice(
        "網路打印機請輸入 10.x、172.16–31.x 或 192.168.x 的私有 IPv4 位址。",
        true,
      );
    if (
      draft.connection === "network" &&
      (!Number.isInteger(draft.port ?? 9100) ||
        (draft.port ?? 9100) < 1 ||
        (draft.port ?? 9100) > 65535)
    )
      return showNotice("TCP 埠必須介於 1–65535。", true);
    if (
      draft.codePage !== undefined &&
      (!Number.isInteger(draft.codePage) ||
        draft.codePage < 0 ||
        draft.codePage > 255)
    )
      return showNotice("ESC/POS code page 必須為 0–255 的整數。", true);
    const labelTemplate =
      draft.labelTemplate ?? createDefaultProductLabelTemplate();
    if (
      draft.purpose === "label" &&
      !labelTemplate.showProductName &&
      !labelTemplate.showPrice &&
      !labelTemplate.showBarcode
    )
      return showNotice("商品標籤模板至少要顯示一個欄位。", true);
    setBusy(true);
    try {
      const draftWithoutTemplate = { ...draft };
      delete draftWithoutTemplate.labelTemplate;
      const profileToSave: PrinterProfile = {
        ...draftWithoutTemplate,
        name: draft.name.trim(),
        model: draft.model.trim(),
        ...(draft.purpose === "label" ? { labelTemplate } : {}),
      };
      const next = profiles.some((profile) => profile.id === draft.id)
        ? profiles.map((profile) =>
            profile.id === draft.id ? profileToSave : profile,
          )
        : [...profiles, profileToSave];
      await onSave(next);
      setDraft(null);
      showNotice(
        "打印機設定已保存於本機 SQLite；保存不代表設備已連線或已出紙。",
      );
    } catch (error) {
      showNotice(
        `設定保存失敗：${error instanceof Error ? error.message : "未知錯誤"}`,
        true,
      );
    } finally {
      setBusy(false);
    }
  };

  const deleteProfile = async (profile: PrinterProfile) => {
    setBusy(true);
    try {
      await onSave(profiles.filter((item) => item.id !== profile.id));
      if (draft?.id === profile.id) setDraft(null);
      showNotice(`已從本機移除「${profile.name}」設定。`);
    } catch (error) {
      showNotice(
        `刪除失敗：${error instanceof Error ? error.message : "未知錯誤"}`,
        true,
      );
    } finally {
      setBusy(false);
    }
  };

  const confirmDeleteProfile = (profile: PrinterProfile) => {
    const message = `確定刪除「${profile.name}」的本機設定？此操作不會操作或重置印表機硬體。`;
    if (Platform.OS === "web") {
      if (window.confirm(message)) void deleteProfile(profile);
      return;
    }
    Alert.alert("確認刪除打印機", message, [
      { text: "取消", style: "cancel" },
      {
        text: "刪除",
        style: "destructive",
        onPress: () => {
          void deleteProfile(profile);
        },
      },
    ]);
  };

  const loadUsbDevices = () => {
    try {
      const devices = nativePrinter.listUsbDevices();
      setUsbDevices(devices);
      showNotice(
        devices.length
          ? `USB Host 找到 ${devices.length} 個候選裝置；候選裝置不代表已辨識為打印機。`
          : "未找到 USB Host 裝置。請確認 OTG／Host、供電及 USB 連接。",
        devices.length === 0,
      );
    } catch (error) {
      showNotice(
        error instanceof Error ? error.message : "USB 裝置列舉失敗。",
        true,
      );
    }
  };

  const loadBluetoothPaired = async () => {
    setBusy(true);
    try {
      const devices = await nativePrinter.listBluetoothPairedDevices();
      setBluetoothDevices(devices);
      showNotice(
        devices.length
          ? `已載入 ${devices.length} 個已配對藍牙裝置；請核對名稱與位址。`
          : "沒有已配對的傳統藍牙裝置。請先在 Android 設定完成配對。",
        devices.length === 0,
      );
    } catch (error) {
      showNotice(
        error instanceof Error ? error.message : "讀取已配對藍牙裝置失敗。",
        true,
      );
    } finally {
      setBusy(false);
    }
  };

  const scanBluetooth = async () => {
    setBusy(true);
    setBluetoothDevices([]);
    showNotice(
      "正在搜尋 Bluetooth Classic 裝置；請稍候。\n僅搜尋傳統藍牙，不支援 BLE GATT。",
    );
    try {
      const devices = await nativePrinter.scanBluetooth(12_000);
      setBluetoothDevices(devices);
      showNotice(
        devices.length
          ? `搜尋完成：${devices.length} 個候選裝置。請確認所選設備支援 SPP。`
          : "搜尋完成，附近未發現藍牙裝置。",
        devices.length === 0,
      );
    } catch (error) {
      showNotice(
        error instanceof Error ? error.message : "藍牙搜尋失敗。",
        true,
      );
    } finally {
      setBusy(false);
    }
  };

  const testNetwork = async () => {
    if (!draft) return;
    const host = draft.host?.trim() ?? "";
    if (!isPrivateIpv4(host))
      return showNotice("請輸入本機網段的私有 IPv4 位址。", true);
    const port = draft.port ?? 9100;
    if (!Number.isInteger(port) || port < 1 || port > 65535)
      return showNotice("TCP 埠必須介於 1–65535。", true);
    setBusy(true);
    try {
      const result = await nativePrinter.testNetwork(host, port);
      showNotice(
        result.reachable
          ? `${result.message} 這只代表 TCP 埠可連線，不代表已識別打印機或已出紙。`
          : `${result.message} 請確認同一 Wi-Fi／網段、IP、埠及設備供電。`,
        !result.reachable,
      );
    } catch (error) {
      showNotice(
        error instanceof Error ? error.message : "TCP 連線測試失敗。",
        true,
      );
    } finally {
      setBusy(false);
    }
  };

  const sendBytes = async (
    profile: PrinterProfile,
    bytes: Uint8Array,
  ): Promise<PrinterSendResult> => {
    if (profile.connection === "usb") {
      if (!profile.usbDeviceName) throw new Error("請先列舉並選擇 USB 裝置。");
      return nativePrinter.printUsb(profile.usbDeviceName, bytes);
    }
    if (profile.connection === "bluetooth-spp") {
      if (!profile.bluetoothAddress)
        throw new Error("請先搜尋並選擇已配對的 Bluetooth Classic 裝置。");
      return nativePrinter.printBluetooth(profile.bluetoothAddress, bytes);
    }
    const host = profile.host?.trim() ?? "";
    if (!isPrivateIpv4(host))
      throw new Error("請輸入有效的本機私有 IPv4 位址。");
    return nativePrinter.printNetwork(host, profile.port ?? 9100, bytes);
  };

  const printTest = async (profile: PrinterProfile) => {
    setBusy(true);
    setNotice("");
    try {
      const createdAt = new Date().toLocaleString("zh-TW", { hour12: false });
      const bytes =
        profile.purpose === "label"
          ? await buildTsplLabels(
              [{ name: "橘點 POS 測試商品", price: 100, barcode: "TEST-001" }],
              {
                size: profile.labelSize ?? "35x25",
                encoding: profile.encoding,
                template:
                  profile.labelTemplate ?? createDefaultProductLabelTemplate(),
              },
            )
          : await buildEscPosReceipt(
              {
                title: profile.purpose === "kitchen" ? "廚房單" : "測試收據",
                storeName: "橘點 POS",
                orderNumber: "TEST-001",
                createdAt,
                mode: "外帶",
                tableOrPickup: "測試單",
                lines: [
                  { name: "測試商品 A", quantity: 2, amount: 200 },
                  { name: "測試商品 B", quantity: 1, amount: 80 },
                ],
                total: 280,
                received: 300,
                change: 20,
                note: "原生傳輸測試，請確認實體出紙。",
              },
              {
                paperWidth: profile.paperWidth ?? 80,
                encoding: profile.encoding,
                ...(profile.codePage === undefined
                  ? {}
                  : { codePage: profile.codePage }),
              },
            );
      const result = await sendBytes(profile, bytes);
      showNotice(
        `${result.message}（${result.transport}，${result.bytesWritten} bytes）。資料已送入傳輸層；這不代表印表機已出紙，請實際檢查紙張、中文字型及版面。`,
      );
    } catch (error) {
      showNotice(
        `測試資料未能送出：${error instanceof Error ? error.message : "未知錯誤"}`,
        true,
      );
    } finally {
      setBusy(false);
    }
  };

  const SectionTitle = ({
    title,
    caption,
  }: {
    title: string;
    caption?: string;
  }) => (
    <View style={{ gap: 3 }}>
      <Text style={{ color: C.ink, fontSize: 14, fontWeight: "900" }}>
        {title}
      </Text>
      {caption ? (
        <Text style={{ color: C.muted, fontSize: 10, lineHeight: 15 }}>
          {caption}
        </Text>
      ) : null}
    </View>
  );
  const chip = (
    label: string,
    selected: boolean,
    onPress: () => void,
    disabled = false,
  ) => (
    <Pressable
      key={label}
      disabled={disabled}
      onPress={onPress}
      style={{
        minHeight: 34,
        borderWidth: 1,
        borderColor: selected ? "#F4B297" : C.line,
        backgroundColor: selected ? C.pale : "white",
        borderRadius: 9,
        paddingHorizontal: 10,
        alignItems: "center",
        justifyContent: "center",
        opacity: disabled ? 0.55 : 1,
      }}
    >
      <Text
        style={{
          color: selected ? C.orangeDark : C.ink,
          fontSize: 10,
          fontWeight: "800",
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
  const textField = (
    label: string,
    value: string,
    onChangeText: (value: string) => void,
    placeholder: string,
    keyboardType: "default" | "numeric" = "default",
  ) => (
    <View style={{ flex: 1, gap: 4, minWidth: 90 }}>
      <Text style={{ color: C.ink, fontSize: 10, fontWeight: "800" }}>
        {label}
      </Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        keyboardType={keyboardType}
        autoCapitalize="none"
        style={{
          minHeight: 38,
          borderWidth: 1,
          borderColor: C.line,
          backgroundColor: "white",
          borderRadius: 9,
          paddingHorizontal: 9,
          color: C.ink,
          fontSize: 11,
        }}
      />
    </View>
  );
  const button = (
    label: string,
    onPress: () => void,
    kind: "primary" | "secondary" | "danger" = "secondary",
    disabled = false,
  ) => (
    <Pressable
      disabled={disabled}
      onPress={onPress}
      style={{
        minHeight: 38,
        flexGrow: 1,
        flexBasis: 120,
        borderRadius: 9,
        alignItems: "center",
        justifyContent: "center",
        paddingHorizontal: 10,
        backgroundColor: kind === "primary" ? C.orange : "white",
        borderWidth: kind === "primary" ? 0 : 1,
        borderColor: kind === "danger" ? "#E7B8AA" : C.line,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <Text
        style={{
          color:
            kind === "primary"
              ? "white"
              : kind === "danger"
                ? C.orangeDark
                : C.ink,
          fontSize: 11,
          fontWeight: "900",
          textAlign: "center",
        }}
      >
        {label}
      </Text>
    </Pressable>
  );

  return (
    <View style={{ gap: 12, paddingBottom: 18 }}>
      <View
        style={{
          backgroundColor: C.warning,
          borderRadius: 10,
          padding: 10,
          borderWidth: 1,
          borderColor: "#F1E2CD",
          gap: 3,
        }}
      >
        <Text style={{ color: C.orangeDark, fontSize: 11, fontWeight: "900" }}>
          Android 原生打印 · 設定只存在本機
        </Text>
        <Text style={{ color: C.muted, fontSize: 10, lineHeight: 15 }}>
          支援 USB Host Bulk OUT、Bluetooth Classic SPP、私有 IPv4 raw
          TCP。此原生模組需使用自訂 Android APK；Expo Go、iOS 與 Web
          預覽不能實際傳輸。傳輸回覆不等於印表機確認或實體出紙。
        </Text>
      </View>

      {!draft && (
        <>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <SectionTitle
              title="已設定打印機"
              caption={`${profiles.length} 台 · 收據、廚房與標籤設備設定保存在本機`}
            />
            <View style={{ flex: 1 }} />
            {button("＋ 新增打印機", beginAdd, "primary")}
          </View>
          {profiles.length === 0 ? (
            <View
              style={{
                backgroundColor: C.paper,
                borderWidth: 1,
                borderColor: C.line,
                borderRadius: 12,
                padding: 15,
                gap: 4,
              }}
            >
              <Text style={{ color: C.ink, fontSize: 12, fontWeight: "800" }}>
                尚未新增打印機
              </Text>
              <Text style={{ color: C.muted, fontSize: 10, lineHeight: 15 }}>
                新增設備後，可選擇連線方式、尋找裝置、測試網路埠並送出 ESC/POS
                或 TSPL 測試資料。
              </Text>
            </View>
          ) : (
            profiles.map((profile) => (
              <View
                key={profile.id}
                style={{
                  backgroundColor: C.paper,
                  borderWidth: 1,
                  borderColor: C.line,
                  borderRadius: 12,
                  padding: 12,
                  gap: 8,
                }}
              >
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "flex-start",
                    gap: 8,
                  }}
                >
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text
                      style={{ color: C.ink, fontSize: 13, fontWeight: "900" }}
                    >
                      {profile.name}　
                      <Text style={{ color: C.orangeDark, fontSize: 10 }}>
                        {purposeLabel(profile.purpose)}
                      </Text>
                    </Text>
                    <Text style={{ color: C.muted, fontSize: 10 }}>
                      {profile.model} · {connectionLabel(profile.connection)}
                    </Text>
                    <Text
                      style={{ color: C.muted, fontSize: 10 }}
                      numberOfLines={2}
                    >
                      {summarizeEndpoint(profile)}
                    </Text>
                    <Text style={{ color: C.muted, fontSize: 9 }}>
                      編碼 {profile.encoding}
                      {profile.connection === "network"
                        ? ` · TCP ${profile.port ?? 9100}`
                        : ""}
                      {profile.purpose === "label"
                        ? ` · ${profile.labelSize ?? "35x25"} mm`
                        : ` · ${profile.paperWidth ?? 80} mm`}
                    </Text>
                  </View>
                </View>
                <View
                  style={{ flexDirection: "row", flexWrap: "wrap", gap: 7 }}
                >
                  {button(
                    "測試送出",
                    () => void printTest(profile),
                    "primary",
                    busy,
                  )}
                  {button("編輯", () => beginEdit(profile), "secondary", busy)}
                  {button(
                    "刪除",
                    () => confirmDeleteProfile(profile),
                    "danger",
                    busy,
                  )}
                </View>
              </View>
            ))
          )}
        </>
      )}

      {draft && (
        <View
          style={{
            backgroundColor: C.paper,
            borderWidth: 1,
            borderColor: C.line,
            borderRadius: 12,
            padding: 12,
            gap: 11,
          }}
        >
          <SectionTitle
            title={
              profiles.some((item) => item.id === draft.id)
                ? "編輯打印機"
                : "新增打印機"
            }
            caption="儲存設定後仍須實際測試連線與出紙；不會自動假設設備相容。"
          />
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {textField(
              "顯示名稱",
              draft.name,
              (name) => updateDraft({ name }),
              "例如：收據機 A",
            )}
          </View>
          <Text style={{ color: C.ink, fontSize: 10, fontWeight: "800" }}>
            打印機型號
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: modelOptionsExpanded }}
            onPress={() => setModelOptionsExpanded((expanded) => !expanded)}
            style={{
              minHeight: 42,
              borderWidth: 1,
              borderColor: modelOptionsExpanded ? "#F4B297" : C.line,
              backgroundColor: "white",
              borderRadius: 9,
              paddingHorizontal: 10,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
            }}
          >
            <Text
              numberOfLines={1}
              style={{ color: C.ink, fontSize: 11, fontWeight: "800", flex: 1 }}
            >
              {MODEL_OPTIONS.includes(draft.model)
                ? draft.model
                : draft.model
                  ? `自訂型號：${draft.model}`
                  : "請選擇打印機型號"}
            </Text>
            <Text style={{ color: C.orangeDark, fontSize: 11, fontWeight: "900" }}>
              {modelOptionsExpanded ? "收合 ▲" : "向下滑動選擇 ▼"}
            </Text>
          </Pressable>
          {modelOptionsExpanded ? (
            <ScrollView
              nestedScrollEnabled
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator
              style={{
                maxHeight: 220,
                borderWidth: 1,
                borderColor: C.line,
                borderRadius: 9,
                backgroundColor: "white",
              }}
              contentContainerStyle={{ padding: 5, gap: 4 }}
            >
              {[...MODEL_OPTIONS, CUSTOM_MODEL_OPTION].map((model) => {
                const isCustomModel = !MODEL_OPTIONS.includes(draft.model);
                const selected =
                  model === CUSTOM_MODEL_OPTION
                    ? isCustomModel
                    : draft.model === model;
                return (
                  <Pressable
                    key={model}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => {
                      updateDraft({
                        model: model === CUSTOM_MODEL_OPTION ? "" : model,
                      });
                      setModelOptionsExpanded(false);
                    }}
                    style={{
                      minHeight: 38,
                      borderRadius: 7,
                      paddingHorizontal: 10,
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      backgroundColor: selected ? C.pale : "white",
                    }}
                  >
                    <Text
                      style={{
                        color: selected ? C.orangeDark : C.ink,
                        fontSize: 10,
                        fontWeight: selected ? "900" : "700",
                      }}
                    >
                      {model}
                    </Text>
                    {selected ? (
                      <Text style={{ color: C.orangeDark, fontSize: 10 }}>
                        已選
                      </Text>
                    ) : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : null}
          {!MODEL_OPTIONS.includes(draft.model) && draft.model !== "Other/Host"
            ? textField(
                "自訂型號名稱",
                draft.model,
                (model) => updateDraft({ model }),
                "例如：品牌與完整型號",
              )
            : null}
          <Text style={{ color: C.muted, fontSize: 9, lineHeight: 14 }}>
            型號只作為設定識別；下拉清單不代表該機型已驗證相容，請依設備手冊及實機測試確認。
          </Text>
          <Text style={{ color: C.ink, fontSize: 10, fontWeight: "800" }}>
            設備用途
          </Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {PURPOSES.map((item) =>
              chip(item.label, draft.purpose === item.value, () =>
                updateDraft({ purpose: item.value }),
              ),
            )}
          </View>
          <Text style={{ color: C.ink, fontSize: 10, fontWeight: "800" }}>
            連線方式
          </Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {CONNECTIONS.map((item) =>
              chip(item.label, draft.connection === item.value, () => {
                updateDraft({ connection: item.value });
                setUsbDevices([]);
                setBluetoothDevices([]);
              }),
            )}
          </View>

          {draft.connection === "network" && (
            <>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {textField(
                  "印表機私有 IPv4",
                  draft.host ?? "",
                  (host) => updateDraft({ host }),
                  "例如 192.168.1.80",
                )}
                {textField(
                  "TCP 埠",
                  String(draft.port ?? 9100),
                  (value) =>
                    updateDraft({
                      port: value.trim() ? Number(value) : undefined,
                    }),
                  "9100",
                  "numeric",
                )}
              </View>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {button(
                  busy ? "測試中…" : "測試 TCP 連線",
                  () => void testNetwork(),
                  "secondary",
                  busy,
                )}
                <Text
                  style={{
                    color: C.muted,
                    fontSize: 9,
                    flex: 2,
                    minWidth: 160,
                    lineHeight: 14,
                    alignSelf: "center",
                  }}
                >
                  常見 raw TCP 埠為 9100，但依機型手冊為準；TCP
                  可達只代表該埠可連線。
                </Text>
              </View>
            </>
          )}

          {draft.connection === "usb" && (
            <View style={{ gap: 7 }}>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {button(
                  "列舉 USB Host 裝置",
                  loadUsbDevices,
                  "secondary",
                  busy,
                )}
                <Text
                  style={{
                    color: C.muted,
                    fontSize: 9,
                    flex: 2,
                    minWidth: 160,
                    lineHeight: 14,
                    alignSelf: "center",
                  }}
                >
                  請使用 OTG／Host。顯示的 USB 裝置僅為候選；首次傳送可能觸發
                  Android 權限對話框。
                </Text>
              </View>
              {usbDevices.map((device) => (
                <Pressable
                  key={device.deviceName}
                  onPress={() =>
                    updateDraft({ usbDeviceName: device.deviceName })
                  }
                  style={{
                    borderWidth: 1,
                    borderColor:
                      draft.usbDeviceName === device.deviceName
                        ? C.orange
                        : C.line,
                    borderRadius: 8,
                    padding: 9,
                    backgroundColor:
                      draft.usbDeviceName === device.deviceName
                        ? C.pale
                        : "white",
                  }}
                >
                  <Text
                    style={{ color: C.ink, fontSize: 10, fontWeight: "800" }}
                  >
                    {device.productName || device.deviceName}
                  </Text>
                  <Text style={{ color: C.muted, fontSize: 9 }}>
                    {device.manufacturerName || "未知廠牌"} · VID{" "}
                    {device.vendorId} / PID {device.productId} ·{" "}
                    {device.interfaceCount} interfaces
                  </Text>
                </Pressable>
              ))}
              {!!draft.usbDeviceName && (
                <Text style={{ color: C.green, fontSize: 9 }}>
                  已選 USB：{draft.usbDeviceName}
                </Text>
              )}
            </View>
          )}

          {draft.connection === "bluetooth-spp" && (
            <View style={{ gap: 7 }}>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {button(
                  "查看已配對裝置",
                  () => void loadBluetoothPaired(),
                  "secondary",
                  busy,
                )}
                {button(
                  busy ? "搜尋中…" : "搜尋附近 Bluetooth Classic",
                  () => void scanBluetooth(),
                  "secondary",
                  busy,
                )}
              </View>
              <Text style={{ color: C.muted, fontSize: 9, lineHeight: 14 }}>
                只支援傳統藍牙 SPP，不支援 BLE GATT。已配對設備可用「查看已配對裝置」；搜尋新設備時請讓印表機進入配對／可被發現狀態。Android 12 以下還需授予位置權限並開啟系統定位；橘點 POS 不會讀取或保存位置。
              </Text>
              {bluetoothDevices.map((device) => (
                <Pressable
                  key={device.address}
                  onPress={() =>
                    updateDraft({
                      bluetoothName: device.name,
                      bluetoothAddress: device.address,
                    })
                  }
                  style={{
                    borderWidth: 1,
                    borderColor:
                      draft.bluetoothAddress === device.address
                        ? C.orange
                        : C.line,
                    borderRadius: 8,
                    padding: 9,
                    backgroundColor:
                      draft.bluetoothAddress === device.address
                        ? C.pale
                        : "white",
                  }}
                >
                  <Text
                    style={{ color: C.ink, fontSize: 10, fontWeight: "800" }}
                  >
                    {device.name || "未命名裝置"}
                  </Text>
                  <Text style={{ color: C.muted, fontSize: 9 }}>
                    {device.address} · {device.bonded ? "已配對" : "附近裝置"}
                  </Text>
                </Pressable>
              ))}
              {!!draft.bluetoothAddress && (
                <Text style={{ color: C.green, fontSize: 9 }}>
                  已選擇：{draft.bluetoothName} · {draft.bluetoothAddress}
                </Text>
              )}
            </View>
          )}

          {draft.purpose !== "label" ? (
            <>
              <Text style={{ color: C.ink, fontSize: 10, fontWeight: "800" }}>
                收據／廚房紙寬
              </Text>
              <View style={{ flexDirection: "row", gap: 6 }}>
                {([58, 80] as const).map((width) =>
                  chip(`${width} mm`, draft.paperWidth === width, () =>
                    updateDraft({ paperWidth: width }),
                  ),
                )}
              </View>
              <Text style={{ color: C.ink, fontSize: 10, fontWeight: "800" }}>
                文字編碼
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {ENCODINGS.map((encoding) =>
                  chip(encoding, draft.encoding === encoding, () =>
                    updateDraft({ encoding }),
                  ),
                )}
              </View>
              <Text style={{ color: C.muted, fontSize: 9, lineHeight: 14 }}>
                Big5／GB18030／UTF-8 的實際支援依型號及字庫而異。ESC/POS code
                page 需依印表機手冊選擇；轉碼成功不保證能正確印出中文字。
              </Text>
              {textField(
                "ESC/POS code page（選填）",
                draft.codePage === undefined ? "" : String(draft.codePage),
                (value) =>
                  updateDraft({
                    codePage: value.trim() ? Number(value) : undefined,
                  }),
                "依手冊，例如 0",
                "numeric",
              )}
            </>
          ) : (
            <>
              <Text style={{ color: C.ink, fontSize: 10, fontWeight: "800" }}>
                標籤尺寸
              </Text>
              <View style={{ flexDirection: "row", gap: 6 }}>
                {(["35x25", "40x30"] as const).map((size) =>
                  chip(
                    `${size.replace("x", " × ")} mm`,
                    draft.labelSize === size,
                    () => updateDraft({ labelSize: size }),
                  ),
                )}
              </View>
              <Text style={{ color: C.ink, fontSize: 10, fontWeight: "800" }}>
                文字編碼
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {ENCODINGS.map((encoding) =>
                  chip(encoding, draft.encoding === encoding, () =>
                    updateDraft({ encoding }),
                  ),
                )}
              </View>
              <Text style={{ color: C.muted, fontSize: 9, lineHeight: 14 }}>
                TSPL
                字型、CODEPAGE、間隙及定位需依機型手冊調整；本頁提供測試資料，不代表所有標籤機均相容。
              </Text>
              <View
                style={{
                  borderWidth: 1,
                  borderColor: C.line,
                  backgroundColor: "#FCFAF6",
                  borderRadius: 11,
                  padding: 10,
                  gap: 9,
                }}
              >
                <SectionTitle
                  title="商品標籤模板編輯"
                  caption="切換欄位、字級與對齊時會立即更新比例預覽；模板隨此標籤機設定保存在本機。"
                />
                <ProductLabelTemplateEditor
                  size={draft.labelSize ?? "35x25"}
                  value={
                    draft.labelTemplate ?? createDefaultProductLabelTemplate()
                  }
                  onChange={(labelTemplate) => updateDraft({ labelTemplate })}
                />
              </View>
            </>
          )}
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {button("取消", () => setDraft(null))}
            {button(
              busy ? "保存中…" : "確認並保存設定",
              () => void saveDraft(),
              "primary",
              busy,
            )}
          </View>
        </View>
      )}

      {!!notice && (
        <Text
          accessibilityLiveRegion="polite"
          style={{
            color: noticeIsError ? C.orangeDark : C.green,
            backgroundColor: noticeIsError ? C.pale : "#EFF7F1",
            padding: 10,
            borderRadius: 9,
            fontSize: 10,
            fontWeight: "700",
            lineHeight: 15,
          }}
        >
          {notice}
        </Text>
      )}
    </View>
  );
}
