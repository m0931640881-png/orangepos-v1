import { Platform } from "react-native";
import type { AttendanceReportEmailPayload } from "./attendance-email-content";
export type { AttendanceReportEmailPayload } from "./attendance-email-content";

export async function sendEmployeeAttendanceEmail(payload: AttendanceReportEmailPayload): Promise<string> {
  if (Platform.OS === "web") {
    const web = await import("./attendance-email.web");
    return web.sendEmployeeAttendanceEmail(payload);
  }
  const native = await import("./attendance-email.native");
  return native.sendEmployeeAttendanceEmail(payload);
}
