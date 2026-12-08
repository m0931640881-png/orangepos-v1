import * as XLSX from "xlsx";
import { z } from "zod";
import { createDefaultPrinterLineFontSizes, createDefaultPrinterLineFontWeights, createDefaultPrinterLineVisibility, normalizePrinterProfiles, type Category, type PrinterProfile } from "./types";

const FORMAT_ID = "orangepos-printer-profiles";
const FORMAT_VERSION = 8;
const SHEET = "出單機設定";
const LEGACY_HEADERS = [
  "ID",
  "名稱",
  "啟用",
  "列印完整總單",
  "模式",
  "連線方式",
  "IP 位址",
  "Port",
  "藍牙名稱",
  "藍牙位址",
  "USB 裝置 ID",
  "USB 裝置名稱",
  "紙寬 mm",
  "標籤寬 mm",
  "標籤高 mm",
  "間距 mm",
  "分類 ID（JSON）",
  "分類名稱（JSON）",
];
const V2_HEADERS = [
  ...LEGACY_HEADERS,
  "收據標題字級",
  "收據品項字級",
  "收據左邊距格",
  "收據上方進紙行",
  "標籤 X Offset mm",
  "標籤 Y Offset mm",
  "店名字級倍率",
  "牌號字級倍率",
  "品名字級倍率",
  "客製字級倍率",
  "底部字級倍率",
];
const V3_HEADERS = [...V2_HEADERS, "收據標題字型", "收據品項字型"];
const V4_HEADERS = [...V3_HEADERS, "臨時代印目標 ID"];
const V5_HEADERS = [...V4_HEADERS, "逐行列印開關（JSON）"];
const V6_HEADERS = [...V5_HEADERS, "ESC/POS 行距（點）"];
const HEADERS = [...V6_HEADERS, "打印交接班報表"];
const fontSize = z.enum(["standard", "doubleHeight", "doubleWidthHeight"]);
const fontWeight = z.enum(["bold", "regular"]);
const lineFontSizesSchema = z.object({
  receipt: z.object({
    storeName: fontSize, orderContext: fontSize, source: fontSize, time: fontSize, phone: fontSize,
    divider: fontSize, header: fontSize, items: fontSize, choices: fontSize, amountSummary: fontSize,
    paymentSummary: fontSize, note: fontSize,
  }).strict(),
  kitchen: z.object({
    printerName: fontSize, source: fontSize, orderContext: fontSize, time: fontSize, phone: fontSize,
    divider: fontSize, items: fontSize, choices: fontSize, note: fontSize,
  }).strict(),
}).strict();
const lineFontWeightsSchema = z.object({
  receipt: z.object({
    storeName: fontWeight, orderContext: fontWeight, source: fontWeight, time: fontWeight, phone: fontWeight,
    divider: fontWeight, header: fontWeight, items: fontWeight, choices: fontWeight, amountSummary: fontWeight,
    paymentSummary: fontWeight, note: fontWeight,
  }).strict(),
  kitchen: z.object({
    printerName: fontWeight, source: fontWeight, orderContext: fontWeight, time: fontWeight, phone: fontWeight,
    divider: fontWeight, items: fontWeight, choices: fontWeight, note: fontWeight,
  }).strict(),
}).strict();
const columnOffsetsSchema = z.object({
  standard: z.object({ itemName: z.number().int().min(-12).max(42), customization: z.number().int().min(-12).max(42), quantity: z.number().int().min(-12).max(42), subtotal: z.number().int().min(-12).max(42) }).strict(),
  doubleHeight: z.object({ itemName: z.number().int().min(-12).max(42), customization: z.number().int().min(-12).max(42), quantity: z.number().int().min(-12).max(42), subtotal: z.number().int().min(-12).max(42) }).strict(),
  doubleWidthHeight: z.object({ itemName: z.number().int().min(-12).max(42), customization: z.number().int().min(-12).max(42), quantity: z.number().int().min(-12).max(42), subtotal: z.number().int().min(-12).max(42) }).strict(),
}).strict();
const profileSchema = z
  .object({
    id: z.string().min(1).max(200),
    name: z.string().trim().min(1).max(200),
    enabled: z.boolean(),
    printFullOrder: z.boolean(),
    printHandoverReport: z.boolean().optional(),
    temporaryDelegateToId: z.string().max(200).optional(),
    categoryIds: z.array(z.string().min(1).max(200)).max(500),
    mode: z.enum(["escpos", "tspl"]),
    connection: z.enum(["network", "bluetooth-spp", "usb"]),
    host: z.string().max(255).optional(),
    port: z.number().int().min(1).max(65535).optional(),
    bluetoothName: z.string().max(200).optional(),
    bluetoothAddress: z.string().max(100).optional(),
    usbDeviceId: z.string().max(300).optional(),
    usbDeviceName: z.string().max(300).optional(),
    paperWidth: z.union([z.literal(58), z.literal(80)]).optional(),
    receiptTitleSize: z
      .enum(["standard", "doubleHeight", "doubleWidthHeight"])
      .optional(),
    receiptItemSize: z
      .enum(["standard", "doubleHeight", "doubleWidthHeight"])
      .optional(),
    receiptTitleWeight: z.enum(["bold", "regular"]).optional(),
    receiptItemWeight: z.enum(["bold", "regular"]).optional(),
    receiptLeftMarginSpaces: z.number().int().min(0).max(6).optional(),
    receiptTopFeedLines: z.number().int().min(0).max(5).optional(),
    lineSpacingDots: z.number().int().min(24).max(60).optional(),
    lineVisibility: z.object({
      receipt: z.object({
        storeName: z.boolean(), orderContext: z.boolean(), source: z.boolean(), time: z.boolean(), phone: z.boolean(),
        divider: z.boolean(), header: z.boolean(), items: z.boolean(), choices: z.boolean(), amountSummary: z.boolean(),
        paymentSummary: z.boolean(), note: z.boolean(),
      }).strict(),
      kitchen: z.object({
        printerName: z.boolean(), source: z.boolean(), orderContext: z.boolean(), time: z.boolean(), phone: z.boolean(),
        divider: z.boolean(), items: z.boolean(), choices: z.boolean(), note: z.boolean(),
      }).strict(),
    }).strict().optional(),
    lineFontSizes: lineFontSizesSchema.optional(),
    lineFontWeights: lineFontWeightsSchema.optional(),
    receiptColumnOffsets: columnOffsetsSchema.optional(),
    receiptColumnOffsetsVersion: z.literal(2).optional(),
    labelWidthMm: z.number().int().min(1).max(250).optional(),
    labelHeightMm: z.number().int().min(1).max(500).optional(),
    labelGapMm: z.number().int().min(0).max(50).optional(),
    labelXOffsetMm: z.number().int().min(-2).max(5).optional(),
    labelYOffsetMm: z.number().int().min(-2).max(5).optional(),
    labelStoreNameScale: z.enum(["1x", "1x2", "2x2"]).optional(),
    labelPickupScale: z.enum(["1x", "1x2", "2x2"]).optional(),
    labelProductScale: z.enum(["1x", "1x2", "2x2"]).optional(),
    labelChoicesScale: z.enum(["1x", "1x2", "2x2"]).optional(),
    labelFooterScale: z.enum(["1x", "1x2", "2x2"]).optional(),
  })
  .strict();

