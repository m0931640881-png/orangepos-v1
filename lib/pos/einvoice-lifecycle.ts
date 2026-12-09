import type { ElectronicInvoiceOrderSnapshot } from "./types";
import { buildInvoiceBarcodeString } from "./einvoice-proof";

export function createPendingInvoiceSnapshot(
  provider: ElectronicInvoiceOrderSnapshot["provider"],
  environment: ElectronicInvoiceOrderSnapshot["environment"],
): ElectronicInvoiceOrderSnapshot {
  return { provider, environment, issueStatus: "issuing", voidStatus: "not-requested" };
}

/** Only an invoice with a confirmed issue response may trigger a void request. */
export function canVoidConfirmedInvoice(
  invoice: ElectronicInvoiceOrderSnapshot | undefined,
): invoice is ElectronicInvoiceOrderSnapshot & { issueStatus: "issued"; invoiceNumber: string; issuedAt: string } {
  if (!invoice || invoice.issueStatus !== "issued" || !invoice.invoiceNumber?.trim() || !invoice.issuedAt?.trim()) return false;
  return invoice.voidStatus !== "voiding" && invoice.voidStatus !== "voided" && invoice.voidStatus !== "unknown";
}

export function hasCompleteInvoiceProof(
  invoice: Pick<ElectronicInvoiceOrderSnapshot, "invoiceNumber" | "issuedAt" | "sellerName" | "sellerTaxId" | "randomCode" | "barcodeString" | "leftQrString" | "rightQrString">,
): boolean {
  let expectedBarcode = "";
  try {
    expectedBarcode = buildInvoiceBarcodeString(invoice.invoiceNumber ?? "", invoice.issuedAt ?? "", invoice.randomCode ?? "");
  } catch {
    return false;
  }
  const actualBarcode = (invoice.barcodeString ?? "").trim().toUpperCase().replaceAll("*", "");
  return Boolean(
    invoice.invoiceNumber?.trim()
    && invoice.issuedAt?.trim()
    && Number.isFinite(new Date(invoice.issuedAt).getTime())
    && invoice.sellerName?.trim()
    && /^\d{8}$/.test(invoice.sellerTaxId?.trim() ?? "")
    && /^\d{4}$/.test(invoice.randomCode?.trim() ?? "")
    && actualBarcode === expectedBarcode
    && invoice.leftQrString?.trim().startsWith(invoice.invoiceNumber.trim())
    && invoice.rightQrString?.trim().startsWith("**"),
  );
}
