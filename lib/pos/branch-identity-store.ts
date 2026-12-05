import * as SecureStore from "expo-secure-store";
import { normalizeBranchIdentity, type BranchIdentity } from "./branch-identity";

export const BRANCH_ACTIVATION_STORAGE_KEY = "orangepos.branch-activation.v1";
const PEER_AUTH_STORAGE_KEY = "orangepos.peer-remote-authorized.v1";
const CHANGE_EVENT = "orangepos-native-branch-identity-changed";

/** SecureStore is asynchronous; native callers should use getActiveBranchIdentityAsync. */
export function getActiveBranchIdentity(): BranchIdentity | null { return null; }

export async function getActiveBranchIdentityAsync(): Promise<BranchIdentity | null> {
  try {
    const raw = await SecureStore.getItemAsync(BRANCH_ACTIVATION_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || (parsed as Record<string, unknown>).activated !== true) return null;
    return normalizeBranchIdentity(parsed);
  } catch {
    return null;
  }
}

export async function saveBranchIdentityAsync(value: unknown): Promise<BranchIdentity> {
  const identity = normalizeBranchIdentity(value);
  const existingRaw = await SecureStore.getItemAsync(BRANCH_ACTIVATION_STORAGE_KEY);
  let existing: Record<string, unknown> = {};
  if (existingRaw) {
    try {
      const parsed: unknown = JSON.parse(existingRaw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) existing = parsed as Record<string, unknown>;
    } catch {
      // Replace only the malformed identity record; POS SQLite data is untouched.
    }
  }
  await SecureStore.setItemAsync(BRANCH_ACTIVATION_STORAGE_KEY, JSON.stringify({
    ...existing,
    branchId: identity.branchId,
    displayName: identity.displayName,
    ...(identity.hqKey ? { hqKey: identity.hqKey } : {}),
    activated: true,
    activatedAt: typeof existing.activatedAt === "string" ? existing.activatedAt : new Date().toISOString(),
  }));
  if (typeof globalThis.dispatchEvent === "function" && typeof Event !== "undefined") {
    globalThis.dispatchEvent(new Event(CHANGE_EVENT));
  }
  return identity;
}

export async function getPeerRemoteAuthorization(): Promise<boolean> {
  try { return (await SecureStore.getItemAsync(PEER_AUTH_STORAGE_KEY)) === "true"; }
  catch { return false; }
}

export async function savePeerRemoteAuthorization(authorized: boolean): Promise<void> {
  await SecureStore.setItemAsync(PEER_AUTH_STORAGE_KEY, authorized ? "true" : "false");
}

export function subscribeBranchIdentity(listener: (identity: BranchIdentity | null) => void): () => void {
  if (typeof globalThis.addEventListener !== "function") return () => undefined;
  const handler = () => { void getActiveBranchIdentityAsync().then(listener); };
  globalThis.addEventListener(CHANGE_EVENT, handler);
  return () => globalThis.removeEventListener(CHANGE_EVENT, handler);
}
