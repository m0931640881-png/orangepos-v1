import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import { useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { AdaptiveText as Text } from "@/components/pos/AdaptiveTypography";
import { PanResponder, Platform, View } from "react-native";
import type { Category, ModifierGroup, PrinterProfile, Product } from "@/lib/pos/types";
import { filterModifierProductsByCategory, UNASSIGNED_PRODUCT_CATEGORY_ID } from "@/lib/pos/modifier-products";
import { reorderCatalog } from "@/lib/pos/product-settings";

const C = { orange: "#F15A24", ink: "#292724", muted: "#8A8580", line: "#E2DED7", pale: "#FFF0E8", green: "#3B8D65" };
type Props = {
  categories: Category[]; products: Product[]; groups: ModifierGroup[]; printers: PrinterProfile[];
  onAssignModifiers: (groupId: string, productIds: string[]) => Promise<void>;
  onAssignKitchen: (productIds: string[], printerIds: string[]) => Promise<void>;
  onClearKitchen: (productIds: string[]) => Promise<void>;
  onSaveArrangement: (categories: Category[], products: Product[]) => Promise<void>;
  onOpenArrangement: () => void;
  onManageModifiers: () => void; onManagePrinters: () => void;
};
type Screen = "home" | "modifiers" | "kitchen" | "arrangement";
type LayoutBox = { x: number; y: number; width: number; height: number };

function DragItem({ id, onDrop, onMeasure, children, style, accessibilityLabel }: {
  id: string; onDrop: (id: string, dx: number, dy: number) => void;
  onMeasure: (id: string, layout: LayoutBox) => void; children: ReactNode; style?: any; accessibilityLabel: string;
}) {
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const pointerOrigin = useRef<{ x: number; y: number } | null>(null);
  const dropRef = useRef(onDrop); dropRef.current = onDrop;
  const measureRef = useRef(onMeasure); measureRef.current = onMeasure;
  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponder: (_event, gesture) => Math.abs(gesture.dx) + Math.abs(gesture.dy) > 8,
    onPanResponderGrant: () => setDragging(true),
    onPanResponderMove: (_event, gesture) => setOffset({ x: gesture.dx, y: gesture.dy }),
    onPanResponderRelease: (_event, gesture) => { setOffset({ x: 0, y: 0 }); setDragging(false); dropRef.current(id, gesture.dx, gesture.dy); },
    onPanResponderTerminate: () => { setOffset({ x: 0, y: 0 }); setDragging(false); },
  }), [id]);
  const pointerDown = (event: any) => {
    const nativeEvent = event.nativeEvent ?? event;
    pointerOrigin.current = { x: nativeEvent.pageX ?? nativeEvent.clientX, y: nativeEvent.pageY ?? nativeEvent.clientY };
    event.currentTarget?.setPointerCapture?.(nativeEvent.pointerId);
    setDragging(true);
  };
  const pointerMove = (event: any) => {
    if (!pointerOrigin.current) return;
    const nativeEvent = event.nativeEvent ?? event;
    setOffset({ x: (nativeEvent.pageX ?? nativeEvent.clientX) - pointerOrigin.current.x, y: (nativeEvent.pageY ?? nativeEvent.clientY) - pointerOrigin.current.y });
  };
  const pointerUp = (event: any) => {
    const origin = pointerOrigin.current;
    if (!origin) return;
    const nativeEvent = event.nativeEvent ?? event;
    const dx = (nativeEvent.pageX ?? nativeEvent.clientX) - origin.x;
    const dy = (nativeEvent.pageY ?? nativeEvent.clientY) - origin.y;
    pointerOrigin.current = null; setOffset({ x: 0, y: 0 }); setDragging(false); dropRef.current(id, dx, dy);
  };
  const interactionHandlers: any = Platform.OS === "web"
    ? { onPointerDown: pointerDown, onPointerMove: pointerMove, onPointerUp: pointerUp, onPointerCancel: pointerUp }
    : pan.panHandlers;
  return <View accessibilityRole="button" accessibilityLabel={accessibilityLabel}
    onLayout={(event) => measureRef.current(id, event.nativeEvent.layout)} {...interactionHandlers}
    style={[style, Platform.OS === "web" ? { touchAction: "none", userSelect: "none" } as any : null, { transform: [{ translateX: offset.x }, { translateY: offset.y }], zIndex: dragging ? 20 : 0, elevation: dragging ? 5 : 0, opacity: dragging ? 0.82 : 1 }]}>{children}</View>;
}

