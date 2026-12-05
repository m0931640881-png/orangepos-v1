import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import { useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { FirebaseHqManagement } from "@/components/pos/FirebaseHqManagement.web";
import { createHqPasswordRecord, verifyHqPassword, type HqPasswordRecord } from "@/lib/pos/hq-local-security";

const AUTH_KEY = "orangepos-hq-local-auth-v1";
const C = { ink: "#292724", muted: "#716B64", line: "#E2DED7", orange: "#F15A24", cream: "#F6F2EB", red: "#B83D38" };
type AuthView = "setup" | "locked" | "unlocked";

function initialAuthView(): AuthView {
  if (typeof globalThis.localStorage === "undefined") return "setup";
  try {
    return localStorage.getItem(AUTH_KEY) ? "locked" : "setup";
  } catch {
    return "setup";
  }
}

export function PeerHqDashboard() {
  const [authView, setAuthView] = useState<AuthView>(initialAuthView);
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [authError, setAuthError] = useState("");
  const [authBusy, setAuthBusy] = useState(false);

  const submitPassword = async () => {
    if (authBusy) return;
    setAuthBusy(true);
    setAuthError("");
    try {
      if (authView === "setup") {
        if (password !== passwordConfirm) throw new Error("兩次輸入的密碼不一致。");
        const record = await createHqPasswordRecord(password);
        localStorage.setItem(AUTH_KEY, JSON.stringify(record));
        setAuthView("unlocked");
        setPassword("");
        setPasswordConfirm("");
      } else {
        const stored = localStorage.getItem(AUTH_KEY);
        if (!stored) {
          setAuthView("setup");
          throw new Error("找不到本機 HQ 密碼紀錄，請重新設定。");
        }
        let record: HqPasswordRecord;
        try {
          record = JSON.parse(stored) as HqPasswordRecord;
        } catch {
          throw new Error("本機 HQ 密碼紀錄格式無效。");
        }
        if (!await verifyHqPassword(password, record)) throw new Error("密碼錯誤，請再試一次。");
        setAuthView("unlocked");
        setPassword("");
      }
    } catch (cause) {
      setAuthError(cause instanceof Error ? cause.message : "無法設定或驗證 HQ 密碼。");
    } finally {
      setAuthBusy(false);
    }
  };

  if (authView !== "unlocked") {
    const passwordReady = password.length >= 8 && (authView !== "setup" || passwordConfirm.length >= 8);
    return (
      <ScrollView style={s.root} contentContainerStyle={s.content}>
        <View style={s.hero}>
          <Text style={s.eyebrow}>ORANGE POINT · HQ</Text>
          <Text style={s.title}>總部即時管理</Text>
          <Text style={s.copy}>{authView === "setup" ? "首次使用請設定 HQ 本機管理密碼。" : "請輸入 HQ 本機管理密碼以解鎖。"}</Text>
          <Text style={s.warning}>密碼只用於此瀏覽器的本機 UI 解鎖，不能替代伺服器身份驗證，也不能防止裝置持有人清除或修改本機資料。密碼以 Web Crypto PBKDF2 雜湊保存，不保存明文。</Text>
        </View>
        <View style={s.card}>
          <Text style={s.sectionTitle}>{authView === "setup" ? "設定管理密碼" : "解鎖 HQ 管理"}</Text>
          <TextInput value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoCorrect={false} placeholder="輸入 8–128 字元密碼" style={s.input} />
          {authView === "setup" && <TextInput value={passwordConfirm} onChangeText={setPasswordConfirm} secureTextEntry autoCapitalize="none" autoCorrect={false} placeholder="再次輸入密碼確認" style={s.input} />}
          <FeedbackPressable accessibilityRole="button" disabled={authBusy || !passwordReady} onPress={() => void submitPassword()} style={[s.button, s.primary, (authBusy || !passwordReady) && s.disabled]}>
            <Text style={s.primaryText}>{authBusy ? "處理中…" : authView === "setup" ? "設定密碼並進入" : "解鎖"}</Text>
          </FeedbackPressable>
          {!!authError && <Text accessibilityRole="alert" style={s.error}>{authError}</Text>}
        </View>
      </ScrollView>
    );
  }

  return (
    <ScrollView style={s.root} contentContainerStyle={s.content}>
      <View style={s.hero}>
        <Text style={s.eyebrow}>ORANGE POINT · HQ</Text>
        <Text style={s.title}>總部即時管理</Text>
        <Text style={s.copy}>管理 Firebase 分店帳號、設備在線／營業狀態、掃碼權限與共用菜單。員工打卡與薪資、顧客訂單明細及營業額維持分店本機處理。</Text>
        <FeedbackPressable accessibilityRole="button" onPress={() => { setPassword(""); setPasswordConfirm(""); setAuthError(""); setAuthView("locked"); }} style={s.button}>
          <Text style={s.buttonText}>鎖定 HQ 管理</Text>
        </FeedbackPressable>
      </View>
      <FirebaseHqManagement />
    </ScrollView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.cream },
  content: { width: "100%", maxWidth: 1000, alignSelf: "center", padding: 14, paddingBottom: 30, gap: 12 },
  hero: { padding: 18, borderRadius: 16, backgroundColor: "#FFF4ED", borderWidth: 1, borderColor: "#F2D8C9", gap: 8 },
  eyebrow: { color: C.orange, fontSize: 10, letterSpacing: 1.2, fontWeight: "900" },
  title: { color: C.ink, fontSize: 22, fontWeight: "900" },
  copy: { color: "#514A43", fontSize: 13, lineHeight: 20 },
  warning: { color: "#7C5B2A", fontSize: 11, lineHeight: 17 },
  card: { padding: 14, borderRadius: 14, backgroundColor: "white", borderWidth: 1, borderColor: C.line, gap: 10 },
  sectionTitle: { color: C.ink, fontSize: 15, fontWeight: "900" },
  input: { minHeight: 44, borderWidth: 1, borderColor: C.line, borderRadius: 9, backgroundColor: "#FFFEFC", paddingHorizontal: 12, color: C.ink, fontSize: 14 },
  button: { minHeight: 42, justifyContent: "center", alignItems: "center", paddingHorizontal: 12, borderWidth: 1, borderColor: C.line, borderRadius: 9, backgroundColor: "white" },
  primary: { backgroundColor: C.orange, borderColor: C.orange },
  disabled: { opacity: 0.5 },
  buttonText: { color: C.ink, fontSize: 11, fontWeight: "800" },
  primaryText: { color: "white", fontSize: 11, fontWeight: "900" },
  error: { color: C.red, fontSize: 12, fontWeight: "800" },
});
