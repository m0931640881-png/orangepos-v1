import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import type {
  Category,
  KitchenPrinterRoute,
  LabelSize,
  PrinterConnectionType,
  PrinterDevice,
  PrinterFontSize,
  PrinterLayout,
  PrinterSettings,
  PrintAlignment,
  Product,
} from "@/lib/pos/types";

const C = { orange: "#F15A24", orangeDark: "#CE4B1D", cream: "#F6F2EB", paper: "#FFFFFF", ink: "#292724", muted: "#8A8580", line: "#E2DED7", pale: "#FFF0E8", green: "#3B8D65", red: "#A9472A" };
const makeId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

type Tab = "receipt" | "kitchen" | "label";
type Props = {
  settings: PrinterSettings;
  categories: Category[];
  products: Product[];
  onChange: (settings: PrinterSettings) => void;
  onProductLabelChange: (productId: string, enabled: boolean) => void;
};

export function PrinterManagement({ settings, categories, products, onChange, onProductLabelChange }: Props) {
  const [tab, setTab] = useState<Tab>("receipt");
  const updateDevice = (deviceId: string, patch: Partial<PrinterDevice>) => onChange({
    ...settings,
    devices: settings.devices.map((device) => device.id === deviceId ? { ...device, ...patch } : device),
  });
  const createDevice = (name: string): PrinterDevice => ({ id: makeId("printer"), name, brand: "", model: "", connection: "unset", address: "", port: null });
  const updateReceiptDevice = (deviceId: string | null) => onChange({ ...settings, receipt: { ...settings.receipt, deviceId } });
  const updateLabelDevice = (deviceId: string | null) => onChange({ ...settings, label: { ...settings.label, deviceId } });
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
      <Text style={s.warningTitle}>實體列印狀態：尚未完成原生驅動連線</Text>
      <Text style={s.warningText}>以下內容會保存列印設定，但不代表印表機已連線。尚未核對完整型號／連線與原生 SDK 前，不會提供假預覽或回報「已列印」。</Text>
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
      <DeviceSelector devices={settings.devices} value={settings.receipt.deviceId} onChange={updateReceiptDevice} onAdd={() => addDeviceForModule("receipt")} label="收據／發票印表機" />
      {selectedReceiptDevice && <DeviceEditor device={selectedReceiptDevice} onChange={(patch) => updateDevice(selectedReceiptDevice.id, patch)} />}
      <LayoutControls value={settings.receipt.layout} onChange={updateReceiptLayout} />
      {(settings.receipt.outputMode === "invoice" || settings.receipt.outputMode === "both") && <InvoiceSetup settings={settings} onChange={onChange} />}
    </View>}

    {tab === "kitchen" && <View style={s.section}>
      <SectionTitle title="廚房機設定" description="可新增多台廚房機，依分類或指定商品分流。" />
      {settings.kitchen.routes.map((route, index) => {
        const device = settings.devices.find((candidate) => candidate.id === route.deviceId);
        return <View key={route.id} style={s.routeCard}>
          <View style={s.rowBetween}><Text style={s.cardTitle}>廚房機 {index + 1}</Text><Pressable onPress={() => updateKitchenRoutes(settings.kitchen.routes.filter((item) => item.id !== route.id))} style={s.removeButton}><Text style={s.removeText}>移除此路由</Text></Pressable></View>
          <DeviceSelector devices={settings.devices} value={route.deviceId} onChange={(deviceId) => updateRoute(route.id, { deviceId: deviceId ?? "" })} onAdd={addKitchenPrinter} label="指定印表機" />
          {device && <DeviceEditor device={device} onChange={(patch) => updateDevice(device.id, patch)} />}
          <Text style={s.fieldLabel}>依分類分流（選取分類後，該分類商品會送到此機）</Text>
          <View style={s.chips}>{categories.map((category) => <ToggleChip key={category.id} label={category.name} selected={route.categoryIds.includes(category.id)} onPress={() => updateRoute(route.id, { categoryIds: toggleId(route.categoryIds, category.id) })} />)}</View>
          <Text style={s.fieldLabel}>額外指定商品</Text>
          <View style={s.chips}>{products.map((product) => <ToggleChip key={product.id} label={product.name} selected={route.productIds.includes(product.id)} onPress={() => updateRoute(route.id, { productIds: toggleId(route.productIds, product.id) })} />)}</View>
          {!route.categoryIds.length && !route.productIds.length && <Text style={s.helpText}>目前未指定分類或商品，此路由不會收到品項。</Text>}
        </View>;
      })}
      <Pressable style={s.addButton} onPress={addKitchenPrinter}><Text style={s.addButtonText}>＋ 新增廚房機</Text></Pressable>
      <LayoutControls value={settings.kitchen.layout} onChange={updateKitchenLayout} />
    </View>}

    {tab === "label" && <View style={s.section}>
      <SectionTitle title="標籤機設定" description="使用標籤機輸出商品貼紙，不會把小票機預覽當成標籤。" />
      <ChoiceRow label="貼紙尺寸" value={settings.label.size} options={[
        { value: "35x25", label: "35 × 25 mm" }, { value: "40x30", label: "40 × 30 mm" },
      ]} onChange={(size) => onChange({ ...settings, label: { ...settings.label, size: size as LabelSize } })} />
      <DeviceSelector devices={settings.devices} value={settings.label.deviceId} onChange={updateLabelDevice} onAdd={() => addDeviceForModule("label")} label="標籤印表機" />
      {selectedLabelDevice && <DeviceEditor device={selectedLabelDevice} onChange={(patch) => updateDevice(selectedLabelDevice.id, patch)} />}
      <LayoutControls value={settings.label.layout} onChange={updateLabelLayout} />
      <View style={s.productListHeader}><Text style={s.cardTitle}>商品是否打印標籤</Text><Text style={s.helpText}>逐項開啟；預設不打印。</Text></View>
      {products.map((product) => <Pressable key={product.id} accessibilityRole="checkbox" accessibilityState={{ checked: Boolean(product.printLabel) }} onPress={() => onProductLabelChange(product.id, !product.printLabel)} style={s.productToggle}>
        <View style={{ flex: 1 }}><Text style={s.productName}>{product.name}</Text><Text style={s.helpText}>{categories.find((category) => category.id === product.categoryId)?.name ?? "未分類"}</Text></View>
        <Text style={[s.switchBadge, product.printLabel && s.switchBadgeOn]}>{product.printLabel ? "出標籤" : "不出標籤"}</Text>
      </Pressable>)}
    </View>}

    <Text style={s.localNote}>打印設定與商品標籤開關會保存於本機並納入 JSON 備份。電子發票服務憑證不寫入備份檔。</Text>
  </View>;
}

