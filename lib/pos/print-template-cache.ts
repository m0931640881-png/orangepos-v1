import AsyncStorage from "@react-native-async-storage/async-storage";
import { readRemotePrintTemplatesFile } from "./remote-order-storage";

export const PRINT_TEMPLATE_CACHE_KEY = "orangepos_print_templates_cache_v1";
export const PRINT_TEMPLATE_FORMAT = "orangepos.print-templates";
export const PRINT_TEMPLATE_SCHEMA_VERSION = 1;
export const PRINT_TICKET_TYPES = ["receipt", "hold", "kitchen", "callNumber", "label"] as const;
export type PrintTicketType = (typeof PRINT_TICKET_TYPES)[number];

export const PRINT_TEMPLATE_FIELDS = [
  "storeName", "orderContext", "source", "time", "tableName", "pickupTime", "phone",
  "customerName", "paymentInfo", "items", "choices", "unitAmount", "amountDue", "totalQuantity",
  "received", "change", "paymentStatus", "note", "invoiceNumber", "carrierCode", "donationCode",
  "buyerTaxId", "footerFreeText", "stationName", "pickupNumber", "cupSequence",
] as const;
export type PrintTemplateField = (typeof PRINT_TEMPLATE_FIELDS)[number];
export type PrintCutMode = "whole-order" | "one-item-one-cut";

export type PrintTicketTemplate = {
  enabled: boolean;
  paperWidthMm?: 58 | 80;
  labelWidthMm?: 35 | 40 | 50;
  labelHeightMm?: 25 | 30;
  cutMode: PrintCutMode;
  /** True only when a shared template explicitly supplied cutMode; otherwise use the local fallback. */
  cutModeConfigured?: boolean;
  footerFreeText: string;
  dividerWidthRatio: number;
  boldExtraDots: number;
  fontSizeScale: number;
  titleFontSize?: number;
  numberFontSize?: number;
  rows: string[];
  fields: Partial<Record<PrintTemplateField, boolean>>;
};

export type PrintTemplateSnapshot = {
  format: typeof PRINT_TEMPLATE_FORMAT;
  schemaVersion: typeof PRINT_TEMPLATE_SCHEMA_VERSION;
  updatedAt: string | number;
  contentHash: string;
  templates: Record<PrintTicketType, PrintTicketTemplate>;
};

type TemplateDocument = {
  format?: unknown;
  schemaVersion?: unknown;
  updatedAt?: unknown;
  templates?: unknown;
} & Record<string, unknown>;

const DEFAULT_ROWS: Record<PrintTicketType, string[]> = {
  receipt: ["storeName", "orderContext", "source", "time", "phone", "customerName", "pickupTime", "paymentInfo", "divider", "items", "divider", "amountDue", "totalQuantity", "received", "change", "paymentStatus", "note", "invoiceNumber", "carrierCode", "donationCode", "buyerTaxId", "footerFreeText"],
  hold: ["storeName", "orderContext", "source", "time", "phone", "customerName", "pickupTime", "paymentInfo", "divider", "items", "divider", "amountDue", "paymentStatus", "note", "footerFreeText"],
  kitchen: ["stationName", "source", "orderContext", "time", "phone", "divider", "items", "totalQuantity", "note", "footerFreeText"],
  callNumber: ["storeName", "divider", "pickupNumber", "divider", "amountDue", "time", "footerFreeText"],
  label: ["storeName", "pickupNumber", "items", "unitAmount", "choices", "cupSequence", "footerFreeText"],
};

function defaultTemplate(kind: PrintTicketType): PrintTicketTemplate {
  return {
    enabled: true,
    paperWidthMm: undefined,
    labelWidthMm: kind === "label" ? 35 : undefined,
    labelHeightMm: kind === "label" ? 25 : undefined,
    cutMode: "whole-order",
    footerFreeText: "",
    dividerWidthRatio: 0.66,
    boldExtraDots: 1,
    fontSizeScale: 1,
    rows: [...DEFAULT_ROWS[kind]],
    fields: {},
  };
}

export const DEFAULT_PRINT_TEMPLATES: PrintTemplateSnapshot = {
  format: PRINT_TEMPLATE_FORMAT,
  schemaVersion: PRINT_TEMPLATE_SCHEMA_VERSION,
  updatedAt: 0,
  contentHash: "default",
  templates: {
    receipt: defaultTemplate("receipt"),
    hold: defaultTemplate("hold"),
    kitchen: defaultTemplate("kitchen"),
    callNumber: defaultTemplate("callNumber"),
    label: defaultTemplate("label"),
  },
};

export function hashPrintTemplateContent(content: string): string {
  let hash = 2166136261;
  for (let index = 0; index < content.length; index += 1) hash = Math.imul(hash ^ content.charCodeAt(index), 16777619);
  return (hash >>> 0).toString(36);
}

function normalizeUpdatedAt(value: unknown): string | number {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) return value;
  if (typeof value === "string" && value.trim().length <= 80) return value.trim();
  return 0;
}