export function buildPrinterProfilesWorkbook(
  profiles: readonly PrinterProfile[],
  categories: readonly Category[] = [],
): Uint8Array {
  if (profiles.length > 100)
    throw new Error("單一設定檔最多匯出 100 台出單機。");
  const normalized = profiles.map((item) =>
    profileSchema.parse({
      ...item,
      enabled: item.enabled !== false,
      printFullOrder: item.printFullOrder === true,
      printHandoverReport: item.printHandoverReport === true,
      lineVisibility: item.lineVisibility ?? createDefaultPrinterLineVisibility(),
      lineFontSizes: item.lineFontSizes ?? {
        ...createDefaultPrinterLineFontSizes(item.paperWidth === 58 ? 58 : 80),
        receipt: { ...createDefaultPrinterLineFontSizes(item.paperWidth === 58 ? 58 : 80).receipt, storeName: item.receiptTitleSize ?? "doubleWidthHeight", items: item.receiptItemSize ?? "standard" },
        kitchen: { ...createDefaultPrinterLineFontSizes(item.paperWidth === 58 ? 58 : 80).kitchen, printerName: item.receiptTitleSize ?? "doubleWidthHeight", items: item.receiptItemSize ?? "standard" },
      },
      lineFontWeights: item.lineFontWeights ?? createDefaultPrinterLineFontWeights(item.receiptTitleWeight ?? "bold", item.receiptItemWeight ?? "bold"),
      temporaryDelegateToId: item.temporaryDelegateToId,
      categoryIds: item.printFullOrder
        ? []
        : [...new Set(item.categoryIds ?? [])],
    }),
  );
  const workbook = XLSX.utils.book_new();
  workbook.Props = {
    Title: "橘點 POS 出單機設定檔",
    Subject: "可匯入橘點 POS 的出單機設定",
    Author: "橘點 POS",
  };
  const sheet = XLSX.utils.aoa_to_sheet([
    ["格式識別", FORMAT_ID],
    ["格式版本", FORMAT_VERSION],
    ["匯出時間", new Date().toISOString()],
    [],
    HEADERS,
    ...normalized.map((p) => [
      p.id,
      p.name,
      p.enabled ? "是" : "否",
      p.printFullOrder ? "是" : "否",
      p.mode,
      p.connection,
      p.host ?? "",
      p.port ?? "",
      p.bluetoothName ?? "",
      p.bluetoothAddress ?? "",
      p.usbDeviceId ?? "",
      p.usbDeviceName ?? "",
      p.paperWidth ?? "",
      p.labelWidthMm ?? "",
      p.labelHeightMm ?? "",
      p.labelGapMm ?? "",
      JSON.stringify(p.categoryIds),
      JSON.stringify(
        p.categoryIds
          .map((id) => categories.find((category) => category.id === id)?.name)
          .filter((name): name is string => Boolean(name)),
      ),
      p.receiptTitleSize ?? "",
      p.receiptItemSize ?? "",
      p.receiptLeftMarginSpaces ?? "",
      p.receiptTopFeedLines ?? "",
      p.labelXOffsetMm ?? "",
      p.labelYOffsetMm ?? "",
      p.labelStoreNameScale ?? "",
      p.labelPickupScale ?? "",
      p.labelProductScale ?? "",
      p.labelChoicesScale ?? "",
      p.labelFooterScale ?? "",
      p.receiptTitleWeight ?? "",
      p.receiptItemWeight ?? "",
      p.temporaryDelegateToId ?? "",
      JSON.stringify({ visibility: p.lineVisibility, fontSizes: p.lineFontSizes, fontWeights: p.lineFontWeights, columnOffsets: p.receiptColumnOffsets, columnOffsetsVersion: p.receiptColumnOffsetsVersion ?? 2 }),
      p.mode === "escpos" ? p.lineSpacingDots ?? "" : "",
      p.printHandoverReport ? "是" : "否",
    ]),
  ]);
  sheet["!cols"] = [
    18, 24, 12, 18, 14, 20, 20, 10, 24, 22, 32, 24, 12, 14, 14, 12, 36, 36, 22,
    22, 16, 16, 18, 18, 18, 18, 18, 18, 18, 16, 16, 28, 42, 20, 22,
  ].map((wch) => ({ wch }));
  sheet["!autofilter"] = { ref: `A5:AH${Math.max(5, normalized.length + 5)}` };
  XLSX.utils.book_append_sheet(workbook, sheet, SHEET);
  const output = XLSX.write(workbook, {
    bookType: "xlsx",
    type: "array",
    compression: true,
  });
  return output instanceof ArrayBuffer
    ? new Uint8Array(output)
    : new Uint8Array(output as Uint8Array);
}

