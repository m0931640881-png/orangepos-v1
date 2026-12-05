import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import { useCallback, useRef, useState } from "react";
import { Image, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import Peer, { type DataConnection } from "peerjs";
import { parseBranchBindingCode, type BranchIdentity } from "@/lib/pos/branch-identity";
import { assertPeerMessageSize, PEER_PROTOCOL_VERSION, validatePeerEditableMenu, type PeerBranchStatus, type PeerEditableMenu, type PeerProtocolMessage } from "@/lib/pos/peer-ordering";
import { createPeerRtcConfig } from "@/lib/pos/peer-network";
import { PeerRemoteMenuEditor } from "@/components/pos/PeerRemoteMenuEditor.web";
import { createHqPasswordRecord, parseHqBranchList, serializeHqBranchList, verifyHqPassword, type HqPasswordRecord } from "@/lib/pos/hq-local-security";
import QRCode from "react-native-qrcode-svg";
import { createBranchActivationCode, validateBranchId } from "@/lib/pos/branch-identity";
import { FirebaseHqManagement } from "@/components/pos/FirebaseHqManagement.web";

const STORAGE_KEY = "orangepos-hq-branch-bindings-v1";
const AUTH_KEY = "orangepos-hq-local-auth-v1";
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

function pushBranchAuthorization(branch: BranchIdentity, authorized: boolean): Promise<void> {
  return new Promise((resolve, reject) => {
    let peer: Peer | null = null;
    let connection: DataConnection | null = null;
    let finished = false;
    const timeout = window.setTimeout(() => finish(new Error("分店未在時限內確認授權同步。")), 8_000);
    const finish = (error?: Error) => {
      if (finished) return;
      finished = true;
      window.clearTimeout(timeout);
      try { connection?.close(); } catch { /* best-effort */ }
      try { peer?.destroy(); } catch { /* best-effort */ }
      if (error) reject(error); else resolve();
    };
    try {
      peer = new Peer({ config: createPeerRtcConfig(), pingInterval: 10_000 } as never);
      peer.once("open", () => {
        try {
          connection = peer!.connect(branch.branchId, { reliable: true });
          connection.on("open", () => {
            const message: PeerProtocolMessage = { type: "UPDATE_AUTH", protocolVersion: PEER_PROTOCOL_VERSION, branchId: branch.branchId, hqKey: branch.hqKey ?? "", authorized };
            try { assertPeerMessageSize(message); connection?.send(message); }
            catch (error) { finish(error instanceof Error ? error : new Error("無法送出授權同步。")); }
          });
          connection.on("data", (raw) => {
            try {
              const packet = (typeof raw === "string" ? JSON.parse(raw) : raw) as Record<string, unknown>;
              if (packet?.type === "AUTH_UPDATED" && packet.branchId === branch.branchId && packet.authorized === authorized) finish();
              else if (packet?.type === "HOST_STATUS") finish(new Error(typeof packet.message === "string" ? packet.message : "分店拒絕授權同步。"));
            } catch { /* ignore unrelated or malformed responses */ }
          });
          connection.on("error", () => finish(new Error("與分店的授權資料通道已中斷。")));
          connection.on("close", () => { if (!finished) finish(new Error("分店提早關閉授權資料通道。")); });
        } catch (error) { finish(error instanceof Error ? error : new Error("無法建立分店授權連線。")); }
      });
      peer.once("error", (error) => finish(error instanceof Error ? error : new Error("無法連上 PeerJS 訊號服務。")));
    } catch (error) { finish(error instanceof Error ? error : new Error("無法初始化 PeerJS。")); }
  });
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
  const [newBranchId, setNewBranchId] = useState("");
  const [newBranchName, setNewBranchName] = useState("");
  const [accountCards, setAccountCards] = useState<Record<string, {code:string; qr:string; authorized:boolean}>>(()=>{try{return JSON.parse(localStorage.getItem("orangepos-hq-activation-accounts-v1")||"{}")}catch{return {}}});
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [connectionState, setConnectionState] = useState<Record<string, BranchConnection>>({});
  const [businessFilter, setBusinessFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "abnormal">("all");
  const [authView, setAuthView] = useState<"setup" | "locked" | "unlocked">(() => typeof localStorage === "undefined" || !localStorage.getItem(AUTH_KEY) ? "setup" : "locked");
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [authError, setAuthError] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const scanGeneration = useRef(0);
  const [editorBranch, setEditorBranch] = useState<BranchIdentity | null>(null);
  const [editorMenu, setEditorMenu] = useState<PeerEditableMenu | null>(null);
  const [menuBusy, setMenuBusy] = useState(false);
  const [menuError, setMenuError] = useState("");
  const [menuNotice, setMenuNotice] = useState("");
  const menuSessionRef = useRef<{ peer: Peer; connection: DataConnection; branch: BranchIdentity; heartbeatTimer?: number; pendingRequestId?: string; pendingResolve?: () => void; pendingReject?: (error: Error) => void } | null>(null);

  const submitPassword = async () => {
    setAuthBusy(true); setAuthError("");
    try {
      if (authView === "setup") {
        if (password !== passwordConfirm) throw new Error("兩次輸入的密碼不一致。");
        const record = await createHqPasswordRecord(password);
        localStorage.setItem(AUTH_KEY, JSON.stringify(record));
        setAuthView("unlocked"); setPassword(""); setPasswordConfirm("");
      } else {
        const stored = localStorage.getItem(AUTH_KEY);
        if (!stored) { setAuthView("setup"); throw new Error("找不到本機 HQ 密碼紀錄，請重新設定。"); }
        let record: HqPasswordRecord;
        try { record = JSON.parse(stored) as HqPasswordRecord; } catch { throw new Error("本機 HQ 密碼紀錄格式無效。"); }
        if (!await verifyHqPassword(password, record)) throw new Error("密碼錯誤，請再試一次。");
        setAuthView("unlocked"); setPassword("");
      }
    } catch (cause) { setAuthError(cause instanceof Error ? cause.message : "無法設定或驗證 HQ 密碼。"); }
    finally { setAuthBusy(false); }
  };

  const exportBranchList = () => {
    try {
      const contents = serializeHqBranchList(branches);
      const url = URL.createObjectURL(new Blob([contents], { type: "application/json;charset=utf-8" }));
      const anchor = document.createElement("a"); anchor.href = url; anchor.download = `orangepos-hq-branches-${new Date().toISOString().slice(0, 10)}.json`; anchor.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
      setNotice("分店清單 JSON 已匯出；檔案含 HQ 配對金鑰，請以機密資料保存。"); setError("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "匯出失敗。"); }
  };

  const importBranchList = () => {
    const picker = document.createElement("input"); picker.type = "file"; picker.accept = ".json,application/json";
    picker.onchange = () => {
      const file = picker.files?.[0]; if (!file) return;
      if (file.size > 1_000_000) { setError("HQ 分店清單檔案超過 1 MB。"); return; }
      void file.text().then((contents) => {
        const imported = parseHqBranchList(contents);
        setBranches((current) => {
          const merged = new Map(current.map((item) => [item.branchId, item]));
          imported.forEach((item) => merged.set(item.branchId, item));
          const next = [...merged.values()].sort((a, b) => a.branchId.localeCompare(b.branchId));
          persistBindings(next); return next;
        });
        setConnectionState({}); setNotice(`已匯入 ${imported.length} 家分店，並依 ID 合併到目前清單。`); setError("");
      }).catch((cause) => setError(cause instanceof Error ? cause.message : "匯入 HQ 分店清單失敗。"));
    };
    picker.click();
  };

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

  const createAccount = async () => {
    try {
      const branchId = validateBranchId(newBranchId);
      const displayName = newBranchName.trim(); if (!displayName) throw new Error("請輸入分店名稱。");
      if (branches.some((b) => b.branchId === branchId)) throw new Error("此分店 ID 已存在。");
      const bytes = crypto.getRandomValues(new Uint8Array(24)); const hqKey = Array.from(bytes, b=>b.toString(16).padStart(2,"0")).join("");
      const activationCode = await createBranchActivationCode(branchId);
      const identity = {branchId,displayName,hqKey};
      const qr = JSON.stringify({format:"orangepos-branch-activation",version:1,branchId,displayName,code:activationCode,hqKey});
      const nextAccounts={...accountCards,[branchId]:{code:activationCode,qr,authorized:false}};
      setAccountCards(nextAccounts);localStorage.setItem("orangepos-hq-activation-accounts-v1",JSON.stringify(nextAccounts));
      setBranches(current=>{const next=[...current,identity].sort((a,b)=>a.branchId.localeCompare(b.branchId));persistBindings(next);return next;});
      setNewBranchId("");setNewBranchName("");setNotice(`已建立 ${branchId} 帳號；線上點餐授權預設關閉。`);setError("");
    } catch(e){setError(e instanceof Error?e.message:"建立分店帳號失敗。");}
  };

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

  const businessGroup = (branchId: string) => {
    const match = branchId.match(/^op-([a-z0-9]+)-/i);
    return match ? `業務 ${match[1].toUpperCase()}` : "其他分店";
  };
  const businessOptions = [...new Set(branches.map((branch) => businessGroup(branch.branchId)))].sort((a, b) => a.localeCompare(b, "zh-Hant"));
  const filteredBranches = branches
    .filter((branch) => businessFilter === "all" || businessGroup(branch.branchId) === businessFilter)
    .filter((branch) => statusFilter === "all" || connectionState[branch.branchId]?.state !== "online" || connectionState[branch.branchId]?.status?.acceptingOrders === false)
    .sort((a, b) => {
      const rank = (branch: BranchIdentity) => {
        const connection = connectionState[branch.branchId];
        return connection?.state !== "online" ? 0 : connection.status?.acceptingOrders ? 2 : 1;
      };
      return rank(a) - rank(b) || a.branchId.localeCompare(b.branchId);
    });
  const openCount = branches.filter((branch) => connectionState[branch.branchId]?.state === "online" && connectionState[branch.branchId]?.status?.acceptingOrders).length;
  const pausedCount = branches.filter((branch) => connectionState[branch.branchId]?.state === "online" && connectionState[branch.branchId]?.status?.acceptingOrders === false).length;
  const offlineCount = branches.length - openCount - pausedCount;

  const scanBranches = useCallback(async () => {
    if (!branches.length || busy) return;
    const generation = ++scanGeneration.current;
    setBusy(true);
    setNotice("");
    setError("");
    setConnectionState(Object.fromEntries(branches.map((branch) => [branch.branchId, { state: "checking" } satisfies BranchConnection])));
    let peer: Peer | null = null;
    try {
      peer = new Peer({ config: createPeerRtcConfig(), pingInterval: 10_000 } as never);
      await new Promise<void>((resolve, reject) => {
        const timeout = window.setTimeout(() => reject(new Error("無法連上 PeerJS 訊號服務，請檢查網路後重試。")), 8000);
        peer!.once("open", () => { window.clearTimeout(timeout); resolve(); });
        peer!.once("error", (cause) => { window.clearTimeout(timeout); reject(cause); });
      });
      const connection = peer;
      const queryBranch = (branch: BranchIdentity) => new Promise<[string, BranchConnection]>((resolve) => {
        let settled = false;
        let received = false;
        let dataConnection: DataConnection | null = null;
        const timer = window.setTimeout(() => finish({ state: "offline", checkedAt: new Date().toISOString() }), 5_000);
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
            try {
              const authMessage: PeerProtocolMessage = { type: "UPDATE_AUTH", protocolVersion: PEER_PROTOCOL_VERSION, branchId: branch.branchId, hqKey: branch.hqKey ?? "", authorized: accountCards[branch.branchId]?.authorized === true };
              assertPeerMessageSize(authMessage);
              dataConnection?.send(authMessage);
              dataConnection?.send({ type: "PING_STATUS", protocolVersion: PEER_PROTOCOL_VERSION, branchId: branch.branchId, hqKey: branch.hqKey });
            }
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
      });
      const results: Array<[string, BranchConnection]> = [];
      for (let index = 0; index < branches.length; index += 5) {
        if (generation !== scanGeneration.current) break;
        results.push(...await Promise.all(branches.slice(index, index + 5).map(queryBranch)));
      }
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
  }, [accountCards, branches, busy]);

  const closeMenuSession = () => {
    const session = menuSessionRef.current;
    menuSessionRef.current = null;
    if (session?.heartbeatTimer !== undefined) window.clearInterval(session.heartbeatTimer);
    try { session?.connection.close(); } catch { /* best-effort cleanup */ }
    try { session?.peer.destroy(); } catch { /* best-effort cleanup */ }
  };

  const openRemoteMenu = async (branch: BranchIdentity) => {
    if (connectionState[branch.branchId]?.state !== "online" || menuBusy) return;
    const hqKey = branch.hqKey;
    if (!hqKey) { setMenuError("此分店缺少 HQ 配對金鑰，請重新匯入綁定碼。"); return; }
    closeMenuSession(); setMenuBusy(true); setMenuError(""); setMenuNotice(""); setEditorMenu(null);
    const peer = new Peer({ config: createPeerRtcConfig(), pingInterval: 10_000 } as never);
    try {
      await new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(() => reject(new Error("PeerJS signaling 連線逾時，請重新檢查分店狀態。")), 10_000);
        peer.once("open", () => { window.clearTimeout(timer); resolve(); });
        peer.once("error", (cause) => { window.clearTimeout(timer); reject(cause); });
      });
      const connection = peer.connect(branch.branchId, { reliable: true });
      const initialMenu = await new Promise<PeerEditableMenu>((resolve, reject) => {
        let timer = window.setTimeout(() => reject(new Error("分店未在時限內回傳菜單。請確認主機在線及 HQ 綁定碼正確。")), 15_000);
        let statusReceived = false;
        const requestId = `hq-get-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        let heartbeatTimer: number | undefined;
        connection.on("open", () => {
          try {
            const hello: PeerProtocolMessage = { type: "HQ_HELLO", protocolVersion: PEER_PROTOCOL_VERSION, branchId: branch.branchId, hqKey };
            assertPeerMessageSize(hello); connection.send(hello);
          } catch (cause) { reject(cause instanceof Error ? cause : new Error("無法完成 HQ 配對握手。")); }
        });
        connection.on("data", (raw) => {
          try {
            assertPeerMessageSize(raw);
            const message = (typeof raw === "string" ? JSON.parse(raw) : raw) as Record<string, unknown>;
            if (message.type === "BRANCH_STATUS") {
              if (!asStatus(message, branch.branchId)) throw new Error("分店回覆的識別資料不符。");
              statusReceived = true;
              const request: PeerProtocolMessage = { type: "GET_MENU", protocolVersion: PEER_PROTOCOL_VERSION, branchId: branch.branchId, hqKey, requestId };
              assertPeerMessageSize(request); connection.send(request); return;
            }
            if (message.type === "MENU_ERROR") throw new Error(typeof message.message === "string" ? message.message : "分店拒絕菜單讀取。");
            if (message.type === "MENU_DATA") {
              if (!statusReceived || message.branchId !== branch.branchId || message.protocolVersion !== PEER_PROTOCOL_VERSION || message.requestId !== requestId) throw new Error("菜單回覆的分店、協定版本或 request ID 不符。");
              window.clearTimeout(timer);
              resolve(validatePeerEditableMenu(message.menu));
            }
          } catch (cause) { window.clearTimeout(timer); reject(cause instanceof Error ? cause : new Error("分店菜單回覆格式無效。")); }
        });
        connection.on("error", (cause) => { if (heartbeatTimer !== undefined) window.clearInterval(heartbeatTimer); window.clearTimeout(timer); reject(cause instanceof Error ? cause : new Error("PeerJS 菜單連線失敗。")); });
        connection.on("close", () => { if (heartbeatTimer !== undefined) window.clearInterval(heartbeatTimer); window.clearTimeout(timer); reject(new Error("分店已中斷連線。")); });
        connection.on("data", (raw) => { try { const packet=(typeof raw==="string"?JSON.parse(raw):raw) as {type?:string}; if(packet?.type==="HEARTBEAT") return; } catch { /* normal handler validates payload */ } });
      });
      const heartbeatTimer = window.setInterval(() => { if(connection.open) { try { connection.send({type:"HEARTBEAT"}); } catch { /* channel closure listener handles teardown */ } } }, 15_000);
      menuSessionRef.current = { peer, connection, branch, heartbeatTimer };
      connection.on("data", (raw) => {
        try {
          assertPeerMessageSize(raw);
          const message = (typeof raw === "string" ? JSON.parse(raw) : raw) as Record<string, unknown>;
          const session = menuSessionRef.current;
          if (!session || session.connection !== connection) return;
          if (message.type === "MENU_UPDATE_ACK" && message.branchId === branch.branchId && message.requestId === session.pendingRequestId && message.ok === true) {
            session.pendingResolve?.(); session.pendingResolve = undefined; session.pendingReject = undefined; setMenuBusy(false); setMenuNotice("菜單已安全保存並推送至分店。");
          } else if (message.type === "MENU_ERROR" && message.branchId === branch.branchId && message.requestId === session.pendingRequestId) {
            session.pendingReject?.(new Error(typeof message.message === "string" ? message.message : "分店無法套用菜單。")); session.pendingResolve = undefined; session.pendingReject = undefined; setMenuBusy(false);
          }
        } catch { /* malformed late response is ignored */ }
      });
      setEditorBranch(branch); setEditorMenu(initialMenu); setMenuNotice("已透過 PeerJS 讀取分店完整菜單。"); setMenuError("");
    } catch (cause) {
      try { peer.destroy(); } catch { /* already closed */ }
      setMenuError(cause instanceof Error ? cause.message : "無法讀取分店菜單。請重新檢查連線與 HQ 配對設定。");
    } finally { setMenuBusy(false); }
  };

  const pushRemoteMenu = async () => {
    const session = menuSessionRef.current;
    if (!session || !editorMenu || menuBusy) return;
    setMenuBusy(true); setMenuError(""); setMenuNotice("");
    try {
      const menu = validatePeerEditableMenu(editorMenu);
      const requestId = `hq-update-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const response = new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(() => { session.pendingResolve = undefined; session.pendingReject = undefined; reject(new Error("分店未在時限內確認更新；請重新讀取菜單確認目前狀態。")); }, 20_000);
        session.pendingResolve = () => { window.clearTimeout(timer); resolve(); };
        session.pendingReject = (cause) => { window.clearTimeout(timer); reject(cause); };
      });
      session.pendingRequestId = requestId;
      const packet: PeerProtocolMessage = { type: "UPDATE_MENU", protocolVersion: PEER_PROTOCOL_VERSION, branchId: session.branch.branchId, hqKey: session.branch.hqKey ?? "", requestId, menu };
      assertPeerMessageSize(packet); session.connection.send(packet);
      await response;
    } catch (cause) { setMenuError(cause instanceof Error ? cause.message : "菜單推送失敗。"); }
    finally { setMenuBusy(false); }
  };

  const removeBranch = (branchId: string) => {
    setBranches((current) => {
      const next = current.filter((branch) => branch.branchId !== branchId);
      persistBindings(next);
      return next;
    });
    setConnectionState((current) => { const next = { ...current }; delete next[branchId]; return next; });
  };

  if (authView !== "unlocked") return <ScrollView style={s.root} contentContainerStyle={s.content}>
    <View style={s.hero}><Text style={s.eyebrow}>ORANGE POINT · HQ</Text><Text style={s.title}>總部巡店看板</Text>
      <Text style={s.copy}>{authView === "setup" ? "首次使用請設定 HQ 本機管理密碼。" : "請輸入 HQ 本機管理密碼以解鎖看板。"}</Text>
      <Text style={s.warning}>密碼只用於此瀏覽器的本機 UI 解鎖，不能替代伺服器身份驗證，也不能防止裝置持有人清除或修改本機資料。密碼以 Web Crypto PBKDF2 雜湊保存，不保存明文。</Text>
    </View>
    <View style={s.card}><Text style={s.sectionTitle}>{authView === "setup" ? "設定管理密碼" : "解鎖 HQ 看板"}</Text>
      <TextInput value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoCorrect={false} placeholder="輸入 8–128 字元密碼" style={s.input}/>
      {authView === "setup" && <TextInput value={passwordConfirm} onChangeText={setPasswordConfirm} secureTextEntry autoCapitalize="none" autoCorrect={false} placeholder="再次輸入密碼確認" style={s.input}/>}
      <FeedbackPressable accessibilityRole="button" disabled={authBusy || password.length < 8 || (authView === "setup" && passwordConfirm.length < 8)} onPress={() => void submitPassword()} style={[s.button, s.primary, (authBusy || password.length < 8 || (authView === "setup" && passwordConfirm.length < 8)) && s.disabled]}><Text style={s.primaryText}>{authBusy ? "處理中…" : authView === "setup" ? "設定密碼並進入" : "解鎖"}</Text></FeedbackPressable>
      {!!authError && <Text accessibilityRole="alert" style={s.error}>{authError}</Text>}
    </View>
  </ScrollView>;

  return <>
  <ScrollView style={s.root} contentContainerStyle={s.content}>
    <View style={s.hero}>
      <Text style={s.eyebrow}>ORANGE POINT · HQ</Text>
      <Text style={s.title}>總部巡店看板</Text>
      <Text style={s.copy}>透過分店固定 Peer ID 查詢只讀營運摘要；本看板不會寫入分店 POS，也不會接收訂單明細或顧客聯絡資料。</Text>
      <Text style={s.warning}>連線仍依賴 PeerJS signaling；部分 NAT 網路可能需要 TURN。分店 ID 是公開識別資訊；HQ 配對金鑰只應分享給授權總部裝置。</Text><FeedbackPressable accessibilityRole="button" onPress={() => { setPassword(""); setPasswordConfirm(""); setAuthError(""); setAuthView("locked"); }} style={s.button}><Text style={s.buttonText}>鎖定 HQ 看板</Text></FeedbackPressable>
    </View>

    <FirebaseHqManagement />

    <View style={s.card}>
      <Text style={s.sectionTitle}>加入分店</Text>
      <View style={s.actions}><FeedbackPressable accessibilityRole="button" disabled={!branches.length} onPress={exportBranchList} style={[s.button, !branches.length && s.disabled]}><Text style={s.buttonText}>匯出分店清單 JSON</Text></FeedbackPressable><FeedbackPressable accessibilityRole="button" onPress={importBranchList} style={s.button}><Text style={s.buttonText}>匯入分店清單 JSON</Text></FeedbackPressable></View>
      <Text style={s.warning}>匯出檔包含分店 HQ 配對金鑰，可用於其他 HQ 裝置；請勿公開分享。匯入會按分店 ID 合併，若同 ID 已存在則以匯入資料更新。</Text>
      <Text style={s.hint}>從分店主機貼上總部綁定碼，或掃描主機提供的綁定 QR。綁定碼包含分店 ID、顯示名稱及 HQ 配對金鑰；請勿公開分享。</Text>
      <TextInput value={bindingText} onChangeText={setBindingText} placeholder="貼上完整 JSON 總部綁定碼" multiline style={s.textArea} autoCapitalize="none" />
      <View style={s.actions}>
        <FeedbackPressable accessibilityRole="button" disabled={!bindingText.trim()} onPress={() => addBinding(bindingText)} style={[s.button, s.primary, !bindingText.trim() && s.disabled]}><Text style={s.primaryText}>匯入綁定碼</Text></FeedbackPressable>
        <FeedbackPressable accessibilityRole="button" onPress={scanBindingImage} style={s.button}><Text style={s.buttonText}>掃描／選擇綁定 QR 圖</Text></FeedbackPressable>
      </View>
      {!!notice && <Text accessibilityLiveRegion="polite" style={s.notice}>{notice}</Text>}
      {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
    </View>

    <View style={s.card}>
      <Text style={s.sectionTitle}>建立 PeerJS 綁定資料</Text>
      <Text style={s.hint}>此區只管理既有 P2P 綁定碼與配對金鑰，不建立 Firebase 登入帳密。請使用上方「Firebase 即時分店與共用菜單管理」建立實際分店登入帳號。</Text>
      <TextInput value={newBranchId} onChangeText={setNewBranchId} placeholder="分店 ID，例如 op-a-001" autoCapitalize="none" style={s.input}/>
      <TextInput value={newBranchName} onChangeText={setNewBranchName} placeholder="分店名稱" style={s.input}/>
      <FeedbackPressable accessibilityRole="button" onPress={()=>void createAccount()} style={[s.button,s.primary]}><Text style={s.primaryText}>建立 PeerJS 綁定並產生開通碼</Text></FeedbackPressable>
      {branches.filter(b=>accountCards[b.branchId]).map(branch=>{const account=accountCards[branch.branchId];return <View key={`activation-${branch.branchId}`} style={s.branchCard}>
        <Text style={s.sectionTitle}>{branch.displayName} · {branch.branchId}</Text>
        <Text style={s.branchId}>開通驗證碼：{account.code}</Text>
        <View style={s.actions}><FeedbackPressable style={s.button} onPress={()=>void navigator.clipboard?.writeText(account.code)}><Text style={s.buttonText}>複製開通碼</Text></FeedbackPressable><FeedbackPressable style={s.button} onPress={()=>void navigator.clipboard?.writeText(account.qr)}><Text style={s.buttonText}>複製 QR 資料</Text></FeedbackPressable></View>
        <QRCode value={account.qr} size={150}/>
        <FeedbackPressable style={s.button} onPress={()=>{const authorized=!account.authorized;const next={...accountCards,[branch.branchId]:{...account,authorized}};setAccountCards(next);localStorage.setItem("orangepos-hq-activation-accounts-v1",JSON.stringify(next));if(connectionState[branch.branchId]?.state==="online"){void pushBranchAuthorization(branch,authorized).then(()=>setNotice(`${branch.displayName} 掃碼點餐授權已即時同步。`)).catch(cause=>setNotice(`授權已保存；即時同步失敗，分店下次巡店連線時會補送：${cause instanceof Error?cause.message:"連線失敗"}`));}else setNotice("授權已保存；分店下次巡店連線時會自動同步。");}}><Text style={s.buttonText}>線上掃碼點餐授權：{account.authorized?"開啟":"關閉（預設）"}</Text></FeedbackPressable>
        <Text style={s.hint}>授權狀態保存在總部此瀏覽器；分店離線時會於下次巡店連線同步。</Text>
      </View>})}
    </View>

    <View style={s.card}>
      <View style={s.headingRow}><View><Text style={s.sectionTitle}>分店狀態（{branches.length}）</Text><Text style={s.hint}>狀態由各店主機即時回覆，離線或未回應會標示為未連線。</Text></View><FeedbackPressable accessibilityRole="button" disabled={!branches.length || busy} onPress={() => void scanBranches()} style={[s.button, s.primary, (!branches.length || busy) && s.disabled]}><Text style={s.primaryText}>{busy ? "檢查中…" : "重新檢查全部"}</Text></FeedbackPressable></View>
      {branches.length > 0 ? <>
        <View style={s.metrics}><View style={s.metric}><Text style={s.metricValue}>{openCount}</Text><Text style={s.metricLabel}>營業中</Text></View><View style={s.metric}><Text style={s.metricValue}>{pausedCount}</Text><Text style={s.metricLabel}>暫停接單</Text></View><View style={s.metric}><Text style={s.metricValue}>{offlineCount}</Text><Text style={s.metricLabel}>未營業／離線</Text></View></View>
        <Text style={s.fieldLabel}>業務篩選</Text><View style={s.filters}><FeedbackPressable onPress={() => setBusinessFilter("all")} style={[s.filterButton, businessFilter === "all" && s.filterActive]}><Text style={[s.filterText, businessFilter === "all" && s.filterTextActive]}>全部業務</Text></FeedbackPressable>{businessOptions.map((group) => <FeedbackPressable key={group} onPress={() => setBusinessFilter(group)} style={[s.filterButton, businessFilter === group && s.filterActive]}><Text style={[s.filterText, businessFilter === group && s.filterTextActive]}>{group}</Text></FeedbackPressable>)}</View>
        <Text style={s.fieldLabel}>營業狀態</Text><View style={s.filters}><FeedbackPressable onPress={() => setStatusFilter("all")} style={[s.filterButton, statusFilter === "all" && s.filterActive]}><Text style={[s.filterText, statusFilter === "all" && s.filterTextActive]}>全部狀態</Text></FeedbackPressable><FeedbackPressable onPress={() => setStatusFilter("abnormal")} style={[s.filterButton, statusFilter === "abnormal" && s.filterActive]}><Text style={[s.filterText, statusFilter === "abnormal" && s.filterTextActive]}>僅看未營業異常</Text></FeedbackPressable></View>
      </> : null}
      {!branches.length ? <Text style={s.empty}>尚未加入分店；請先匯入或掃描分店綁定碼。</Text> : filteredBranches.map((branch) => {
        const connection = connectionState[branch.branchId] ?? { state: "idle" as const };
        const status = connection.status;
        const dotColor = connection.state === "online" ? (status?.acceptingOrders ? C.green : C.yellow) : connection.state === "checking" ? C.yellow : connection.state === "offline" ? C.red : C.muted;
        const label = connection.state === "online" ? (status?.acceptingOrders ? "營業中" : "暫停接單") : connection.state === "checking" ? "檢查中" : connection.state === "offline" ? "未營業／離線" : "尚未檢查";
        return <View key={branch.branchId} style={s.branchCard}>
          <View style={s.branchHeading}>
            <View style={s.branchNameBlock}><View style={[s.dot, { backgroundColor: dotColor }]} /><View style={{ flex: 1 }}><Text style={s.branchName}>{branch.displayName}</Text><Text style={s.branchId}>{businessGroup(branch.branchId)} · ID／Peer：{branch.branchId} · {label}</Text></View></View>
            <FeedbackPressable accessibilityRole="button" onPress={() => removeBranch(branch.branchId)} style={s.remove}><Text style={s.removeText}>移除</Text></FeedbackPressable>
          </View>
          {status ? <View style={s.metrics}>
            <View style={s.metric}><Text style={s.metricValue}>{status.acceptingOrders ? "開放" : "暫停"}</Text><Text style={s.metricLabel}>顧客點餐</Text></View>
            <View style={s.metric}><Text style={s.metricValue}>{status.activeProductCount}</Text><Text style={s.metricLabel}>可售商品</Text></View>
            <View style={s.metric}><Text style={s.metricValue}>{status.pendingP2pOrderCount}</Text><Text style={s.metricLabel}>未完成 P2P 單</Text></View>
            <View style={s.metric}><Text style={s.metricValue}>{status.awaitingVerificationCount + status.awaitingCollectionCount}</Text><Text style={s.metricLabel}>待收／待核帳</Text></View>
          </View> : <Text style={s.hint}>尚無狀態資料。按「重新檢查全部」查詢主機。</Text>}
          {connection.checkedAt ? <Text style={s.lastCheck}>最後檢查：{new Date(connection.checkedAt).toLocaleTimeString("zh-TW", { hour12: false })}</Text> : null}
          <View style={s.actions}><FeedbackPressable accessibilityRole="button" disabled={connection.state !== "online" || menuBusy} onPress={() => void openRemoteMenu(branch)} style={[s.button, s.primary, (connection.state !== "online" || menuBusy) && s.disabled]}><Text style={s.primaryText}>{menuBusy ? "連線中…" : "遠端改菜單"}</Text></FeedbackPressable></View>
        </View>;
      })}
      {!!branches.length && !filteredBranches.length ? <Text style={s.empty}>目前篩選條件下沒有分店。</Text> : null}
    </View>
    <Text style={s.footer}>顧客姓名、電話、取餐時間、訂單品項、末五碼與付款備註不會傳送至總部看板。</Text>
  </ScrollView>
  <PeerRemoteMenuEditor visible={!!editorBranch} branchName={editorBranch?.displayName ?? ""} menu={editorMenu} busy={menuBusy} notice={menuNotice} error={menuError} onChange={setEditorMenu} onPush={() => void pushRemoteMenu()} onClose={() => { closeMenuSession(); setEditorBranch(null); setEditorMenu(null); setMenuError(""); setMenuNotice(""); }} />
  </>;
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.cream }, content: { width: "100%", maxWidth: 1000, alignSelf: "center", padding: 14, paddingBottom: 30, gap: 12 },
  hero: { padding: 18, borderRadius: 16, backgroundColor: "#FFF4ED", borderWidth: 1, borderColor: "#F2D8C9", gap: 7 },
  eyebrow: { color: C.orange, fontSize: 10, letterSpacing: 1.2, fontWeight: "900" }, title: { color: C.ink, fontSize: 22, fontWeight: "900" },
  copy: { color: "#514A43", fontSize: 13, lineHeight: 20 }, warning: { color: "#7C5B2A", fontSize: 11, lineHeight: 17 },
  card: { padding: 14, borderRadius: 14, backgroundColor: "white", borderWidth: 1, borderColor: C.line, gap: 10 }, sectionTitle: { color: C.ink, fontSize: 15, fontWeight: "900" },
  hint: { color: C.muted, fontSize: 11, lineHeight: 17 }, fieldLabel: { color: C.ink, fontSize: 11, fontWeight: "900" }, filters: { flexDirection: "row", flexWrap: "wrap", gap: 7 }, filterButton: { minHeight: 34, paddingHorizontal: 11, borderRadius: 18, borderWidth: 1, borderColor: C.line, justifyContent: "center", backgroundColor: "white" }, filterActive: { backgroundColor: C.orange, borderColor: C.orange }, filterText: { color: C.ink, fontSize: 11, fontWeight: "800" }, filterTextActive: { color: "white" }, input: { minHeight: 44, borderWidth: 1, borderColor: C.line, borderRadius: 9, backgroundColor: "#FFFEFC", paddingHorizontal: 12, color: C.ink, fontSize: 14 }, textArea: { minHeight: 90, maxHeight: 180, padding: 11, borderWidth: 1, borderColor: C.line, borderRadius: 9, color: C.ink, backgroundColor: "#FFFEFC", fontSize: 12, textAlignVertical: "top" },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 8 }, button: { minHeight: 42, justifyContent: "center", alignItems: "center", paddingHorizontal: 12, borderWidth: 1, borderColor: C.line, borderRadius: 9, backgroundColor: "white" },
  primary: { backgroundColor: C.orange, borderColor: C.orange }, disabled: { opacity: 0.5 }, buttonText: { color: C.ink, fontSize: 11, fontWeight: "800" }, primaryText: { color: "white", fontSize: 11, fontWeight: "900" },
  notice: { color: C.green, fontSize: 12, fontWeight: "800" }, error: { color: C.red, fontSize: 12, fontWeight: "800" }, headingRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 },
  empty: { color: C.muted, textAlign: "center", padding: 18, fontSize: 12 }, branchCard: { borderWidth: 1, borderColor: C.line, borderRadius: 12, padding: 12, backgroundColor: "#FFFEFC", gap: 10 },
  branchHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }, branchNameBlock: { flex: 1, flexDirection: "row", alignItems: "center", gap: 9 }, dot: { width: 13, height: 13, borderRadius: 99 }, branchName: { color: C.ink, fontSize: 14, fontWeight: "900" }, branchId: { color: C.muted, fontSize: 10, marginTop: 2 },
  remove: { paddingVertical: 6, paddingHorizontal: 8 }, removeText: { color: C.red, fontSize: 11, fontWeight: "800" }, metrics: { flexDirection: "row", flexWrap: "wrap", gap: 8 }, metric: { flexGrow: 1, flexBasis: 110, minHeight: 58, borderRadius: 9, backgroundColor: "#F7F5F1", justifyContent: "center", alignItems: "center", padding: 7 }, metricValue: { color: C.ink, fontSize: 16, fontWeight: "900" }, metricLabel: { color: C.muted, fontSize: 10, marginTop: 2 },
  lastCheck: { color: C.muted, fontSize: 10, textAlign: "right" }, footer: { color: C.muted, fontSize: 10, lineHeight: 16, textAlign: "center" },
});
