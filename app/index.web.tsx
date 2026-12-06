import { Redirect, useLocalSearchParams } from "expo-router";
import { StyleSheet, Text, View } from "react-native";
import { PeerHqDashboard } from "@/components/pos/PeerHqDashboard";
import { CustomerOrderWebView as PeerCustomerOrderWebView } from "@/components/pos/PeerCustomerOrderWebView.web";
import { CustomerOrderWebView } from "./customer-order.web";
import { resolvePeerRoute } from "@/lib/pos/branch-identity";

export default function WebEntryRoute() {
  const params = useLocalSearchParams<{ host?: string | string[]; mode?: string | string[]; storeId?: string | string[]; table?: string | string[] }>();
  if (params.host !== undefined) {
    try {
      const route = resolvePeerRoute({ host: params.host });
      if (route.mode === "customer") return <PeerCustomerOrderWebView peerIdOverride={route.branchId} />;
      throw new Error("host 點餐連結缺少有效商家 ID。");
    } catch (error) {
      return <View style={styles.page}><Text style={styles.title}>點餐連結無效</Text><Text style={styles.message}>{error instanceof Error ? error.message : "請確認商家 ID 後重試。"}</Text></View>;
    }
  }
  if (params.storeId) return <CustomerOrderWebView />;
  try {
    const route = resolvePeerRoute(params);
    if (route.mode === "hq") return <PeerHqDashboard />;
    return <Redirect href="/(tabs)" />;
  } catch (error) {
    return <View style={styles.page}><Text style={styles.title}>點餐連結無效</Text><Text style={styles.message}>{error instanceof Error ? error.message : "請確認分店 ID 後重試。"}</Text></View>;
  }
}

const styles = StyleSheet.create({ page: { flex: 1, justifyContent: "center", alignItems: "center", padding: 24, backgroundColor: "#F6F2EB" }, title: { color: "#292724", fontSize: 20, fontWeight: "900" }, message: { color: "#716B64", fontSize: 13, textAlign: "center", marginTop: 8 } });
