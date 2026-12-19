import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import { useCallback, useEffect, useRef, useState } from "react";
import { AdaptiveText as Text } from "@/components/pos/AdaptiveTypography";
import { ScrollView, StyleSheet, View } from "react-native";
import { DateRangePicker } from "@/components/pos/DateRangePicker";
import { getOrderStatus, ORDER_FILTERS, remainingReturnQuantity, returnedQuantity } from "@/lib/pos/orders";
import { getLocalOrderById, queryLocalOrders } from "@/lib/pos/database";
import { emailSalesDocuments } from "@/lib/pos/sales-documents-email";
import { getDefaultSalesDocumentDateRange, getMaximumSalesDocumentEndDate, localDateStart } from "@/lib/pos/sales-documents-query";
import { buildSalesDocumentWorkbook, getSalesDocumentEmailBody, getSalesDocumentEmailSubject, getSalesDocumentFileName } from "@/lib/pos/sales-documents-workbook";
import { lineTotal, money } from "@/lib/pos/types";
import { orderDiscountAmount, orderPayableTotal } from "@/lib/pos/order-money";
import { saveCsvToUsb } from "@/lib/pos/usb-csv-storage";
import { sortOrderLinesByCategory, type PrinterReprintKind } from "@/lib/pos/printer-routing";
import type { Category, EmailRecipientGroups, Order, OrderStatus, Product } from "@/lib/pos/types";
import { canVoidConfirmedInvoice, hasCompleteInvoiceProof } from "@/lib/pos/einvoice-lifecycle";

type Filter = (typeof ORDER_FILTERS)[number];
type ReversalStatus = "已反結帳";
type SalesDocumentsProps = {
  categories: readonly Category[];
  emailGroups: EmailRecipientGroups;
  einvoiceAuthorized: boolean;
  products: readonly Product[];
  onStatusChange: (orderId: string) => Promise<void>;
  onItemReturn: (orderId: string, lineId: string) => Promise<void>;
  onReprint: (order: Order, kind: PrinterReprintKind) => Promise<void>;
  onReprintInvoice: (order: Order) => Promise<void>;
  onNotifyRemoteReady: (orderId: string) => Promise<void>;
};

const statusColors: Record<OrderStatus, { background: string; text: string }> = {
  待接單: { background: "#F1F1F1", text: "#555555" },
  已接單: { background: "#EAF2FF", text: "#315E9E" },
  已結帳: { background: "#E9F6F0", text: "#238060" },
  已反結帳: { background: "#FFF3E5", text: "#A35B17" },
  已退貨: { background: "#FCEDEE", text: "#B14E55" },
};

function orderTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("zh-TW", { hour12: true });
}

function orderClock(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleTimeString("zh-TW", { hour12: false, hour: "2-digit", minute: "2-digit" });
}

function displayInvoiceNumber(value?: string) {
  const invoiceNumber = value?.trim() ?? "";
  return /^[A-Z]{2}\d{8}$/i.test(invoiceNumber) ? `${invoiceNumber.slice(0, 2)}-${invoiceNumber.slice(2)}` : invoiceNumber || "未取得";
}

function invoiceModeText(mode?: NonNullable<Order["einvoice"]>["mode"]) {
  return mode === "general" ? "一般列印" : mode === "carrier" ? "手機載具" : mode === "donation" ? "愛心捐贈" : mode === "business" ? "買方統編" : "未記錄";
}

function invoiceStatusText(invoice: NonNullable<Order["einvoice"]>) {
  if (invoice.issueStatus === "rejected") return "開立失敗";
  if (invoice.issueStatus === "unknown") return "開立結果不明";
  if (invoice.issueStatus === "issuing") return "開立中";
  if (invoice.voidStatus === "voided") return `已作廢${invoice.voidedAt ? `（${orderTime(invoice.voidedAt)}）` : ""}`;
  if (invoice.voidStatus === "voiding") return "已開立／作廢中";
  if (invoice.voidStatus === "rejected") return "已開立／作廢失敗";
  if (invoice.voidStatus === "unknown") return "已開立／作廢結果不明";
  return "已開立";
}

function InvoiceBadge({ invoice }: { invoice: NonNullable<Order["einvoice"]> }) {
  const isIssued = invoice.issueStatus === "issued";
  const isVoided = isIssued && invoice.voidStatus === "voided";
  const label = invoice.issueStatus === "rejected"
    ? "發票未開立（異常）"
    : isIssued
      ? `發票 ${displayInvoiceNumber(invoice.invoiceNumber)}${isVoided ? "（已作廢）" : ""}`
      : invoice.issueStatus === "issuing" ? "發票開立中" : "發票狀態不明";
  const tone = invoice.issueStatus === "rejected" ? "error" : isVoided ? "voided" : isIssued ? "issued" : "pending";
  return <View style={[styles.invoiceBadge, tone === "error" ? styles.invoiceBadgeError : tone === "voided" ? styles.invoiceBadgeVoided : tone === "issued" ? styles.invoiceBadgeIssued : styles.invoiceBadgePending]}>
    <Text numberOfLines={1} style={[styles.invoiceBadgeText, tone === "error" ? styles.invoiceBadgeErrorText : tone === "voided" ? styles.invoiceBadgeVoidedText : tone === "issued" ? styles.invoiceBadgeIssuedText : styles.invoiceBadgePendingText]}>{label}</Text>
  </View>;
}

function quantityCount(order: Order) {
  return order.lines.reduce((sum, line) => sum + line.quantity, 0);
}

function orderContext(order: Order) {
  return [order.mode, order.tableName, order.phoneNumber ? `電話 ${order.phoneNumber}` : undefined, order.pickupNumber ? `牌號 ${order.pickupNumber}` : undefined]
    .filter(Boolean)
    .join(" · ");
}

function StatusBadge({ status }: { status: OrderStatus }) {
  const color = statusColors[status];
  return <View style={[styles.statusBadge, { backgroundColor: color.background }]}><Text style={[styles.statusText, { color: color.text }]}>{status}</Text></View>;
}

function ActionButton({ label, onPress, tone = "normal" }: { label: string; onPress: () => void; tone?: "normal" | "danger" }) {
  return <FeedbackPressable onPress={onPress} style={[styles.actionButton, tone === "danger" && styles.actionDanger]}><Text style={[styles.actionText, tone === "danger" && styles.actionDangerText]}>{label}</Text></FeedbackPressable>;
}

const EMAIL_SPLITTER = /[,;，；\n\r]+/;
const EMAIL_PATTERN = /^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?)+$/i;
const ORDER_PAGE_SIZE = 50;

