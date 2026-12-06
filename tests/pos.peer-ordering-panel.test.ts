import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const panel = readFileSync("components/pos/PeerOrderingPanel.tsx", "utf8");
const home = readFileSync("app/(tabs)/index.tsx", "utf8");

describe("Firebase merchant identity in online-order QR", () => {
  it("passes the active Firebase store identity and scan permission into both POS panel entries", () => {
    expect(home).toContain('merchantIdentity={{storeId:firebaseSession?.store.storeId??"",storeName:firebaseSession?.store.storeName??""}} scanAuthorized={firebaseScanAllowed}');
    expect(home.match(/merchantIdentity=\{\{storeId:firebaseSession\?\.store\.storeId/g)).toHaveLength(2);
  });

  it("builds the PeerJS customer URL from the current store ID, never a stale branch ID", () => {
    expect(panel).toContain("const storeId = validateBranchId(merchantIdentity.storeId);");
    expect(panel).toContain("branchId: storeId,");
    expect(panel).toContain("buildPeerCustomerUrl(identity.branchId, identity.displayName)");
    expect(panel).toContain("storedPairingIdentity?.branchId === storeId");
    expect(panel).toContain("const authorized = scanAuthorized;");
    expect(panel).not.toContain("getPeerRemoteAuthorization()");
  });
});
