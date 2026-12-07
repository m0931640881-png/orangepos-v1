import { useEffect } from "react";
import QRCode from "react-native-qrcode-svg";
import { formatRocInvoicePeriod } from "@/lib/pos/einvoice-ui";
import { buildCode39Segments, type InvoicePrintData } from "@/lib/pos/einvoice-print";

const PRINT_STYLE_ID = "orangepos-einvoice-print-style";
const printStyles = `
@page { size: 57mm auto; margin: 0; }
.einvoice-print-root { width: 57mm; max-width: 100%; box-sizing: border-box; margin: 0 auto; padding: 2mm; background: #fff; color: #111; font-family: Arial, "Noto Sans TC", sans-serif; font-size: 9pt; line-height: 1.25; }
.einvoice-print-toolbar { display: flex; justify-content: center; padding: 10px 0; }
.einvoice-print-button { min-height: 44px; border: 0; border-radius: 9px; padding: 0 18px; background: #f15a24; color: #fff; font-size: 14px; font-weight: 800; cursor: pointer; }
.einvoice-paper { width: 100%; }
.einvoice-center { text-align: center; }
.einvoice-seller { font-size: 11pt; font-weight: 800; margin-bottom: 2mm; }
.einvoice-title { font-size: 12pt; font-weight: 900; letter-spacing: .4px; margin-bottom: 1mm; }
.einvoice-preview-mark { border: 1px solid #b54a24; color: #b54a24; font-weight: 900; font-size: 8pt; padding: 1mm; margin: 1mm 0 2mm; text-align: center; }
.einvoice-period { font-size: 9pt; margin-bottom: 2mm; }
.einvoice-rule { border-top: 1px dashed #222; margin: 1.5mm 0; }
.einvoice-row { display: flex; justify-content: space-between; gap: 2mm; margin: .7mm 0; }
.einvoice-label { flex: 1; }
.einvoice-value { text-align: right; overflow-wrap: anywhere; }
.einvoice-number { text-align: center; font-size: 13pt; font-weight: 900; letter-spacing: 1px; margin: 1mm 0; }
.einvoice-total { font-size: 12pt; font-weight: 900; }
.einvoice-lines { margin: 1.5mm 0; }
.einvoice-line { display: flex; justify-content: space-between; gap: 2mm; font-size: 8pt; margin: .5mm 0; }
.einvoice-line-name { flex: 1; overflow-wrap: anywhere; }
.einvoice-barcode { display: block; width: 100%; height: 13mm; margin: 2mm auto 0; }
.einvoice-barcode-text { text-align: center; font-size: 7pt; letter-spacing: .5px; }
.einvoice-qr-row { display: flex; justify-content: space-between; gap: 1mm; margin-top: 2mm; }
.einvoice-qr { width: 25mm; display: flex; flex-direction: column; align-items: center; gap: 1mm; font-size: 7pt; }
.einvoice-qr svg { max-width: 24mm; max-height: 24mm; }
.einvoice-footer { text-align: center; font-size: 7pt; margin-top: 2mm; }
@media print {
  html, body { width: 57mm !important; min-width: 57mm !important; margin: 0 !important; padding: 0 !important; background: #fff !important; }
  body * { visibility: hidden !important; }
  #einvoice-print-root, #einvoice-print-root * { visibility: visible !important; }
  #einvoice-print-root { position: fixed !important; left: 0 !important; top: 0 !important; width: 57mm !important; max-width: 57mm !important; margin: 0 !important; padding: 0 !important; background: #fff !important; }
  #einvoice-print-root .einvoice-print-toolbar { display: none !important; }
  #einvoice-print-root .einvoice-paper { width: 57mm !important; padding: 2mm !important; box-sizing: border-box !important; break-inside: avoid; }
  * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
}
`;

