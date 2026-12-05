import { normalizeBranchIdentity, type BranchIdentity } from "./branch-identity";

/** PeerJS branch identity storage is Web-only; native POS continues using its existing SQLite flow. */
export function getActiveBranchIdentity(): BranchIdentity | null { return null; }
export function saveBranchIdentity(value: unknown): BranchIdentity { return normalizeBranchIdentity(value); }
export function subscribeBranchIdentity(_listener: (identity: BranchIdentity | null) => void): () => void { return () => undefined; }