function boundedNumber(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
}

function normalizeRows(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return [...fallback];
  const rows = value.filter((row): row is string => typeof row === "string" && row.length <= 64).slice(0, 64);
  return rows.length ? rows : [...fallback];
}

function normalizeFields(value: unknown): Partial<Record<PrintTemplateField, boolean>> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const fields: Partial<Record<PrintTemplateField, boolean>> = {};
  for (const field of PRINT_TEMPLATE_FIELDS) {
    const raw = (value as Record<string, unknown>)[field];
    if (typeof raw === "boolean") fields[field] = raw;
    else if (raw && typeof raw === "object" && !Array.isArray(raw)) {
      const setting = raw as Record<string, unknown>;
      if (typeof setting.visible === "boolean") fields[field] = setting.visible;
      else if (typeof setting.enabled === "boolean") fields[field] = setting.enabled;
      // hideIfEmpty is enforced for every supported field, even if a remote template omits it.
    }
  }
  return fields;
}

function getTicketConfig(document: TemplateDocument, kind: PrintTicketType): Record<string, unknown> {
  const templates = document.templates && typeof document.templates === "object" && !Array.isArray(document.templates)
    ? document.templates as Record<string, unknown>
    : document;
  const candidate = templates[kind];
  return candidate && typeof candidate === "object" && !Array.isArray(candidate)
    ? candidate as Record<string, unknown>
    : {};
}

export function parsePrintTemplateDocument(value: unknown, content = ""): PrintTemplateSnapshot | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const document = value as TemplateDocument;
  if (document.format !== undefined && document.format !== PRINT_TEMPLATE_FORMAT) return null;
  if (document.schemaVersion !== undefined && document.schemaVersion !== PRINT_TEMPLATE_SCHEMA_VERSION) return null;

  const templates = {} as Record<PrintTicketType, PrintTicketTemplate>;
  for (const kind of PRINT_TICKET_TYPES) {
    const raw = getTicketConfig(document, kind);
    const fallback = defaultTemplate(kind);
    const width = raw.paperWidthMm ?? raw.paperWidth;
    const labelWidth = raw.labelWidthMm;
    const labelHeight = raw.labelHeightMm;
    const divider = raw.divider && typeof raw.divider === "object" && !Array.isArray(raw.divider)
      ? raw.divider as Record<string, unknown>
      : {};
    const raster = raw.raster && typeof raw.raster === "object" && !Array.isArray(raw.raster)
      ? raw.raster as Record<string, unknown>
      : {};
    const cutValue = raw.cutMode;
    const cutMode: PrintCutMode = cutValue === "one-item-one-cut" || cutValue === "per-item" || cutValue === "per_item" || cutValue === "one_per_item"
      ? "one-item-one-cut"
      : "whole-order";
    const footer = raw.footerFreeText;
    const rows = raw.rows ?? raw.blocks;
    const rowKeys = Array.isArray(rows)
      ? rows.map((row) => {
        if (typeof row === "string") return row;
        if (!row || typeof row !== "object") return "";
        const block = row as Record<string, unknown>;
        const key = block.field ?? block.key ?? block.name ?? block.type;
        return typeof key === "string" ? key : "";
      })
      : raw.rowOrder;
    const fields = normalizeFields(raw.fields ?? raw.visibility);
    if (Array.isArray(rows)) for (const row of rows) {
      if (!row || typeof row !== "object" || Array.isArray(row)) continue;
      const block = row as Record<string, unknown>;
      const key = block.field ?? block.key ?? block.name;
      if (typeof key === "string" && PRINT_TEMPLATE_FIELDS.includes(key as PrintTemplateField)) {
        const visible = typeof block.visible === "boolean" ? block.visible : block.enabled;
        if (typeof visible === "boolean") fields[key as PrintTemplateField] = visible;
      }
    }
    templates[kind] = {
      ...fallback,
      enabled: raw.enabled !== false,
      ...(width === 58 || width === 80 ? { paperWidthMm: width } : {}),
      ...(kind === "label" && (labelWidth === 35 || labelWidth === 40 || labelWidth === 50) ? { labelWidthMm: labelWidth } : {}),
      ...(kind === "label" && (labelHeight === 25 || labelHeight === 30) ? { labelHeightMm: labelHeight } : {}),
      cutMode,
      cutModeConfigured: typeof cutValue === "string",
      footerFreeText: typeof footer === "string" ? footer.slice(0, 240) : fallback.footerFreeText,
      dividerWidthRatio: boundedNumber(divider.widthRatio ?? raw.dividerWidthRatio, fallback.dividerWidthRatio, 0.1, 1),
      boldExtraDots: Math.trunc(boundedNumber(raster.boldExtraDots ?? raster.boldenDots ?? raw.boldExtraDots, fallback.boldExtraDots, 0, 2)),
      fontSizeScale: boundedNumber(raw.fontSizeScale, fallback.fontSizeScale, 0.65, 1.8),
      ...(typeof raw.titleFontSize === "number" ? { titleFontSize: boundedNumber(raw.titleFontSize, 30, 12, 72) } : {}),
      ...(typeof raw.numberFontSize === "number" ? { numberFontSize: boundedNumber(raw.numberFontSize, 66, 20, 112) } : {}),
      rows: normalizeRows(rowKeys, fallback.rows),
      fields,
    };
  }

  const rawUpdatedAt = normalizeUpdatedAt(document.updatedAt);
  return {
    format: PRINT_TEMPLATE_FORMAT,
    schemaVersion: PRINT_TEMPLATE_SCHEMA_VERSION,
    updatedAt: rawUpdatedAt,
    contentHash: hashPrintTemplateContent(content || JSON.stringify(value)),
    templates,
  };
}

