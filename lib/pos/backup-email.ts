import { Platform } from "react-native";
import type { PosState } from "./types";

export async function emailPosBackup(state: PosState, recipients: string[]): Promise<string> {
  if (Platform.OS === "web") {
    const web = await import("./backup-email.web");
    return web.emailPosBackup(state, recipients);
  }
  const native = await import("./backup-email.native");
  return native.emailPosBackup(state, recipients);
}
