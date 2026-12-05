import { StyleSheet, Text, View } from "react-native";

export default function CustomerOrderNativeFallback() {
  return (
    <View style={styles.page}>
      <View style={styles.card}>
        <Text style={styles.eyebrow}>橘點 POS 客人點餐</Text>
        <Text style={styles.title}>請使用 Android Chrome 開啟點餐連結</Text>
        <Text style={styles.body}>
          客人自助點餐目前僅支援 Android Chrome／Web 瀏覽器。請在 Android 裝置的 Chrome
          開啟店家提供的點餐連結或掃描 QR Code；此原生 App 不提供訪客點餐功能。
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: "#f6f4f0", alignItems: "center", justifyContent: "center", padding: 22 },
  card: { width: "100%", maxWidth: 520, backgroundColor: "#fff", padding: 24, borderRadius: 20, borderWidth: 1, borderColor: "#eee8df", gap: 12 },
  eyebrow: { color: "#bd4c2a", fontSize: 12, fontWeight: "800", letterSpacing: 1 },
  title: { color: "#28231f", fontSize: 23, lineHeight: 31, fontWeight: "800" },
  body: { color: "#625b54", fontSize: 16, lineHeight: 25 },
});
