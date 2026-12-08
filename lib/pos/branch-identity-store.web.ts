import { setActiveLocalBranchId } from "./database.web";
import { normalizeBranchIdentity, type BranchIdentity } from "./branch-identity";

const BRANCHES_KEY = "orangepos-branch-identities-v1";
const ACTIVE_BRANCH_KEY = "orangepos-active-branch-id-v1";
const CHANGE_EVENT = "orangepos-branch-identity-changed";
const CREDENTIAL_PREFIX = "orangepos.employee-credential.v1.";
const CREDENTIAL_MIGRATION_KEY = "orangepos-employee-credentials-branch-migration-v1";

type BranchDirectory = Record<string, BranchIdentity>;

function getStorage(): Storage | null {
  return typeof globalThis.localStorage === "undefined" ? null : globalThis.localStorage;
}

function createHqKey(): string {
  if (typeof globalThis.crypto?.getRandomValues !== "function") throw new Error("此瀏覽器無法建立安全的 HQ 配對金鑰，請使用 HTTPS 的最新版 Chrome。");
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function readDirectory(): BranchDirectory {
  const raw = getStorage()?.getItem(BRANCHES_KEY);
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const valid: BranchDirectory = {};
    for (const [key, value] of Object.entries(parsed)) {
      try {
        const identity = normalizeBranchIdentity(value);
        if (identity.branchId === key) valid[key] = identity;
      } catch { /* Ignore malformed local directory entries. */ }
    }
    return valid;
  } catch {
    return {};
  }
}

function migrateLegacyCredentials(storage: Storage, branchId: string): void {
  if (storage.getItem(CREDENTIAL_MIGRATION_KEY)) return;
  const targetPrefix = `${CREDENTIAL_PREFIX}branch:${encodeURIComponent(branchId)}:`;
  const legacyKeys = Array.from({ length: storage.length }, (_, index) => storage.key(index))
    .filter((key): key is string => Boolean(key?.startsWith(CREDENTIAL_PREFIX) && !key.startsWith(`${CREDENTIAL_PREFIX}branch:`)));
  for (const key of legacyKeys) {
    const value = storage.getItem(key);
    const targetKey = `${targetPrefix}${key.slice(CREDENTIAL_PREFIX.length)}`;
    if (value !== null && storage.getItem(targetKey) === null) storage.setItem(targetKey, value);
  }
  storage.setItem(CREDENTIAL_MIGRATION_KEY, branchId);
}

export function getActiveBranchIdentity(): BranchIdentity | null {
  const storage = getStorage();
  const branchId = storage?.getItem(ACTIVE_BRANCH_KEY);
  if (!branchId) return null;
  let identity = readDirectory()[branchId] ?? null;
  if (identity && !identity.hqKey && storage) {
    identity = { ...identity, hqKey: createHqKey() };
    storage.setItem(BRANCHES_KEY, JSON.stringify({ ...readDirectory(), [branchId]: identity }));
  }
  if (identity) setActiveLocalBranchId(identity.branchId);
  return identity;
}

export function saveBranchIdentity(value: unknown): BranchIdentity {
  const normalized = normalizeBranchIdentity(value);
  const identity = { ...normalized, hqKey: normalized.hqKey ?? createHqKey() };
  const storage = getStorage();
  if (!storage) throw new Error("此瀏覽器未提供 localStorage，無法保存分店帳號。");
  migrateLegacyCredentials(storage, identity.branchId);
  const directory = readDirectory();
  directory[identity.branchId] = identity;
  storage.setItem(BRANCHES_KEY, JSON.stringify(directory));
  storage.setItem(ACTIVE_BRANCH_KEY, identity.branchId);
  setActiveLocalBranchId(identity.branchId);
  if (typeof window !== "undefined") window.dispatchEvent(new Event(CHANGE_EVENT));
  return identity;
}

export async function getActiveBranchIdentityAsync(): Promise<BranchIdentity | null> {
  return getActiveBranchIdentity();
}

export async function saveBranchIdentityAsync(value: unknown): Promise<BranchIdentity> {
  return saveBranchIdentity(value);
}

export function subscribeBranchIdentity(listener: (identity: BranchIdentity | null) => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const handler = () => listener(getActiveBranchIdentity());
  window.addEventListener(CHANGE_EVENT, handler);
  return () => window.removeEventListener(CHANGE_EVENT, handler);
}