export function SalesDocuments({ categories, emailGroups, einvoiceAuthorized, products, onStatusChange, onItemReturn, onReprint, onReprintInvoice, onNotifyRemoteReady }: SalesDocumentsProps) {
  const [filter, setFilter] = useState<Filter>("全部");
  const [dateRange, setDateRange] = useState(getDefaultSalesDocumentDateRange);
  const [orders, setOrders] = useState<Order[]>([]);
  const [totalOrders, setTotalOrders] = useState(0);
  const [queryLoading, setQueryLoading] = useState(false);
  const [queryError, setQueryError] = useState("");
  const [emailGroup, setEmailGroup] = useState<0 | 1>(0);
  const [exportBusy, setExportBusy] = useState(false);
  const [exportNotice, setExportNotice] = useState("");
  const [view, setView] = useState<"list" | "details" | "receipt" | "confirm">("list");
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [pendingStatus, setPendingStatus] = useState<ReversalStatus | null>(null);
  const [pendingItemReturnId, setPendingItemReturnId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [readyNotice, setReadyNotice] = useState("");
  const [readyNoticeOrderId, setReadyNoticeOrderId] = useState<string | null>(null);
  const [notifyingOrderId, setNotifyingOrderId] = useState<string | null>(null);
  const queryRequestRef = useRef(0);
  const loadedCountRef = useRef(0);
  const selectedOrder = orders.find((order) => order.id === selectedOrderId) ?? null;
  const today = localDateStart(new Date());
  const maximumEndDate = getMaximumSalesDocumentEndDate(dateRange.startDate);
  const maxEndDate = maximumEndDate < today ? maximumEndDate : today;
  const loadPage = useCallback(async (reset: boolean) => {
    const requestId = ++queryRequestRef.current;
    if (reset) {
      loadedCountRef.current = 0;
      setOrders([]);
      setTotalOrders(0);
    }
    setQueryLoading(true);
    setQueryError("");
    const startAt = localDateStart(dateRange.startDate);
    const endBefore = localDateStart(dateRange.endDate);
    endBefore.setDate(endBefore.getDate() + 1);
    try {
      const result = await queryLocalOrders({
        startAt: startAt.toISOString(),
        endBefore: endBefore.toISOString(),
        status: filter,
        offset: reset ? 0 : loadedCountRef.current,
        limit: ORDER_PAGE_SIZE,
      });
      if (requestId !== queryRequestRef.current) return;
      setOrders((current) => reset ? result.orders : [...current, ...result.orders]);
      loadedCountRef.current = (reset ? 0 : loadedCountRef.current) + result.orders.length;
      setTotalOrders(result.total);
    } catch (cause) {
      if (requestId === queryRequestRef.current) setQueryError(cause instanceof Error ? cause.message : "本機銷售單據查詢失敗。");
    } finally {
      if (requestId === queryRequestRef.current) setQueryLoading(false);
    }
  }, [dateRange, filter]);

  useEffect(() => { void loadPage(true); }, [loadPage]);

  const changeStartDate = (value: Date) => {
    const startDate = localDateStart(value);
    const maximum = getMaximumSalesDocumentEndDate(startDate);
    const endLimit = maximum < today ? maximum : today;
    setDateRange((current) => ({
      startDate,
      endDate: current.endDate < startDate ? startDate : current.endDate > endLimit ? endLimit : current.endDate,
    }));
    setExportNotice("");
  };

  const changeEndDate = (value: Date) => {
    setDateRange((current) => ({ ...current, endDate: localDateStart(value) }));
    setExportNotice("");
  };

  const createWorkbookAndEmail = async () => {
    if (exportBusy) return;
    const recipients = [...new Set(emailGroups[emailGroup].split(EMAIL_SPLITTER).map((entry) => entry.trim()).filter(Boolean))];
    const invalid = recipients.filter((recipient) => !EMAIL_PATTERN.test(recipient));
    const recipientNotice = invalid.length
      ? `收件組 ${emailGroup + 1} Email 格式不正確：${invalid.join("、")}`
      : recipients.length ? "" : `請先到「交接班營收」設定收件組 ${emailGroup + 1} 的 Email 地址`;
    const validRecipients = recipientNotice ? [] : recipients;

    setExportBusy(true);
    setExportNotice("");
    try {
      const startAt = localDateStart(dateRange.startDate);
      const endBefore = localDateStart(dateRange.endDate);
      endBefore.setDate(endBefore.getDate() + 1);
      const exportOrders: Order[] = [];
      let offset = 0;
      let exportTotal = 0;
      do {
        const page = await queryLocalOrders({
          startAt: startAt.toISOString(),
          endBefore: endBefore.toISOString(),
          status: filter,
          offset,
          limit: 200,
        });
        exportOrders.push(...page.orders);
        exportTotal = page.total;
        offset += page.orders.length;
        if (!page.orders.length) break;
      } while (offset < exportTotal);
      const fileName = getSalesDocumentFileName(dateRange.startDate, dateRange.endDate);
      const result = await emailSalesDocuments({
        fileName,
        bytes: buildSalesDocumentWorkbook(exportOrders, dateRange.startDate, dateRange.endDate, filter),
        recipients: validRecipients,
        subject: getSalesDocumentEmailSubject(dateRange.startDate, dateRange.endDate),
        body: getSalesDocumentEmailBody(exportOrders, dateRange.startDate, dateRange.endDate, filter),
      });
      setExportNotice(`${result}${recipientNotice ? ` ${recipientNotice}，未開啟郵件流程。` : ""} 本次依日期與單據狀態篩選 ${exportOrders.length} 筆。`);
    } catch (cause) {
      setExportNotice(`Excel 產生、保存或郵件流程未完成：${cause instanceof Error ? cause.message : "未知錯誤"}`);
    } finally {
      setExportBusy(false);
    }
  };

  const exportSalesCsvToUsb = async () => {
    if (exportBusy || queryLoading || queryError || dateRange.endDate < dateRange.startDate) return;
    setExportBusy(true);
    setExportNotice("");
    try {
      const startAt = localDateStart(dateRange.startDate);
      const endBefore = localDateStart(dateRange.endDate);
      endBefore.setDate(endBefore.getDate() + 1);
      const exportOrders: Order[] = [];
      let offset = 0;
      let exportTotal = 0;
      do {
        const page = await queryLocalOrders({ startAt: startAt.toISOString(), endBefore: endBefore.toISOString(), status: filter, offset, limit: 200 });
        exportOrders.push(...page.orders);
        exportTotal = page.total;
        offset += page.orders.length;
        if (!page.orders.length) break;
      } while (offset < exportTotal);

      const rows: (string | number)[][] = [["交易時間", "訂單編號", "訂單狀態", "用餐方式", "桌號", "電話", "取餐號", "來源", "商品名稱", "數量", "商品單價", "客製內容", "品項小計", "原始訂單金額", "整單折扣", "折扣後應收", "付款方式與金額", "備註"]];
      for (const order of exportOrders) {
        const created = new Date(order.createdAt);
        const createdLabel = Number.isFinite(created.getTime()) ? created.toLocaleString("zh-TW", { hour12: false }) : order.createdAt;
        const status = getOrderStatus(order);
        const payments = order.payments.map((payment) => `${payment.method} ${payment.amount}`).join("；");
        if (!order.lines.length) {
          rows.push([createdLabel, order.number, status, order.mode, order.tableName ?? "", order.phoneNumber ?? "", order.pickupNumber ?? "", order.source === "qr" ? "掃碼" : "前台", "", 0, "", "", 0, order.subtotal, orderDiscountAmount(order), orderPayableTotal(order), payments, order.note]);
          continue;
        }
        for (const line of order.lines) {
          const choices = line.choices.map((choice) => `${choice.groupName}：${choice.optionName}${choice.quantity > 1 ? ` ×${choice.quantity}` : ""}`).join("；");
          rows.push([createdLabel, order.number, status, order.mode, order.tableName ?? "", order.phoneNumber ?? "", order.pickupNumber ?? "", order.source === "qr" ? "掃碼" : "前台", line.name, line.quantity, line.unitPrice, choices, lineTotal(line), order.subtotal, orderDiscountAmount(order), orderPayableTotal(order), payments, order.note]);
        }
      }
      const dateStamp = (date: Date) => `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, "0")}${String(date.getDate()).padStart(2, "0")}`;
      const startName = dateStamp(dateRange.startDate);
      const endName = dateStamp(dateRange.endDate);
      const saved = await saveCsvToUsb(`OrangePOS_Sales_${startName}_${endName}.csv`, rows);
      setExportNotice(saved ? `${saved}。包含所選日期及狀態的 ${exportOrders.length} 筆訂單、逐筆商品明細。` : "已取消，CSV 未寫入。");
    } catch (cause) {
      setExportNotice(`銷售明細 CSV 匯出失敗：${cause instanceof Error ? cause.message : "未知錯誤"}`);
    } finally {
      setExportBusy(false);
    }
  };

  const openOrder = (order: Order, nextView: "details" | "receipt") => {
    setSelectedOrderId(order.id);
    setError("");
    setView(nextView);
  };

  const askForStatusChange = (status: ReversalStatus) => {
    setPendingStatus(status);
    setPendingItemReturnId(null);
    setError("");
    setView("confirm");
  };

  const askForItemReturn = (lineId: string) => {
    setPendingStatus(null);
    setPendingItemReturnId(lineId);
    setError("");
    setView("confirm");
  };

  const confirmStatusChange = async () => {
    if (!selectedOrder || busy || (!pendingStatus && !pendingItemReturnId)) return;
    setBusy(true);
    setError("");
    try {
      if (pendingItemReturnId) await onItemReturn(selectedOrder.id, pendingItemReturnId);
      else await onStatusChange(selectedOrder.id);
      const updatedOrder = await getLocalOrderById(selectedOrder.id);
      if (updatedOrder) setOrders((current) => current.some((order) => order.id === updatedOrder.id)
        ? current.map((order) => order.id === updatedOrder.id ? updatedOrder : order)
        : [updatedOrder, ...current]);
      setPendingStatus(null);
      setPendingItemReturnId(null);
      setView("details");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "本機單據更新失敗；原訂單與付款資料未變更。");
    } finally {
      setBusy(false);
    }
  };

  const notifyRemoteReady = async (order: Order) => {
    if (!order.remoteOrderId || order.readyNotifiedAt || notifyingOrderId) return;
    setNotifyingOrderId(order.id);
    setReadyNoticeOrderId(order.id);
    setReadyNotice("");
    setError("");
    try {
      await onNotifyRemoteReady(order.id);
      const updatedOrder = await getLocalOrderById(order.id);
      if (updatedOrder) setOrders((current) => current.map((item) => item.id === updatedOrder.id ? updatedOrder : item));
      setReadyNotice(`遠端訂單 ${order.remoteOrderId} 已通知取餐。`);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "通知取餐檔案寫入失敗，請確認共享資料夾授權。";
      setReadyNotice(message);
      setError(message);
    } finally { setNotifyingOrderId(null); }
  };

  const reprint = async (kind: PrinterReprintKind) => {
    if (!selectedOrder || busy) return;
    setBusy(true);
    setError("");
    try {
      await onReprint(selectedOrder, kind);
      setError(`${kind === "receipt" ? "收據" : kind === "kitchen" ? "廚房單" : "標籤"}補印任務已保存並派送；如設備離線，可至出單機管理重試。`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "補印任務建立失敗，請檢查出單機設定。");
    } finally {
      setBusy(false);
    }
  };

  const backToList = () => {
    setView("list");
    setSelectedOrderId(null);
    setPendingStatus(null);
    setPendingItemReturnId(null);
    setError("");
    void loadPage(true);
  };

  if (view !== "list" && selectedOrder) {
    const status = getOrderStatus(selectedOrder);
    const history = selectedOrder.statusHistory?.length
      ? selectedOrder.statusHistory
      : [{ status, changedAt: selectedOrder.createdAt }];

    if (view === "confirm" && (pendingStatus || pendingItemReturnId)) {
      const returningItem = pendingItemReturnId !== null;
      const returnLine = returningItem ? selectedOrder.lines.find((line) => line.id === pendingItemReturnId) : undefined;
      const returnQuantity = returnLine ? remainingReturnQuantity(selectedOrder, returnLine.id) : 0;
      const returnAmount = returnLine ? lineTotal({ ...returnLine, quantity: returnQuantity }) : 0;
      const invoiceToVoid = einvoiceAuthorized && canVoidConfirmedInvoice(selectedOrder.einvoice) ? selectedOrder.einvoice : undefined;
      const invoiceNumber = invoiceToVoid?.invoiceNumber ?? "";
      const displayInvoiceNumber = /^[A-Z]{2}\d{8}$/i.test(invoiceNumber) ? `${invoiceNumber.slice(0, 2)}-${invoiceNumber.slice(2)}` : invoiceNumber;
      const confirmationCopy = returningItem && returnLine
        ? `僅退回「${returnLine.name}」× ${returnQuantity}，金額 ${money(returnAmount)}；其他商品與訂單付款紀錄不變。`
        : invoiceToVoid
          ? `此訂單已開立電子發票（${displayInvoiceNumber}），反結帳將同步向加值中心作廢該張發票並退回帳務，確定執行嗎？`
          : "確定要將此筆訂單反結帳嗎？系統將退回本筆帳務紀錄，確定執行嗎？";
      const confirmationNote = invoiceToVoid
        ? "確認後會先保存反結帳狀態，再同步向服務商作廢電子發票；若服務商回應失敗，結果會保留在訂單中。"
        : "確認後只更新此裝置的退貨／單據紀錄，不會呼叫外部金流或發起退款。";
      return <View style={styles.subPage}>
        <FeedbackPressable onPress={() => { setPendingStatus(null); setPendingItemReturnId(null); setView("details"); }} style={styles.backButton}><Text style={styles.backText}>‹　返回訂單詳情</Text></FeedbackPressable>
        <View style={styles.confirmCard}>
          <Text style={styles.confirmTitle}>{returningItem ? "確認單品項退貨" : "確認反結帳"}</Text>
          <Text style={styles.confirmOrder}>訂單 #{selectedOrder.number}</Text>
          <Text style={styles.confirmCopy}>{confirmationCopy}</Text>
          <Text style={styles.confirmNote}>{confirmationNote}</Text>
          {error ? <Text style={styles.errorText}>{error}</Text> : null}
          <View style={styles.confirmActions}>
            <ActionButton label="取消" onPress={() => { setPendingStatus(null); setPendingItemReturnId(null); setView("details"); }} />
            <FeedbackPressable disabled={busy || (returningItem && (!returnLine || returnQuantity <= 0))} onPress={() => void confirmStatusChange()} style={[styles.confirmButton, busy && styles.disabled]}><Text style={styles.confirmButtonText}>{busy ? "儲存中…" : returningItem ? "確認退貨此品項" : "確認反結帳"}</Text></FeedbackPressable>
          </View>
        </View>
      </View>;
    }

    if (view === "receipt") {
      return <View style={styles.subPage}>
        <View style={styles.subPageHeader}><FeedbackPressable onPress={backToList} style={styles.backButton}><Text style={styles.backText}>‹　返回單據</Text></FeedbackPressable><Text style={styles.previewOnly}>預覽模式 · 不會列印</Text></View>
        <View style={styles.receiptPaper}>
          <Text style={styles.receiptBrand}>橘點 POS</Text>
          <Text style={styles.receiptTitle}>銷售單據</Text>
          <View style={styles.receiptDivider} />
          <Text style={styles.receiptMeta}>訂單 #{selectedOrder.number}</Text>
          <Text style={styles.receiptMeta}>{orderTime(selectedOrder.createdAt)}</Text>
          <Text style={styles.receiptMeta}>{orderContext(selectedOrder)}</Text>
          {selectedOrder.einvoice?.issueStatus === "issued" && selectedOrder.einvoice.invoiceNumber ? <>
            <Text style={styles.receiptInvoiceMeta}>電子發票：{displayInvoiceNumber(selectedOrder.einvoice.invoiceNumber)}</Text>
            {selectedOrder.einvoice.mode === "carrier" && selectedOrder.einvoice.carrierCode ? <Text style={styles.receiptMeta}>載具：{selectedOrder.einvoice.carrierCode}</Text> : null}
            {selectedOrder.einvoice.mode === "donation" && selectedOrder.einvoice.donationCode ? <Text style={styles.receiptMeta}>捐贈碼：{selectedOrder.einvoice.donationCode}</Text> : null}
            {selectedOrder.einvoice.mode === "business" && selectedOrder.einvoice.buyerTaxId ? <Text style={styles.receiptMeta}>統編：{selectedOrder.einvoice.buyerTaxId}</Text> : null}
          </> : null}
          <Text style={styles.receiptMeta}>狀態：{status}</Text>
          <View style={styles.receiptDivider} />
          {sortOrderLinesByCategory(selectedOrder.lines, products, categories).map((line, index) => <View key={`${line.id}-${index}`} style={styles.receiptLine}>
            <View style={styles.receiptLineInfo}>
              <Text style={styles.receiptProduct}>{line.name} × {line.quantity}{returnedQuantity(selectedOrder, line.id) > 0 ? ` · 已退 ${returnedQuantity(selectedOrder, line.id)}` : ""}</Text>
              {line.choices.map((choice, choiceIndex) => <Text key={`${choice.optionId}-${choiceIndex}`} style={styles.receiptChoice}>{choice.displayText ?? (choice.groupName ? `${choice.groupName}：${choice.optionName}` : choice.optionName)}{choice.quantity > 1 ? ` × ${choice.quantity}` : ""}</Text>)}
            </View>
            <Text style={styles.receiptAmount}>{money(lineTotal(line))}</Text>
          </View>)}
          <View style={styles.receiptDivider} />
          {orderDiscountAmount(selectedOrder) > 0 ? <><View style={styles.receiptTotalRow}><Text style={styles.receiptTotalLabel}>原始金額</Text><Text style={styles.receiptMeta}>{money(selectedOrder.subtotal)}</Text></View><View style={styles.receiptTotalRow}><Text style={styles.receiptTotalLabel}>整單折扣{selectedOrder.discountLabel ? `（${selectedOrder.discountLabel}）` : ""}</Text><Text style={styles.receiptMeta}>−{money(orderDiscountAmount(selectedOrder))}</Text></View></> : null}
          <View style={styles.receiptTotalRow}><Text style={styles.receiptTotalLabel}>實收應收</Text><Text style={styles.receiptTotal}>{money(orderPayableTotal(selectedOrder))}</Text></View>
          <Text style={styles.receiptMeta}>付款：{selectedOrder.payments.map((payment) => `${payment.method} ${money(payment.amount)}`).join("／") || "無付款紀錄"}</Text>
          <Text style={styles.receiptMeta}>實收 {money(selectedOrder.received)}　找零 {money(selectedOrder.change)}</Text>
          {selectedOrder.note ? <Text style={styles.receiptNote}>備註：{selectedOrder.note}</Text> : null}
        </View>
      </View>;
    }

    return <View style={styles.subPage}>
      <FeedbackPressable onPress={backToList} style={styles.backButton}><Text style={styles.backText}>‹　返回銷售單據</Text></FeedbackPressable>
      <View style={styles.detailCard}>
        <View style={styles.cardHeader}>
          <View style={styles.orderIcon}><Text style={styles.orderIconText}>▤</Text></View>
          <View style={styles.headerText}><Text style={styles.orderNumber}>#{selectedOrder.number}</Text><Text style={styles.metaText}>{orderTime(selectedOrder.createdAt)} · {orderContext(selectedOrder)}</Text></View>
          <StatusBadge status={status}/>
        </View>
        <Text style={styles.sectionTitle}>商品明細</Text>
        {selectedOrder.lines.map((line, index) => {
          const returned = returnedQuantity(selectedOrder, line.id);
          const remaining = remainingReturnQuantity(selectedOrder, line.id);
          return <View key={`${line.id}-${index}`} style={styles.itemDetailBlock}>
            <View style={styles.detailLine}>
              <View style={styles.lineInfo}><Text style={styles.productName}>{line.name} × {line.quantity}</Text>{line.choices.map((choice, choiceIndex) => <Text key={`${choice.optionId}-${choiceIndex}`} style={styles.choiceText}>{choice.displayText ?? (choice.groupName ? `${choice.groupName}：${choice.optionName}` : choice.optionName)}{choice.quantity > 1 ? ` × ${choice.quantity}` : ""}</Text>)}</View>
              <Text style={styles.lineAmount}>{money(lineTotal(line))}</Text>
            </View>
            {returned > 0 ? <Text style={styles.returnedText}>已退回 {returned}／{line.quantity}</Text> : null}
            {status === "已結帳" && remaining > 0 ? <FeedbackPressable style={styles.itemReturnButton} onPress={() => askForItemReturn(line.id)}><Text style={styles.itemReturnText}>↩　退貨此品項{remaining > 1 ? `（${remaining} 件）` : ""}</Text></FeedbackPressable> : null}
          </View>;
        })}
        {orderDiscountAmount(selectedOrder) > 0 ? <View style={styles.paymentRow}><Text style={styles.metaText}>原始金額／整單折扣{selectedOrder.discountLabel ? `（${selectedOrder.discountLabel}）` : ""}</Text><Text style={styles.paymentAmount}>{money(selectedOrder.subtotal)} ／ −{money(orderDiscountAmount(selectedOrder))}</Text></View> : null}<View style={styles.totalRow}><Text style={styles.totalLabel}>折扣後應收</Text><Text style={styles.totalAmount}>{money(orderPayableTotal(selectedOrder))}</Text></View>
        <Text style={styles.sectionTitle}>付款紀錄</Text>
        {selectedOrder.payments.length ? selectedOrder.payments.map((payment, index) => <View key={`${payment.method}-${index}`} style={styles.paymentRow}><Text style={styles.metaText}>{payment.method}</Text><Text style={styles.paymentAmount}>{money(payment.amount)}</Text></View>) : <Text style={styles.metaText}>無付款紀錄</Text>}
        <View style={styles.paymentRow}><Text style={styles.metaText}>實收／找零</Text><Text style={styles.paymentAmount}>{money(selectedOrder.received)} ／ {money(selectedOrder.change)}</Text></View>
        {selectedOrder.einvoice ? <View style={styles.invoiceDetailsCard}>
          <Text style={styles.invoiceDetailsTitle}>電子發票資訊</Text>
          <View style={styles.invoiceDetailsRow}><Text style={styles.invoiceDetailsLabel}>發票號碼</Text><Text style={styles.invoiceDetailsValue}>{displayInvoiceNumber(selectedOrder.einvoice.invoiceNumber)}</Text></View>
          <View style={styles.invoiceDetailsRow}><Text style={styles.invoiceDetailsLabel}>隨機碼</Text><Text style={styles.invoiceDetailsValue}>{selectedOrder.einvoice.randomCode || "—"}</Text></View>
          <View style={styles.invoiceDetailsRow}><Text style={styles.invoiceDetailsLabel}>開立方式</Text><Text style={styles.invoiceDetailsValue}>{invoiceModeText(selectedOrder.einvoice.mode)}</Text></View>
          {selectedOrder.einvoice.mode === "carrier" && selectedOrder.einvoice.carrierCode ? <View style={styles.invoiceDetailsRow}><Text style={styles.invoiceDetailsLabel}>手機載具</Text><Text style={styles.invoiceDetailsValue}>{selectedOrder.einvoice.carrierCode}</Text></View> : null}
          {selectedOrder.einvoice.mode === "donation" && selectedOrder.einvoice.donationCode ? <View style={styles.invoiceDetailsRow}><Text style={styles.invoiceDetailsLabel}>愛心捐贈碼</Text><Text style={styles.invoiceDetailsValue}>{selectedOrder.einvoice.donationCode}</Text></View> : null}
          {selectedOrder.einvoice.mode === "business" && selectedOrder.einvoice.buyerTaxId ? <View style={styles.invoiceDetailsRow}><Text style={styles.invoiceDetailsLabel}>買方統編</Text><Text style={styles.invoiceDetailsValue}>{selectedOrder.einvoice.buyerTaxId}</Text></View> : null}
          <View style={styles.invoiceDetailsRow}><Text style={styles.invoiceDetailsLabel}>發票狀態</Text><Text style={styles.invoiceDetailsValue}>{invoiceStatusText(selectedOrder.einvoice)}</Text></View>
          {selectedOrder.einvoice.lastMessage ? <Text style={styles.invoiceDetailsMessage}>{selectedOrder.einvoice.lastMessage}</Text> : null}
        </View> : null}
        {selectedOrder.note ? <Text style={styles.noteText}>備註：{selectedOrder.note}</Text> : null}
        {selectedOrder.itemReturns?.length ? <>
          <Text style={styles.sectionTitle}>品項退貨紀錄</Text>
          {selectedOrder.itemReturns.map((event, index) => <View key={`${event.lineId}-${event.returnedAt}-${index}`} style={styles.historyRow}><View style={[styles.historyDot, styles.returnHistoryDot]}/><Text style={styles.metaText}>{selectedOrder.lines.find((line) => line.id === event.lineId)?.name ?? "商品"} × {event.quantity}　{orderTime(event.returnedAt)}</Text></View>)}
        </> : null}
        <Text style={styles.sectionTitle}>狀態歷程</Text>
        {history.map((event, index) => <View key={`${event.status}-${event.changedAt}-${index}`} style={styles.historyRow}><View style={styles.historyDot}/><Text style={styles.metaText}>{event.status}　{orderTime(event.changedAt)}</Text></View>)}
        <View style={styles.detailActions}>
          {selectedOrder.remoteOrderId && status === "已結帳" ? <FeedbackPressable disabled={Boolean(selectedOrder.readyNotifiedAt) || notifyingOrderId === selectedOrder.id} onPress={() => void notifyRemoteReady(selectedOrder)} style={[styles.readyButton, (selectedOrder.readyNotifiedAt || notifyingOrderId === selectedOrder.id) && styles.disabled]}><Text style={styles.readyButtonText}>{selectedOrder.readyNotifiedAt ? "已通知取餐" : notifyingOrderId === selectedOrder.id ? "通知中…" : "通知取餐（餐點已準備好）"}</Text></FeedbackPressable> : null}
          <ActionButton label="▤　補印收據" onPress={() => void reprint("receipt")}/>
          <ActionButton label="☷　補印廚房單" onPress={() => void reprint("kitchen")}/>
          <ActionButton label="▧　補印標籤" onPress={() => void reprint("label")}/>
          {einvoiceAuthorized && selectedOrder.einvoice?.issueStatus === "issued" && selectedOrder.einvoice.voidStatus !== "voided" && hasCompleteInvoiceProof(selectedOrder.einvoice) ? <ActionButton label="▥　補印電子發票證明聯" onPress={() => void (async () => {
            if (busy) return;
            setBusy(true);
            setError("");
            try { await onReprintInvoice(selectedOrder); setError("電子發票證明聯 Raw ESC/POS 補印資料已送出。"); }
            catch (cause) { setError(cause instanceof Error ? cause.message : "電子發票證明聯補印失敗。"); }
            finally { setBusy(false); }
          })()}/>:null}
          {status === "已結帳" ? <ActionButton label="↶　反結帳" tone="danger" onPress={() => askForStatusChange("已反結帳")}/> : null}
          <ActionButton label="▣　單據預覽" onPress={() => setView("receipt")}/>
        </View>
        {readyNotice && readyNoticeOrderId === selectedOrder.id ? <Text accessibilityLiveRegion="polite" style={selectedOrder.readyNotifiedAt ? styles.readyNotice : styles.errorText}>{readyNotice}</Text> : null}
      </View>
    </View>;
  }

  return <View style={styles.listPage}>
    <View style={styles.queryPanel}>
      <View style={styles.queryHeading}><Text style={styles.queryTitle}>日期區間查詢</Text><Text style={styles.queryLimit}>最多三個月</Text></View>
      <DateRangePicker
        startDate={dateRange.startDate}
        endDate={dateRange.endDate}
        maxStartDate={today}
        minEndDate={dateRange.startDate}
        maxEndDate={maxEndDate}
        onStartDateChange={changeStartDate}
        onEndDateChange={changeEndDate}
      />
      <Text style={styles.querySummary}>符合條件 {totalOrders} 筆 · 已載入 {orders.length} 筆 · 狀態：{filter}</Text>
      {queryLoading ? <Text style={styles.exportNotice}>正在查詢本機符合條件的單據…</Text> : null}
      {queryError ? <Text style={styles.errorText}>查詢失敗：{queryError}</Text> : null}
    </View>
    <View style={styles.exportPanel}>
      <Text style={styles.exportTitle}>匯出目前篩選結果</Text>
      <View style={styles.recipientChoices}>{([0, 1] as const).map((index) => <FeedbackPressable key={index} accessibilityRole="button" accessibilityState={{ selected: emailGroup === index }} onPress={() => { setEmailGroup(index); setExportNotice(""); }} style={[styles.recipientChip, emailGroup === index && styles.recipientChipActive]}><Text style={[styles.recipientChipText, emailGroup === index && styles.recipientChipTextActive]}>收件組 {index + 1}</Text></FeedbackPressable>)}</View>
      <FeedbackPressable accessibilityRole="button" disabled={exportBusy || queryLoading} onPress={() => void createWorkbookAndEmail()} style={[styles.exportButton, (exportBusy || queryLoading) && styles.disabled]}><Text style={styles.exportButtonText}>{exportBusy ? "正在讀取查詢資料並產生 Excel…" : "產生 Excel、保存本機並寄送 Email"}</Text></FeedbackPressable>
      <FeedbackPressable accessibilityRole="button" disabled={exportBusy || queryLoading || Boolean(queryError)} onPress={() => void exportSalesCsvToUsb()} style={[styles.exportButton, (exportBusy || queryLoading || queryError) && styles.disabled]}><Text style={styles.exportButtonText}>{exportBusy ? "正在匯出 CSV…" : "匯出銷售明細 Excel（.csv）至 USB"}</Text></FeedbackPressable>
      {!!exportNotice && <Text accessibilityLiveRegion="polite" style={styles.exportNotice}>{exportNotice}</Text>}
      <Text style={styles.exportHint}>原生檔案保存於 App 文件區；Web 會下載到裝置。郵件由郵件 App／系統分享開啟；系統分享需手動填入收件人，Web 郵件草稿需手動附加檔案，請核對後自行寄出。</Text>
    </View>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterScroller} contentContainerStyle={styles.filterRow}>
      {ORDER_FILTERS.map((item) => <FeedbackPressable key={item} onPress={() => setFilter(item)} style={[styles.filterChip, filter === item && styles.filterChipActive]}><Text style={[styles.filterText, filter === item && styles.filterTextActive]}>{item}</Text></FeedbackPressable>)}
    </ScrollView>
    {orders.length ? orders.map((order) => {
      const status = getOrderStatus(order);
      const pickup = order.pickupNumber?.trim() || order.number;
      return <View key={order.id} style={styles.salesCard}>
        <FeedbackPressable accessibilityRole="button" accessibilityLabel={`牌號 ${pickup}，${order.mode}，${orderClock(order.createdAt)}，${quantityCount(order)} 件，${money(orderPayableTotal(order))}，${status}；點擊查看明細與操作`} onPress={() => openOrder(order, "details")} style={styles.salesStrip}>
          <View style={styles.stripPickup}><Text numberOfLines={1} style={styles.stripPickupText}>牌號 {pickup}</Text></View>
          <View style={styles.stripMeta}><Text numberOfLines={1} style={styles.stripMode}>{order.mode}</Text><Text style={styles.stripMinor}>{orderClock(order.createdAt)} · {quantityCount(order)} 件</Text>{order.einvoice ? <InvoiceBadge invoice={order.einvoice}/> : null}</View>
          <View style={styles.stripTotal}><Text numberOfLines={1} style={styles.stripAmount}>{money(orderPayableTotal(order))}</Text><StatusBadge status={status}/></View>
        </FeedbackPressable>
        {order.remoteOrderId && status === "已結帳" ? <FeedbackPressable disabled={Boolean(order.readyNotifiedAt) || notifyingOrderId === order.id} onPress={() => void notifyRemoteReady(order)} style={[styles.readyButton, (order.readyNotifiedAt || notifyingOrderId === order.id) && styles.disabled]}><Text style={styles.readyButtonText}>{order.readyNotifiedAt ? "已通知取餐" : notifyingOrderId === order.id ? "通知中…" : "通知取餐（餐點已準備好）"}</Text></FeedbackPressable> : null}
        {readyNotice && readyNoticeOrderId === order.id && order.remoteOrderId ? <Text accessibilityLiveRegion="polite" style={order.readyNotifiedAt ? styles.readyNotice : styles.errorText}>{readyNotice}</Text> : null}
      </View>;
    }) : !queryLoading && !queryError ? <View style={styles.emptyState}><Text style={styles.emptyTitle}>此條件沒有本機單據</Text><Text style={styles.emptyCopy}>{filter === "全部" ? "完成付款後，銷售單據會顯示在這裡；未收款掃碼單請至「掃碼訂單」。" : `目前沒有「${filter}」的銷售單據。未收款 QR 訂單請至「掃碼訂單」處理。`}</Text></View> : null}
    {orders.length < totalOrders ? <FeedbackPressable accessibilityRole="button" disabled={queryLoading} onPress={() => void loadPage(false)} style={[styles.loadMoreButton, queryLoading && styles.disabled]}><Text style={styles.loadMoreText}>{queryLoading ? "載入中…" : `載入更多（${orders.length}／${totalOrders}）`}</Text></FeedbackPressable> : null}
  </View>;
}

