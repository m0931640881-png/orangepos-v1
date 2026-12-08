import { Platform } from "react-native";
import type { HandoverBackupEmailAttachment } from "./handover-backup-email-content";

export {
  buildHandoverBackupEmailBody,
  formatHandoverBackupSubject,
  planHandoverEmailDelivery,
} from "./handover-backup-email-content";
export type { HandoverBackupEmailAttachment, HandoverEmailDeliveryPlan } from "./handover-backup-email-content";

export async function sendHandoverBackupEmail(
  subject: string,
  body: string,
  recipients: string[],
  attachments: HandoverBackupEmailAttachment[],
): Promise<string> {
  if (Platform.OS === "web") {
    const web = await import("./handover-backup-email.web");
    return web.sendHandoverBackupEmail(subject, body, recipients, attachments);
  }
  const native = await import("./handover-backup-email.native");
  return native.sendHandoverBackupEmail(subject, body, recipients, attachments);
}
