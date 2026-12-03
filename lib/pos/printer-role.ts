import type { PrinterProfile } from "./types";

export type PrinterRole = "receipt" | "kitchen" | "label";

type PrinterRoleSettings = Pick<
  PrinterProfile,
  "mode" | "printFullOrder"
>;

/** Infer the user-facing printer purpose from fields already stored in legacy profiles. */
export function getPrinterRole(profile: PrinterProfile): PrinterRole {
  if (profile.mode === "tspl") return "label";
  return profile.printFullOrder === true ? "receipt" : "kitchen";
}

/** Selecting a purpose automatically selects its protocol without adding a backup schema field. */
export function getPrinterRoleSettings(role: PrinterRole): PrinterRoleSettings {
  switch (role) {
    case "receipt":
      return { mode: "escpos", printFullOrder: true };
    case "kitchen":
      return { mode: "escpos", printFullOrder: false };
    case "label":
      return { mode: "tspl" };
  }
}
