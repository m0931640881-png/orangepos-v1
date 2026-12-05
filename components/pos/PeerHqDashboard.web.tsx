import { useCallback, useRef, useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import Peer, { type DataConnection } from "peerjs";
import { parseBranchBindingCode, type BranchIdentity } from "@/lib/pos/branch-identity";
import { PEER_PROTOCOL_VERSION, type PeerBranchStatus } from "@/lib/pos/peer-ordering";

const STORAGE_KEY = "orangepos-hq-branch-bindings-v1";
const C = { ink: "#292724", muted: "#716B64", line: "#E2DED7", orange: "#F15A24", cream: "#F6F2EB", green: "#278052", red: "#B83D38", yellow: "#9A6A0A" };
type BranchConnection = { state: "idle" | "checking" | "online" | "offline"; status?: PeerBranchStatus; checkedAt?: string };
type BarcodeDetectorLike = { detect(source: ImageBitmap): Promise<Array<{ rawValue?: string }>> };
type BarcodeWindow = Window & { BarcodeDetector?: new (options: { formats: string[] }) => BarcodeDetectorLike };

function readBindings(): BranchIdentity[] {
  if (typeof globalThis.localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const unique = new Map<string, BranchIdentity>();
    for (const value of parsed) {
      try {
        const saved = value as BranchIdentity;
        const identity = parseBranchBindingCode(JSON.stringify({ format: "orangepos-branch-binding", version: 1, branchId: saved.branchId, peerId: saved.branchId, displayName: saved.displayName, hqKey: saved.hqKey }));
        unique.set(identity.branchId, identity);
      } catch { /* Discard malformed saved entries. */ }
    }
    return [...unique.values()];
  } catch {
    return [];
  }
}

function persistBindings(branches: BranchIdentity[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(branches));
}

function asStatus(value: unknown, expectedId: string): PeerBranchStatus | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  if (record.type !== "BRANCH_STATUS" || !record.status || typeof record.status !== "object") return null;
  const status = record.status as Record<string, unknown>;
  if (status.branchId !== expectedId || typeof status.storeName !== "string" || typeof status.acceptingOrders !== "boolean"
    || typeof status.activeProductCount !== "number" || typeof status.pendingP2pOrderCount !== "number"
    || typeof status.awaitingVerificationCount !== "number" || typeof status.awaitingCollectionCount !== "number"
    || typeof status.checkedAt !== "string") return null;
  return status as unknown as PeerBranchStatus;
}

