import type { PeerMenuSnapshot } from "./peer-ordering";

/**
 * Public STUN discovery endpoints only. STUN improves candidate discovery but
 * cannot guarantee connectivity; restrictive NAT/firewalls may still require TURN.
 */
export function createPeerRtcConfig(): RTCConfiguration {
  return {
    iceServers: [
      { urls: "stun:stun.cloudflare.com:3478" },
      { urls: "stun:stun.l.google.com:19302" },
    ],
    iceCandidatePoolSize: 4,
  };
}

export const PEER_BRANCH_LOOKUP_TIMEOUT_MS = 8_000;

export function splitPeerMenuSnapshot(snapshot: PeerMenuSnapshot): {
  menu: PeerMenuSnapshot;
  linePayQrImage?: string;
} {
  const { linePayQrImage, ...payments } = snapshot.payments;
  return {
    menu: { ...snapshot, payments },
    ...(linePayQrImage ? { linePayQrImage } : {}),
  };
}
