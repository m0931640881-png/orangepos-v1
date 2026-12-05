export type BranchIdentity = {
  /** The branch account identifier is also its stable PeerJS ID. */
  branchId: string;
  displayName: string;
  /** Random local pairing token copied only through the explicit HQ binding code. */
  hqKey?: string;
};

export type BranchBindingCode = {
  format: "orangepos-branch-binding";
  version: 1;
  branchId: string;
  peerId: string;
  displayName: string;
  hqKey: string;
};

export type PeerRoute =
  | { mode: "hq" }
  | { mode: "customer"; branchId: string }
  | { mode: "pos" };

export const PEER_CUSTOMER_URL_BASE = "https://visionary-centaur-f2540b.netlify.app";

export function buildPeerCustomerUrl(branchIdValue: string): string {
  const branchId = validateBranchId(branchIdValue);
  return `${PEER_CUSTOMER_URL_BASE}/?host=${encodeURIComponent(branchId)}`;
}

const BRANCH_ID_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export function validateBranchId(value: string): string {
  const branchId = value.trim().toLowerCase();
  if (!BRANCH_ID_PATTERN.test(branchId)) {
    throw new Error("分店 ID 僅可使用 1–63 個小寫英文字母、數字與連字號，且開頭／結尾須為英數字。");
  }
  return branchId;
}

export function normalizeBranchIdentity(value: unknown): BranchIdentity {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("分店身分資料格式無效。");
  const source = value as Record<string, unknown>;
  if (typeof source.branchId !== "string" || typeof source.displayName !== "string") throw new Error("分店 ID 與顯示名稱不可空白。");
  const branchId = validateBranchId(source.branchId);
  const displayName = source.displayName.trim().slice(0, 120);
  if (!displayName) throw new Error("請輸入分店顯示名稱。");
  if (source.hqKey !== undefined && (typeof source.hqKey !== "string" || !/^[a-f0-9]{48}$/i.test(source.hqKey))) throw new Error("HQ 配對金鑰格式無效。");
  return { branchId, displayName, ...(typeof source.hqKey === "string" ? { hqKey: source.hqKey.toLowerCase() } : {}) };
}

export function createBranchBindingCode(identityValue: unknown): BranchBindingCode {
  const identity = normalizeBranchIdentity(identityValue);
  if (!identity.hqKey) throw new Error("分店尚未建立 HQ 配對金鑰，請先保存分店設定。");
  return {
    format: "orangepos-branch-binding",
    version: 1,
    branchId: identity.branchId,
    peerId: identity.branchId,
    displayName: identity.displayName,
    hqKey: identity.hqKey,
  };
}

export function parseBranchBindingCode(value: string): BranchIdentity {
  if (value.length > 4096) throw new Error("總部綁定碼超過允許長度。");
  let parsed: unknown;
  try { parsed = JSON.parse(value); }
  catch { throw new Error("總部綁定碼不是有效 JSON。"); }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("總部綁定碼格式無效。");
  const source = parsed as Record<string, unknown>;
  if (source.format !== "orangepos-branch-binding" || source.version !== 1) throw new Error("不支援此版本的總部綁定碼。");
  if (typeof source.branchId !== "string" || typeof source.peerId !== "string" || source.branchId !== source.peerId) {
    throw new Error("綁定碼中的分店 ID 與固定 Peer ID 不一致。");
  }
  if (typeof source.hqKey !== "string") throw new Error("綁定碼缺少 HQ 配對金鑰，請從分店主機重新產生。");
  return normalizeBranchIdentity({ branchId: source.branchId, displayName: source.displayName, hqKey: source.hqKey });
}

export function resolvePeerRoute(params: { host?: string | string[]; mode?: string | string[] }): PeerRoute {
  const mode = Array.isArray(params.mode) ? params.mode[0] : params.mode;
  if (mode === "hq") return { mode: "hq" };
  const host = Array.isArray(params.host) ? params.host[0] : params.host;
  if (!host) return { mode: "pos" };
  return { mode: "customer", branchId: validateBranchId(host) };
}

export function formatPeerRegistrationError(error: unknown, branchId: string): string {
  const source = error !== null && typeof error === "object" ? error as Record<string, unknown> : {};
  if (source.type === "unavailable-id") {
    return `固定分店 Peer ID「${branchId}」已被另一台在線主機占用。請確認同一分店只啟動一台主機；系統不會改用隨機 ID。`;
  }
  const message = typeof source.message === "string" ? source.message : String(error);
  return `PeerJS 主機錯誤：${message}`;
}
