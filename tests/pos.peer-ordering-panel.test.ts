import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const panel = readFileSync("components/pos/PeerOrderingPanel.tsx", "utf8");
const webPanel = readFileSync("components/pos/PeerOrderingPanel.web.tsx", "utf8");
const home = readFileSync("app/(tabs)/index.tsx", "utf8");

describe("Firebase merchant identity in online-order QR", () => {
  it("passes the active Firebase store identity and scan permission into both POS panel entries", () => {
    expect(home).toContain('merchantIdentity={{storeId:firebaseSession?.store.storeId??"",storeName:firebaseSession?.store.storeName??""}} scanAuthorized={firebaseScanAllowed}');
    expect(home.match(/merchantIdentity=\{\{storeId:firebaseSession\?\.store\.storeId/g)).toHaveLength(2);
  });

  it("builds the PeerJS identity and customer URL from the current store ID, never a stale branch ID", () => {
    expect(panel).toContain("createMerchantPeerIdentity(merchantIdentity.storeId, merchantIdentity.storeName, storedPairingIdentity)");
    expect(webPanel).toContain("createMerchantPeerIdentity(merchantIdentity.storeId, merchantIdentity.storeName, cachedPairingIdentity)");
    expect(panel).toContain("buildPeerCustomerUrl(identity.branchId, identity.displayName)");
    expect(webPanel).toContain("buildPeerCustomerUrl(identity.branchId, identity.displayName)");
    expect(panel).toContain("商家本機帳號：已綁定：");
    expect(webPanel).toContain("<Text style={styles.sectionTitle}>商家本機帳號</Text>");
    expect(webPanel).toContain("已綁定：{identity.displayName} ({identity.branchId})");
    expect(panel).toContain("const authorized = scanAuthorized;");
    expect(webPanel).toContain("if (!settings.enabled || !scanAuthorized)");
    expect(webPanel).toContain("patch.enabled === true && !scanAuthorizedRef.current");
    expect(webPanel).toContain("總部尚未開通掃碼點餐權限");
    expect(webPanel).toContain("scanAuthorizedRef.current && settingsRef.current.enabled");
    expect(panel).not.toContain("getPeerRemoteAuthorization()");
  });
});
