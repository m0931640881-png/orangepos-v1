import type { PrinterBatchJob } from "@/lib/pos/types";

export type PrinterFontMode =
  | "traditional-big5"
  | "simplified-gbk"
  | "raster";

export type FormattedPrinterBatchJob = Pick<PrinterBatchJob, "id" | "profile"> & {
  payload: string;
};

export type NativePrinterBatchJob = {
  id: string;
  payload: string;
  profile: {
    connection: string;
    mode?: string;
    fontMode?: PrinterFontMode;
    paperWidth?: number;
    host?: string;
    port?: number;
    bluetoothAddress?: string;
    usbDeviceId?: string;
  };
};

/**
 * Expo Modules converts nested JS objects to Kotlin Map<String, Any>. Passing the
 * full persisted profile can include optional properties whose value is undefined,
 * which fails conversion before native code runs. Build a primitive-only payload
 * containing the fields consumed by native routing and printBatch instead.
 */
export function toNativePrinterBatchJobs(
  jobs: readonly FormattedPrinterBatchJob[],
): NativePrinterBatchJob[] {
  return jobs.map(({ id, payload, profile }) => {
    const nativeProfile: NativePrinterBatchJob["profile"] = {
      connection: profile.connection,
    };

    if (typeof profile.mode === "string") nativeProfile.mode = profile.mode;
    const fontMode = (profile as typeof profile & { fontMode?: PrinterFontMode }).fontMode;
    if (fontMode === "traditional-big5" || fontMode === "simplified-gbk" || fontMode === "raster")
      nativeProfile.fontMode = fontMode;
    if (typeof profile.paperWidth === "number" && Number.isFinite(profile.paperWidth))
      nativeProfile.paperWidth = profile.paperWidth;
    if (typeof profile.host === "string") nativeProfile.host = profile.host;
    if (typeof profile.port === "number" && Number.isFinite(profile.port))
      nativeProfile.port = profile.port;
    if (typeof profile.bluetoothAddress === "string")
      nativeProfile.bluetoothAddress = profile.bluetoothAddress;
    if (typeof profile.usbDeviceId === "string")
      nativeProfile.usbDeviceId = profile.usbDeviceId;

    return { id, payload, profile: nativeProfile };
  });
}