export function PeerHqDashboard() {
  const [branches, setBranches] = useState<BranchIdentity[]>(readBindings);
  const [bindingText, setBindingText] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [connectionState, setConnectionState] = useState<Record<string, BranchConnection>>({});
  const scanGeneration = useRef(0);

  const addBinding = useCallback((code: string) => {
    try {
      const identity = parseBranchBindingCode(code.trim());
      setBranches((current) => {
        const next = [...current.filter((item) => item.branchId !== identity.branchId), identity].sort((a, b) => a.branchId.localeCompare(b.branchId));
        persistBindings(next);
        return next;
      });
      setBindingText("");
      setError("");
      setNotice(`已加入 ${identity.displayName}（${identity.branchId}）。`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "總部綁定碼無效。");
      setNotice("");
    }
  }, []);

  const scanBindingImage = () => {
    const detectorConstructor = (window as BarcodeWindow).BarcodeDetector;
    if (!detectorConstructor || typeof createImageBitmap !== "function") {
      setError("此瀏覽器尚未提供 QR 影像解碼；可改用相機拍攝後貼上總部綁定碼 JSON。");
      return;
    }
    const picker = document.createElement("input");
    picker.type = "file";
    picker.accept = "image/*";
    picker.setAttribute("capture", "environment");
    picker.onchange = () => {
      const file = picker.files?.[0];
      if (!file) return;
      setError("");
      void createImageBitmap(file).then(async (bitmap) => {
        try {
          const detector = new detectorConstructor({ formats: ["qr_code"] });
          const values = await detector.detect(bitmap);
          if (!values[0]?.rawValue) throw new Error("影像中沒有辨識到總部綁定 QR Code。");
          addBinding(values[0].rawValue);
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : "無法解讀 QR Code，請改貼上綁定碼。");
        } finally { bitmap.close(); }
      }).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "無法讀取 QR 圖片。"));
    };
    picker.click();
  };

  const scanBranches = useCallback(async () => {
    if (!branches.length || busy) return;
    const generation = ++scanGeneration.current;
    setBusy(true);
    setNotice("");
    setError("");
    setConnectionState(Object.fromEntries(branches.map((branch) => [branch.branchId, { state: "checking" } satisfies BranchConnection])));
    let peer: Peer | null = null;
    try {
      peer = new Peer();
      await new Promise<void>((resolve, reject) => {
        const timeout = window.setTimeout(() => reject(new Error("無法連上 PeerJS 訊號服務，請檢查網路後重試。")), 8000);
        peer!.once("open", () => { window.clearTimeout(timeout); resolve(); });
        peer!.once("error", (cause) => { window.clearTimeout(timeout); reject(cause); });
      });
      const connection = peer;
      const results = await Promise.all(branches.map((branch) => new Promise<[string, BranchConnection]>((resolve) => {
        let settled = false;
        let received = false;
        let dataConnection: DataConnection | null = null;
        const timer = window.setTimeout(() => finish({ state: "offline", checkedAt: new Date().toISOString() }), 7000);
        const finish = (result: BranchConnection) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          try { dataConnection?.close(); } catch { /* close is best-effort */ }
          resolve([branch.branchId, result]);
        };
        try {
          dataConnection = connection.connect(branch.branchId, { reliable: true });
          dataConnection.on("open", () => {
            try { dataConnection?.send({ type: "HQ_HELLO", protocolVersion: PEER_PROTOCOL_VERSION, branchId: branch.branchId, hqKey: branch.hqKey }); }
            catch { finish({ state: "offline", checkedAt: new Date().toISOString() }); }
          });
          dataConnection.on("data", (raw) => {
            const parsed = typeof raw === "string" ? (() => { try { return JSON.parse(raw) as unknown; } catch { return null; } })() : raw;
            const status = asStatus(parsed, branch.branchId);
            if (!status) return;
            received = true;
            finish({ state: "online", status, checkedAt: new Date().toISOString() });
          });
          dataConnection.on("error", () => finish({ state: "offline", checkedAt: new Date().toISOString() }));
          dataConnection.on("close", () => { if (!received) finish({ state: "offline", checkedAt: new Date().toISOString() }); });
        } catch {
          finish({ state: "offline", checkedAt: new Date().toISOString() });
        }
      })));
      if (generation === scanGeneration.current) {
        setConnectionState(Object.fromEntries(results));
        setNotice(`巡店檢查完成：${results.filter(([, result]) => result.state === "online").length}／${branches.length} 家回應。`);
      }
    } catch (cause) {
      if (generation === scanGeneration.current) {
        setConnectionState(Object.fromEntries(branches.map((branch) => [branch.branchId, { state: "offline", checkedAt: new Date().toISOString() } satisfies BranchConnection])));
        setError(cause instanceof Error ? cause.message : "HQ 巡店連線失敗。PeerJS 訊號服務或網路可能暫時不可用。");
      }
    } finally {
      try { peer?.destroy(); } catch { /* already closed */ }
      if (generation === scanGeneration.current) setBusy(false);
    }
  }, [branches, busy]);

  const removeBranch = (branchId: string) => {
    setBranches((current) => {
      const next = current.filter((branch) => branch.branchId !== branchId);
      persistBindings(next);
      return next;
    });
    setConnectionState((current) => { const next = { ...current }; delete next[branchId]; return next; });
  };

  return <ScrollView style={s.root} contentContainerStyle={s.content}>
    <View style={s.hero}>
      <Text style={s.eyebrow}>ORANGE POINT · HQ</Text>
      <Text style={s.title}>總部巡店看板</Text>
      <Text style={s.copy}>透過分店固定 Peer ID 查詢只讀營運摘要；本看板不會寫入分店 POS，也不會接收訂單明細或顧客聯絡資料。</Text>
      <Text style={s.warning}>連線仍依賴 PeerJS signaling；部分 NAT 網路可能需要 TURN。分店 ID 是公開識別資訊；HQ 配對金鑰只應分享給授權總部裝置。</Text>
    </View>

    <View style={s.card}>
      <Text style={s.sectionTitle}>加入分店</Text>
      <Text style={s.hint}>從分店主機貼上總部綁定碼，或掃描主機提供的綁定 QR。綁定碼包含分店 ID、顯示名稱及 HQ 配對金鑰；請勿公開分享。</Text>
      <TextInput value={bindingText} onChangeText={setBindingText} placeholder="貼上完整 JSON 總部綁定碼" multiline style={s.textArea} autoCapitalize="none" />
      <View style={s.actions}>
        <Pressable accessibilityRole="button" disabled={!bindingText.trim()} onPress={() => addBinding(bindingText)} style={[s.button, s.primary, !bindingText.trim() && s.disabled]}><Text style={s.primaryText}>匯入綁定碼</Text></Pressable>
        <Pressable accessibilityRole="button" onPress={scanBindingImage} style={s.button}><Text style={s.buttonText}>掃描／選擇綁定 QR 圖</Text></Pressable>
      </View>
      {!!notice && <Text accessibilityLiveRegion="polite" style={s.notice}>{notice}</Text>}
      {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
    </View>

    <View style={s.card}>
      <View style={s.headingRow}><View><Text style={s.sectionTitle}>分店狀態（{branches.length}）</Text><Text style={s.hint}>狀態由各店主機即時回覆，離線或未回應會標示為未連線。</Text></View><Pressable accessibilityRole="button" disabled={!branches.length || busy} onPress={() => void scanBranches()} style={[s.button, s.primary, (!branches.length || busy) && s.disabled]}><Text style={s.primaryText}>{busy ? "檢查中…" : "重新檢查全部"}</Text></Pressable></View>
      {!branches.length ? <Text style={s.empty}>尚未加入分店；請先匯入或掃描分店綁定碼。</Text> : branches.map((branch) => {
        const connection = connectionState[branch.branchId] ?? { state: "idle" as const };
        const status = connection.status;
        const dotColor = connection.state === "online" ? C.green : connection.state === "checking" ? C.yellow : connection.state === "offline" ? C.red : C.muted;
        const label = connection.state === "online" ? "在線" : connection.state === "checking" ? "檢查中" : connection.state === "offline" ? "未連線" : "尚未檢查";
        return <View key={branch.branchId} style={s.branchCard}>
          <View style={s.branchHeading}>
            <View style={s.branchNameBlock}><View style={[s.dot, { backgroundColor: dotColor }]} /><View style={{ flex: 1 }}><Text style={s.branchName}>{branch.displayName}</Text><Text style={s.branchId}>ID／Peer：{branch.branchId} · {label}</Text></View></View>
            <Pressable accessibilityRole="button" onPress={() => removeBranch(branch.branchId)} style={s.remove}><Text style={s.removeText}>移除</Text></Pressable>
          </View>
          {status ? <View style={s.metrics}>
            <View style={s.metric}><Text style={s.metricValue}>{status.acceptingOrders ? "開放" : "暫停"}</Text><Text style={s.metricLabel}>顧客點餐</Text></View>
            <View style={s.metric}><Text style={s.metricValue}>{status.activeProductCount}</Text><Text style={s.metricLabel}>可售商品</Text></View>
            <View style={s.metric}><Text style={s.metricValue}>{status.pendingP2pOrderCount}</Text><Text style={s.metricLabel}>未完成 P2P 單</Text></View>
            <View style={s.metric}><Text style={s.metricValue}>{status.awaitingVerificationCount + status.awaitingCollectionCount}</Text><Text style={s.metricLabel}>待收／待核帳</Text></View>
          </View> : <Text style={s.hint}>尚無狀態資料。按「重新檢查全部」查詢主機。</Text>}
          {connection.checkedAt ? <Text style={s.lastCheck}>最後檢查：{new Date(connection.checkedAt).toLocaleTimeString("zh-TW", { hour12: false })}</Text> : null}
        </View>;
      })}
    </View>
    <Text style={s.footer}>顧客姓名、電話、取餐時間、訂單品項、末五碼與付款備註不會傳送至總部看板。</Text>
  </ScrollView>;
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.cream }, content: { width: "100%", maxWidth: 1000, alignSelf: "center", padding: 14, paddingBottom: 30, gap: 12 },
  hero: { padding: 18, borderRadius: 16, backgroundColor: "#FFF4ED", borderWidth: 1, borderColor: "#F2D8C9", gap: 7 },
  eyebrow: { color: C.orange, fontSize: 10, letterSpacing: 1.2, fontWeight: "900" }, title: { color: C.ink, fontSize: 22, fontWeight: "900" },
  copy: { color: "#514A43", fontSize: 13, lineHeight: 20 }, warning: { color: "#7C5B2A", fontSize: 11, lineHeight: 17 },
  card: { padding: 14, borderRadius: 14, backgroundColor: "white", borderWidth: 1, borderColor: C.line, gap: 10 }, sectionTitle: { color: C.ink, fontSize: 15, fontWeight: "900" },
  hint: { color: C.muted, fontSize: 11, lineHeight: 17 }, textArea: { minHeight: 90, maxHeight: 180, padding: 11, borderWidth: 1, borderColor: C.line, borderRadius: 9, color: C.ink, backgroundColor: "#FFFEFC", fontSize: 12, textAlignVertical: "top" },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 8 }, button: { minHeight: 42, justifyContent: "center", alignItems: "center", paddingHorizontal: 12, borderWidth: 1, borderColor: C.line, borderRadius: 9, backgroundColor: "white" },
  primary: { backgroundColor: C.orange, borderColor: C.orange }, disabled: { opacity: 0.5 }, buttonText: { color: C.ink, fontSize: 11, fontWeight: "800" }, primaryText: { color: "white", fontSize: 11, fontWeight: "900" },
  notice: { color: C.green, fontSize: 12, fontWeight: "800" }, error: { color: C.red, fontSize: 12, fontWeight: "800" }, headingRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 },
  empty: { color: C.muted, textAlign: "center", padding: 18, fontSize: 12 }, branchCard: { borderWidth: 1, borderColor: C.line, borderRadius: 12, padding: 12, backgroundColor: "#FFFEFC", gap: 10 },
  branchHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }, branchNameBlock: { flex: 1, flexDirection: "row", alignItems: "center", gap: 9 }, dot: { width: 13, height: 13, borderRadius: 99 }, branchName: { color: C.ink, fontSize: 14, fontWeight: "900" }, branchId: { color: C.muted, fontSize: 10, marginTop: 2 },
  remove: { paddingVertical: 6, paddingHorizontal: 8 }, removeText: { color: C.red, fontSize: 11, fontWeight: "800" }, metrics: { flexDirection: "row", flexWrap: "wrap", gap: 8 }, metric: { flexGrow: 1, flexBasis: 110, minHeight: 58, borderRadius: 9, backgroundColor: "#F7F5F1", justifyContent: "center", alignItems: "center", padding: 7 }, metricValue: { color: C.ink, fontSize: 16, fontWeight: "900" }, metricLabel: { color: C.muted, fontSize: 10, marginTop: 2 },
  lastCheck: { color: C.muted, fontSize: 10, textAlign: "right" }, footer: { color: C.muted, fontSize: 10, lineHeight: 16, textAlign: "center" },
});