const styles = StyleSheet.create({
  listPage: { paddingVertical: 12, gap: 10 },
  queryPanel: { padding: 12, gap: 8, borderRadius: 14, borderWidth: 1, borderColor: "#EAE6E0", backgroundColor: "#FFFEFC" },
  queryHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  queryTitle: { color: "#29272A", fontSize: 15, fontWeight: "900" },
  queryLimit: { overflow: "hidden", color: "#CE4B1D", backgroundColor: "#FFF0E9", borderRadius: 20, paddingHorizontal: 9, paddingVertical: 5, fontSize: 10, fontWeight: "900" },
  querySummary: { color: "#77716C", fontSize: 11, fontWeight: "700" },
  loadMoreButton: { minHeight: 44, borderRadius: 11, borderWidth: 1, borderColor: "#E9E5DF", backgroundColor: "white", alignItems: "center", justifyContent: "center" },
  loadMoreText: { color: "#CE4B1D", fontSize: 13, fontWeight: "900" },
  exportPanel: { padding: 12, gap: 8, borderRadius: 14, borderWidth: 1, borderColor: "#F2C1A7", backgroundColor: "#FFF8F3" },
  exportTitle: { color: "#29272A", fontSize: 13, fontWeight: "900" },
  recipientChoices: { flexDirection: "row", gap: 8 },
  recipientChip: { minHeight: 34, paddingHorizontal: 12, borderRadius: 18, borderWidth: 1, borderColor: "#E9E5DF", backgroundColor: "white", alignItems: "center", justifyContent: "center" },
  recipientChipActive: { borderColor: "#CE4B1D", backgroundColor: "#FFF0E9" },
  recipientChipText: { color: "#77716C", fontSize: 11, fontWeight: "800" },
  recipientChipTextActive: { color: "#CE4B1D" },
  exportButton: { minHeight: 44, paddingHorizontal: 12, borderRadius: 10, backgroundColor: "#CE4B1D", alignItems: "center", justifyContent: "center" },
  exportButtonText: { color: "white", fontSize: 12, fontWeight: "900", textAlign: "center" },
  exportNotice: { color: "#8D401D", fontSize: 11, lineHeight: 16, fontWeight: "700" },
  exportHint: { color: "#77716C", fontSize: 10, lineHeight: 15 },
  filterScroller: { flexGrow: 0 },
  filterRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingBottom: 4 },
  filterChip: { minHeight: 42, paddingHorizontal: 16, borderRadius: 22, backgroundColor: "white", borderWidth: 1, borderColor: "#E9E5DF", alignItems: "center", justifyContent: "center" },
  filterChipActive: { backgroundColor: "#29272A", borderColor: "#29272A" },
  filterText: { color: "#77716C", fontWeight: "800", fontSize: 13 },
  filterTextActive: { color: "white" },
  salesStrip: { minHeight: 58, backgroundColor: "white", borderWidth: 1, borderColor: "#EAE6E0", borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6, marginBottom: 6, flexDirection: "row", alignItems: "center", gap: 8 },
  salesCard: { gap: 4, marginBottom: 6 },
  readyButton: { minHeight: 42, borderRadius: 10, backgroundColor: "#2F9B68", borderWidth: 1, borderColor: "#268356", alignItems: "center", justifyContent: "center", paddingHorizontal: 12 },
  readyButtonText: { color: "white", fontSize: 12, fontWeight: "900", textAlign: "center" },
  readyNotice: { color: "#238060", fontSize: 11, fontWeight: "800", paddingHorizontal: 3 },
  stripPickup: { minWidth: 96, maxWidth: "31%", justifyContent: "center" },
  stripPickupText: { color: "#29272A", fontSize: 15, fontWeight: "900" },
  stripMeta: { flex: 1, minWidth: 0, gap: 2 },
  stripMode: { color: "#45413E", fontSize: 11, fontWeight: "900" },
  stripMinor: { color: "#86817D", fontSize: 10 },
  invoiceBadge: { alignSelf: "flex-start", maxWidth: "100%", borderRadius: 16, paddingHorizontal: 8, paddingVertical: 3 },
  invoiceBadgeIssued: { backgroundColor: "#E7F5EE" },
  invoiceBadgeVoided: { backgroundColor: "#F0EEEE" },
  invoiceBadgeError: { backgroundColor: "#FFF0E8" },
  invoiceBadgePending: { backgroundColor: "#FFF7E5" },
  invoiceBadgeText: { fontSize: 10, fontWeight: "900" },
  invoiceBadgeIssuedText: { color: "#238060" },
  invoiceBadgeVoidedText: { color: "#77716C" },
  invoiceBadgeErrorText: { color: "#B64F35" },
  invoiceBadgePendingText: { color: "#9A6A16" },
  stripTotal: { alignItems: "flex-end", gap: 3, maxWidth: "34%" },
  stripAmount: { color: "#CE4B1D", fontSize: 14, fontWeight: "900" },
  cardHeader: { flexDirection: "row", alignItems: "center", gap: 12 },
  orderIcon: { width: 54, height: 54, borderRadius: 16, backgroundColor: "#FFF0E9", alignItems: "center", justifyContent: "center" },
  orderIconText: { color: "#CE4B1D", fontSize: 26, fontWeight: "700" },
  headerText: { flex: 1, minWidth: 0, gap: 3 },
  orderNumber: { color: "#29272A", fontSize: 19, fontWeight: "900" },
  metaText: { color: "#86817D", fontSize: 12, lineHeight: 18 },
  statusBadge: { borderRadius: 22, paddingHorizontal: 8, paddingVertical: 4, alignItems: "center", justifyContent: "center" },
  statusText: { fontSize: 9, fontWeight: "900" },
  summaryRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingTop: 2 },
  modeBadge: { minHeight: 34, paddingHorizontal: 15, borderRadius: 18, backgroundColor: "#F1F1F1", alignItems: "center", justifyContent: "center" },
  modeText: { color: "#45413E", fontSize: 13, fontWeight: "900" },
  itemRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  itemName: { flex: 1, color: "#393633", fontSize: 14 },
  itemAmount: { color: "#77716C", fontSize: 14 },
  listTotalRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderTopWidth: 1, borderColor: "#EAE6E0", paddingTop: 12 },
  totalLabel: { color: "#86817D", fontSize: 13 },
  totalAmount: { color: "#CE4B1D", fontSize: 21, fontWeight: "900" },
  actionRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingTop: 2 },
  actionButton: { flexGrow: 1, flexBasis: 145, minHeight: 46, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: "#E7E3DD", backgroundColor: "white", alignItems: "center", justifyContent: "center" },
  actionText: { color: "#29272A", fontSize: 13, fontWeight: "900", textAlign: "center" },
  actionDanger: { backgroundColor: "#FFF1F1", borderColor: "#FBE2E2" },
  actionDangerText: { color: "#AD5252" },
  emptyState: { minHeight: 180, alignItems: "center", justifyContent: "center", padding: 22 },
  emptyTitle: { color: "#29272A", fontSize: 18, fontWeight: "900", marginBottom: 8 },
  emptyCopy: { color: "#86817D", fontSize: 13, textAlign: "center", lineHeight: 20 },
  subPage: { paddingVertical: 10, gap: 12 },
  backButton: { alignSelf: "flex-start", paddingVertical: 6, paddingHorizontal: 2 },
  backText: { color: "#CE4B1D", fontSize: 14, fontWeight: "900" },
  detailCard: { backgroundColor: "white", borderWidth: 1, borderColor: "#EAE6E0", borderRadius: 18, padding: 16, gap: 10 },
  sectionTitle: { color: "#29272A", fontSize: 14, fontWeight: "900", marginTop: 8 },
  itemDetailBlock: { gap: 5 },
  returnedText: { color: "#AD5252", fontSize: 11, fontWeight: "800" },
  itemReturnButton: { alignSelf: "flex-start", minHeight: 34, paddingHorizontal: 12, borderRadius: 10, backgroundColor: "#FFF1F1", justifyContent: "center" },
  itemReturnText: { color: "#AD5252", fontSize: 12, fontWeight: "900" },
  detailLine: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 10, borderBottomWidth: 1, borderColor: "#F0ECE7", paddingBottom: 8 },
  lineInfo: { flex: 1, gap: 3 },
  productName: { color: "#393633", fontSize: 14, fontWeight: "700" },
  choiceText: { color: "#86817D", fontSize: 12 },
  lineAmount: { color: "#77716C", fontSize: 14 },
  totalRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 8 },
  paymentRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 5 },
  paymentAmount: { color: "#393633", fontSize: 13, fontWeight: "800" },
  invoiceDetailsCard: { marginTop: 5, padding: 12, gap: 7, borderRadius: 12, borderWidth: 1, borderColor: "#D9EDE3", backgroundColor: "#F4FBF7" },
  invoiceDetailsTitle: { color: "#238060", fontSize: 14, fontWeight: "900", marginBottom: 2 },
  invoiceDetailsRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 12 },
  invoiceDetailsLabel: { color: "#77716C", fontSize: 12, fontWeight: "700" },
  invoiceDetailsValue: { flex: 1, color: "#393633", fontSize: 12, fontWeight: "800", textAlign: "right" },
  invoiceDetailsMessage: { color: "#A64B37", fontSize: 11, lineHeight: 16 },
  noteText: { color: "#77716C", fontSize: 12, marginTop: 4 },
  historyRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 3 },
  historyDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: "#268365" },
  returnHistoryDot: { backgroundColor: "#AD5252" },
  detailActions: { flexDirection: "row", flexWrap: "wrap", gap: 8, borderTopWidth: 1, borderColor: "#EAE6E0", paddingTop: 12, marginTop: 6 },
  subPageHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  previewOnly: { color: "#238060", fontSize: 11, fontWeight: "800" },
  receiptPaper: { backgroundColor: "white", borderWidth: 1, borderColor: "#EAE6E0", borderRadius: 12, padding: 22, maxWidth: 560, width: "100%", alignSelf: "center", gap: 7 },
  receiptBrand: { color: "#CE4B1D", fontSize: 17, fontWeight: "900", textAlign: "center" },
  receiptTitle: { color: "#29272A", fontSize: 19, fontWeight: "900", textAlign: "center", marginBottom: 6 },
  receiptDivider: { height: 1, backgroundColor: "#EAE6E0", marginVertical: 6 },
  receiptMeta: { color: "#55514D", fontSize: 12 },
  receiptInvoiceMeta: { color: "#238060", fontSize: 12, fontWeight: "900" },
  receiptLine: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 10, paddingVertical: 4 },
  receiptLineInfo: { flex: 1, gap: 3 },
  receiptProduct: { color: "#393633", fontSize: 13, fontWeight: "800" },
  receiptChoice: { color: "#86817D", fontSize: 11 },
  receiptAmount: { color: "#55514D", fontSize: 12 },
  receiptTotalRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  receiptTotalLabel: { color: "#77716C", fontSize: 13 },
  receiptTotal: { color: "#CE4B1D", fontSize: 20, fontWeight: "900" },
  receiptNote: { color: "#55514D", fontSize: 12, marginTop: 6 },
  confirmCard: { backgroundColor: "white", borderWidth: 1, borderColor: "#EAE6E0", borderRadius: 18, padding: 20, gap: 12 },
  confirmTitle: { color: "#29272A", fontSize: 20, fontWeight: "900" },
  confirmOrder: { color: "#CE4B1D", fontSize: 16, fontWeight: "800" },
  confirmCopy: { color: "#393633", fontSize: 14, lineHeight: 21 },
  confirmNote: { color: "#77716C", fontSize: 12, lineHeight: 19, backgroundColor: "#FFF8EF", padding: 12, borderRadius: 10 },
  errorText: { color: "#B14E55", fontSize: 12, fontWeight: "700" },
  confirmActions: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4 },
  confirmButton: { flexGrow: 1, minHeight: 46, minWidth: 170, paddingHorizontal: 16, backgroundColor: "#CE4B1D", borderRadius: 12, alignItems: "center", justifyContent: "center" },
  confirmButtonText: { color: "white", fontSize: 14, fontWeight: "900" },
  disabled: { opacity: 0.55 },
});
