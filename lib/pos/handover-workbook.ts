import * as XLSX from "xlsx";
import type { HandoverReport } from "./revenue";

export const XLSX_MIME_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function formatLocalDateTime(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return iso;
  return date.toLocaleString("zh-TW", { hour12: false });
}

function localDateCode(iso: string): string {
  const date = new Date(iso);
  return `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, "0")}${String(date.getDate()).padStart(2, "0")}`;
}

export function getHandoverFileName(report: HandoverReport): string {
  return `orangepos-handover-${report.period}-${localDateCode(report.startAt)}.xlsx`;
}

export function getHandoverEmailSubject(report: HandoverReport): string {
  return `橘點 POS 交接班營收報表｜${report.periodLabel}`;
}

export function getHandoverEmailBody(report: HandoverReport): string {
  return [
    `橘點 POS 交接班營收報表：${report.periodLabel}`,
    `掃碼訂單金額：NT$ ${report.qrSalesAmount.toLocaleString("zh-TW")}`,
    `前台訂單金額：NT$ ${report.posSalesAmount.toLocaleString("zh-TW")}`,
    `總銷售金額：NT$ ${report.salesAmount.toLocaleString("zh-TW")}`,
    `已結帳訂單數：${report.settledOrderCount}`,
    "本期各商品銷售數量與金額：",
    ...(report.productSales.length
      ? report.productSales.map((product) => `${product.productName}：${product.quantity} 件，總金額 NT$ ${product.totalAmount.toLocaleString("zh-TW")}`)
      : ["（本期無商品銷售）"]),
    `交接班記錄次數：${report.handoverCount}`,
    ...(report.shiftSalesAmount === undefined ? [] : [
      `本班掃碼訂單金額：NT$ ${(report.shiftQrSalesAmount ?? 0).toLocaleString("zh-TW")}`,
      `本班前台訂單金額：NT$ ${(report.shiftPosSalesAmount ?? 0).toLocaleString("zh-TW")}`,
      `本班總銷售金額：NT$ ${report.shiftSalesAmount.toLocaleString("zh-TW")}`,
    ]),
    ...(report.shiftNetRevenue === undefined ? [] : [`本班淨營收：NT$ ${report.shiftNetRevenue.toLocaleString("zh-TW")}`]),
    ...(report.shiftProductSales === undefined ? [] : [
      "本班各商品銷售數量與金額：",
      ...(report.shiftProductSales.length
        ? report.shiftProductSales.map((product) => `${product.productName}：${product.quantity} 件，總金額 NT$ ${product.totalAmount.toLocaleString("zh-TW")}`)
        : ["（本班無商品銷售）"]),
    ]),
    "當班人員出勤紀錄：",
    ...report.handoverRecords.flatMap((record) => (record.attendanceDetails ?? []).map((attendance) =>
      `${formatLocalDateTime(record.recordedAt)} · ${attendance.employeeName}：${attendance.clockIn} ~ ${attendance.clockOut}`,
    )),
    `反結帳金額：NT$ ${report.reversalAmount.toLocaleString("zh-TW")}`,
    `品項退貨金額：NT$ ${report.itemReturnAmount.toLocaleString("zh-TW")}`,
    `淨營收：NT$ ${report.netRevenue.toLocaleString("zh-TW")}`,
    "",
    "逐商品銷售彙總、交班商品及出勤明細請參閱附件 Excel 活頁簿。",
  ].join("\n");
}

