import { StyleSheet, Text, View } from "react-native";

export function PeerHqDashboard() {
  return <View style={s.container}><Text style={s.title}>總部巡店看板</Text><Text style={s.message}>PeerJS HQ 看板僅支援 Android Chrome／Web 網頁版。</Text></View>;
}

const s = StyleSheet.create({ container: { flex: 1, padding: 20, justifyContent: "center", backgroundColor: "#F6F2EB" }, title: { fontSize: 20, fontWeight: "900", color: "#292724" }, message: { marginTop: 8, fontSize: 13, color: "#716B64" } });
