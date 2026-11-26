import { Platform } from "react-native";
import type { HandoverReport } from "./revenue";

export async function sendHandoverEmail(report: HandoverReport, recipients: string[]): Promise<string> {
  if (Platform.OS === "web") {
    const web = await import("./handover-email.web");
    return web.sendHandoverEmail(report, recipients);
  }
  const native = await import("./handover-email.native");
  return native.sendHandoverEmail(report, recipients);
}