export function buildHandoverWorkbook(report: HandoverReport): Uint8Array {
  const workbook = XLSX.utils.book_new();
  workbook.Props = {
    Title: getHandoverEmailSubject(report),
    Subject: "橘點 POS 交接班營收摘要與事件明細",
    Author: "橘點 POS",
    CreatedDate: new Date(),
  };

  const summaryRows: (string | number)[][] = [
    ["橘點 POS 交接班營收報表"],
    ["統計期間", report.periodLabel],
    ["期間開始（本機時間）", formatLocalDateTime(report.startAt)],
    ["期間結束（不含，本機時間）", formatLocalDateTime(report.endAt)],
    ["報表產生時間", new Date().toLocaleString("zh-TW", { hour12: false })],
    ["交接班記錄次數", report.handoverCount],
    ["掃碼訂單金額（NT$）", report.qrSalesAmount],
    ["前台訂單金額（NT$）", report.posSalesAmount],
    ["總銷售金額（NT$）", report.salesAmount],
    ...(report.shiftQrSalesAmount === undefined ? [] : [["本班掃碼訂單金額（NT$）", report.shiftQrSalesAmount] as (string | number)[]]),
    ...(report.shiftPosSalesAmount === undefined ? [] : [["本班前台訂單金額（NT$）", report.shiftPosSalesAmount] as (string | number)[]]),
    ...(report.shiftSalesAmount === undefined ? [] : [["本班總銷售金額（NT$）", report.shiftSalesAmount] as (string | number)[]]),
    ...(report.shiftNetRevenue === undefined ? [] : [["本班淨營收（NT$）", report.shiftNetRevenue] as (string | number)[]]),
    [],
    ["已結帳訂單數", report.settledOrderCount],
    ["商品銷售明細", "詳見「商品銷售彙總」與「交班商品明細」工作表"],
    ["反結帳金額（NT$）", report.reversalAmount],
    ["反結帳筆數", report.reversalCount],
    ["品項退貨金額（NT$）", report.itemReturnAmount],
    ["淨營收（NT$）", report.netRevenue],
    ["計算說明", "銷售依訂單建立時間；反結帳依狀態歷程時間；品項退貨依退貨事件時間。金額以 NT$ 計。"],
  ];
  const summarySheet = XLSX.utils.aoa_to_sheet(summaryRows);
  summarySheet["!cols"] = [{ wch: 32 }, { wch: 68 }];
  for (let rowIndex = 0; rowIndex < summaryRows.length; rowIndex += 1) {
    const label = summaryRows[rowIndex]?.[0];
    if (typeof label !== "string" || !label.includes("NT$") && label !== "本班淨營收（NT$）") continue;
    const cell = summarySheet[`B${rowIndex + 1}`];
    if (cell) cell.z = "#,##0.00;[Red]-#,##0.00";
  }
  XLSX.utils.book_append_sheet(workbook, summarySheet, "交接班摘要");

  const productRows: (string | number)[][] = [
    ["商品名稱", "商品 ID", "銷售數量（件）", "商品總金額（NT$）"],
    ...report.productSales.map((product) => [product.productName, product.productId, product.quantity, product.totalAmount]),
  ];
  if (report.productSales.length === 0) productRows.push(["本期間無商品銷售", "", 0, 0]);
  const productSheet = XLSX.utils.aoa_to_sheet(productRows);
  productSheet["!cols"] = [{ wch: 32 }, { wch: 28 }, { wch: 18 }, { wch: 24 }];
  productSheet["!autofilter"] = { ref: `A1:D${productRows.length}` };
  for (let rowNumber = 2; rowNumber <= productRows.length; rowNumber += 1) {
    const amountCell = productSheet[`D${rowNumber}`];
    if (amountCell) amountCell.z = "#,##0.00;[Red]-#,##0.00";
  }
  XLSX.utils.book_append_sheet(workbook, productSheet, "商品銷售彙總");

  const detailRows: (string | number)[][] = [
    ["時間（本機）", "事件", "訂單編號", "品項／事件內容", "數量", "金額（NT$；調整為負數）", "訂單來源"],
    ...report.events.map((event) => [
      formatLocalDateTime(event.occurredAt),
      event.kind,
      event.orderNumber,
      event.description,
      event.quantity,
      event.amount,
      event.source === "qr" ? "掃碼訂單" : "前台訂單",
    ]),
  ];
  if (report.events.length === 0) detailRows.push(["", "本期間無交易事件", "", "", 0, 0, ""]);
  const detailSheet = XLSX.utils.aoa_to_sheet(detailRows);
  detailSheet["!cols"] = [{ wch: 24 }, { wch: 16 }, { wch: 18 }, { wch: 58 }, { wch: 12 }, { wch: 28 }, { wch: 16 }];
  detailSheet["!autofilter"] = { ref: `A1:G${detailRows.length}` };
  for (let rowNumber = 2; rowNumber <= detailRows.length; rowNumber += 1) {
    const amountCell = detailSheet[`F${rowNumber}`];
    if (amountCell) amountCell.z = "#,##0.00;[Red]-#,##0.00";
  }
  XLSX.utils.book_append_sheet(workbook, detailSheet, "交易明細");

  const handoverRows: (string | number)[][] = [
    ["序號", "記錄時間（本機）", "當次所選報表區間", "掃碼訂單金額（NT$）", "前台訂單金額（NT$）", "總銷售金額（NT$）"],
    ...report.handoverRecords.map((record, index) => [
      index + 1,
      formatLocalDateTime(record.recordedAt),
      record.reportLabel,
      record.qrSalesAmount ?? "",
      record.posSalesAmount ?? "",
      record.totalSalesAmount ?? "",
    ]),
  ];
  if (report.handoverRecords.length === 0) handoverRows.push(["", "本期間尚無交接班記錄", "", "", "", ""]);
  const handoverSheet = XLSX.utils.aoa_to_sheet(handoverRows);
  handoverSheet["!cols"] = [{ wch: 10 }, { wch: 26 }, { wch: 24 }, { wch: 22 }, { wch: 22 }, { wch: 22 }];
  handoverSheet["!autofilter"] = { ref: `A1:F${handoverRows.length}` };
  for (let rowNumber = 2; rowNumber <= handoverRows.length; rowNumber += 1) {
    for (const column of ["D", "E", "F"]) {
      const amountCell = handoverSheet[`${column}${rowNumber}`];
      if (amountCell && typeof amountCell.v === "number") amountCell.z = "#,##0.00;[Red]-#,##0.00";
    }
  }
  XLSX.utils.book_append_sheet(workbook, handoverSheet, "交接班記錄");

  const handoverProductRows: (string | number)[][] = [
    ["交班序號", "記錄時間（本機）", "當次所選報表區間", "商品 ID", "商品名稱", "銷售數量（件）", "商品總金額（NT$）"],
  ];
  report.handoverRecords.forEach((record, index) => {
    const prefix = [index + 1, formatLocalDateTime(record.recordedAt), record.reportLabel];
    if (record.productSales === undefined) {
      handoverProductRows.push([...prefix, "", "舊記錄未保存逐商品明細", "", ""]);
    } else if (record.productSales.length === 0) {
      handoverProductRows.push([...prefix, "", "本班無商品銷售", 0, 0]);
    } else {
      for (const product of record.productSales) {
        handoverProductRows.push([...prefix, product.productId, product.productName, product.quantity, product.totalAmount]);
      }
    }
  });
  if (report.handoverRecords.length === 0) handoverProductRows.push(["", "本期間尚無交接班記錄", "", "", "", "", ""]);
  const handoverProductSheet = XLSX.utils.aoa_to_sheet(handoverProductRows);
  handoverProductSheet["!cols"] = [{ wch: 12 }, { wch: 26 }, { wch: 24 }, { wch: 28 }, { wch: 32 }, { wch: 18 }, { wch: 24 }];
  handoverProductSheet["!autofilter"] = { ref: `A1:G${handoverProductRows.length}` };
  for (let rowNumber = 2; rowNumber <= handoverProductRows.length; rowNumber += 1) {
    const amountCell = handoverProductSheet[`G${rowNumber}`];
    if (amountCell && typeof amountCell.v === "number") amountCell.z = "#,##0.00;[Red]-#,##0.00";
  }
  XLSX.utils.book_append_sheet(workbook, handoverProductSheet, "交班商品明細");

  const attendanceRows: (string | number)[][] = [
    ["交班序號", "交班時間（本機）", "員工姓名", "上班時間", "下班時間"],
  ];
  report.handoverRecords.forEach((record, index) => {
    for (const attendance of record.attendanceDetails ?? []) {
      attendanceRows.push([index + 1, formatLocalDateTime(record.recordedAt), attendance.employeeName, attendance.clockIn, attendance.clockOut]);
    }
  });
  if (attendanceRows.length === 1) attendanceRows.push(["", "本期間尚無出勤快照", "", "", ""]);
  const attendanceSheet = XLSX.utils.aoa_to_sheet(attendanceRows);
  attendanceSheet["!cols"] = [{ wch: 12 }, { wch: 26 }, { wch: 24 }, { wch: 16 }, { wch: 16 }];
  attendanceSheet["!autofilter"] = { ref: `A1:E${attendanceRows.length}` };
  XLSX.utils.book_append_sheet(workbook, attendanceSheet, "交班人員出勤");

  const output = XLSX.write(workbook, { bookType: "xlsx", type: "array", compression: true });
  return output instanceof ArrayBuffer ? new Uint8Array(output) : new Uint8Array(output as Uint8Array);
}
