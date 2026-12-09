import * as XLSX from "xlsx";
import { getOrderStatus, returnedQuantity } from "./orders";
import { lineTotal, type Order } from "./types";

export const SALES_DOCUMENT_XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function dateText(value: Date): string {
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
}

function localDateTime(value: string): string {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString("zh-TW", { hour12: false }) : value;
}

function orderItemSummary(order: Order): string {
  return order.lines.map((line) => {
    const choices = line.choices.map((choice) => `${choice.optionName}${choice.quantity > 1 ? ` ×${choice.quantity}` : ""}`).join("、");
    return `${line.name} × ${line.quantity}${choices ? `（${choices}）` : ""}`;
  }).join("、");
}

function invoiceNumber(order: Order): string {
  const value = order.einvoice?.issueStatus === "issued" ? order.einvoice.invoiceNumber?.trim() ?? "" : "";
  return /^[A-Z]{2}\d{8}$/i.test(value) ? `${value.slice(0, 2)}-${value.slice(2)}` : value;
}

function invoiceMode(order: Order): string {
  const invoice = order.einvoice;
  if (!invoice) return "";
  return invoice.mode === "general" ? "一般列印"
    : invoice.mode === "carrier" ? "手機載具"
      : invoice.mode === "donation" ? "愛心捐贈"
        : invoice.mode === "business" ? "買方統編" : "未記錄";
}

function invoiceStatus(order: Order): string {
  const invoice = order.einvoice;
  if (!invoice) return "";
  if (invoice.issueStatus === "rejected") return "開立失敗";
  if (invoice.issueStatus === "unknown") return "開立結果不明";
  if (invoice.issueStatus === "issuing") return "開立中";
  if (invoice.voidStatus === "voided") return `已作廢${invoice.voidedAt ? `（${localDateTime(invoice.voidedAt)}）` : ""}`;
  if (invoice.voidStatus === "voiding") return "已開立／作廢中";
  if (invoice.voidStatus === "rejected") return "已開立／作廢失敗";
  if (invoice.voidStatus === "unknown") return "已開立／作廢結果不明";
  return "已開立";
}

export function getSalesDocumentFileName(startDate: Date, endDate: Date): string {
  return `orangepos-sales-${dateText(startDate)}-${dateText(endDate)}.xlsx`;
}

export function getSalesDocumentEmailSubject(startDate: Date, endDate: Date): string {
  return `橘點 POS 銷售單據｜${dateText(startDate)} 至 ${dateText(endDate)}`;
}

export function getSalesDocumentEmailBody(orders: Order[], startDate: Date, endDate: Date, statusFilter = "全部"): string {
  const total = orders.reduce((sum, order) => sum + order.subtotal, 0);
  return [
    `橘點 POS 銷售單據查詢：${dateText(startDate)} 至 ${dateText(endDate)}`,
    `單據狀態篩選：${statusFilter}`,
    `單據筆數：${orders.length}`,
    `訂單金額合計：NT$ ${total.toLocaleString("zh-TW")}`,
    "Excel 檔已保存至本機；請核對附件與收件人後自行確認寄出。",
  ].join("\n");
}

