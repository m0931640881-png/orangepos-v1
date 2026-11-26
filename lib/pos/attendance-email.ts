import { Platform } from "react-native";
import type { AttendanceEmailDetails } from "./attendance-email-content";
export type { AttendanceEmailDetails } from "./attendance-email-content";

export async function sendEmployeeAttendanceEmail(details: AttendanceEmailDetails, recipients: string[]): Promise<string> {
  if (Platform.OS === "web") {
    const web = await import("./attendance-email.web");
    return web.sendEmployeeAttendanceEmail(details, recipients);
  }
  const native = await import("./attendance-email.native");
  return native.sendEmployeeAttendanceEmail(details, recipients);
}
