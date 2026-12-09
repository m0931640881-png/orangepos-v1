import type { PrinterProfile } from "./types";

export type PrinterRole = "receipt" | "kitchen" | "label" | "einvoice";

type PrinterRoleSettings = Pick<
  PrinterProfile,
  "mode" | "printFullOrder" | "purpose" | "paperWidth"
>;

/** Infer the user-facing printer purpose from fields already stored in legacy profiles. */
export function getPrinterRole(profile: PrinterProfile): PrinterRole {
  if (profile.purpose === "einvoice") return "einvoice";
  if (profile.purpose === "receipt" || profile.purpose === "kitchen" || profile.purpose === "label") return profile.purpose;
  if (profile.mode === "tspl") return "label";
  return profile.printFullOrder === true ? "receipt" : "kitchen";
}

/** Selecting a purpose automatically selects its protocol without adding a backup schema field. */
export function getPrinterRoleSettings(role: PrinterRole): PrinterRoleSettings {
  switch (role) {
    case "receipt":
      return { mode: "escpos", printFullOrder: true, purpose: "receipt" };
    case "kitchen":
      return { mode: "escpos", printFullOrder: false, purpose: "kitchen" };
    case "label":
      return { mode: "tspl", purpose: "label" };
    case "einvoice":
      return { mode: "escpos", purpose: "einvoice", paperWidth: 58, printFullOrder: true };
  }
}