let cachedSnapshot: PrintTemplateSnapshot = DEFAULT_PRINT_TEMPLATES;
let cacheLoaded = false;
let cacheLoadPromise: Promise<PrintTemplateSnapshot> | undefined;
let refreshPromise: Promise<PrintTemplateSnapshot> | undefined;

async function readPersistedCache(): Promise<PrintTemplateSnapshot> {
  if (cacheLoaded) return cachedSnapshot;
  if (cacheLoadPromise) return cacheLoadPromise;
  cacheLoadPromise = (async () => {
    try {
      const serialized = await AsyncStorage.getItem(PRINT_TEMPLATE_CACHE_KEY);
      if (serialized) {
        const parsed = JSON.parse(serialized) as { content?: unknown; hash?: unknown; snapshot?: unknown };
        if (typeof parsed.content === "string") {
          const document = parsePrintTemplateDocument(JSON.parse(parsed.content), parsed.content);
          if (document && (typeof parsed.hash !== "string" || parsed.hash === document.contentHash)) cachedSnapshot = document;
        } else if (parsed.snapshot && typeof parsed.snapshot === "object") {
          const legacy = parsed.snapshot as PrintTemplateSnapshot;
          if (legacy.format === PRINT_TEMPLATE_FORMAT && legacy.schemaVersion === PRINT_TEMPLATE_SCHEMA_VERSION) cachedSnapshot = legacy;
        }
      }
    } catch {
      // Invalid or unavailable local cache is non-fatal; defaults remain active.
    }
    cacheLoaded = true;
    return cachedSnapshot;
  })().finally(() => { cacheLoadPromise = undefined; });
  return cacheLoadPromise;
}

export async function getPrintTemplateSnapshot(): Promise<PrintTemplateSnapshot> {
  return readPersistedCache();
}

/** Refreshes from the authorized shared root; absent, malformed, or changing files never erase a valid cache. */
export async function refreshPrintTemplateCache(): Promise<PrintTemplateSnapshot> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    await readPersistedCache();
    try {
      const content = await readRemotePrintTemplatesFile();
      if (content === null) return cachedSnapshot;
      let json: unknown;
      try { json = JSON.parse(content); } catch { return cachedSnapshot; }
      const next = parsePrintTemplateDocument(json, content);
      if (!next) return cachedSnapshot;
      const changed = next.contentHash !== cachedSnapshot.contentHash || String(next.updatedAt) !== String(cachedSnapshot.updatedAt);
      if (changed) {
        cachedSnapshot = next;
        await AsyncStorage.setItem(PRINT_TEMPLATE_CACHE_KEY, JSON.stringify({ content, hash: next.contentHash }));
      }
    } catch {
      // SAF may be temporarily unavailable while the order/menu poll continues.
    }
    return cachedSnapshot;
  })().finally(() => { refreshPromise = undefined; });
  return refreshPromise;
}

/** Imports an embedded menu snapshot template through the same parser and persistent cache as SAF templates. */
export async function importPrintTemplateDocument(value: unknown): Promise<PrintTemplateSnapshot | null> {
  await readPersistedCache();
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const document = value as Record<string, unknown>;
  const templateMap = document.templates && typeof document.templates === "object" && !Array.isArray(document.templates)
    ? document.templates as Record<string, unknown>
    : document;
  if (!PRINT_TICKET_TYPES.some((kind) => templateMap[kind] && typeof templateMap[kind] === "object" && !Array.isArray(templateMap[kind]))) return null;
  let content: string;
  try { content = JSON.stringify(value); } catch { return null; }
  if (content.length > 512_000 || new TextEncoder().encode(content).length > 512_000) return null;
  const next = parsePrintTemplateDocument(value, content);
  if (!next) return null;
  if (next.contentHash === cachedSnapshot.contentHash && String(next.updatedAt) === String(cachedSnapshot.updatedAt)) return cachedSnapshot;
  cachedSnapshot = next;
  await AsyncStorage.setItem(PRINT_TEMPLATE_CACHE_KEY, JSON.stringify({ content, hash: next.contentHash }));
  return next;
}

/** Test/support hook for replacing the in-memory template without touching SAF. */
export function setPrintTemplateSnapshotForTests(snapshot: PrintTemplateSnapshot): void {
  cachedSnapshot = snapshot;
  cacheLoaded = true;
}
