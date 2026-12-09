export type InvoiceMode = "general" | "carrier" | "donation" | "business";

export type InvoiceCheckoutDraft = {
  mode: InvoiceMode;
  carrierCode: string;
  donationCode: string;
  buyerTaxId: string;
  buyerName: string;
  buyerAddress: string;
  buyerPhone: string;
  buyerEmail: string;
};

export const createInvoiceCheckoutDraft = (): InvoiceCheckoutDraft => ({
  mode: "general",
  carrierCode: "",
  donationCode: "",
  buyerTaxId: "",
  buyerName: "",
  buyerAddress: "",
  buyerPhone: "",
  buyerEmail: "",
});

export const normalizeCarrierCode = (value: string) => value.trim().toUpperCase();

export function validateInvoiceCheckoutDraft(draft: InvoiceCheckoutDraft, _provider?: "ecpay" | "amego"): string | null {
  if (draft.mode === "carrier" && !/^\/[0-9A-Z.+-]{7}$/.test(normalizeCarrierCode(draft.carrierCode))) {
    return "手機條碼須以 / 開頭，並輸入共 8 碼（英數字或 +、-、.）。";
  }
  if (draft.mode === "donation" && !/^\d{1,16}$/.test(draft.donationCode.trim())) {
    return "請輸入有效的數字愛心碼。";
  }
  if (draft.mode === "business" && !/^\d{8}$/.test(draft.buyerTaxId.trim())) {
    return "買方統一編號必須是 8 碼數字。";
  }
  return null;
}

export const invoiceRequiresPaper = (mode: InvoiceMode) => mode === "general" || mode === "business";

export function formatRocInvoicePeriod(date: Date): string {
  const year = date.getFullYear() - 1911;
  const period = Math.ceil((date.getMonth() + 1) / 2);
  return `${year}年${period}期`;
}
