export type BrowserRuntime = { window: Window; document: Document; URL: typeof URL };

/** Return browser-only APIs only when their runtime capabilities are genuinely available. */
export function getBrowserRuntime(): BrowserRuntime | null {
  if (typeof window === "undefined" || typeof document === "undefined" || typeof URL === "undefined") return null;
  try {
    const browserDocument = document;
    const browserUrl = URL;
    if (!browserDocument.body
      || typeof browserDocument.createElement !== "function"
      || typeof browserUrl.createObjectURL !== "function"
      || typeof browserUrl.revokeObjectURL !== "function") return null;
    return { window, document: browserDocument, URL: browserUrl };
  } catch {
    return null;
  }
}