export function EInvoicePrintView({ invoice, preview = false, autoPrint = false }: { invoice: InvoicePrintData; preview?: boolean; autoPrint?: boolean }) {
  useEffect(() => {
    if (typeof document === "undefined" || typeof document.createElement !== "function" || !document.head) return;
    if (!document.getElementById(PRINT_STYLE_ID)) {
      const style = document.createElement("style");
      style.id = PRINT_STYLE_ID;
      style.textContent = printStyles;
      document.head.appendChild(style);
    }
  }, []);

  useEffect(() => {
    if (autoPrint && !preview && invoice.invoiceNumber.trim() && typeof window !== "undefined" && typeof window.print === "function") window.print();
  }, [autoPrint, preview, invoice.invoiceNumber]);

  const periodDate = new Date(invoice.issuedAt);
  const period = invoice.invoicePeriod || formatRocInvoicePeriod(Number.isNaN(periodDate.getTime()) ? new Date() : periodDate);
  const barcode = buildCode39Segments(invoice.barcodeString);
  const issueLabel = Number.isNaN(periodDate.getTime()) ? invoice.issuedAt : periodDate.toLocaleString("zh-TW", { hour12: false });

  const print = () => {
    if (!invoice.invoiceNumber.trim()) return;
    if (typeof window !== "undefined" && typeof window.print === "function") window.print();
  };

  return (
    <div>
      <div className="einvoice-print-toolbar">
        <button type="button" className="einvoice-print-button" onClick={print} disabled={!invoice.invoiceNumber.trim()}>
          {preview ? "列印 57mm 示意版面" : "列印電子發票證明聯"}
        </button>
      </div>
      <section id="einvoice-print-root" className="einvoice-print-root" aria-label="57mm 電子發票證明聯版面">
        <div className="einvoice-paper">
          {preview && <div className="einvoice-preview-mark">版面預覽 · 示意資料 · 非正式發票</div>}
          <div className="einvoice-center einvoice-seller">{invoice.sellerName || "營業人名稱"}</div>
          <div className="einvoice-center einvoice-title">電子發票證明聯</div>
          <div className="einvoice-center einvoice-period">{period}</div>
          <div className="einvoice-rule" />
          <div className="einvoice-center">發票號碼</div>
          <div className="einvoice-number">{invoice.invoiceNumber}</div>
          <div className="einvoice-row"><span className="einvoice-label">開立時間</span><span className="einvoice-value">{issueLabel}</span></div>
          <div className="einvoice-row"><span className="einvoice-label">隨機碼</span><span className="einvoice-value">{invoice.randomCode}</span></div>
          <div className="einvoice-rule" />
          {!!invoice.lines?.length && (
            <div className="einvoice-lines">
              {invoice.lines.map((line, index) => (
                <div className="einvoice-line" key={`${line.name}-${index}`}>
                  <span className="einvoice-line-name">{line.name} × {line.quantity}</span>
                  <span>{line.amount.toLocaleString("zh-TW")}</span>
                </div>
              ))}
            </div>
          )}
          <div className="einvoice-row einvoice-total"><span>總計金額</span><span>NT$ {invoice.totalAmount.toLocaleString("zh-TW")}</span></div>
          <div className="einvoice-rule" />
          <div className="einvoice-row"><span className="einvoice-label">賣方統編</span><span className="einvoice-value">{invoice.sellerTaxId || "—"}</span></div>
          {!!invoice.buyerTaxId?.trim() && <div className="einvoice-row"><span className="einvoice-label">買方統編</span><span className="einvoice-value">{invoice.buyerTaxId}</span></div>}
          {barcode ? (
            <svg className="einvoice-barcode" viewBox={`0 0 ${barcode.width} 48`} role="img" aria-label={`Code39 ${invoice.barcodeString}`} preserveAspectRatio="none">
              {barcode.segments.filter((segment) => segment.black).map((segment, index) => (
                <rect key={index} x={segment.x} y="0" width={segment.width} height="48" fill="#000" />
              ))}
            </svg>
          ) : <div className="einvoice-center">{invoice.barcodeString}</div>}
          <div className="einvoice-barcode-text">{invoice.barcodeString}</div>
          <div className="einvoice-qr-row">
            <div className="einvoice-qr">{invoice.leftQrString ? <QRCode value={invoice.leftQrString} size={92} /> : <span>左 QR 未提供</span>}<span>左 QR</span></div>
            <div className="einvoice-qr">{invoice.rightQrString ? <QRCode value={invoice.rightQrString} size={92} /> : <span>右 QR 未提供</span>}<span>右 QR</span></div>
          </div>
          <div className="einvoice-footer">請保存本證明聯</div>
        </div>
      </section>
    </div>
  );
}
