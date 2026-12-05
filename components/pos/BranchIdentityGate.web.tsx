import { useEffect, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { getActiveBranchIdentity, saveBranchIdentity } from "@/lib/pos/branch-identity-store";
import type { BranchIdentity } from "@/lib/pos/branch-identity";

const C = { orange: "#F15A24", ink: "#292724", muted: "#716B64", line: "#E2DED7", cream: "#F6F2EB" };

function isExternalMode(): boolean {
  if (typeof window === "undefined") return false;
  const query = new URLSearchParams(window.location.search);
  return query.has("host") || query.get("mode") === "hq" || window.location.pathname.startsWith("/customer-order");
}

export function BranchIdentityGate({ children }: { children: ReactNode }) {
  const [identity, setIdentity] = useState<BranchIdentity | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [branchId, setBranchId] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isExternalMode()) { setLoaded(true); return; }
    const saved = getActiveBranchIdentity();
    setIdentity(saved);
    setBranchId(saved?.branchId ?? "");
    setDisplayName(saved?.displayName ?? "");
    setLoaded(true);
  }, []);

  if (isExternalMode()) return <>{children}</>;
  if (!loaded) return <View style={s.screen}><Text style={s.brand}>橘點 POS</Text><Text style={s.muted}>正在讀取本機分店帳號…</Text></View>;
  if (identity) return <>{children}</>;

  const save = () => {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      const next = saveBranchIdentity({ branchId, displayName });
      setIdentity(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "分店帳號保存失敗。");
    } finally {
      setSaving(false);
    }
  };

  return <View style={s.screen}>
    <View style={s.card}>
      <View style={s.brandMark}><Text style={s.brandGlyph}>橘</Text></View>
      <Text style={s.title}>設定分店帳號</Text>
      <Text style={s.description}>工程師安裝後，請先為此瀏覽器設定分店 ID。此 ID 同時作固定 PeerJS 店家識別碼，用於客人點餐網址及總部綁定；它是本機分店標籤，不是登入密碼。</Text>
      <Text style={s.label}>分店帳號 ID／固定 Peer ID</Text>
      <TextInput autoCapitalize="none" autoCorrect={false} value={branchId} onChangeText={(value) => setBranchId(value.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 63))} placeholder="例如 op-a-001" style={s.input} maxLength={63} />
      <Text style={s.hint}>限 1–63 個小寫英數字與連字號，開頭及結尾使用英數字。</Text>
      <Text style={s.label}>分店顯示名稱</Text>
      <TextInput value={displayName} onChangeText={setDisplayName} placeholder="例如 橘點 POS - 台中一中店" style={s.input} maxLength={120} />
      {error ? <Text accessibilityRole="alert" style={s.error}>{error}</Text> : null}
      <Pressable accessibilityRole="button" disabled={saving} onPress={save} style={[s.button, saving && { opacity: 0.6 }]}><Text style={s.buttonText}>{saving ? "保存中…" : "保存分店帳號並繼續"}</Text></Pressable>
      <Text style={s.footer}>既有瀏覽器 POS 資料會在首次設定時沿用並歸入此分店；之後不同分店 ID 使用獨立的本機資料空間。</Text>
    </View>
  </View>;
}

const s = StyleSheet.create({
  screen: { flex: 1, minHeight: "100%", justifyContent: "center", alignItems: "center", padding: 20, backgroundColor: C.cream },
  card: { width: "100%", maxWidth: 520, padding: 24, gap: 12, borderRadius: 18, borderWidth: 1, borderColor: C.line, backgroundColor: "white" },
  brandMark: { width: 44, height: 44, justifyContent: "center", alignItems: "center", borderRadius: 14, backgroundColor: C.orange },
  brandGlyph: { color: "white", fontSize: 22, fontWeight: "900" },
  brand: { color: C.orange, fontSize: 20, fontWeight: "900" },
  title: { color: C.ink, fontSize: 22, fontWeight: "900" },
  description: { color: C.muted, fontSize: 13, lineHeight: 20 },
  label: { color: C.ink, fontSize: 12, fontWeight: "800", marginTop: 4 },
  input: { minHeight: 46, paddingHorizontal: 12, borderWidth: 1, borderColor: C.line, borderRadius: 10, color: C.ink, backgroundColor: "#FFFEFC" },
  hint: { color: C.muted, fontSize: 11, lineHeight: 16 },
  error: { color: "#B83D38", fontSize: 12, fontWeight: "700" },
  button: { minHeight: 48, borderRadius: 10, backgroundColor: C.orange, justifyContent: "center", alignItems: "center", marginTop: 3 },
  buttonText: { color: "white", fontSize: 14, fontWeight: "900" },
  footer: { color: C.muted, fontSize: 11, lineHeight: 16, textAlign: "center" },
  muted: { color: C.muted, fontSize: 13, marginTop: 8 },
});