export function buildSalesDocumentWorkbook(orders: Order[], startDate: Date, endDate: Date, statusFilter = "全部"): Uint8Array {
  const workbook = XLSX.utils.book_new();
  workbook.Props = {
    Title: getSalesDocumentEmailSubject(startDate, endDate),
    Subject: "橘點 POS 銷售單據與商品明細",
    Author: "橘點 POS",
    CreatedDate: new Date(),
  };

  const summaryRows: (string | number)[][] = [
    ["橘點 POS 銷售單據查詢"],
    ["查詢起日", dateText(startDate)],
    ["查詢迄日（含）", dateText(endDate)],
    ["單據狀態篩選", statusFilter],
    ["報表產生時間", new Date().toLocaleString("zh-TW", { hour12: false })],
    ["單據筆數", orders.length],
    ["訂單金額合計（NT$）", orders.reduce((sum, order) => sum + order.subtotal, 0)],
    [],
    ["訂單編號", "狀態", "訂單型態", "桌號", "牌號", "訂購電話", "金額（NT$）"],
    ...orders.map((order) => [order.number, getOrderStatus(order), order.mode, order.tableName ?? "", order.pickupNumber ?? "", order.phoneNumber ?? "", order.subtotal]),
  ];
  const summarySheet = XLSX.utils.aoa_to_sheet(summaryRows);
  summarySheet["!cols"] = [{ wch: 30 }, { wch: 19 }, { wch: 18 }, { wch: 16 }, { wch: 14 }, { wch: 20 }, { wch: 18 }];
  for (let row = 9; row <= summaryRows.length; row += 1) {
    const amount = summarySheet[`G${row}`];
    if (amount) amount.z = "#,##0.00;[Red]-#,##0.00";
  }
  const summaryTotal = summarySheet["B7"];
  if (summaryTotal) summaryTotal.z = "#,##0.00;[Red]-#,##0.00";
  XLSX.utils.book_append_sheet(workbook, summarySheet, "查詢摘要");

  const orderRows: (string | number)[][] = [
    ["建立時間（本機）", "訂單編號", "狀態", "型態", "桌號", "牌號", "電話", "商品摘要", "付款方式與金額", "訂單金額（NT$）", "實收（NT$）", "找零（NT$）", "備註", "電子發票號碼", "開立方式", "發票狀態"],
    ...orders.map((order) => [
      localDateTime(order.createdAt),
      order.number,
      getOrderStatus(order),
      order.mode,
      order.tableName ?? "",
      order.pickupNumber ?? "",
      order.phoneNumber ?? "",
      orderItemSummary(order),
      order.payments.map((payment) => `${payment.method} ${payment.amount}`).join("／"),
      order.subtotal,
      order.received,
      order.change,
      order.note,
      invoiceNumber(order),
      invoiceMode(order),
      invoiceStatus(order),
    ]),
  ];
  if (orders.length === 0) orderRows.push(["", "此查詢期間沒有銷售單據"]);
  const orderSheet = XLSX.utils.aoa_to_sheet(orderRows);
  orderSheet["!cols"] = [{ wch: 24 }, { wch: 18 }, { wch: 14 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 18 }, { wch: 56 }, { wch: 32 }, { wch: 20 }, { wch: 18 }, { wch: 18 }, { wch: 36 }, { wch: 20 }, { wch: 14 }, { wch: 24 }];
  orderSheet["!autofilter"] = { ref: `A1:P${Math.max(1, orderRows.length)}` };
  for (let row = 2; row <= orderRows.length; row += 1) {
    for (const column of ["J", "K", "L"]) {
      const amount = orderSheet[`${column}${row}`];
      if (amount) amount.z = "#,##0.00;[Red]-#,##0.00";
    }
  }
  XLSX.utils.book_append_sheet(workbook, orderSheet, "銷售單據");

  const detailRows: (string | number)[][] = [
    ["訂單編號", "建立時間（本機）", "狀態", "商品", "數量", "單價（NT$）", "客製內容", "小計（NT$）", "已退數量", "電子發票號碼"],
    ...orders.flatMap((order) => order.lines.map((line) => [
      order.number,
      localDateTime(order.createdAt),
      getOrderStatus(order),
      line.name,
      line.quantity,
      line.unitPrice,
      line.choices.map((choice) => `${choice.optionName}${choice.quantity > 1 ? ` ×${choice.quantity}` : ""}`).join("、"),
      lineTotal(line),
      returnedQuantity(order, line.id),
      invoiceNumber(order),
    ])),
  ];
  if (detailRows.length === 1) detailRows.push(["", "", "", "此查詢期間沒有商品明細"]);
  const detailSheet = XLSX.utils.aoa_to_sheet(detailRows);
  detailSheet["!cols"] = [{ wch: 18 }, { wch: 24 }, { wch: 14 }, { wch: 28 }, { wch: 10 }, { wch: 16 }, { wch: 48 }, { wch: 18 }, { wch: 12 }, { wch: 20 }];
  detailSheet["!autofilter"] = { ref: `A1:J${Math.max(1, detailRows.length)}` };
  for (let row = 2; row <= detailRows.length; row += 1) {
    for (const column of ["F", "H"]) {
      const amount = detailSheet[`${column}${row}`];
      if (amount) amount.z = "#,##0.00;[Red]-#,##0.00";
    }
  }
  XLSX.utils.book_append_sheet(workbook, detailSheet, "商品明細");

  const output = XLSX.write(workbook, { bookType: "xlsx", type: "array", compression: true });
  return output instanceof ArrayBuffer ? new Uint8Array(output) : new Uint8Array(output as Uint8Array);
}