function SectionTitle({ title, description }: { title: string; description: string }) {
  return <View style={s.sectionHeading}><Text style={s.sectionTitle}>{title}</Text><Text style={s.helpText}>{description}</Text></View>;
}

function ChoiceRow<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void }) {
  return <View style={s.controlBlock}><Text style={s.fieldLabel}>{label}</Text><View style={s.choiceRow}>{options.map((option) => <Pressable key={option.value} accessibilityRole="button" accessibilityState={{ selected: value === option.value }} onPress={() => onChange(option.value)} style={[s.choice, value === option.value && s.choiceSelected]}><Text style={[s.choiceText, value === option.value && s.choiceTextSelected]}>{option.label}</Text></Pressable>)}</View></View>;
}

function DeviceSelector({ devices, value, onChange, onAdd, label }: { devices: PrinterDevice[]; value: string | null; onChange: (id: string | null) => void; onAdd: () => void; label: string }) {
  return <View style={s.controlBlock}><Text style={s.fieldLabel}>{label}</Text><View style={s.chips}>
    {devices.map((device) => <ToggleChip key={device.id} label={device.name || device.model || "未命名印表機"} selected={value === device.id} onPress={() => onChange(device.id)} />)}
    {value !== null && <ToggleChip label="不指定" selected={false} onPress={() => onChange(null)} />}
    <Pressable style={s.addSmallButton} onPress={onAdd}><Text style={s.addSmallText}>＋ 新增設備</Text></Pressable>
  </View></View>;
}

function DeviceEditor({ device, onChange }: { device: PrinterDevice; onChange: (patch: Partial<PrinterDevice>) => void }) {
  return <View style={s.deviceCard}>
    <Text style={s.cardTitle}>{device.name || device.model || "印表機設備"} · 設備資料</Text>
    <TextInput value={device.name} onChangeText={(name) => onChange({ name })} placeholder="設備名稱" style={s.input} />
    <View style={s.twoFields}><TextInput value={device.brand} onChangeText={(brand) => onChange({ brand })} placeholder="品牌" style={[s.input, { flex: 1 }]} /><TextInput value={device.model} onChangeText={(model) => onChange({ model })} placeholder="完整型號" style={[s.input, { flex: 1 }]} /></View>
    <Text style={s.fieldLabel}>連線方式</Text>
    <View style={s.chips}>{([
      ["unset", "未確認"], ["network", "網路／Wi‑Fi"], ["bluetooth", "藍牙"], ["usb", "USB"],
    ] as const).map(([connection, label]) => <ToggleChip key={connection} label={label} selected={device.connection === connection} onPress={() => onChange({ connection: connection as PrinterConnectionType })} />)}</View>
    {device.connection === "network" && <View style={s.twoFields}><TextInput value={device.address} onChangeText={(address) => onChange({ address })} placeholder="印表機 IP／主機名稱" autoCapitalize="none" style={[s.input, { flex: 2 }]} /><TextInput value={device.port?.toString() ?? ""} onChangeText={(value) => onChange({ port: value ? Number(value) : null })} placeholder="通訊埠" keyboardType="numeric" style={[s.input, { flex: 1 }]} /></View>}
    {device.connection === "bluetooth" && <TextInput value={device.address} onChangeText={(address) => onChange({ address })} placeholder="藍牙 MAC／設備識別碼" autoCapitalize="none" style={s.input} />}
    {device.connection === "usb" && <Text style={s.helpText}>USB 欄位可先保存；實際列印需 Android USB Host 權限及該型號原生驅動。</Text>}
    <Text style={s.deviceStatus}>設定已保存；尚未實際連線驗證。</Text>
  </View>;
}

