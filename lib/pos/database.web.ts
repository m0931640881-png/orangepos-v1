import { normalizeEmailGroups, type PosState } from "./types";
import { seedState } from "./seed";

const KEY = "orangepos-local-pos-state-v2";
export async function initLocalDatabase(): Promise<PosState> {
  const stored = globalThis.localStorage?.getItem(KEY);
  return normalizeEmailGroups(stored ? (JSON.parse(stored) as PosState) : seedState);
}
export async function saveLocalState(state: PosState): Promise<void> {
  globalThis.localStorage?.setItem(KEY, JSON.stringify(state));
}
