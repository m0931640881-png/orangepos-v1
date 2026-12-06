export const CLOUDFLARE_WORKER_ORIGIN = "https://orangepos.m0931640881.workers.dev";
export const CLOUDFLARE_API_BASE = `${CLOUDFLARE_WORKER_ORIGIN}/api`;

export type ApiRequestOptions = RequestInit & { auth?: boolean };

export async function cloudflareApi<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const { auth = true, headers: inputHeaders, ...init } = options;
  const headers = new Headers(inputHeaders);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  if (auth) {
    const token = await readCloudflareAccessToken();
    if (token) headers.set("Authorization", `Bearer ${token}`);
  }
  let response: Response;
  try {
    response = await fetch(`${CLOUDFLARE_API_BASE}${path}`, { ...init, headers, cache: "no-store" });
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    throw new Error(`連線錯誤：${detail || "無法連線 Cloudflare Worker"}`);
  }
  const payload = await response.json().catch(() => ({})) as { error?: unknown };
  if (!response.ok) {
    const message = typeof payload.error === "string" ? payload.error : `Cloudflare API 回應錯誤（HTTP ${response.status}）。`;
    const error = new Error(message) as Error & { status?: number };
    error.status = response.status;
    throw error;
  }
  return payload as T;
}

// Platform storage is defined in the platform-specific companion module.
import { readCloudflareAccessToken } from "@/lib/pos/cloudflare-session";
