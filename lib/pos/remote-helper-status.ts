const HELPER_ONLINE_WINDOW_MS = 15_000;

export function isRemoteHelperStatusFresh(raw: string | unknown, nowMs = Date.now()): boolean {
  let value: unknown = raw;
  if (typeof raw === "string") {
    try { value = JSON.parse(raw); }
    catch { return false; }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const updatedAt = (value as Record<string, unknown>).updatedAt;
  const timestamp = typeof updatedAt === "string" ? Date.parse(updatedAt)
    : typeof updatedAt === "number" ? updatedAt
      : Number.NaN;
  if (!Number.isFinite(timestamp)) return false;
  const age = nowMs - timestamp;
  return age >= 0 && age <= HELPER_ONLINE_WINDOW_MS;
}