function LayoutControls({ value, onChange }: { value: PrinterLayout; onChange: (patch: Partial<PrinterLayout>) => void }) {
  return <View style={s.layoutCard}>
    <Text style={s.cardTitle}>字級與打印位置</Text>
    <ChoiceRow label="整體字級" value={value.fontSize} options={fontOptions} onChange={(fontSize) => onChange({ fontSize: fontSize as PrinterFontSize })} />
    <ChoiceRow label="商品字級" value={value.productFontSize} options={fontOptions} onChange={(productFontSize) => onChange({ productFontSize: productFontSize as PrinterFontSize })} />
    <ChoiceRow label="客製內容字級" value={value.customizationFontSize} options={fontOptions} onChange={(customizationFontSize) => onChange({ customizationFontSize: customizationFontSize as PrinterFontSize })} />
    <ChoiceRow label="文字對齊位置" value={value.alignment} options={alignmentOptions} onChange={(alignment) => onChange({ alignment: alignment as PrintAlignment })} />
    <View style={s.offsetRow}><Text style={s.fieldLabel}>水平偏移 {value.horizontalOffsetMm} mm</Text><View style={s.offsetButtons}><StepButton label="−" onPress={() => onChange({ horizontalOffsetMm: Math.max(-50, value.horizontalOffsetMm - 1) })} /><StepButton label="＋" onPress={() => onChange({ horizontalOffsetMm: Math.min(50, value.horizontalOffsetMm + 1) })} /></View></View>
    <View style={s.offsetRow}><Text style={s.fieldLabel}>垂直偏移 {value.verticalOffsetMm} mm</Text><View style={s.offsetButtons}><StepButton label="−" onPress={() => onChange({ verticalOffsetMm: Math.max(-50, value.verticalOffsetMm - 1) })} /><StepButton label="＋" onPress={() => onChange({ verticalOffsetMm: Math.min(50, value.verticalOffsetMm + 1) })} /></View></View>
  </View>;
}

function InvoiceSetup({ settings, onChange }: { settings: PrinterSettings; onChange: (settings: PrinterSettings) => void }) {
  return <View style={s.invoiceCard}>
    <Text style={s.cardTitle}>電子發票服務串接</Text>
    <Text style={s.helpText}>印表機只負責輸出紙本。真正開立電子發票需使用加值服務中心或自行 Turnkey 串接；未完成串接時不會產生假發票。</Text>
    <ChoiceRow label="串接方式" value={settings.invoice.integrationMode} options={[
      { value: "none", label: "未設定" }, { value: "service-center", label: "加值服務中心" }, { value: "turnkey", label: "自行 Turnkey" },
    ]} onChange={(integrationMode) => onChange({ ...settings, invoice: { ...settings.invoice, integrationMode } })} />
    <TextInput value={settings.invoice.providerName} onChangeText={(providerName) => onChange({ ...settings, invoice: { ...settings.invoice, providerName } })} placeholder="服務商名稱（尚未選擇可留空）" style={s.input} />
    <Text style={s.deviceStatus}>電子發票尚未開立：未設定服務商及串接憑證。</Text>
  </View>;
}

function ToggleChip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress} style={[s.chip, selected && s.chipSelected]}><Text style={[s.chipText, selected && s.chipTextSelected]}>{label}</Text></Pressable>;
}
function StepButton({ label, onPress }: { label: string; onPress: () => void }) {
  return <Pressable onPress={onPress} style={s.stepButton}><Text style={s.stepText}>{label}</Text></Pressable>;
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
  fieldLabel: { color: C.ink, fontSize: 12, fontWeight: "800" },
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
  deviceCard: { borderRadius: 11, borderWidth: 1, borderColor: C.line, backgroundColor: "#FFFEFC", padding: 11, gap: 8 },
  cardTitle: { color: C.ink, fontSize: 13, fontWeight: "900" },
  input: { minHeight: 38, borderRadius: 8, borderWidth: 1, borderColor: C.line, backgroundColor: C.paper, paddingHorizontal: 10, paddingVertical: 7, color: C.ink, fontSize: 12 },
  twoFields: { flexDirection: "row", gap: 7 },
  deviceStatus: { color: C.red, fontSize: 11, fontWeight: "800" },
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
  localNote: { color: C.muted, fontSize: 10, lineHeight: 15, paddingTop: 4 },
});
