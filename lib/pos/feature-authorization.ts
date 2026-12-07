import { getDateAuthorizationCode, getMachineBoundAuthorizationCode } from "./license-code";

export type FeatureAuthorizationId = "qr-ordering" | "employee-attendance" | "e-invoice";

export const FEATURE_ACTIVATION_STORAGE_KEYS: Record<FeatureAuthorizationId, string> = {
  "qr-ordering": "orangepos-feature-qr-ordering-activated-v1",
  "employee-attendance": "orangepos-feature-employee-attendance-activated-v1",
  "e-invoice": "orangepos-feature-e-invoice-activated-v1",
};

export function getFeatureAuthorizationForPanel(panel: string | null): FeatureAuthorizationId | null {
  if (panel === "qr" || panel === "peer-ordering") return "qr-ordering";
  if (panel === "staff") return "employee-attendance";
  if (panel === "einvoice") return "e-invoice";
  return null;
}

export function getFeatureAuthorizationCode(date: Date, machineCode: string | number): string {
  return getMachineBoundAuthorizationCode(getDateAuthorizationCode(date), machineCode);
}

export function isFeatureAuthorizationCodeValid(code: string, date: Date, machineCode: string | number): boolean {
  return code.trim() === getFeatureAuthorizationCode(date, machineCode);
}
