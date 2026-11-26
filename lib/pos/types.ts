export type Category = { id: string; name: string; color: string; sort: number };
export type Option = { id: string; name: string; price: number };
export type ModifierGroup = { id: string; name: string; required: boolean; multi: boolean; options: Option[] };
export type Product = { id: string; name: string; subtitle: string; price: number; categoryId: string; imageUri?: string; groupIds: string[]; active: boolean };
export type Choice = { groupId: string; groupName: string; optionId: string; optionName: string; unitPrice: number; quantity: number };
export type CartLine = { id: string; productId: string; name: string; unitPrice: number; quantity: number; choices: Choice[] };
export type DiningMode = "內用" | "外帶" | "電話";
export type OrderStatus = "待接單" | "已接單" | "已結帳" | "已反結帳" | "已退貨";
export type OrderStatusEvent = { status: OrderStatus; changedAt: string };
export type OrderItemReturnEvent = { lineId: string; quantity: number; returnedAt: string };
export type Order = {
  id: string;
  number: string;
  createdAt: string;
  mode: DiningMode;
  tableName?: string;
  pickupNumber?: string;
  phoneNumber?: string;
  status?: OrderStatus;
  statusHistory?: OrderStatusEvent[];
  itemReturns?: OrderItemReturnEvent[];
  lines: CartLine[];
  subtotal: number;
  payments: { method: string; amount: number }[];
  received: number;
  change: number;
  note: string;
};
export type EmailRecipientGroups = [string, string];
export type HandoverPeriod = "day" | "month" | "year";
export type HandoverRecord = { id: string; recordedAt: string; reportPeriod: HandoverPeriod; reportLabel: string };
export type MerchantProfile = { businessName: string; contactName: string; phone: string; email: string; address: string; taxId: string };
export type ProductDisplayFontSize = "small" | "medium" | "large";
export type ProductDisplayPreferences = { showImages: boolean; fontSize: ProductDisplayFontSize };
export type PosState = {
  categories: Category[];
  products: Product[];
  groups: ModifierGroup[];
  tables: string[];
  orders: Order[];
  /** Optional in persisted legacy state and backups before v4; normalized to two blank groups. */
  emailGroups?: EmailRecipientGroups;
  /** Optional in persisted legacy state and backups before v5; normalized to an empty list. */
  handoverRecords?: HandoverRecord[];
  /** Optional in persisted legacy state and backups before v6; normalized to blank local fields. */
  merchantProfile?: MerchantProfile;
  /** Optional in persisted legacy state and backups before v7; normalized to visible images and medium text. */
  productDisplay?: ProductDisplayPreferences;
};
export const createDefaultEmailGroups = (): EmailRecipientGroups => ["", ""];
export const createDefaultMerchantProfile = (): MerchantProfile => ({ businessName: "", contactName: "", phone: "", email: "", address: "", taxId: "" });
export const createDefaultProductDisplayPreferences = (): ProductDisplayPreferences => ({ showImages: true, fontSize: "medium" });
export function normalizePosState(state: PosState): PosState {
  const groups = state.emailGroups;
  const profile = state.merchantProfile;
  const display = state.productDisplay;
  return {
    ...state,
    emailGroups: Array.isArray(groups) && groups.length === 2
      ? [String(groups[0] ?? ""), String(groups[1] ?? "")]
      : createDefaultEmailGroups(),
    handoverRecords: Array.isArray(state.handoverRecords) ? state.handoverRecords : [],
    merchantProfile: {
      businessName: String(profile?.businessName ?? ""),
      contactName: String(profile?.contactName ?? ""),
      phone: String(profile?.phone ?? ""),
      email: String(profile?.email ?? ""),
      address: String(profile?.address ?? ""),
      taxId: String(profile?.taxId ?? ""),
    },
    productDisplay: {
      showImages: typeof display?.showImages === "boolean" ? display.showImages : true,
      fontSize: display?.fontSize === "small" || display?.fontSize === "large" ? display.fontSize : "medium",
    },
  };
}
export const emptyPosState: PosState = {
  categories: [],
  products: [],
  groups: [],
  tables: [],
  orders: [],
  emailGroups: createDefaultEmailGroups(),
  handoverRecords: [],
  merchantProfile: createDefaultMerchantProfile(),
  productDisplay: createDefaultProductDisplayPreferences(),
};
export const lineUnitTotal = (line: CartLine) => line.unitPrice + line.choices.reduce((sum, choice) => sum + choice.unitPrice * choice.quantity, 0);
export const lineTotal = (line: CartLine) => lineUnitTotal(line) * line.quantity;
export const cartTotal = (lines: CartLine[]) => lines.reduce((sum, line) => sum + lineTotal(line), 0);
export const money = (value: number) => `NT$ ${Math.round(value).toLocaleString("zh-TW")}`;