export function ProductSettings({ categories, products, groups, printers, onAssignModifiers, onAssignKitchen, onClearKitchen, onSaveArrangement, onOpenArrangement, onManageModifiers, onManagePrinters }: Props) {
  const [screen, setScreen] = useState<Screen>("home");
  const [groupId, setGroupId] = useState("");
  const [modifierCategory, setModifierCategory] = useState("");
  const [modifierProducts, setModifierProducts] = useState<string[]>([]);
  const [kitchenCategory, setKitchenCategory] = useState("");
  const [kitchenProducts, setKitchenProducts] = useState<string[]>([]);
  const [kitchenPrinters, setKitchenPrinters] = useState<string[]>([]);
  const [orderCategories, setOrderCategories] = useState<string[]>([]);
  const [orderProducts, setOrderProducts] = useState<string[]>([]);
  const [orderCategory, setOrderCategory] = useState("");
  const [selectedOrderProduct, setSelectedOrderProduct] = useState("");
  const orderLayouts = useRef(new Map<string, LayoutBox>());
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const kitchens = printers.filter((printer) => printer.mode === "escpos");
  const assignmentCategories = useMemo(() => {
    const list = [...categories];
    if (products.some((product) => !categories.some((category) => category.id === product.categoryId))) {
      list.push({ id: UNASSIGNED_PRODUCT_CATEGORY_ID, name: "未分類", color: "#EEEAE4", sort: list.length });
    }
    return list;
  }, [categories, products]);
  const categoryProducts = (id: string) => filterModifierProductsByCategory(products, id, categories.map((category) => category.id));
  const selectedGroup = groups.find((group) => group.id === groupId);
  const runSave = async (save: () => Promise<void>, message: string) => {
    setBusy(true); setNotice("");
    try { await save(); setNotice(message); }
    catch (error) { setNotice(error instanceof Error ? error.message : "保存失敗，請稍後再試。"); }
    finally { setBusy(false); }
  };
  const beginArrangement = () => {
    const categoryIds = assignmentCategories.map((category) => category.id);
    orderLayouts.current.clear();
    setSelectedOrderProduct("");
    setOrderCategories(categoryIds);
    setOrderProducts(products.map((product) => product.id));
    setOrderCategory(categoryIds[0] ?? "");
    setNotice(""); onOpenArrangement();
  };
  const categoryLabel = (id: string) => assignmentCategories.find((category) => category.id === id)?.name ?? "未分類";
  const checkbox = (selected: boolean) => <View style={{ width: 28, height: 28, borderRadius: 7, borderWidth: selected ? 2 : 1.5, borderColor: selected ? C.orange : "#C9C3BB", backgroundColor: selected ? C.orange : "white", alignItems: "center", justifyContent: "center" }}><Text style={{ color: "white", fontWeight: "900", fontSize: 19, lineHeight: 22 }}>{selected ? "✓" : ""}</Text></View>;
  const button = (label: string, onPress: () => void, primary = false, disabled = false) => <FeedbackPressable accessibilityRole="button" onPress={onPress} disabled={disabled} android_ripple={{ color: "#F3C6AF" }} style={({ pressed }) => [{ paddingVertical: 12, paddingHorizontal: 14, borderRadius: 10, borderWidth: 1, borderColor: primary ? C.orange : C.line, backgroundColor: primary ? C.orange : "white", opacity: disabled ? 0.45 : 1, alignItems: "center", justifyContent: "center" }, pressed && !disabled && { backgroundColor: primary ? "#CF481B" : "#F6E3D7", transform: [{ scale: 0.98 }] }]}><Text style={{ color: primary ? "white" : C.ink, fontWeight: "800" }}>{label}</Text></FeedbackPressable>;
  const chip = (label: string, selected: boolean, onPress: () => void) => <FeedbackPressable key={label} accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress} android_ripple={{ color: "#F3C6AF" }} style={({ pressed }) => [{ paddingHorizontal: 13, paddingVertical: 9, borderRadius: 18, borderWidth: 1, borderColor: selected ? C.orange : C.line, backgroundColor: selected ? C.pale : "white", marginRight: 7, marginBottom: 7 }, pressed && { backgroundColor: "#F6E3D7", borderColor: C.orange, transform: [{ scale: 0.97 }] }]}><Text style={{ color: selected ? C.orange : C.ink, fontWeight: selected ? "800" : "600" }}>{label}</Text></FeedbackPressable>;
  const back = () => { setScreen("home"); setNotice(""); };
  if (screen === "home") return <View style={{ gap: 10, paddingBottom: 14 }}>
    {[["客製化設置", "先選客製群組與分類，再勾選商品套用", "modifiers"], ["廚房單設置", "選擇分類、商品及廚房機指派", "kitchen"], ["商品排列", "調整分類與分類內商品順序並保存", "arrangement"]].map(([title, detail, key]) => <FeedbackPressable key={key} accessibilityRole="button" onPress={() => key === "arrangement" ? beginArrangement() : (setNotice(""), setScreen(key as Screen))} style={{ minHeight: 76, padding: 16, borderRadius: 14, borderWidth: 1, borderColor: C.line, backgroundColor: "white", flexDirection: "row", alignItems: "center", gap: 12 }}><View style={{ flex: 1 }}><Text style={{ color: C.ink, fontSize: 17, fontWeight: "900" }}>{title}</Text><Text style={{ color: C.muted, marginTop: 4 }}>{detail}</Text></View><Text style={{ color: C.orange, fontSize: 22, fontWeight: "800" }}>›</Text></FeedbackPressable>)}
  </View>;
  if (screen === "arrangement") {
    const productOrderIndex = new Map(orderProducts.map((id, index) => [id, index]));
    const productsInCategory = [...categoryProducts(orderCategory)].sort((a, b) => (productOrderIndex.get(a.id) ?? 0) - (productOrderIndex.get(b.id) ?? 0));
    const nearestDropTarget = (prefix: string, id: string, dx: number, dy: number, candidates: string[]) => {
      const source = orderLayouts.current.get(`${prefix}:${id}`);
      if (!source) return id;
      const x = source.x + source.width / 2 + dx; const y = source.y + source.height / 2 + dy;
      let closest = id; let distance = Number.POSITIVE_INFINITY;
      for (const candidate of candidates) {
        const box = orderLayouts.current.get(`${prefix}:${candidate}`);
        if (!box) continue;
        const d = Math.hypot(x - (box.x + box.width / 2), y - (box.y + box.height / 2));
        if (d < distance) { distance = d; closest = candidate; }
      }
      return closest;
    };
    const reorderIds = (ids: string[], sourceId: string, targetId: string) => {
      const from = ids.indexOf(sourceId); const to = ids.indexOf(targetId);
      if (from < 0 || to < 0 || from === to) return [...ids];
      const next = [...ids]; const [moved] = next.splice(from, 1); next.splice(to, 0, moved!); return next;
    };
    const dropCategory = (id: string, dx: number, dy: number) => {
      const categoryId = id.slice("category:".length);
      const target = nearestDropTarget("category", categoryId, dx, dy, orderCategories);
      if (target !== categoryId) setOrderCategories((ids) => reorderIds(ids, categoryId, target));
    };
    const dropProduct = (id: string, dx: number, dy: number) => {
      const productId = id.slice("product:".length);
      if (selectedOrderProduct !== productId) { setSelectedOrderProduct(productId); return; }
      const currentIds = productsInCategory.map((product) => product.id);
      const target = nearestDropTarget("product", productId, dx, dy, currentIds);
      if (target === productId) return;
      const moved = reorderIds(currentIds, productId, target);
      const group = new Set(currentIds);
      setOrderProducts((current) => { const next = [...current]; let index = 0; for (let i = 0; i < next.length; i++) if (group.has(next[i]!)) next[i] = moved[index++]!; return next; });
      setSelectedOrderProduct("");
    };
    const measure = (id: string, layout: LayoutBox) => { orderLayouts.current.set(id, layout); };
    const saveOrder = () => {
      const ordered = reorderCatalog(categories, products, orderCategories, orderProducts);
      void runSave(() => onSaveArrangement(ordered.categories, ordered.products), "商品分類與排列已保存並套用至點餐區。");
    };
    return <View style={{ gap: 12, paddingBottom: 14 }}>
      {button("‹　返回商品設置", back)}
      <Text style={{ color: C.ink, fontSize: 18, fontWeight: "900" }}>點餐區排列預覽</Text>
      <Text style={{ color: C.muted }}>分類可直接拖曳調整。先點選商品卡片，再按住並拖到目標位置移位，放開後完成排列。</Text>
      <Text style={{ color: C.ink, fontWeight: "800" }}>分類（按住並拖曳）</Text>
      {orderCategories.map((id, index) => <DragItem key={id} id={`category:${id}`} onMeasure={measure} onDrop={dropCategory} accessibilityLabel={`拖曳分類 ${categoryLabel(id)} 調整順序`} style={{ width: "100%" }}><FeedbackPressable onPress={() => setOrderCategory(id)} style={{ flexDirection: "row", alignItems: "center", padding: 13, borderRadius: 10, backgroundColor: orderCategory === id ? C.pale : "white", borderWidth: 1, borderColor: orderCategory === id ? C.orange : C.line }}><Text style={{ color: C.ink, fontWeight: "800" }}>{index + 1}.　{categoryLabel(id)}</Text></FeedbackPressable></DragItem>)}
      <Text style={{ color: C.ink, fontWeight: "800" }}>{categoryLabel(orderCategory)} · 商品格</Text>
      {productsInCategory.length ? <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>{productsInCategory.map((product, index) => <DragItem key={product.id} id={`product:${product.id}`} onMeasure={measure} onDrop={dropProduct} accessibilityLabel={`點選後按住拖曳 ${product.name} 重新排序`} style={{ width: "23%", minHeight: 68 }}><FeedbackPressable onPress={() => setSelectedOrderProduct(product.id)} style={{ flex: 1, minHeight: 68, justifyContent: "center", padding: 5, borderRadius: 10, backgroundColor: selectedOrderProduct === product.id ? C.pale : "white", borderWidth: selectedOrderProduct === product.id ? 2 : 1, borderColor: selectedOrderProduct === product.id ? C.orange : C.line }}><Text numberOfLines={2} style={{ color: C.ink, fontWeight: "900", fontSize: 11 }}>{index + 1}.　{product.name}</Text><Text style={{ color: C.muted, fontSize: 10, marginTop: 3 }}>{product.price}</Text></FeedbackPressable></DragItem>)}</View> : <Text style={{ color: C.muted, padding: 12 }}>此分類目前沒有商品。</Text>}
      {!!notice && <Text accessibilityLiveRegion="polite" style={{ color: notice.includes("失敗") ? C.orange : C.green, fontWeight: "700" }}>{notice}</Text>}
      {button(busy ? "保存中…" : "保存排列", saveOrder, true, busy)}
    </View>;
  }
  const isModifier = screen === "modifiers";
  const categoryId = isModifier ? modifierCategory : kitchenCategory;
  const productIds = isModifier ? modifierProducts : kitchenProducts;
  const setProductIds = isModifier ? setModifierProducts : setKitchenProducts;
  const setCategory = isModifier ? setModifierCategory : setKitchenCategory;
  const visible = categoryId ? categoryProducts(categoryId) : [];
  const allSelected = visible.length > 0 && visible.every((product) => productIds.includes(product.id));
  const toggleAll = () => setProductIds((ids) => allSelected
    ? ids.filter((id) => !visible.some((product) => product.id === id))
    : [...new Set([...ids, ...visible.map((product) => product.id)])]);
  const saveAssignment = () => isModifier
    ? void runSave(() => onAssignModifiers(groupId, modifierProducts), "客製群組已套用至所選商品；未勾選商品已解除此群組。")
    : void runSave(() => onAssignKitchen(kitchenProducts, kitchenPrinters), "廚房機指派已保存；所選商品已套用目前選取的廚房機。");
  return <View style={{ gap: 12, paddingBottom: 14 }}>
    {button("‹　返回商品設置", back)}
    <Text style={{ color: C.ink, fontSize: 18, fontWeight: "900" }}>{isModifier ? "客製化設置" : "廚房單設置"}</Text>
    {isModifier ? <><Text style={{ color: C.ink, fontWeight: "800" }}>1. 選擇客製群組</Text>{groups.length ? <View style={{ flexDirection: "row", flexWrap: "wrap" }}>{groups.map((group) => chip(group.name, groupId === group.id, () => { setGroupId(group.id); setModifierCategory(""); setModifierProducts(products.filter((product) => product.groupIds.includes(group.id)).map((product) => product.id)); }))}</View> : <>{button("前往客製化管理新增群組", onManageModifiers)}<Text style={{ color: C.muted }}>目前尚無客製群組。</Text></>}{selectedGroup && <Text style={{ color: C.muted }}>{selectedGroup.required ? "必選" : "非必選"} · {selectedGroup.multi ? "可複選" : "單選"}</Text>}</> : null}
    {(!isModifier || selectedGroup) && <><Text style={{ color: C.ink, fontWeight: "800" }}>{isModifier ? "2. 選擇商品分類" : "2. 選擇商品分類"}</Text><View style={{ flexDirection: "row", flexWrap: "wrap" }}>{assignmentCategories.map((category) => chip(category.name, categoryId === category.id, () => setCategory(category.id)))}</View></>}
    {categoryId && (!isModifier || selectedGroup) && <><View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}><Text style={{ color: C.ink, fontWeight: "800" }}>3. 勾選商品 · {visible.length} 項</Text>{button(allSelected ? "取消全選" : "全選", toggleAll, false, !visible.length)}</View>{visible.length ? visible.map((product) => { const selected = productIds.includes(product.id); return <FeedbackPressable key={product.id} accessibilityRole="checkbox" accessibilityState={{ checked: selected }} onPress={() => setProductIds((ids) => selected ? ids.filter((id) => id !== product.id) : [...ids, product.id])} android_ripple={{ color: "#F3C6AF" }} style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 10, padding: 12, borderRadius: 10, borderWidth: selected ? 2 : 1, borderColor: selected ? C.orange : C.line, backgroundColor: selected ? C.pale : "white" }, pressed && { backgroundColor: "#F6E3D7", borderColor: C.orange, transform: [{ scale: 0.995 }] }]}>{checkbox(selected)}<View style={{ flex: 1 }}><Text style={{ color: C.ink, fontWeight: "800" }}>{product.name}</Text><Text style={{ color: C.muted, fontSize: 12 }}>{categoryLabel(product.categoryId)} · {product.price}</Text></View></FeedbackPressable>; }) : <Text style={{ color: C.muted }}>此分類目前沒有商品。</Text>}</>}
    {!isModifier && <><Text style={{ color: C.ink, fontWeight: "800" }}>4. 選擇廚房機（可複選）</Text>{kitchens.length ? <View style={{ flexDirection: "row", flexWrap: "wrap" }}>{kitchens.map((printer) => chip(printer.name, kitchenPrinters.includes(printer.id), () => setKitchenPrinters((ids) => ids.includes(printer.id) ? ids.filter((id) => id !== printer.id) : [...ids, printer.id])))}</View> : <>{button("前往打印機管理新增廚房機", onManagePrinters)}<Text style={{ color: C.muted }}>尚未設定廚房機；仍可選擇商品並保存空指派以解除現有指派。</Text></>}{!!kitchens.length && <Text style={{ color: C.muted }}>保存會將目前選取的廚房機新增至已勾選商品，既有其他機器指派不會移除；如需清除，請使用下方清除按鈕。</Text>}</>}
    {!!notice && <Text accessibilityLiveRegion="polite" style={{ color: notice.includes("失敗") ? C.orange : C.green, fontWeight: "700" }}>{notice}</Text>}
    {categoryId && button(busy ? "保存中…" : isModifier ? `套用客製化（${productIds.length} 項）` : `保存廚房機指派（${productIds.length} 項）`, saveAssignment, true, busy || !productIds.length || (isModifier && !groupId) || (!isModifier && !kitchenPrinters.length))}
    {!isModifier && categoryId && button("清除已勾選商品的廚房機指派", () => void runSave(() => onClearKitchen(kitchenProducts), "已清除所選商品的廚房機指派。"), false, busy || !kitchenProducts.length)}
  </View>;
}
