import type { ElectronicInvoiceOrderSnapshot } from "./types";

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
  return Boolean(
    invoice.invoiceNumber?.trim()
    && invoice.issuedAt?.trim()
    && Number.isFinite(new Date(invoice.issuedAt).getTime())
    && invoice.sellerName?.trim()
    && /^\d{8}$/.test(invoice.sellerTaxId?.trim() ?? "")
    && /^\d{4}$/.test(invoice.randomCode?.trim() ?? "")
    && invoice.barcodeString?.trim()
    && invoice.leftQrString?.trim()
    && invoice.rightQrString?.trim(),
  );
}
