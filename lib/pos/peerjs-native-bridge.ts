import type { BranchIdentity } from "./branch-identity";

export const NATIVE_PEER_BRIDGE_MESSAGE_LIMIT = 1_200_000;
export const NATIVE_PEER_PROTOCOL_VERSION = 1;

export type NativePeerBridgeMessage = Record<string, unknown> & { type: string };

export function parseNativePeerBridgeMessage(data: string): NativePeerBridgeMessage {
  if (data.length > NATIVE_PEER_BRIDGE_MESSAGE_LIMIT) {
    throw new Error("PeerJS 原生橋接訊息超過大小限制。");
  }
  let value: unknown;
  try {
    value = JSON.parse(data);
  } catch {
    throw new Error("PeerJS 原生橋接訊息不是有效 JSON。");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("PeerJS 原生橋接訊息格式無效。");
  }
  const message = value as Record<string, unknown>;
  if (typeof message.type !== "string" || message.type.length > 80) {
    throw new Error("PeerJS 原生橋接訊息缺少有效事件類型。");
  }
  return message as NativePeerBridgeMessage;
}

export function isAuthorizedNativePeerHqMessage(
  message: Record<string, unknown>,
  identity: BranchIdentity,
): boolean {
  return message.protocolVersion === NATIVE_PEER_PROTOCOL_VERSION
    && message.branchId === identity.branchId
    && typeof identity.hqKey === "string"
    && identity.hqKey.length === 48
    && typeof message.hqKey === "string"
    && message.hqKey === identity.hqKey;
}

/** Serialize a native-to-WebView command as a safe JavaScript expression. */
export function createNativePeerInjectionScript(message: unknown): string {
  const encoded = JSON.stringify(message);
  if (!encoded || encoded.length > NATIVE_PEER_BRIDGE_MESSAGE_LIMIT) {
    throw new Error("要傳送至 PeerJS WebView 的資料無效或超過大小限制。");
  }
  const safe = encoded
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
  return `window.__orangePosNativeCommand && window.__orangePosNativeCommand(${safe}); true;`;
}