function parseCellString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
function parseOptionalNumber(
  value: unknown,
  label: string,
): number | undefined {
  if (value === "" || value === undefined || value === null) return undefined;
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isSafeInteger(number))
    throw new Error(`設定檔欄位「${label}」必須是整數。`);
  return number;
}
function parseYesNo(value: unknown, label: string): boolean {
  if (value === "是" || value === true) return true;
  if (value === "否" || value === false) return false;
  throw new Error(`設定檔欄位「${label}」必須為「是」或「否」。`);
}

export function parsePrinterProfilesWorkbook(
  bytes: Uint8Array,
  categories: readonly Category[] = [],
): PrinterProfile[] {
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(bytes, { type: "array", cellDates: false });
  } catch {
    throw new Error("無法讀取 Excel，請選擇橘點 POS 出單機設定檔。");
  }
  const sheet = workbook.Sheets[SHEET];
  if (!sheet) throw new Error("Excel 缺少「出單機設定」工作表。");
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: true,
    defval: "",
  });
  const version = Number(rows[1]?.[1]);
  if (
    rows[0]?.[1] !== FORMAT_ID ||
    (version !== 1 &&
      version !== 2 &&
      version !== 3 &&
      version !== 4 &&
      version !== 5 &&
      version !== 6 &&
      version !== 7 &&
      version !== FORMAT_VERSION)
  )
    throw new Error("設定檔格式或版本不支援。");
  const expectedHeaders =
    version === 1
      ? LEGACY_HEADERS
      : version === 2
        ? V2_HEADERS
            : version === 3
              ? V3_HEADERS
              : version === 4
                ? V4_HEADERS
                : version === 5
                  ? V5_HEADERS
                  : version === 6
                    ? V6_HEADERS
                    : HEADERS;
  if (
    rows[4]?.length !== expectedHeaders.length ||
    expectedHeaders.some((heading, i) => rows[4]?.[i] !== heading)
  )
    throw new Error("設定檔欄位標題不正確；尚未變更目前出單機設定。");
  const output: PrinterProfile[] = [];
  const ids = new Set<string>();
  for (const [offset, row] of rows.slice(5).entries()) {
    if (
      row.every(
        (value) => value === "" || value === undefined || value === null,
      )
    )
      continue;
    const [
      rawId,
      rawName,
      rawEnabled,
      rawFullOrder,
      rawMode,
      rawConnection,
      rawHost,
      rawPort,
      rawBluetoothName,
      rawBluetoothAddress,
      rawUsbId,
      rawUsbName,
      rawPaperWidth,
      rawLabelWidth,
      rawLabelHeight,
      rawLabelGap,
      rawCategories,
      rawCategoryNames,
      rawTitleSize,
      rawItemSize,
      rawLeftMargin,
      rawTopFeed,
      rawXOffset,
      rawYOffset,
      rawStoreScale,
      rawPickupScale,
      rawProductScale,
      rawChoicesScale,
      rawFooterScale,
      rawTitleWeight,
      rawItemWeight,
      rawDelegateToId,
      rawLineVisibility,
      rawLineSpacingDots,
      rawPrintHandoverReport,
    ] = row;
    try {
      if (typeof rawCategories !== "string")
        throw new Error("分類 ID 不是 JSON 字串");
      const categoryIds: unknown = JSON.parse(rawCategories);
      if (
        !Array.isArray(categoryIds) ||
        categoryIds.some((id) => typeof id !== "string")
      )
        throw new Error("分類 ID 格式錯誤");
      const categoryNames: unknown =
        typeof rawCategoryNames === "string"
          ? JSON.parse(rawCategoryNames)
          : [];
      if (
        !Array.isArray(categoryNames) ||
        categoryNames.some((name) => typeof name !== "string")
      )
        throw new Error("分類名稱格式錯誤");
      let lineVisibility: unknown;
      let lineFontSizes: unknown;
      let lineFontWeights: unknown;
      let receiptColumnOffsets: unknown;
      let receiptColumnOffsetsVersion: unknown;
      if (typeof rawLineVisibility === "string" && rawLineVisibility.trim()) {
        try {
          const savedPreferences = JSON.parse(rawLineVisibility);
          if (savedPreferences && typeof savedPreferences === "object" && "visibility" in savedPreferences) {
            lineVisibility = savedPreferences.visibility;
            lineFontSizes = savedPreferences.fontSizes;
            lineFontWeights = savedPreferences.fontWeights;
            receiptColumnOffsets = savedPreferences.columnOffsets;
            receiptColumnOffsetsVersion = savedPreferences.columnOffsetsVersion;
          } else {
            // Earlier Excel v5 files stored lineVisibility directly in this cell.
            lineVisibility = savedPreferences;
          }
        } catch {
          throw new Error("逐行列印開關 JSON 格式錯誤");
        }
      }
      const routedCategoryIds = categoryNames.length
        ? categoryNames.map((name: string) => {
            const matches = categories.filter(
              (category) =>
                category.name.trim().toLocaleLowerCase() ===
                name.trim().toLocaleLowerCase(),
            );
            return matches.length === 1 ? matches[0].id : undefined;
          })
        : categoryIds;
      if (routedCategoryIds.some((id: string | undefined) => !id))
        throw new Error(
          "此分店缺少設定檔中的分類名稱；請先建立同名餐點分類後再匯入",
        );
      const profile = profileSchema.parse({
        id: parseCellString(rawId),
        name: parseCellString(rawName),
        enabled: parseYesNo(rawEnabled, "啟用"),
        printFullOrder: parseYesNo(rawFullOrder, "列印完整總單"),
        printHandoverReport: rawPrintHandoverReport === "是" || rawPrintHandoverReport === true,
        mode: rawMode,
        connection: rawConnection,
        ...(lineVisibility ? { lineVisibility } : {}),
        ...(lineFontSizes ? { lineFontSizes } : {}),
        ...(lineFontWeights ? { lineFontWeights } : {}),
        ...(receiptColumnOffsets ? { receiptColumnOffsets } : {}),
        ...(receiptColumnOffsetsVersion === 2 ? { receiptColumnOffsetsVersion: 2 as const } : {}),
        ...(rawMode === "escpos" && parseOptionalNumber(rawLineSpacingDots, "ESC/POS 行距") !== undefined
          ? { lineSpacingDots: parseOptionalNumber(rawLineSpacingDots, "ESC/POS 行距") }
          : {}),
        categoryIds: routedCategoryIds,
        ...(parseCellString(rawHost) ? { host: parseCellString(rawHost) } : {}),
        ...(parseOptionalNumber(rawPort, "Port") !== undefined
          ? { port: parseOptionalNumber(rawPort, "Port") }
          : {}),
        ...(parseCellString(rawBluetoothName)
          ? { bluetoothName: parseCellString(rawBluetoothName) }
          : {}),
        ...(parseCellString(rawBluetoothAddress)
          ? { bluetoothAddress: parseCellString(rawBluetoothAddress) }
          : {}),
        ...(parseCellString(rawUsbId)
          ? { usbDeviceId: parseCellString(rawUsbId) }
          : {}),
        ...(parseCellString(rawUsbName)
          ? { usbDeviceName: parseCellString(rawUsbName) }
          : {}),
        ...(parseOptionalNumber(rawPaperWidth, "紙寬") !== undefined
          ? { paperWidth: parseOptionalNumber(rawPaperWidth, "紙寬") }
          : {}),
        ...(parseOptionalNumber(rawLabelWidth, "標籤寬") !== undefined
          ? { labelWidthMm: parseOptionalNumber(rawLabelWidth, "標籤寬") }
          : {}),
        ...(parseOptionalNumber(rawLabelHeight, "標籤高") !== undefined
          ? { labelHeightMm: parseOptionalNumber(rawLabelHeight, "標籤高") }
          : {}),
        ...(parseOptionalNumber(rawLabelGap, "間距") !== undefined
          ? { labelGapMm: parseOptionalNumber(rawLabelGap, "間距") }
          : {}),
        ...(typeof rawTitleSize === "string" && rawTitleSize
          ? { receiptTitleSize: rawTitleSize }
          : {}),
        ...(typeof rawItemSize === "string" && rawItemSize
          ? { receiptItemSize: rawItemSize }
          : {}),
        ...(typeof rawTitleWeight === "string" && rawTitleWeight
          ? { receiptTitleWeight: rawTitleWeight }
          : {}),
        ...(typeof rawItemWeight === "string" && rawItemWeight
          ? { receiptItemWeight: rawItemWeight }
          : {}),
        ...(typeof rawDelegateToId === "string" && rawDelegateToId.trim()
          ? { temporaryDelegateToId: rawDelegateToId.trim() }
          : {}),
        ...(parseOptionalNumber(rawLeftMargin, "收據左邊距") !== undefined
          ? {
              receiptLeftMarginSpaces: parseOptionalNumber(
                rawLeftMargin,
                "收據左邊距",
              ),
            }
          : {}),
        ...(parseOptionalNumber(rawTopFeed, "收據上方進紙") !== undefined
          ? {
              receiptTopFeedLines: parseOptionalNumber(
                rawTopFeed,
                "收據上方進紙",
              ),
            }
          : {}),
        ...(parseOptionalNumber(rawXOffset, "標籤 X Offset") !== undefined
          ? { labelXOffsetMm: parseOptionalNumber(rawXOffset, "標籤 X Offset") }
          : {}),
        ...(parseOptionalNumber(rawYOffset, "標籤 Y Offset") !== undefined
          ? { labelYOffsetMm: parseOptionalNumber(rawYOffset, "標籤 Y Offset") }
          : {}),
        ...(typeof rawStoreScale === "string" && rawStoreScale
          ? { labelStoreNameScale: rawStoreScale }
          : {}),
        ...(typeof rawPickupScale === "string" && rawPickupScale
          ? { labelPickupScale: rawPickupScale }
          : {}),
        ...(typeof rawProductScale === "string" && rawProductScale
          ? { labelProductScale: rawProductScale }
          : {}),
        ...(typeof rawChoicesScale === "string" && rawChoicesScale
          ? { labelChoicesScale: rawChoicesScale }
          : {}),
        ...(typeof rawFooterScale === "string" && rawFooterScale
          ? { labelFooterScale: rawFooterScale }
          : {}),
      });
      if (ids.has(profile.id)) throw new Error("出單機 ID 重複");
      if (profile.connection === "network" && !profile.host)
        throw new Error("網路連線缺少 IP 位址");
      if (profile.printFullOrder && profile.categoryIds.length)
        throw new Error("完整總單設定不得同時綁定分類");
      ids.add(profile.id);
      output.push(profile);
    } catch (error) {
      const details = error instanceof Error ? error.message : String(error);
      throw new Error(
        `第 ${offset + 6} 列出單機設定無效：${details}；目前設定未變更。`,
      );
    }
  }
  if (output.length > 100)
    throw new Error("單一設定檔最多匯入 100 台出單機；目前設定未變更。");
  return normalizePrinterProfiles(output);
}
